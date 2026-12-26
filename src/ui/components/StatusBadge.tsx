import type {
  EmployeeStatus,
  PunctualityStatus,
  SessionStatus,
} from '../../domain/types';

type BadgeVariant = EmployeeStatus | SessionStatus | PunctualityStatus;

const STYLE_MAP: Record<BadgeVariant, { label: string; className: string }> = {
  active: {
    label: 'Active',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  },
  pending_verification: {
    label: 'Awaiting activation',
    className: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  },
  inactive: {
    label: 'Inactive',
    className: 'bg-slate-100 text-slate-600 ring-slate-500/20',
  },
  working: {
    label: 'Working',
    className: 'bg-blue-50 text-blue-700 ring-blue-600/20',
  },
  completed: {
    label: 'Done',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  },
  incomplete: {
    label: 'No check-out',
    className: 'bg-rose-50 text-rose-700 ring-rose-600/20',
  },
  on_time: {
    label: 'On Time',
    className: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20',
  },
  late: {
    label: 'Late',
    className: 'bg-amber-50 text-amber-800 ring-amber-600/25',
  },
};

export function StatusBadge({ status }: { status: BadgeVariant }) {
  const config = STYLE_MAP[status];
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset whitespace-nowrap ${config.className}`}
    >
      {config.label}
    </span>
  );
}
