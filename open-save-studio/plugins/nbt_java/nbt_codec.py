"""Pure-stdlib Big-Endian Named Binary Tag (NBT) codec with bounds & recursion safety.

Implements the publicly documented Java Edition NBT specification (TAG_End 0
through TAG_Long_Array 12) without executing save data or using third-party deps.
"""

from __future__ import annotations

import struct
from dataclasses import dataclass
from typing import Any

from app.models import SaveParseError


TAG_END = 0
TAG_BYTE = 1
TAG_SHORT = 2
TAG_INT = 3
TAG_LONG = 4
TAG_FLOAT = 5
TAG_DOUBLE = 6
TAG_BYTE_ARRAY = 7
TAG_STRING = 8
TAG_LIST = 9
TAG_COMPOUND = 10
TAG_INT_ARRAY = 11
TAG_LONG_ARRAY = 12

TAG_NAMES = {
    TAG_END: "TAG_End",
    TAG_BYTE: "TAG_Byte",
    TAG_SHORT: "TAG_Short",
    TAG_INT: "TAG_Int",
    TAG_LONG: "TAG_Long",
    TAG_FLOAT: "TAG_Float",
    TAG_DOUBLE: "TAG_Double",
    TAG_BYTE_ARRAY: "TAG_Byte_Array",
    TAG_STRING: "TAG_String",
    TAG_LIST: "TAG_List",
    TAG_COMPOUND: "TAG_Compound",
    TAG_INT_ARRAY: "TAG_Int_Array",
    TAG_LONG_ARRAY: "TAG_Long_Array",
}

MAX_NBT_DEPTH = 64
MAX_COLLECTION_ITEMS = 2_000_000


@dataclass
class NbtNode:
    """Lossless in-memory representation of any NBT tag payload."""

    tag_id: int
    value: Any
    list_elem_id: int = TAG_END


@dataclass
class NbtDocument:
    """Root NBT document (a named root TAG_Compound)."""

    root_name: str
    root: NbtNode
    compression: str  # "gzip", "zlib", or "raw"


class _ByteCursor:
    def __init__(self, data: bytes) -> None:
        self._data = data
        self._pos = 0

    @property
    def pos(self) -> int:
        return self._pos

    @property
    def remaining(self) -> int:
        return len(self._data) - self._pos

    def read_exact(self, count: int) -> bytes:
        if count < 0 or self._pos + count > len(self._data):
            raise SaveParseError(
                f"Unexpected end of NBT data at offset {self._pos} (needed {count} bytes)."
            )
        chunk = self._data[self._pos : self._pos + count]
        self._pos += count
        return chunk

    def unpack(self, fmt: str) -> tuple[Any, ...]:
        size = struct.calcsize(fmt)
        return struct.unpack(fmt, self.read_exact(size))


def _read_nbt_string(cursor: _ByteCursor) -> str:
    (length,) = cursor.unpack(">H")
    raw = cursor.read_exact(length)
    try:
        return raw.decode("utf-8")
    except UnicodeDecodeError as exc:
        raise SaveParseError(f"Invalid UTF-8 inside NBT string: {exc}") from exc


def _read_payload(cursor: _ByteCursor, tag_id: int, depth: int) -> NbtNode:
    if depth > MAX_NBT_DEPTH:
        raise SaveParseError(
            f"NBT nesting depth exceeds safety limit of {MAX_NBT_DEPTH}."
        )

    if tag_id == TAG_BYTE:
        return NbtNode(TAG_BYTE, cursor.unpack(">b")[0])
    if tag_id == TAG_SHORT:
        return NbtNode(TAG_SHORT, cursor.unpack(">h")[0])
    if tag_id == TAG_INT:
        return NbtNode(TAG_INT, cursor.unpack(">i")[0])
    if tag_id == TAG_LONG:
        return NbtNode(TAG_LONG, cursor.unpack(">q")[0])
    if tag_id == TAG_FLOAT:
        return NbtNode(TAG_FLOAT, cursor.unpack(">f")[0])
    if tag_id == TAG_DOUBLE:
        return NbtNode(TAG_DOUBLE, cursor.unpack(">d")[0])

    if tag_id == TAG_BYTE_ARRAY:
        (length,) = cursor.unpack(">i")
        if length < 0 or length > MAX_COLLECTION_ITEMS:
            raise SaveParseError(f"Invalid TAG_Byte_Array length: {length}.")
        raw = cursor.read_exact(length)
        return NbtNode(TAG_BYTE_ARRAY, list(struct.unpack(f">{length}b", raw)) if length else [])

    if tag_id == TAG_STRING:
        return NbtNode(TAG_STRING, _read_nbt_string(cursor))

    if tag_id == TAG_LIST:
        (elem_id,) = cursor.unpack(">B")
        (length,) = cursor.unpack(">i")
        if elem_id not in TAG_NAMES:
            raise SaveParseError(f"Unknown TAG_List element tag ID: {elem_id}.")
        if length < 0 or length > MAX_COLLECTION_ITEMS:
            raise SaveParseError(f"Invalid TAG_List length: {length}.")
        if length > 0 and elem_id == TAG_END:
            raise SaveParseError("Non-empty TAG_List cannot have TAG_End elements.")
        items = [_read_payload(cursor, elem_id, depth + 1) for _ in range(length)]
        return NbtNode(TAG_LIST, items, list_elem_id=elem_id)

    if tag_id == TAG_COMPOUND:
        entries: list[tuple[str, NbtNode]] = []
        while True:
            (child_id,) = cursor.unpack(">B")
            if child_id == TAG_END:
                break
            if child_id not in TAG_NAMES:
                raise SaveParseError(f"Unknown NBT tag ID: {child_id}.")
            name = _read_nbt_string(cursor)
            node = _read_payload(cursor, child_id, depth + 1)
            entries.append((name, node))
        return NbtNode(TAG_COMPOUND, entries)

    if tag_id == TAG_INT_ARRAY:
        (length,) = cursor.unpack(">i")
        if length < 0 or length > MAX_COLLECTION_ITEMS:
            raise SaveParseError(f"Invalid TAG_Int_Array length: {length}.")
        raw = cursor.read_exact(length * 4)
        return NbtNode(TAG_INT_ARRAY, list(struct.unpack(f">{length}i", raw)) if length else [])

    if tag_id == TAG_LONG_ARRAY:
        (length,) = cursor.unpack(">i")
        if length < 0 or length > MAX_COLLECTION_ITEMS:
            raise SaveParseError(f"Invalid TAG_Long_Array length: {length}.")
        raw = cursor.read_exact(length * 8)
        return NbtNode(TAG_LONG_ARRAY, list(struct.unpack(f">{length}q", raw)) if length else [])

    raise SaveParseError(f"Unsupported NBT tag ID: {tag_id}.")


