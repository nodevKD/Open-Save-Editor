"""Safe bounded compression and integrity helpers inspired by layered save-editor architectures."""

from __future__ import annotations

import binascii
import gzip
import zlib

from app.models import SaveParseError


DEFAULT_MAX_DECOMPRESSED_BYTES = 16 * 1024 * 1024  # 16 MiB anti-zip-bomb limit


def crc32_hex(data: bytes) -> str:
    """Compute an uppercase 8-character CRC32 checksum."""
    return f"{binascii.crc32(data) & 0xFFFFFFFF:08X}"


def is_gzip_stream(raw_bytes: bytes) -> bool:
    """Return True if raw_bytes starts with the standard RFC 1952 GZIP magic header."""
    return len(raw_bytes) >= 2 and raw_bytes[0] == 0x1F and raw_bytes[1] == 0x8B


def is_zlib_stream(raw_bytes: bytes) -> bool:
    """Return True if raw_bytes starts with a valid RFC 1950 zlib header (CMF/FLG check)."""
    if len(raw_bytes) < 2:
        return False
    cmf, flg = raw_bytes[0], raw_bytes[1]
    if (cmf & 0x0F) != 8:
        return False
    return ((cmf << 8) + flg) % 31 == 0


def safe_zlib_decompress(
    raw_bytes: bytes,
    max_output_bytes: int = DEFAULT_MAX_DECOMPRESSED_BYTES,
    *,
    wbits: int = zlib.MAX_WBITS,
) -> bytes:
    """Decompress a zlib/gzip stream while enforcing a strict maximum output size."""
    decompressor = zlib.decompressobj(wbits)
    chunks: list[bytes] = []
    total = 0

    try:
        offset = 0
        chunk_size = 65536
        while offset < len(raw_bytes):
            part = raw_bytes[offset : offset + chunk_size]
            offset += chunk_size
            remaining = max_output_bytes - total
            out = decompressor.decompress(part, max_length=remaining + 1)
            total += len(out)
            if total > max_output_bytes:
                raise SaveParseError(
                    f"Compressed save expands beyond the {max_output_bytes:,} byte safety limit."
                )
            chunks.append(out)

        tail = decompressor.flush(max_output_bytes - total + 1)
        total += len(tail)
        if total > max_output_bytes:
            raise SaveParseError(
                f"Compressed save expands beyond the {max_output_bytes:,} byte safety limit."
            )
        chunks.append(tail)
    except zlib.error as exc:
        raise SaveParseError(f"Compressed save stream is corrupt or unsupported: {exc}") from exc

    return b"".join(chunks)


def safe_gzip_decompress(
    raw_bytes: bytes,
    max_output_bytes: int = DEFAULT_MAX_DECOMPRESSED_BYTES,
) -> bytes:
    """Decompress GZIP bytes safely with bounded output size."""
    return safe_zlib_decompress(
        raw_bytes,
        max_output_bytes=max_output_bytes,
        wbits=16 + zlib.MAX_WBITS,
    )


def safe_gzip_compress(payload: bytes) -> bytes:
    """Compress payload into deterministic GZIP bytes (mtime=0 for reproducible outputs)."""
    return gzip.compress(payload, compresslevel=6, mtime=0)
