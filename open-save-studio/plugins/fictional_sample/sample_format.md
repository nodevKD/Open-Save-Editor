# OpenSave Demo 1 Format Specification (Fictional Sample)

**Status:** Fictional demonstration format only. Not a real game format.

## Purpose

`OpenSave Demo 1` exists so users and plugin authors can inspect, edit, validate, back up, and round-trip a documented save file safely without risking real game data.

## Container & Encoding

- **Encoding:** UTF-8 text (JSON object)
- **Recommended extension:** `.json`
- **Maximum file size:** `1,048,576` bytes (1 MB)

## Required Schema

```json
{
  "format": "OpenSave Demo 1",
  "version": 1,
  "player": {
    "name": "Example",
    "level": 3,
    "experience": 120
  },
  "inventory": {
    "coins": 25
  }
}
```

### Field Rules

| Field | Type | Constraints | Notes |
| :--- | :--- | :--- | :--- |
| `format` | string | Must equal `"OpenSave Demo 1"` | Identifies the format |
| `version` | integer | Must equal `1` | Booleans (`true`/`false`) are rejected |
| `player.name` | string | 1–32 characters, no control chars | Editable |
| `player.level` | integer | `0` to `999`, booleans rejected | Editable |
| `player.experience` | integer | `0` to `1,000,000,000`, booleans rejected | Editable |
| `inventory.coins` | integer | `0` to `1,000,000,000`, booleans rejected | Editable |

## Unknown Field Handling

Unrecognized keys inside the root object, `player`, or `inventory` are **not** silently discarded and are **not** guessed. They are shown read-only in the interface with an explicit "unknown meaning" notice and preserved unchanged when saving.