def decode_nbt_bytes(raw_nbt_bytes: bytes, compression: str) -> NbtDocument:
    """Decode uncompressed big-endian NBT bytes into a lossless NbtDocument."""
    cursor = _ByteCursor(raw_nbt_bytes)
    (root_id,) = cursor.unpack(">B")
    if root_id != TAG_COMPOUND:
        raise SaveParseError(
            f"Expected root TAG_Compound (0x0A), found tag ID {root_id}."
        )
    root_name = _read_nbt_string(cursor)
    root_node = _read_payload(cursor, TAG_COMPOUND, depth=1)

    if cursor.remaining != 0:
        raise SaveParseError(
            f"Trailing unexpected bytes ({cursor.remaining}) after root NBT compound."
        )

    return NbtDocument(root_name=root_name, root=root_node, compression=compression)


def _write_nbt_string(out: bytearray, text: str) -> None:
    encoded = text.encode("utf-8")
    if len(encoded) > 65535:
        raise ValueError("NBT string exceeds 65,535 UTF-8 bytes.")
    out.extend(struct.pack(">H", len(encoded)))
    out.extend(encoded)


def _write_payload(out: bytearray, node: NbtNode) -> None:
    tid = node.tag_id
    val = node.value
    if tid == TAG_BYTE:
        out.extend(struct.pack(">b", val))
    elif tid == TAG_SHORT:
        out.extend(struct.pack(">h", val))
    elif tid == TAG_INT:
        out.extend(struct.pack(">i", val))
    elif tid == TAG_LONG:
        out.extend(struct.pack(">q", val))
    elif tid == TAG_FLOAT:
        out.extend(struct.pack(">f", val))
    elif tid == TAG_DOUBLE:
        out.extend(struct.pack(">d", val))
    elif tid == TAG_BYTE_ARRAY:
        out.extend(struct.pack(">i", len(val)))
        if val:
            out.extend(struct.pack(f">{len(val)}b", *val))
    elif tid == TAG_STRING:
        _write_nbt_string(out, val)
    elif tid == TAG_LIST:
        out.extend(struct.pack(">B", node.list_elem_id))
        out.extend(struct.pack(">i", len(val)))
        for item in val:
            _write_payload(out, item)
    elif tid == TAG_COMPOUND:
        for name, child in val:
            out.extend(struct.pack(">B", child.tag_id))
            _write_nbt_string(out, name)
            _write_payload(out, child)
        out.extend(struct.pack(">B", TAG_END))
    elif tid == TAG_INT_ARRAY:
        out.extend(struct.pack(">i", len(val)))
        if val:
            out.extend(struct.pack(f">{len(val)}i", *val))
    elif tid == TAG_LONG_ARRAY:
        out.extend(struct.pack(">i", len(val)))
        if val:
            out.extend(struct.pack(f">{len(val)}q", *val))
    else:
        raise ValueError(f"Unsupported NBT tag ID for serialization: {tid}")


def encode_nbt_bytes(doc: NbtDocument) -> bytes:
    """Serialize an NbtDocument back into big-endian NBT bytes."""
    out = bytearray()
    out.extend(struct.pack(">B", TAG_COMPOUND))
    _write_nbt_string(out, doc.root_name)
    _write_payload(out, doc.root)
    return bytes(out)
