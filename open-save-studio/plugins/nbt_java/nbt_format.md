# Minecraft Java Edition NBT Format Notes

**Status:** Openly documented Big-Endian Named Binary Tag (NBT) format (`.dat`, `.nbt`).

## Scope & Honest Limits

- **Supported:** Standard Java Edition Big-Endian NBT files (GZIP-compressed, zlib-compressed, or uncompressed) starting with a single root `TAG_Compound` (`0x0A`).
- **Supported `level.dat` fields (when present with matching tag type):**
  - `Data.LevelName` (`TAG_String`)
  - `Data.GameType` (`TAG_Int`, `0..3`)
  - `Data.Difficulty` (`TAG_Byte`, `0..3`)
  - `Data.hardcore`, `Data.allowCommands`, `Data.raining`, `Data.thundering` (`TAG_Byte`, `0..1`)
  - `Data.Time`, `Data.DayTime` (`TAG_Long`, `0..2^63-1`)
- **Unsupported:** Bedrock Edition Little-Endian `level.dat` (which uses an 8-byte header and little-endian integers) and Anvil `.mca` region chunk containers. Open Save Studio rejects those safely instead of corrupting them.

## Security & Lossless Preservation

- Compressed streams are capped at **16 MiB** decompressed size (`app/codecs.py`) to block decompression-bomb files.
- Recursive `TAG_Compound` / `TAG_List` nesting is capped at **64 levels**.
- Every unrecognized tag, array, list, and nested compound in the NBT tree is kept untouched in its exact original binary tag type and tag order on save.
