import type { AttendanceStatus, EmployeeStatus } from '../../domain/types';

type BadgeVariant = AttendanceStatus | EmployeeStatus;

const STYLE_MAP: Record<BadgeVariant, { label: string; className: string }> = {
  active: {
    label: 'Active',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  },
  inactive: {
    label: 'Inactive',
    className: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  },
  checked_in: {
    label: 'Checked In',
    className: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  },
  checked_out: {
    label: 'Checked Out',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  },
  late: {
    label: 'Late Check-In',
    className: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  },
};

export function StatusBadge({ status }: { status: BadgeVariant }) {
  const config = STYLE_MAP[status];
  return (
    <span
      className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ring-1 ring-inset whitespace-nowrap ${config.className}`}
    >
      {config.label}
    </span>
  );
}
