import { AlertCircle, CheckCircle2, Clock, XCircle } from 'lucide-react';

const STATUS_CONFIG: Record<string, { style: string; Icon: typeof CheckCircle2 }> = {
  APPROVED: {
    style: 'border-[#0B7A54]/40 bg-[#E1F7EE] text-[#0A5C40]',
    Icon: CheckCircle2,
  },
  REJECTED: {
    style: 'border-[#C2272E]/40 bg-[#FDECEC] text-[#8F1D1D]',
    Icon: XCircle,
  },
  RETURNED: {
    style: 'border-[#A65708]/40 bg-[#FFF1CC] text-[#7A4708]',
    Icon: AlertCircle,
  },
  IN_REVIEW: {
    style: 'border-[#D5D3F5] bg-[#ECE9FF] text-[#3B23A8]',
    Icon: Clock,
  },
  SUBMITTED: {
    style: 'border-[#D5DBEC] bg-[#F2F4FB] text-[#151A33]',
    Icon: Clock,
  },
};

export function StatusBadge({ status }: { status: string }) {
  const cfg = STATUS_CONFIG[status] ?? {
    style: 'border-[#D5DBEC] bg-[#F2F4FB] text-[#151A33]',
    Icon: Clock,
  };
  const { Icon } = cfg;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[11px] font-semibold uppercase tracking-wide border ${cfg.style}`}
    >
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      <span>{status}</span>
    </span>
  );
}
