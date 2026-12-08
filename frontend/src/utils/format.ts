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

export function formatStatusLabel(raw: string): string {
  return raw.replace(/_/g, ' ');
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

export const ASSET_CATEGORY_ORDER: AssetCategory[] = [
  'OPTICS',
  'LIGHTING',
  'POWER',
  'MEASUREMENT',
  'RIGGING',
];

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

const MONO_DARK_PILL = 'border-white/[0.08] bg-zinc-900 text-zinc-200';
const MONO_DARK_MUTED_PILL = 'border-white/[0.07] bg-zinc-900/80 text-zinc-300';
const ANOMALY_DARK_PILL = 'border-rose-500/40 bg-rose-500/15 text-rose-200';

const MONO_LIGHT_PILL = 'border-[#DAD7CE] bg-[#F7F6F2] text-[#141413]';
const ANOMALY_LIGHT_PILL = 'border-rose-300 bg-rose-50 text-rose-900';

export function getBookingStatusBadgeClass(status: BookingStatus): string {
  switch (status) {
    case 'COMPLETED':
      return MONO_DARK_MUTED_PILL;
    case 'CANCELLED':
      return ANOMALY_DARK_PILL;
    default:
      return MONO_DARK_PILL;
  }
}

export function getBookingStatusDotClass(status: BookingStatus): string {
  switch (status) {
    case 'RESERVED':
      return 'bg-sky-400';
    case 'DISPATCHED':
      return 'bg-indigo-400';
    case 'ACTIVE_ON_SITE':
      return 'bg-emerald-400';
    case 'RETURN_SCHEDULED':
      return 'bg-[#D99B52]';
    case 'IN_INSPECTION':
      return 'bg-amber-400';
    case 'COMPLETED':
      return 'bg-zinc-400';
    case 'CANCELLED':
      return 'bg-rose-400';
  }
}

export function getAssetConditionBadgeClass(status: AssetConditionStatus): string {
  if (status === 'MAINTENANCE_HOLD') {
    return ANOMALY_DARK_PILL;
  }
  return MONO_DARK_PILL;
}

export function getAssetConditionDotClass(status: AssetConditionStatus): string {
  switch (status) {
    case 'READY':
      return 'bg-emerald-400';
    case 'OUT_ON_RENTAL':
      return 'bg-sky-400';
    case 'IN_INSPECTION':
      return 'bg-[#D99B52]';
    case 'MAINTENANCE_HOLD':
      return 'bg-rose-400';
  }
}

export function getSyncStatusBadgeClass(
  status: HubspotSyncStatus | SyncLogStatus | CrmSyncStatus,
): string {
  if (status === 'FAILED' || status === 'SYNC_ERROR') {
    return ANOMALY_DARK_PILL;
  }
  return MONO_DARK_PILL;
}

export function getSyncStatusDotClass(
  status: HubspotSyncStatus | SyncLogStatus | CrmSyncStatus,
): string {
  switch (status) {
    case 'SYNCED':
      return 'bg-emerald-400';
    case 'PENDING':
    case 'PENDING_SYNC':
      return 'bg-[#D99B52]';
    case 'RETRYING':
      return 'bg-amber-400';
    case 'FAILED':
    case 'SYNC_ERROR':
      return 'bg-rose-400';
  }
}

export function getInvoiceStatusBadgeClass(status: InvoiceStatus): string {
  if (status === 'SYNC_FAILED') {
    return ANOMALY_DARK_PILL;
  }
  if (status === 'UNBILLED') {
    return MONO_DARK_MUTED_PILL;
  }
  return MONO_DARK_PILL;
}

export function getInvoiceStatusDotClass(status: InvoiceStatus): string {
  switch (status) {
    case 'UNBILLED':
      return 'bg-zinc-400';
    case 'DRAFT_QUEUED':
      return 'bg-[#D99B52]';
    case 'INVOICED':
      return 'bg-sky-400';
    case 'PAID':
      return 'bg-emerald-400';
    case 'SYNC_FAILED':
      return 'bg-rose-400';
  }
}

export function getTriageStatusBadgeClass(status: TriageStatus): string {
  if (status === 'REJECTED') {
    return ANOMALY_DARK_PILL;
  }
  return MONO_DARK_PILL;
}

export function getTriageStatusDotClass(status: TriageStatus): string {
  switch (status) {
    case 'QUEUED_FOR_AI':
      return 'bg-sky-400';
    case 'AWAITING_APPROVAL':
      return 'bg-[#D99B52]';
    case 'APPROVED_APPLIED':
      return 'bg-emerald-400';
    case 'REJECTED':
      return 'bg-rose-400';
  }
}

export function getTriageIntentBadgeClass(intent: TriageIntent | null): string {
  if (intent === 'REPORT_FAULT') {
    return ANOMALY_DARK_PILL;
  }
  return MONO_DARK_PILL;
}

export function getTriageIntentDotClass(intent: TriageIntent | null): string {
  switch (intent) {
    case 'EXTEND_DATES':
      return 'bg-[#D99B52]';
    case 'RESCHEDULE_SLOT':
      return 'bg-sky-400';
    case 'ADD_ASSET':
      return 'bg-emerald-400';
    case 'REPORT_FAULT':
      return 'bg-rose-400';
    case 'MANUAL_REVIEW':
    case null:
      return 'bg-zinc-400';
  }
}

export function getInspectionGradeBadgeClass(grade: InspectionGrade): string {
  if (grade === 'DAMAGE_HOLD') {
    return ANOMALY_DARK_PILL;
  }
  return MONO_DARK_PILL;
}

export function getInspectionGradeDotClass(grade: InspectionGrade): string {
  switch (grade) {
    case 'PENDING':
      return 'bg-zinc-400';
    case 'PASS_CLEAN':
      return 'bg-emerald-400';
    case 'MINOR_WEAR':
      return 'bg-[#D99B52]';
    case 'DAMAGE_HOLD':
      return 'bg-rose-400';
  }
}

export function getPortalBookingBadgeClass(status: BookingStatus): string {
  return status === 'CANCELLED' ? ANOMALY_LIGHT_PILL : MONO_LIGHT_PILL;
}

export function getPortalInvoiceBadgeClass(status: InvoiceStatus): string {
  return status === 'SYNC_FAILED' ? ANOMALY_LIGHT_PILL : MONO_LIGHT_PILL;
}

export function getPortalSyncBadgeClass(
  status: HubspotSyncStatus | SyncLogStatus | CrmSyncStatus,
): string {
  return status === 'FAILED' || status === 'SYNC_ERROR'
    ? ANOMALY_LIGHT_PILL
    : MONO_LIGHT_PILL;
}

export function getPortalTriageStatusBadgeClass(status: TriageStatus): string {
  return status === 'REJECTED' ? ANOMALY_LIGHT_PILL : MONO_LIGHT_PILL;
}

export function getPortalTriageIntentBadgeClass(intent: TriageIntent | null): string {
  return intent === 'REPORT_FAULT' ? ANOMALY_LIGHT_PILL : MONO_LIGHT_PILL;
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
