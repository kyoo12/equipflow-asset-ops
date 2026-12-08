import type {
  AssetCategory,
  AssetConditionStatus,
  BookingStatus,
  CrmSyncStatus,
  HubspotSyncStatus,
  InspectionGrade,
  InvoiceStatus,
  SlotWindow,
  SyncLogStatus,
  SyncTargetSystem,
  TriageIntent,
  TriageSourceChannel,
  TriageStatus,
} from '../types/api';

const eurFormatter = new Intl.NumberFormat('en-IE', {
  style: 'currency',
  currency: 'EUR',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatEur(amount: number): string {
  return eurFormatter.format(amount);
}

export function formatDateTimeUtc(iso: string | null): string {
  if (!iso) return '—';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  return parsed.toISOString().replace('T', ' ').slice(0, 19) + 'Z';
}

export function computeRentalDays(startDate: string, endDate: string): number {
  if (!startDate || !endDate) return 0;
  const start = new Date(`${startDate}T00:00:00Z`).getTime();
  const end = new Date(`${endDate}T00:00:00Z`).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end < start) return 0;
  return Math.floor((end - start) / 86_400_000) + 1;
}

export function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function addDaysIsoDate(baseDate: string, days: number): string {
  const dt = new Date(`${baseDate}T00:00:00Z`);
  if (Number.isNaN(dt.getTime())) return baseDate;
  dt.setUTCDate(dt.getUTCDate() + days);
  return dt.toISOString().slice(0, 10);
}

export const SLOT_WINDOW_LABELS: Record<SlotWindow, string> = {
  MORNING_08_12: '08:00–12:00',
  AFTERNOON_12_16: '12:00–16:00',
  EVENING_16_20: '16:00–20:00',
};

export const SLOT_WINDOW_OPTIONS: Array<{ value: SlotWindow; label: string }> = [
  { value: 'MORNING_08_12', label: 'Morning (08:00–12:00)' },
  { value: 'AFTERNOON_12_16', label: 'Afternoon (12:00–16:00)' },
  { value: 'EVENING_16_20', label: 'Evening (16:00–20:00)' },
];

export const ASSET_CATEGORY_LABELS: Record<AssetCategory, string> = {
  OPTICS: 'Optics',
  LIGHTING: 'Lighting',
  POWER: 'Power',
  MEASUREMENT: 'Measurement',
  RIGGING: 'Rigging',
};

export const BOOKING_LIFECYCLE_STEPS: BookingStatus[] = [
  'RESERVED',
  'DISPATCHED',
  'ACTIVE_ON_SITE',
  'RETURN_SCHEDULED',
  'IN_INSPECTION',
  'COMPLETED',
];

export const NEXT_BOOKING_TRANSITIONS: Record<BookingStatus, BookingStatus[]> = {
  RESERVED: ['DISPATCHED', 'CANCELLED'],
  DISPATCHED: ['ACTIVE_ON_SITE'],
  ACTIVE_ON_SITE: ['RETURN_SCHEDULED'],
  RETURN_SCHEDULED: ['IN_INSPECTION'],
  IN_INSPECTION: ['COMPLETED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const BOOKING_TRANSITION_ACTION_LABELS: Record<BookingStatus, string> = {
  RESERVED: 'Reserve',
  DISPATCHED: 'Dispatch to Site',
  ACTIVE_ON_SITE: 'Mark Active On-Site',
  RETURN_SCHEDULED: 'Schedule Return',
  IN_INSPECTION: 'Check-In for Inspection',
  COMPLETED: 'Complete & Queue Invoice',
  CANCELLED: 'Cancel Booking',
};

export function getBookingStatusBadgeClass(status: BookingStatus): string {
  switch (status) {
    case 'RESERVED':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/30';
    case 'DISPATCHED':
      return 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30';
    case 'ACTIVE_ON_SITE':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'RETURN_SCHEDULED':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
    case 'IN_INSPECTION':
      return 'bg-orange-500/10 text-orange-300 border-orange-500/30';
    case 'COMPLETED':
      return 'bg-zinc-700/40 text-zinc-300 border-zinc-600/40';
    case 'CANCELLED':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30';
  }
}

export function getAssetConditionBadgeClass(status: AssetConditionStatus): string {
  switch (status) {
    case 'READY':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'OUT_ON_RENTAL':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/30';
    case 'IN_INSPECTION':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
    case 'MAINTENANCE_HOLD':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30';
  }
}

export function getSyncStatusBadgeClass(
  status: HubspotSyncStatus | SyncLogStatus | CrmSyncStatus,
): string {
  switch (status) {
    case 'SYNCED':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'PENDING':
    case 'PENDING_SYNC':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
    case 'RETRYING':
      return 'bg-orange-500/10 text-orange-300 border-orange-500/30';
    case 'FAILED':
    case 'SYNC_ERROR':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30';
  }
}

export function getInvoiceStatusBadgeClass(status: InvoiceStatus): string {
  switch (status) {
    case 'UNBILLED':
      return 'bg-zinc-800 text-zinc-400 border-zinc-700';
    case 'DRAFT_QUEUED':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
    case 'INVOICED':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/30';
    case 'PAID':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'SYNC_FAILED':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30';
  }
}

export function getTriageStatusBadgeClass(status: TriageStatus): string {
  switch (status) {
    case 'QUEUED_FOR_AI':
      return 'bg-sky-500/10 text-sky-300 border-sky-500/30';
    case 'AWAITING_APPROVAL':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
    case 'APPROVED_APPLIED':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'REJECTED':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30';
  }
}

export function getTriageIntentBadgeClass(intent: TriageIntent | null): string {
  switch (intent) {
    case 'EXTEND_DATES':
      return 'bg-indigo-500/10 text-indigo-300 border-indigo-500/30';
    case 'RESCHEDULE_SLOT':
      return 'bg-cyan-500/10 text-cyan-300 border-cyan-500/30';
    case 'ADD_ASSET':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'REPORT_FAULT':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30';
    case 'MANUAL_REVIEW':
    case null:
      return 'bg-zinc-800 text-zinc-300 border-zinc-700';
  }
}

export function getInspectionGradeBadgeClass(grade: InspectionGrade): string {
  switch (grade) {
    case 'PENDING':
      return 'bg-zinc-800 text-zinc-400 border-zinc-700';
    case 'PASS_CLEAN':
      return 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30';
    case 'MINOR_WEAR':
      return 'bg-amber-500/10 text-amber-300 border-amber-500/30';
    case 'DAMAGE_HOLD':
      return 'bg-rose-500/10 text-rose-300 border-rose-500/30';
  }
}

export const TARGET_SYSTEM_LABELS: Record<SyncTargetSystem, string> = {
  HUBSPOT_CRM: 'HubSpot CRM',
  EU_ACCOUNTING_ERP: 'EU Accounting ERP',
  PAYMENT_LINK: 'SEPA / Payment Link',
  DISPATCH_PLANNER: 'Dispatch Planner',
};

export const TRIAGE_CHANNEL_LABELS: Record<TriageSourceChannel, string> = {
  CLIENT_PORTAL: 'Client Portal',
  INBOUND_EMAIL_SIM: 'Inbound Email',
  OPS_DESK: 'Ops Desk',
};
