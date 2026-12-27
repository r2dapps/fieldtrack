import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, MapPin, Pencil, Plus, Search, Trash2, X } from 'lucide-react';
import type { CreateEmployeeInput, Employee, EmployeeStatus } from '../../domain/types';
import { formatMoney } from '../../domain/payroll';
import { useApp } from '../../state/AppContext';
import { Field } from '../components/Field';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { StatusBadge } from '../components/StatusBadge';

const EMPTY_FORM: CreateEmployeeInput = {
  employeeCode: '',
  fullName: '',
  email: '',
  phoneNumber: '',
  password: '',
  department: '',
  designation: '',
  assignedZone: '',
};

export function EmployeesPage() {
  const { employees, can, createEmployee, updateEmployee, deleteEmployee, resetEmployeePassword } = useApp();
  const canResetPassword = can('employees:reset_password');
  const canCreate = can('employees:create');
  const canEdit = can('employees:edit');
  const canDelete = can('employees:delete');

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | EmployeeStatus>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<Employee | null>(null);
  const [form, setForm] = useState<CreateEmployeeInput>(EMPTY_FORM);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [pageError, setPageError] = useState<string | null>(null);
  const [pageNotice, setPageNotice] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState('');
  /** Typed as text so the box can be empty; converted to a number on save. */
  const [rateInput, setRateInput] = useState('');

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return employees.filter((emp) => {
      if (statusFilter !== 'all' && emp.status !== statusFilter) return false;
      if (!query) return true;
      return (
        emp.fullName.toLowerCase().includes(query) ||
        emp.employeeCode.toLowerCase().includes(query) ||
        emp.email.toLowerCase().includes(query) ||
        emp.phoneNumber.toLowerCase().includes(query) ||
        emp.assignedZone.toLowerCase().includes(query)
      );
    });
  }, [employees, search, statusFilter]);

  const openCreate = () => {
    setEditingEmployee(null);
    setForm(EMPTY_FORM);
    setRateInput('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (employee: Employee) => {
    setEditingEmployee(employee);
    setForm({
      employeeCode: employee.employeeCode,
      fullName: employee.fullName,
      email: employee.email,
      phoneNumber: employee.phoneNumber,
      password: '',
      department: employee.department,
      designation: employee.designation,
      assignedZone: employee.assignedZone,
    });
    setRateInput(employee.hourlyRate > 0 ? String(employee.hourlyRate) : '');
    setFormError(null);
    setNewPassword('');
    setPageNotice(null);
    setModalOpen(true);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const hourlyRate = rateInput.trim() === '' ? 0 : Number(rateInput);
    if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
      setFormError('Salary per hour must be a number, for example 120.');
      return;
    }
    setSaving(true);
    try {
      if (editingEmployee) {
        // Only profile fields are editable; Employee ID and password are never sent here.
        await updateEmployee(editingEmployee.id, {
          fullName: form.fullName,
          email: form.email,
          phoneNumber: form.phoneNumber,
          department: form.department,
          designation: form.designation,
          assignedZone: form.assignedZone,
          hourlyRate,
        });
      } else {
        await createEmployee({ ...form, hourlyRate });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (employee: Employee) => {
    setFormError(null);
    if (newPassword.length < 8) {
      setFormError('The new password needs at least 8 characters.');
      return;
    }
    setSaving(true);
    try {
      await resetEmployeePassword(employee.id, newPassword);
      setModalOpen(false);
      setPageNotice(`Password changed for ${employee.fullName}. Share the new password with them.`);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to reset the password.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleStatus = async (employee: Employee) => {
    const nextStatus: EmployeeStatus = employee.status === 'active' ? 'inactive' : 'active';
    setPageError(null);
    try {
      await updateEmployee(employee.id, { status: nextStatus });
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Unable to change status.');
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    setPageError(null);
    try {
      await deleteEmployee(deleteTarget.id);
    } catch (err) {
      setPageError(err instanceof Error ? err.message : 'Unable to delete.');
    } finally {
      setDeleteTarget(null);
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h1 className="text-lg font-semibold tracking-tight text-slate-900">Team</h1>
        {canCreate && (
          <button
            type="button"
            onClick={openCreate}
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-blue-600 px-4 text-sm font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Add employee
          </button>
        )}
      </div>

      {pageNotice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 px-3.5 py-2 text-xs font-medium text-emerald-700"
        >
          {pageNotice}
        </div>
      )}
      {pageError && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2 text-xs font-medium text-rose-700"
        >
          {pageError}
        </div>
      )}

      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search team..."
            aria-label="Search team"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1 sm:w-56">
          {(['all', 'active', 'inactive'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`h-10 rounded-lg text-xs font-medium capitalize transition-colors ${
                statusFilter === key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {key}
            </button>
          ))}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-xs">
        <div className="divide-y divide-slate-100">
          {filtered.length === 0 ? (
            <div className="px-4 py-10 text-center text-xs text-slate-500">
              {employees.length === 0
                ? 'No employees yet. Tap "Add employee" to create the first one.'
                : 'No employee matches this search.'}
            </div>
          ) : (
            filtered.map((emp) => (
              <div key={emp.id} className="flex items-center gap-2 pr-3 transition-colors hover:bg-slate-50">
                {/* The whole row opens the employee's attendance history. */}
                <Link
                  to={`/admin/employees/${emp.id}`}
                  aria-label={`Attendance history for ${emp.fullName}`}
                  className="flex min-w-0 flex-1 items-center gap-3 py-3 pl-4"
                >
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white">
                    {emp.fullName.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="truncate text-sm font-semibold text-slate-900">{emp.fullName}</span>
                      <StatusBadge status={emp.status} />
                    </span>
                    <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                      <span className="tabular-nums">{emp.employeeCode}</span>
                      {emp.assignedZone && (
                        <span className="inline-flex items-center gap-1 truncate">
                          <MapPin className="h-3 w-3 text-slate-400" />
                          {emp.assignedZone}
                        </span>
                      )}
                      <span className={`tabular-nums ${emp.hourlyRate > 0 ? '' : 'text-amber-700'}`}>
                        {emp.hourlyRate > 0 ? `${formatMoney(emp.hourlyRate)} an hour` : 'No salary per hour'}
                      </span>
                    </span>
                  </span>
                  {!canEdit && <ChevronRight className="h-4 w-4 shrink-0 text-slate-400" />}
                </Link>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => openEdit(emp)}
                    aria-label={`Edit ${emp.fullName}`}
                    className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 text-xs font-medium text-slate-700 hover:bg-slate-100"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-slate-900/40 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="employee-modal-title"
        >
          <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-2xl border border-slate-200 bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 id="employee-modal-title" className="text-base font-semibold text-slate-900">
                {editingEmployee ? 'Edit Employee' : 'New Employee'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="flex h-10 w-10 items-center justify-center rounded-full text-slate-500 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {formError && (
              <div
                role="alert"
                className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-medium text-rose-700"
              >
                {formError}
              </div>
            )}

            <form onSubmit={handleSubmit} className="mt-4 space-y-3">
              <Field
                label="Full name"
                required
                autoComplete="off"
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {editingEmployee ? (
                  <Field label="Employee ID" value={editingEmployee.employeeCode} disabled readOnly />
                ) : (
                  <Field
                    label="Employee ID"
                    optional
                    autoComplete="off"
                    placeholder="e.g. FT-106"
                    hint="Leave empty to generate one."
                    value={form.employeeCode ?? ''}
                    onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                  />
                )}
                <Field
                  label="Mobile number"
                  type="tel"
                  inputMode="tel"
                  required
                  autoComplete="off"
                  placeholder="e.g. +91 98765 43210"
                  hint="They can sign in with this number."
                  value={form.phoneNumber}
                  onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                />
              </div>
              {!editingEmployee && (
                <Field
                  label="Password"
                  type="text"
                  required
                  minLength={8}
                  autoComplete="off"
                  hint="At least 8 characters. Share it with the employee; you can reset it later."
                  value={form.password ?? ''}
                  onChange={(e) => setForm({ ...form, password: e.target.value })}
                />
              )}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field
                  label="Department"
                  optional
                  value={form.department ?? ''}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                />
                <Field
                  label="Designation"
                  optional
                  value={form.designation ?? ''}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                />
              </div>
              <Field
                label="Work zone"
                optional
                placeholder="e.g. North Zone — Delhi NCR"
                value={form.assignedZone ?? ''}
                onChange={(e) => setForm({ ...form, assignedZone: e.target.value })}
              />
              <Field
                label="Salary per hour (₹)"
                type="number"
                inputMode="decimal"
                min={0}
                step="0.01"
                optional
                autoComplete="off"
                placeholder="e.g. 120"
                hint="Used on the Salary page: hours worked x this amount. You can change it any time."
                value={rateInput}
                onChange={(e) => setRateInput(e.target.value)}
              />
              <Field
                label="Email"
                type="email"
                optional
                autoComplete="off"
                value={form.email ?? ''}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
              />
              <button
                type="submit"
                disabled={saving}
                className="mt-2 h-12 w-full rounded-xl bg-blue-600 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingEmployee ? 'Save changes' : 'Create employee'}
              </button>
            </form>

            {editingEmployee && (
              <div className="mt-4 space-y-2 border-t border-slate-100 pt-4">
                {canResetPassword && (
                  <div className="flex items-end gap-2 pb-2">
                    <Field
                      className="min-w-0 flex-1"
                      label="New password"
                      type="text"
                      autoComplete="off"
                      placeholder="At least 8 characters"
                      value={newPassword}
                      onChange={(e) => setNewPassword(e.target.value)}
                    />
                    <button
                      type="button"
                      disabled={saving}
                      onClick={() => void handleResetPassword(editingEmployee)}
                      className="h-11 shrink-0 rounded-xl bg-slate-900 px-3.5 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-60"
                    >
                      Reset password
                    </button>
                  </div>
                )}
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => {
                    void handleToggleStatus(editingEmployee);
                    setModalOpen(false);
                  }}
                  className="h-11 w-full rounded-xl border border-slate-200 bg-white text-sm font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-60"
                >
                  {editingEmployee.status === 'active' ? 'Deactivate (blocks sign-in)' : 'Activate'}
                </button>
                {canDelete && (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={() => {
                      setDeleteTarget(editingEmployee);
                      setModalOpen(false);
                    }}
                    className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-rose-200 bg-white text-sm font-medium text-rose-600 hover:bg-rose-50 disabled:opacity-60"
                  >
                    <Trash2 className="h-4 w-4" />
                    Delete employee
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.fullName ?? ''}?`}
        description="Removes this employee and blocks their sign-in. Their past attendance stays in the logs."
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
