# Plugin Author Guide

Each format plugin in Open Save Studio is a self-contained Python module that subclasses `SavePlugin` from `plugins/base.py`.

## Rules for Safe Plugins

1. **Isolation**: Plugins receive only `file_name: str` and `raw_bytes: bytes`. Never open arbitrary files, read environment secrets, or make network calls.
2. **Never Execute Save Data**: Never call `eval`, `exec`, `pickle.loads`, or shell commands on data from a save file.
3. **Be Honest About Unknowns**: If a field's purpose is undocumented, keep it read-only or preserve it unchanged rather than guessing.
4. **Preserve Unrecognized Fields**: Round-tripping an unedited file should never drop fields silently.
5. **Strict Types**: Reject booleans (`True` / `False`) where integers are expected (remember in Python `isinstance(True, int)` is `True`, so use `app.validation.is_strict_int`).

## Steps to Add a New Format

1. Create a folder such as `plugins/my_game/` with `__init__.py`, `plugin.py`, and `format_notes.md`.
2. Start from `plugins/template_plugin.py` and implement `metadata`, `detect`, `parse`, `validate`, and `serialize`.
3. Register your plugin in `app/plugin_manager.py`.
4. Add unit tests covering valid saves, malformed inputs, invalid types, and round-trip serialization before marking the format as supported.
