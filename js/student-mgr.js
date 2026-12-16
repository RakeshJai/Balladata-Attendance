/**
 * Baladatta Attendance - Student Management Module
 * Handles Add, Edit name, and Delete student operations with modals & sheet sync.
 */

const StudentMgr = (() => {
  let activeLevel = 'Level1';
  let onStudentListChangedCallback = null;

  function init(level, onStudentListChanged) {
    activeLevel = level;
    onStudentListChangedCallback = onStudentListChanged;
  }

  function setLevel(level) {
    activeLevel = level;
  }

  let saving = false;

  async function saveEdit(oldName, newName) {
    if (saving) return false;
    saving = true;
    const level = activeLevel;
    try {
      const before = Store.getStudentsForLevel(level);
      if (SheetsAPI.getIsSignedIn()) {
        await SheetsAPI.editRoster(level, before, oldName, newName);
      }
      const changed = oldName === null ? Store.addStudent(level, newName)
        : newName === null ? Store.deleteStudent(level, oldName)
        : Store.renameStudent(level, oldName, newName);
      if (level === activeLevel) onStudentListChangedCallback?.();
      return changed;
    } catch (error) {
      console.warn('Roster edit could not be confirmed', error);
      AppUI.showToast('Could not confirm the change. Reopen the class and check the roster.', 'error');
      return false;
    } finally {
      saving = false;
    }
  }

  /**
   * Add new student
   */
  async function handleAddStudent(nameInput) {
    const rawName = nameInput ? nameInput.value : '';
    const trimmed = (rawName || '').trim();
    if (!trimmed) {
      AppUI.showToast('Please enter a student name.', 'error');
      if (nameInput) nameInput.focus();
      return false;
    }

    const students = Store.getStudentsForLevel(activeLevel);
    if (students.map(s => s.toLowerCase()).includes(trimmed.toLowerCase())) {
      AppUI.showToast(`"${trimmed}" is already in this Nilai.`, 'error');
      return false;
    }

    const success = await saveEdit(null, trimmed);
    if (success) {
      if (nameInput) nameInput.value = '';
      AppUI.showToast(`Added "${trimmed}" to ${activeLevel}`, 'success');

      return true;
    }
    return false;
  }

  /**
   * Open Edit Name Modal
   */
  function promptEditStudent(currentName) {
    const modalHtml = `
      <div style="display:flex; flex-direction:column; gap:8px;">
        <label style="font-size:0.8rem; font-weight:600; color:var(--text-secondary);" for="editStudentInput">Student Full Name</label>
        <input type="text" id="editStudentInput" class="add-student-input" value="${AppUI.escapeHtml(currentName)}" style="width:100%" />
      </div>
    `;

    AppUI.showModal({
      title: 'Edit Student Name',
      bodyHtml: modalHtml,
      confirmText: 'Save Changes',
      confirmClass: 'btn-primary',
      onConfirm: async () => {
        const input = document.getElementById('editStudentInput');
        const newName = input ? input.value.trim() : '';

        if (!newName) {
          AppUI.showToast('Student name cannot be empty.', 'error');
          return false;
        }

        if (newName === currentName) {
          return true; // No change
        }

        const students = Store.getStudentsForLevel(activeLevel);
        if (students.filter(s => s !== currentName).map(s => s.toLowerCase()).includes(newName.toLowerCase())) {
          AppUI.showToast(`A student with name "${newName}" already exists.`, 'error');
          return false;
        }

        const renamed = await saveEdit(currentName, newName);
        if (renamed) {
          AppUI.showToast(`Renamed to "${newName}"`, 'success');
          return true;
        }
        return false;
      }
    });

    // Auto-focus input
    setTimeout(() => {
      const input = document.getElementById('editStudentInput');
      if (input) {
        input.focus();
        input.select();
      }
    }, 100);
  }

  /**
   * Open Delete Student Confirmation Modal
   */
  function promptDeleteStudent(studentName) {
    const modalHtml = `
      <p style="color: var(--text-primary); font-size: 0.95rem; margin-bottom: 8px;">
        Are you sure you want to remove <strong>${AppUI.escapeHtml(studentName)}</strong> from <strong>${activeLevel}</strong>?
      </p>
      <p style="color: var(--text-muted); font-size: 0.8125rem;">
        Historical attendance logs for this student will be preserved in school reports.
      </p>
    `;

    AppUI.showModal({
      title: 'Remove Student',
      bodyHtml: modalHtml,
      confirmText: 'Yes, Remove',
      confirmClass: 'btn-primary',
      onConfirm: async () => {
        const deleted = await saveEdit(studentName, null);
        if (deleted) {
          AppUI.showToast(`Removed "${studentName}"`, 'info');
          return true;
        }
        return false;
      }
    });
  }

  return {
    init,
    setLevel,
    handleAddStudent,
    promptEditStudent,
    promptDeleteStudent
  };
})();

if (typeof window !== 'undefined') {
  window.StudentMgr = StudentMgr;
}
