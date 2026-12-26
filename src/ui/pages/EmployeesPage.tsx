import { useMemo, useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import {
  Clock,
  MapPin,
  Pencil,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { CreateEmployeeInput, Employee, EmployeeStatus } from '../../domain/types';
import { useApp } from '../../state/AppContext';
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
  const { employees, can, createEmployee, updateEmployee, deleteEmployee } = useApp();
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
    setFormError(null);
    setModalOpen(true);
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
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
        });
      } else {
        await createEmployee(form);
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save.');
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
            className="inline-flex items-center gap-1.5 rounded-full bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-blue-700"
          >
            <Plus className="h-4 w-4" />
            Add
          </button>
        )}
      </div>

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
            className="w-full rounded-xl border border-slate-200 bg-white py-2.5 pl-10 pr-3 text-sm text-slate-900 placeholder:text-slate-400 focus:border-blue-600 focus:outline-none"
          />
        </div>
        <div className="grid grid-cols-3 gap-1 rounded-xl bg-slate-200/70 p-1 sm:w-56">
          {(['all', 'active', 'inactive'] as const).map((key) => (
            <button
              key={key}
              type="button"
              onClick={() => setStatusFilter(key)}
              className={`rounded-lg py-1.5 text-xs font-medium capitalize transition-colors ${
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
            <div className="px-4 py-10 text-center text-xs text-slate-400">No matches</div>
          ) : (
            filtered.map((emp) => (
              <div
                key={emp.id}
                className="flex items-center gap-3 px-4 py-3 transition-colors hover:bg-slate-50"
              >
                <Link
                  to={`/admin/employees/${emp.id}`}
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-900 text-xs font-semibold text-white"
                >
                  {emp.fullName.slice(0, 1).toUpperCase()}
                </Link>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <Link
                      to={`/admin/employees/${emp.id}`}
                      className="truncate text-sm font-semibold text-slate-900 hover:text-blue-600"
                    >
                      {emp.fullName}
                    </Link>
                    {canEdit ? (
                      <button
                        type="button"
                        onClick={() => void handleToggleStatus(emp)}
                        title={emp.status === 'active' ? 'Deactivate (blocks sign-in)' : 'Activate'}
                      >
                        <StatusBadge status={emp.status} />
                      </button>
                    ) : (
                      <StatusBadge status={emp.status} />
                    )}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500">
                    <span className="tabular-nums">{emp.employeeCode}</span>
                    <span className="inline-flex items-center gap-1 truncate">
                      <MapPin className="h-3 w-3 text-slate-400" />
                      {emp.assignedZone}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1">
                  <Link
                    to={`/admin/employees/${emp.id}`}
                    aria-label={`Logs for ${emp.fullName}`}
                    className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-blue-600"
                  >
                    <Clock className="h-4 w-4" />
                  </Link>
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => openEdit(emp)}
                      aria-label={`Edit ${emp.fullName}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
                    >
                      <Pencil className="h-4 w-4" />
                    </button>
                  )}
                  {canDelete && (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(emp)}
                      aria-label={`Delete ${emp.fullName}`}
                      className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-rose-50 hover:text-rose-600"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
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
          <div className="w-full max-w-md rounded-t-2xl border border-slate-200 bg-white p-5 shadow-xl sm:rounded-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <h2 id="employee-modal-title" className="text-base font-semibold text-slate-900">
                {editingEmployee ? 'Edit Employee' : 'New Employee'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                aria-label="Close"
                className="flex h-8 w-8 items-center justify-center rounded-full text-slate-400 hover:bg-slate-100"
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
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <input
                  type="text"
                  required
                  aria-label="Full Name"
                  value={form.fullName}
                  onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                  placeholder="Full Name"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm sm:col-span-2"
                />
                {!editingEmployee && (
                  <input
                    type="text"
                    aria-label="Employee ID"
                    value={form.employeeCode ?? ''}
                    onChange={(e) => setForm({ ...form, employeeCode: e.target.value })}
                    placeholder="Employee ID (auto)"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                )}
                <input
                  type="tel"
                  required
                  aria-label="Mobile number"
                  value={form.phoneNumber}
                  onChange={(e) => setForm({ ...form, phoneNumber: e.target.value })}
                  placeholder="+919876543210"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm tabular-nums"
                />
                <input
                  type="email"
                  aria-label="Email optional"
                  value={form.email ?? ''}
                  onChange={(e) => setForm({ ...form, email: e.target.value })}
                  placeholder="Email (optional)"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                {!editingEmployee && (
                  <input
                    type="password"
                    aria-label="Temporary password"
                    value={form.password ?? ''}
                    onChange={(e) => setForm({ ...form, password: e.target.value })}
                    placeholder="Temp Password (8+)"
                    className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                  />
                )}
                <input
                  type="text"
                  aria-label="Department"
                  value={form.department ?? ''}
                  onChange={(e) => setForm({ ...form, department: e.target.value })}
                  placeholder="Department"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
                <input
                  type="text"
                  aria-label="Role"
                  value={form.designation ?? ''}
                  onChange={(e) => setForm({ ...form, designation: e.target.value })}
                  placeholder="Designation"
                  className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
                />
              </div>
              <input
                type="text"
                aria-label="Zone"
                value={form.assignedZone ?? ''}
                onChange={(e) => setForm({ ...form, assignedZone: e.target.value })}
                placeholder="Assigned Zone"
                className="w-full rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm"
              />
              <button
                type="submit"
                disabled={saving}
                className="mt-2 w-full rounded-xl bg-blue-600 py-3 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
              >
                {saving ? 'Saving...' : editingEmployee ? 'Save' : 'Create'}
              </button>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete ${deleteTarget?.fullName ?? ''}?`}
        description="Removes employee account from directory."
        confirmLabel="Delete"
        destructive
        busy={deleting}
        onConfirm={() => void handleConfirmDelete()}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
