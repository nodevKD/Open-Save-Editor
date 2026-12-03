"""PySide6 desktop interface for Open Save Studio."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

from PySide6.QtCore import Qt
from PySide6.QtGui import QCloseEvent
from PySide6.QtWidgets import (
    QDialog,
    QDialogButtonBox,
    QFileDialog,
    QFormLayout,
    QGroupBox,
    QHBoxLayout,
    QHeaderView,
    QLabel,
    QLineEdit,
    QMainWindow,
    QMessageBox,
    QPushButton,
    QScrollArea,
    QSpinBox,
    QTableWidget,
    QTableWidgetItem,
    QVBoxLayout,
    QWidget,
)

from app.backup_manager import find_backups_for
from app.file_workflow import (
    OpenSaveSession,
    compute_diffs,
    export_change_summary,
    open_save_file,
    replace_original_file,
    restore_latest_backup,
    save_as_new_file,
)
from app.history import EditHistory
from app.logging_utils import get_log_file_path
from app.models import FieldDiff, FieldSchema, SaveStudioError
from app.plugin_manager import PluginManager
from app.validation import parse_int_input, sanitize_filename


INT32_MIN = -(2**31)
INT32_MAX = 2**31 - 1


class PreviewChangesDialog(QDialog):
    """Displays a before/after summary of all pending field changes."""

    def __init__(
        self,
        file_name: str,
        diffs: list[FieldDiff],
        parent: QWidget | None = None,
    ) -> None:
        super().__init__(parent)
        self.setWindowTitle(f"Preview Changes — {file_name}")
        self.resize(620, 360)

        layout = QVBoxLayout(self)
        summary = QLabel(
            f"Pending changes ({len(diffs)} field(s) modified):"
            if diffs
            else "No field values have changed from the original save."
        )
        summary.setWordWrap(True)
        layout.addWidget(summary)

        table = QTableWidget(len(diffs), 3, self)
        table.setHorizontalHeaderLabels(["Field", "Before", "After"])
        table.horizontalHeader().setSectionResizeMode(QHeaderView.ResizeMode.Stretch)
        table.setEditTriggers(QTableWidget.EditTrigger.NoEditTriggers)
        table.setSelectionMode(QTableWidget.SelectionMode.SingleSelection)

        for row_idx, diff in enumerate(diffs):
            table.setItem(row_idx, 0, QTableWidgetItem(f"{diff.label} ({diff.key})"))
            table.setItem(row_idx, 1, QTableWidgetItem(str(diff.before)))
            table.setItem(row_idx, 2, QTableWidgetItem(str(diff.after)))

        layout.addWidget(table)

        buttons = QDialogButtonBox(QDialogButtonBox.StandardButton.Close, self)
        buttons.rejected.connect(self.reject)
        buttons.accepted.connect(self.accept)
        layout.addWidget(buttons)


class MainWindow(QMainWindow):
    """Main desktop window for inspecting and safely editing save files."""

    def __init__(self, demo_fixture_path: Path | None = None) -> None:
        super().__init__()
        self.setWindowTitle("Open Save Studio")
        self.resize(1040, 740)

        self._plugin_manager = PluginManager()
        self._session: OpenSaveSession | None = None
        self._history: EditHistory | None = None
        self._edit_enabled = False
        self._updating_widgets = False
        self._demo_fixture_path = demo_fixture_path
        self._field_widgets: dict[str, QWidget] = {}
        self._field_rows: dict[str, QWidget] = {}

        self._build_ui()
        self._refresh_ui_state()

    def _build_ui(self) -> None:
        central = QWidget(self)
        self.setCentralWidget(central)
        root_layout = QVBoxLayout(central)
        root_layout.setContentsMargins(16, 16, 16, 12)
        root_layout.setSpacing(12)

        # Honest compatibility & local privacy banner
        notice = QLabel(
            "Local-only save inspector. Only verified plugins are supported: "
            "OpenSave Demo 1 (fictional JSON) and Minecraft Java Edition NBT (.dat/.nbt). "
            "Unknown formats remain unsupported and are never guessed."
        )
        notice.setWordWrap(True)
        notice.setStyleSheet(
            "background-color: #f1f5f9; color: #0f172a; border: 1px solid #cbd5e1; "
            "border-radius: 6px; padding: 8px 12px;"
        )
        root_layout.addWidget(notice)

        # Primary file & editing action bar
        action_bar = QHBoxLayout()
        self._open_btn = QPushButton("Open Save File...")
        self._open_btn.clicked.connect(self._on_open_file)
        action_bar.addWidget(self._open_btn)

        self._open_demo_btn = QPushButton("Open Demo Save")
        self._open_demo_btn.clicked.connect(self._on_open_demo_save)
        self._open_demo_btn.setVisible(
            self._demo_fixture_path is not None and self._demo_fixture_path.is_file()
        )
        action_bar.addWidget(self._open_demo_btn)

        self._toggle_edit_btn = QPushButton("Enable Editing")
        self._toggle_edit_btn.clicked.connect(self._on_enable_editing)
        action_bar.addWidget(self._toggle_edit_btn)

        self._undo_btn = QPushButton("Undo")
        self._undo_btn.clicked.connect(self._on_undo)
        action_bar.addWidget(self._undo_btn)

        self._redo_btn = QPushButton("Redo")
        self._redo_btn.clicked.connect(self._on_redo)
        action_bar.addWidget(self._redo_btn)

        self._preview_btn = QPushButton("Preview Changes")
        self._preview_btn.clicked.connect(self._on_preview_changes)
        action_bar.addWidget(self._preview_btn)

        self._export_summary_btn = QPushButton("Export Summary...")
        self._export_summary_btn.clicked.connect(self._on_export_summary)
        action_bar.addWidget(self._export_summary_btn)

        self._save_as_btn = QPushButton("Save As...")
        self._save_as_btn.clicked.connect(self._on_save_as)
        action_bar.addWidget(self._save_as_btn)

        self._replace_btn = QPushButton("Replace Original")
        self._replace_btn.clicked.connect(self._on_replace_original)
        action_bar.addWidget(self._replace_btn)

        self._restore_btn = QPushButton("Restore Backup")
        self._restore_btn.clicked.connect(self._on_restore_backup)
        action_bar.addWidget(self._restore_btn)

        self._close_btn = QPushButton("Close File")
        self._close_btn.clicked.connect(self._on_close_file)
        action_bar.addWidget(self._close_btn)

        action_bar.addStretch(1)
        root_layout.addLayout(action_bar)

        # Detection info box
        info_group = QGroupBox("Detected File & Plugin Information")
        info_layout = QFormLayout(info_group)
        self._file_label = QLabel("No file opened.")
        self._file_label.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        self._format_label = QLabel("—")
        self._plugin_label = QLabel("—")
        self._match_label = QLabel("—")
        self._match_label.setWordWrap(True)
        self._backup_label = QLabel("None")

        info_layout.addRow("File:", self._file_label)
        info_layout.addRow("Detected Format:", self._format_label)
        info_layout.addRow("Plugin:", self._plugin_label)
        info_layout.addRow("Match Confidence:", self._match_label)
        info_layout.addRow("Backups Found:", self._backup_label)
        root_layout.addWidget(info_group)

        # Validation feedback label
        self._validation_label = QLabel("")
        self._validation_label.setWordWrap(True)
        self._validation_label.setVisible(False)
        self._validation_label.setStyleSheet(
            "background-color: #fef2f2; color: #991b1b; border: 1px solid #fecaca; "
            "border-radius: 6px; padding: 8px 12px;"
        )
        root_layout.addWidget(self._validation_label)

        # Search/filter row
        search_row = QHBoxLayout()
        search_row.addWidget(QLabel("Filter fields:"))
        self._search_input = QLineEdit()
        self._search_input.setPlaceholderText("Search by field name, section, or key...")
        self._search_input.textChanged.connect(self._apply_field_filter)
        search_row.addWidget(self._search_input)
        root_layout.addLayout(search_row)

        # Scrollable fields container
        self._scroll_area = QScrollArea()
        self._scroll_area.setWidgetResizable(True)
        self._fields_container = QWidget()
        self._fields_layout = QVBoxLayout(self._fields_container)
        self._fields_layout.setAlignment(Qt.AlignmentFlag.AlignTop)
        self._scroll_area.setWidget(self._fields_container)
        root_layout.addWidget(self._scroll_area, stretch=1)

        # Footer showing local log location
        log_note = QLabel(
            f"100% offline processing. Minimal operational errors are logged locally at: {get_log_file_path()}"
        )
        log_note.setStyleSheet("color: #475569; font-size: 11px;")
        log_note.setTextInteractionFlags(Qt.TextInteractionFlag.TextSelectableByMouse)
        root_layout.addWidget(log_note)

        self.statusBar().showMessage("Ready. Open a save file to inspect it.")

    def _clear_field_widgets(self) -> None:
        self._field_widgets.clear()
        self._field_rows.clear()
        while self._fields_layout.count():
            item = self._fields_layout.takeAt(0)
            widget = item.widget()
            if widget is not None:
                widget.deleteLater()

    def _populate_fields(self) -> None:
        self._clear_field_widgets()
        if self._session is None:
            empty_label = QLabel(
                "No save file loaded.\n\n"
                "Click 'Open Save File...' (or 'Open Demo Save' to inspect the fictional OpenSave Demo 1 fixture)."
            )
            empty_label.setAlignment(Qt.AlignmentFlag.AlignCenter)
            empty_label.setStyleSheet("color: #64748b; padding: 32px;")
            self._fields_layout.addWidget(empty_label)
            return

        working = self._session.working_save
        editable_group = QGroupBox(
            "Save Fields (Editable)"
            if self._edit_enabled
            else "Save Fields (Read-Only Inspection — click 'Enable Editing' to make changes)"
        )
        form = QFormLayout(editable_group)
        form.setSpacing(10)

        for schema in working.schemas:
            value = working.values.get(schema.key)
            row_container = QWidget()
            row_layout = QVBoxLayout(row_container)
            row_layout.setContentsMargins(0, 0, 0, 4)
            row_layout.setSpacing(2)

            control = self._create_field_control(schema, value)
            row_layout.addWidget(control)

            help_lbl = QLabel(f"{schema.section} · {schema.key} — {schema.description}")
            help_lbl.setStyleSheet("color: #475569; font-size: 11px;")
            help_lbl.setWordWrap(True)
            row_layout.addWidget(help_lbl)

            label_widget = QLabel(f"{schema.label}:")
            form.addRow(label_widget, row_container)
            self._field_widgets[schema.key] = control
            self._field_rows[schema.key] = row_container

        self._fields_layout.addWidget(editable_group)

        visible_unknown = {
            scope: entries
            for scope, entries in working.preserved_unknown.items()
            if not scope.startswith("_") and isinstance(entries, dict) and entries
        }
        if visible_unknown:
            unknown_group = QGroupBox(
                "Preserved Unknown Fields (Read-Only — Meaning Undocumented)"
            )
            unknown_layout = QFormLayout(unknown_group)
            for scope, entries in visible_unknown.items():
                for key, val in entries.items():
                    val_label = QLabel(
                        val if isinstance(val, str) else json.dumps(val, ensure_ascii=False)
                    )
                    val_label.setTextInteractionFlags(
                        Qt.TextInteractionFlag.TextSelectableByMouse
                    )
                    val_label.setStyleSheet("color: #334155;")
                    val_label.setWordWrap(True)
                    unknown_layout.addRow(f"{scope}.{key}:", val_label)
            note = QLabel(
                "These fields are preserved unchanged when saving. Open Save Studio never guesses or drops undocumented data."
            )
            note.setWordWrap(True)
            note.setStyleSheet("color: #64748b; font-size: 11px;")
            unknown_layout.addRow(note)
            self._fields_layout.addWidget(unknown_group)

        self._apply_field_filter(self._search_input.text())

    def _create_field_control(self, schema: FieldSchema, value: Any) -> QWidget:
        is_disabled = (not self._edit_enabled) or schema.read_only
        fits_spinbox = (
            schema.field_type == "int"
            and schema.min_value >= INT32_MIN
            and schema.max_value <= INT32_MAX
            and isinstance(value, int)
            and not isinstance(value, bool)
            and INT32_MIN <= value <= INT32_MAX
        )

        if fits_spinbox:
            spin = QSpinBox()
            spin.setRange(schema.min_value, schema.max_value)
            spin.setValue(int(value))
            spin.setEnabled(not is_disabled)
            spin.valueChanged.connect(
                lambda new_val, k=schema.key: self._on_value_edited(k, new_val)
            )
            return spin

        line = QLineEdit()
        line.setText(str(value))
        if schema.field_type == "str":
            line.setMaxLength(schema.max_length)
        line.setReadOnly(is_disabled)
        line.textChanged.connect(
            lambda new_text, k=schema.key, ft=schema.field_type: self._on_value_edited(
                k, parse_int_input(new_text) if ft == "int" else new_text
            )
        )
        return line

    def _sync_widgets_from_working(self) -> None:
        if self._session is None:
            return
        self._updating_widgets = True
        try:
            for schema in self._session.working_save.schemas:
                widget = self._field_widgets.get(schema.key)
                val = self._session.working_save.values.get(schema.key)
                if isinstance(widget, QSpinBox) and isinstance(val, int):
                    widget.setValue(val)
                elif isinstance(widget, QLineEdit):
                    widget.setText(str(val))
        finally:
            self._updating_widgets = False

    def _on_value_edited(self, key: str, new_value: Any) -> None:
        if self._session is None or not self._edit_enabled or self._updating_widgets:
            return
        self._session.working_save.values[key] = new_value
        if self._history is not None:
            self._history.push(self._session.working_save.values)
        self._update_validation_banner()
        self._refresh_action_buttons()

    def _on_undo(self) -> None:
        if self._session is None or self._history is None or not self._edit_enabled:
            return
        prev = self._history.undo()
        if prev is None:
            return
        self._session.working_save.values = prev
        self._sync_widgets_from_working()
        self._refresh_action_buttons()
        self.statusBar().showMessage("Undid last field edit.")

    def _on_redo(self) -> None:
        if self._session is None or self._history is None or not self._edit_enabled:
            return
        nxt = self._history.redo()
        if nxt is None:
            return
        self._session.working_save.values = nxt
        self._sync_widgets_from_working()
        self._refresh_action_buttons()
        self.statusBar().showMessage("Redid field edit.")

    def _update_validation_banner(self) -> bool:
        if self._session is None:
            self._validation_label.setVisible(False)
            return True
        errors = self._session.plugin.validate(self._session.working_save)
        if errors:
            self._validation_label.setText("Validation Error: " + " ".join(errors))
            self._validation_label.setVisible(True)
            return False
        self._validation_label.setVisible(False)
        return True

    def _apply_field_filter(self, query: str) -> None:
        if self._session is None:
            return
        q = query.strip().lower()
        for schema in self._session.working_save.schemas:
            row = self._field_rows.get(schema.key)
            if row is None:
                continue
            visible = (
                not q
                or q in schema.label.lower()
                or q in schema.key.lower()
                or q in schema.section.lower()
                or q in schema.description.lower()
            )
            row.setVisible(visible)

    def _refresh_action_buttons(self) -> None:
        has_session = self._session is not None
        is_valid = self._update_validation_banner() if has_session else False
        has_backups = bool(self._session and self._session.existing_backups)
        can_undo = bool(self._edit_enabled and self._history and self._history.can_undo())
        can_redo = bool(self._edit_enabled and self._history and self._history.can_redo())

        self._toggle_edit_btn.setEnabled(has_session and not self._edit_enabled)
        self._undo_btn.setEnabled(can_undo)
        self._redo_btn.setEnabled(can_redo)
        self._preview_btn.setEnabled(has_session)
        self._export_summary_btn.setEnabled(has_session)
        self._save_as_btn.setEnabled(has_session and is_valid)
        self._replace_btn.setEnabled(has_session and is_valid)
        self._restore_btn.setEnabled(has_session and has_backups)
        self._close_btn.setEnabled(has_session)
        self._search_input.setEnabled(has_session)

    def _refresh_ui_state(self) -> None:
        if self._session is None:
            self._file_label.setText("No file opened.")
            self._format_label.setText("—")
            self._plugin_label.setText("—")
            self._match_label.setText("—")
            self._backup_label.setText("None")
            self._validation_label.setVisible(False)
        else:
            meta = self._session.plugin.metadata
            sample_tag = " [Fictional Demo Format]" if meta.is_fictional_sample else ""
            self._file_label.setText(str(self._session.file_path))
            self._format_label.setText(
                f"{self._session.working_save.format_name} (Version {self._session.working_save.format_version}){sample_tag}"
            )
            self._plugin_label.setText(f"{meta.display_name} ({meta.plugin_id})")
            self._match_label.setText(
                f"{self._session.detection.confidence} — {self._session.detection.reason}"
            )
            count = len(self._session.existing_backups)
            self._backup_label.setText(
                f"{count} backup(s) in open_save_studio_backups/"
                if count
                else "No backups yet (created automatically before replacing original)."
            )

        self._populate_fields()
        self._refresh_action_buttons()

    def _confirm_discard_if_dirty(self) -> bool:
        if self._session is None or not self._session.has_unsaved_changes():
            return True
        answer = QMessageBox.question(
            self,
            "Unsaved Changes",
            "You have unsaved changes to the current save file. Discard them?",
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.No,
            QMessageBox.StandardButton.No,
        )
        return answer == QMessageBox.StandardButton.Yes

    def _load_path(self, file_path: Path) -> None:
        try:
            session = open_save_file(file_path, self._plugin_manager)
        except SaveStudioError as exc:
            QMessageBox.warning(self, "Cannot Open Save File", str(exc))
            self.statusBar().showMessage(f"Stopped safely: {exc}")
            return

        self._session = session
        self._history = EditHistory(session.working_save.values)
        self._edit_enabled = False
        self._refresh_ui_state()
        self.statusBar().showMessage(
            f"Opened '{file_path.name}' in read-only inspection mode."
        )

    def _on_open_file(self) -> None:
        if not self._confirm_discard_if_dirty():
            return
        selected, _ = QFileDialog.getOpenFileName(
            self,
            "Open Local Save File",
            str(Path.home()),
            "Save Files (*.json *.dat *.nbt *.sav *.*);;All Files (*)",
        )
        if not selected:
            return
        self._load_path(Path(selected))

    def _on_open_demo_save(self) -> None:
        if self._demo_fixture_path is None or not self._confirm_discard_if_dirty():
            return
        self._load_path(self._demo_fixture_path)

    def _on_enable_editing(self) -> None:
        if self._session is None:
            return
        self._edit_enabled = True
        self._refresh_ui_state()
        self.statusBar().showMessage(
            "Editing enabled for supported fields. Use 'Save As...' or 'Replace Original' when ready."
        )

    def _on_preview_changes(self) -> None:
        if self._session is None:
            return
        diffs = compute_diffs(self._session.original_save, self._session.working_save)
        dialog = PreviewChangesDialog(self._session.file_path.name, diffs, self)
        dialog.exec()

    def _on_export_summary(self) -> None:
        if self._session is None:
            return
        orig = self._session.file_path
        safe_stem = sanitize_filename(orig.stem, fallback="save")
        suggested = orig.parent / f"{safe_stem}.changes.txt"
        selected, _ = QFileDialog.getSaveFileName(
            self,
            "Export Human-Readable Change Summary",
            str(suggested),
            "Text Files (*.txt);;Markdown Files (*.md);;All Files (*)",
        )
        if not selected:
            return
        try:
            dest = export_change_summary(self._session, Path(selected))
        except SaveStudioError as exc:
            QMessageBox.critical(self, "Export Summary Failed", str(exc))
            return
        self.statusBar().showMessage(f"Exported change summary to '{dest.name}'.")
        QMessageBox.information(
            self,
            "Summary Exported",
            f"Change summary written safely to:\n{dest}",
        )

    def _on_save_as(self) -> None:
        if self._session is None or not self._update_validation_banner():
            return

        orig = self._session.file_path
        safe_stem = sanitize_filename(orig.stem, fallback="save")
        suggested_name = f"{safe_stem}.edited{orig.suffix or '.json'}"
        suggested_path = orig.parent / suggested_name

        selected, _ = QFileDialog.getSaveFileName(
            self,
            "Save Edited Copy As...",
            str(suggested_path),
            "Save Files (*.json *.dat *.nbt);;All Files (*)",
        )
        if not selected:
            return

        try:
            result = save_as_new_file(
                self._session.plugin,
                self._session.working_save,
                Path(selected),
                original_path=orig,
            )
        except SaveStudioError as exc:
            QMessageBox.critical(self, "Save As Failed", str(exc))
            self.statusBar().showMessage(f"Save As failed: {exc}")
            return

        self.statusBar().showMessage(result.message)
        QMessageBox.information(self, "Saved New File", result.message)

    def _on_replace_original(self) -> None:
        if self._session is None or not self._update_validation_banner():
            return

        orig = self._session.file_path
        confirm = QMessageBox.warning(
            self,
            "Confirm Replace Original",
            (
                f"You are about to overwrite:\n{orig}\n\n"
                "Open Save Studio will first create and verify a timestamped backup in "
                "'open_save_studio_backups/' beside the original file, and validate the "
                "new output in a temporary file before replacing.\n\n"
                "Do you want to continue?"
            ),
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.Cancel,
            QMessageBox.StandardButton.Cancel,
        )
        if confirm != QMessageBox.StandardButton.Yes:
            return

        try:
            result = replace_original_file(
                self._session.plugin,
                self._session.working_save,
                orig,
            )
        except SaveStudioError as exc:
            QMessageBox.critical(self, "Replace Original Failed", str(exc))
            self.statusBar().showMessage(f"Replace failed; original preserved: {exc}")
            return

        self._session.original_save = self._session.working_save.clone()
        self._session.existing_backups = find_backups_for(orig)
        if self._history is not None:
            self._history.reset(self._session.working_save.values)
        self._refresh_ui_state()
        self.statusBar().showMessage(result.message)
        QMessageBox.information(self, "Original File Replaced Safely", result.message)

    def _on_restore_backup(self) -> None:
        if self._session is None or not self._session.existing_backups:
            return
        latest = self._session.existing_backups[0]
        confirm = QMessageBox.question(
            self,
            "Restore Latest Backup",
            (
                f"Restore '{self._session.file_path.name}' from verified backup:\n"
                f"{latest.backup_path.name}?"
            ),
            QMessageBox.StandardButton.Yes | QMessageBox.StandardButton.No,
            QMessageBox.StandardButton.No,
        )
        if confirm != QMessageBox.StandardButton.Yes:
            return

        try:
            restored_session = restore_latest_backup(self._session, self._plugin_manager)
        except SaveStudioError as exc:
            QMessageBox.critical(self, "Restore Backup Failed", str(exc))
            self.statusBar().showMessage(f"Restore failed: {exc}")
            return

        self._session = restored_session
        self._history = EditHistory(restored_session.working_save.values)
        self._edit_enabled = False
        self._refresh_ui_state()
        self.statusBar().showMessage(
            f"Restored '{self._session.file_path.name}' from backup."
        )

    def _on_close_file(self) -> None:
        if not self._confirm_discard_if_dirty():
            return
        self._session = None
        self._history = None
        self._edit_enabled = False
        self._search_input.clear()
        self._refresh_ui_state()
        self.statusBar().showMessage("Closed file.")

    def closeEvent(self, event: QCloseEvent) -> None:  # noqa: N802
        if self._confirm_discard_if_dirty():
            event.accept()
        else:
            event.ignore()
