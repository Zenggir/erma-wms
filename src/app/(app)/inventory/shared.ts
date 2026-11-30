export interface InventoryCheck {
  id: string; number: string; status: 'in_progress' | 'submitted' | 'approved' | 'rejected' | 'cancelled';
  comment: string | null; started_at: string; submitted_at: string | null; decided_at: string | null;
  decision_comment: string | null; adjustment_operation_id: string | null; started_by: string; warehouse_id: string;
  starter?: { full_name: string } | null; decider?: { full_name: string } | null;
}

export const INV_STATUS: Record<InventoryCheck['status'], [string, string]> = {
  in_progress: ['В работе', 'bg-blue-50 text-blue-700 ring-blue-600/20'],
  submitted: ['Ожидает подтверждения', 'bg-amber-50 text-amber-700 ring-amber-600/20'],
  approved: ['Подтверждена', 'bg-emerald-50 text-emerald-700 ring-emerald-600/20'],
  rejected: ['Отклонена', 'bg-slate-100 text-slate-600 ring-slate-500/20'],
  cancelled: ['Отменена', 'bg-slate-100 text-slate-500 ring-slate-500/20'],
};
