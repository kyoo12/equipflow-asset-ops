import {
  ApiClientError,
  type AssetsQueryParams,
  type BookingsQueryParams,
} from '../api/client';
import type {
  AssetCategory,
  AssetDto,
  AssetsListResponseDto,
  BookingDetailDto,
  BookingItemDto,
  BookingsListResponseDto,
  BookingsMetricsDto,
  BookingStatus,
  BookingSummaryDto,
  CreateBookingPayload,
  CreatePortalBookingPayload,
  CustomerDto,
  CustomersListResponseDto,
  DecideTriagePayload,
  HealthResponseDto,
  InspectionGrade,
  IntegrationSyncLogDto,
  PortalOverviewDto,
  ProposedPatchDto,
  SlotWindow,
  SubmitPortalTriagePayload,
  SubmitTriagePayload,
  SyncEntityType,
  SyncLogStatus,
  SyncTargetSystem,
  TransitionBookingPayload,
  TriageDecideResponseDto,
  TriageIntent,
  TriageListResponseDto,
  TriageRequestDto,
  TriageSourceChannel,
  TriageStatus,
} from '../types/api';
import { addDaysIsoDate, computeRentalDays, todayIsoDate } from '../utils/format';
import rawSeedSnapshot from './seedSnapshot.json';

export const DEMO_STORAGE_KEY = 'equipflow_browser_demo_v1';

interface RawSeedSnapshot {
  snapshotDate: string;
  metrics: BookingsMetricsDto;
  customers: CustomerDto[];
  assets: AssetDto[];
  bookings: BookingDetailDto[];
  triageRequests: TriageRequestDto[];
}

interface DemoSandboxState {
  anchoredDate: string;
  customers: CustomerDto[];
  assets: AssetDto[];
  bookings: BookingDetailDto[];
  triageRequests: TriageRequestDto[];
  nextItemId: number;
  nextSyncLogId: number;
}

export class DemoSandboxError extends ApiClientError {
  constructor(message: string, status: number, conflictingAssetTags?: string[]) {
    super(message, status, conflictingAssetTags);
  }
}

const ACTIVE_BOOKING_STATUSES: ReadonlySet<BookingStatus> = new Set<BookingStatus>([
  'RESERVED',
  'DISPATCHED',
  'ACTIVE_ON_SITE',
  'RETURN_SCHEDULED',
  'IN_INSPECTION',
]);

const UTILIZED_BOOKING_STATUSES: ReadonlySet<BookingStatus> = new Set<BookingStatus>([
  'DISPATCHED',
  'ACTIVE_ON_SITE',
  'RETURN_SCHEDULED',
]);

const LEGAL_TRANSITIONS: Record<BookingStatus, ReadonlySet<BookingStatus>> = {
  RESERVED: new Set<BookingStatus>(['DISPATCHED', 'CANCELLED']),
  DISPATCHED: new Set<BookingStatus>(['ACTIVE_ON_SITE']),
  ACTIVE_ON_SITE: new Set<BookingStatus>(['RETURN_SCHEDULED']),
  RETURN_SCHEDULED: new Set<BookingStatus>(['IN_INSPECTION']),
  IN_INSPECTION: new Set<BookingStatus>(['COMPLETED']),
  COMPLETED: new Set<BookingStatus>(),
  CANCELLED: new Set<BookingStatus>(),
};

const VALID_SLOTS: ReadonlySet<SlotWindow> = new Set<SlotWindow>([
  'MORNING_08_12',
  'AFTERNOON_12_16',
  'EVENING_16_20',
]);

const VALID_COMPLETION_GRADES: ReadonlySet<InspectionGrade> = new Set<InspectionGrade>([
  'PASS_CLEAN',
  'MINOR_WEAR',
  'DAMAGE_HOLD',
]);

const ISO_DATE_TOKEN_RE = /\b(20\d{2}-\d{2}-\d{2})\b/g;

let memoryFallbackState: DemoSandboxState | null = null;

function diffDaysUtc(fromIso: string, toIso: string): number {
  const fromMs = new Date(`${fromIso}T00:00:00Z`).getTime();
  const toMs = new Date(`${toIso}T00:00:00Z`).getTime();
  if (Number.isNaN(fromMs) || Number.isNaN(toMs)) return 0;
  return Math.round((toMs - fromMs) / 86_400_000);
}

function shiftIsoDateTokens(serializedJson: string, dayDelta: number): string {
  if (dayDelta === 0) return serializedJson;
  return serializedJson.replace(ISO_DATE_TOKEN_RE, (match) => addDaysIsoDate(match, dayDelta));
}

function randomHex(length: number): string {
  const chars = '0123456789abcdef';
  let out = '';
  for (let i = 0; i < length; i += 1) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function makeUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${randomHex(8)}-${randomHex(4)}-4${randomHex(3)}-a${randomHex(3)}-${randomHex(12)}`;
}

function buildFreshStateFromSnapshot(): DemoSandboxState {
  const today = todayIsoDate();
  const typedSnapshot = rawSeedSnapshot as unknown as RawSeedSnapshot;
  const baseDate = typedSnapshot.snapshotDate || '2026-12-08';
  const dayDelta = diffDaysUtc(baseDate, today);

  const rawJson = JSON.stringify(typedSnapshot);
  const shifted = JSON.parse(shiftIsoDateTokens(rawJson, dayDelta)) as RawSeedSnapshot;

  let maxItemId = 1000;
  let maxLogId = 2000;
  for (const b of shifted.bookings) {
    for (const item of b.items) {
      if (item.id > maxItemId) maxItemId = item.id;
    }
    for (const log of b.syncLogs) {
      if (log.id > maxLogId) maxLogId = log.id;
    }
  }

  return {
    anchoredDate: today,
    customers: shifted.customers,
    assets: shifted.assets,
    bookings: shifted.bookings,
    triageRequests: shifted.triageRequests,
    nextItemId: maxItemId + 1,
    nextSyncLogId: maxLogId + 1,
  };
}

function saveState(state: DemoSandboxState): void {
  memoryFallbackState = state;
  try {
    window.localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Keep in-memory state if browser storage quota or privacy mode blocks writes
  }
}

function loadState(): DemoSandboxState {
  const today = todayIsoDate();
  try {
    const stored = window.localStorage.getItem(DEMO_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as DemoSandboxState;
      if (
        parsed &&
        Array.isArray(parsed.customers) &&
        Array.isArray(parsed.assets) &&
        Array.isArray(parsed.bookings) &&
        Array.isArray(parsed.triageRequests)
      ) {
        if (parsed.anchoredDate && parsed.anchoredDate !== today) {
          const delta = diffDaysUtc(parsed.anchoredDate, today);
          const reAnchored = JSON.parse(
            shiftIsoDateTokens(JSON.stringify(parsed), delta),
          ) as DemoSandboxState;
          reAnchored.anchoredDate = today;
          saveState(reAnchored);
          return reAnchored;
        }
        memoryFallbackState = parsed;
        return parsed;
      }
    }
  } catch {
    if (memoryFallbackState) return memoryFallbackState;
  }

  const fresh = buildFreshStateFromSnapshot();
  saveState(fresh);
  return fresh;
}

export function resetDemoSandbox(): void {
  const fresh = buildFreshStateFromSnapshot();
  saveState(fresh);
}

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function findAssetConflict(
  state: DemoSandboxState,
  asset: AssetDto,
  startDate: string,
  endDate: string,
  excludeBookingId?: string,
): string | null {
  if (asset.conditionStatus === 'MAINTENANCE_HOLD') {
    const note = asset.maintenanceNote ? ` (${asset.maintenanceNote})` : '';
    return `Asset ${asset.assetTag} is on MAINTENANCE_HOLD${note}.`;
  }

  for (const booking of state.bookings) {
    if (excludeBookingId && booking.id === excludeBookingId) continue;
    if (!ACTIVE_BOOKING_STATUSES.has(booking.status)) continue;
    if (booking.startDate <= endDate && booking.endDate >= startDate) {
      const hasAsset = booking.items.some((item) => item.assetId === asset.id);
      if (hasAsset) {
        return `Asset ${asset.assetTag} overlaps with booking ${booking.bookingRef} (${booking.startDate} to ${booking.endDate}).`;
      }
    }
  }
  return null;
}

function computeGlobalMetrics(state: DemoSandboxState): BookingsMetricsDto {
  let activeDispatchesCount = 0;
  const utilizedAssetIds = new Set<number>();

  for (const booking of state.bookings) {
    if (ACTIVE_BOOKING_STATUSES.has(booking.status)) {
      activeDispatchesCount += 1;
    }
    if (UTILIZED_BOOKING_STATUSES.has(booking.status)) {
      for (const item of booking.items) {
        utilizedAssetIds.add(item.assetId);
      }
    }
  }

  let inspectionOrHoldCount = 0;
  for (const asset of state.assets) {
    if (asset.conditionStatus === 'OUT_ON_RENTAL') {
      utilizedAssetIds.add(asset.id);
    }
    if (
      asset.conditionStatus === 'IN_INSPECTION' ||
      asset.conditionStatus === 'MAINTENANCE_HOLD'
    ) {
      inspectionOrHoldCount += 1;
    }
  }

  const totalFleetCount = state.assets.length;
  const utilizedFleetCount = utilizedAssetIds.size;
  const fleetUtilizationPct =
    totalFleetCount > 0 ? Number(((utilizedFleetCount / totalFleetCount) * 100).toFixed(1)) : 0;

  let pendingTriageCount = 0;
  for (const tr of state.triageRequests) {
    if (tr.status === 'QUEUED_FOR_AI' || tr.status === 'AWAITING_APPROVAL') {
      pendingTriageCount += 1;
    }
  }

  let totalLogs = 0;
  let syncedLogs = 0;
  for (const booking of state.bookings) {
    for (const log of booking.syncLogs) {
      totalLogs += 1;
      if (log.status === 'SYNCED') syncedLogs += 1;
    }
  }
  const syncHealthyPct =
    totalLogs === 0 ? 100 : Number(((syncedLogs / totalLogs) * 100).toFixed(1));

  return {
    activeDispatchesCount,
    totalFleetCount,
    utilizedFleetCount,
    fleetUtilizationPct,
    pendingTriageCount,
    inspectionOrHoldCount,
    syncHealthyPct,
  };
}

function hydrateBookingDetail(state: DemoSandboxState, raw: BookingDetailDto): BookingDetailDto {
  const customer =
    state.customers.find((c) => c.id === raw.customerId) ?? raw.customer;
  const assetById = new Map<number, AssetDto>(state.assets.map((a) => [a.id, a]));

  const items: BookingItemDto[] = raw.items.map((item) => {
    const asset = assetById.get(item.assetId);
    return {
      ...item,
      assetTag: asset?.assetTag ?? item.assetTag,
      assetName: asset?.name ?? item.assetName,
      category: asset?.category ?? item.category,
      serialNumber: asset?.serialNumber ?? item.serialNumber,
    };
  });

  const triageRequests = state.triageRequests
    .filter((tr) => tr.bookingId === raw.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  const pendingTriageCount = triageRequests.filter(
    (tr) => tr.status === 'QUEUED_FOR_AI' || tr.status === 'AWAITING_APPROVAL',
  ).length;

  const syncLogs = [...raw.syncLogs].sort((a, b) => {
    const timeCmp = b.createdAt.localeCompare(a.createdAt);
    return timeCmp !== 0 ? timeCmp : b.id - a.id;
  });

  return cloneJson({
    ...raw,
    customerId: customer.id,
    customerCompanyName: customer.companyName,
    customerCountryCode: customer.countryCode,
    hubspotDealId: customer.hubspotDealId,
    itemCount: items.length,
    assetTags: items.map((i) => i.assetTag),
    pendingTriageCount,
    customer,
    items,
    triageRequests,
    syncLogs,
  });
}

function toBookingSummary(detail: BookingDetailDto): BookingSummaryDto {
  return {
    id: detail.id,
    bookingRef: detail.bookingRef,
    customerId: detail.customerId,
    customerCompanyName: detail.customerCompanyName,
    customerCountryCode: detail.customerCountryCode,
    hubspotDealId: detail.hubspotDealId,
    status: detail.status,
    startDate: detail.startDate,
    endDate: detail.endDate,
    dispatchSlot: detail.dispatchSlot,
    returnSlot: detail.returnSlot,
    siteCity: detail.siteCity,
    sitePostcode: detail.sitePostcode,
    totalAmountEur: detail.totalAmountEur,
    invoiceStatus: detail.invoiceStatus,
    externalInvoiceRef: detail.externalInvoiceRef,
    hubspotSyncStatus: detail.hubspotSyncStatus,
    itemCount: detail.itemCount,
    assetTags: detail.assetTags,
    pendingTriageCount: detail.pendingTriageCount,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

function appendSyncLog(
  state: DemoSandboxState,
  booking: BookingDetailDto,
  entry: {
    entityType: SyncEntityType;
    targetSystem: SyncTargetSystem;
    operation: string;
    status: SyncLogStatus;
    payloadSent: Record<string, unknown>;
    responseReceived: Record<string, unknown> | null;
    latencyMs: number;
    errorMessage?: string | null;
    createdAt?: string;
  },
): void {
  const log: IntegrationSyncLogDto = {
    id: state.nextSyncLogId,
    entityType: entry.entityType,
    entityId: booking.id,
    targetSystem: entry.targetSystem,
    operation: entry.operation,
    celeryTaskId: makeUuid(),
    status: entry.status,
    payloadSent: entry.payloadSent,
    responseReceived: entry.responseReceived,
    latencyMs: entry.latencyMs,
    errorMessage: entry.errorMessage ?? null,
    createdAt: entry.createdAt ?? new Date().toISOString(),
  };
  state.nextSyncLogId += 1;
  booking.syncLogs.unshift(log);
}

// ============================================================================
// Deterministic Rule-NLP Parser (1-to-1 Browser Port of triage_parser.py)
// ============================================================================

const EXTEND_RE =
  /\b(?:extend|(?:extra|more|additional)\s+days?|keep\s+until|extend\s+until|until\s+\d{4}-\d{2}-\d{2}|to\s+\d{4}-\d{2}-\d{2})\b/i;
const DAYS_RE = /\b(\d+)\s*(?:extra|more|additional)?\s*days?\b/i;
const SINGLE_ISO_DATE_RE = /\b(\d{4}-\d{2}-\d{2})\b/;
const MORNING_SLOT_RE = /(?:^|[^0-9-])(?:morning|0?8(?::00)?\s*(?:[:\-–]|to)\s*12(?::00)?)\b/i;
const AFTERNOON_SLOT_RE = /(?:^|[^0-9-])(?:afternoon|12(?::00)?\s*(?:[:\-–]|to)\s*16(?::00)?)\b/i;
const EVENING_SLOT_RE = /(?:^|[^0-9-])(?:evening|16(?::00)?\s*(?:[:\-–]|to)\s*20(?::00)?)\b/i;
const SLOT_RE =
  /\b(?:reschedule|slot|window|morning|afternoon|evening)\b|(?:^|[^0-9-])(?:0?8(?::00)?\s*(?:[:\-–]|to)\s*12(?::00)?|12(?::00)?\s*(?:[:\-–]|to)\s*16(?::00)?|16(?::00)?\s*(?:[:\-–]|to)\s*20(?::00)?)\b/i;
const ADD_RE =
  /\b(?:add\s+|include\s+|additional\s+|extra\s+unit|need\s+an?\s+|also\s+need|EF-[A-Z]{3}-\d{3}\b)/i;
const FAULT_RE =
  /\b(?:fault|faulty|broken|damaged|defect|defective|malfunction|not\s+working|flicker(?:ing|s)?|dead|error|issue\s+with)\b/i;
const ASSET_TAG_RE = /\b(EF-[A-Z]{3}-\d{3})\b/i;
const RETURN_WORD_RE = /\b(?:return|pickup|pick-up|collect|collection)\b/i;

const KEYWORD_ASSET_MAP: ReadonlyArray<readonly [ReadonlyArray<string>, string]> = [
  [['skypanel', 'x21'], 'EF-LGT-001'],
  [['titan', 'astera', 'tube'], 'EF-LGT-002'],
  [['aputure', 'storm', 'cs15'], 'EF-LGT-003'],
  [['creamsource', 'vortex', 'vortex8'], 'EF-LGT-004'],
  [['ronin', 'stabilizer', 'gimbal', 'rigging'], 'EF-RIG-001'],
  [['dolly', 'primo'], 'EF-RIG-002'],
  [['blk360', 'lidar', 'scanner', 'measurement'], 'EF-MSR-001'],
  [['faro', 'metrology'], 'EF-MSR-002'],
  [['ecoflow', 'delta', 'battery'], 'EF-PWR-001'],
  [['distro', '63a', 'touring', 'power'], 'EF-PWR-002'],
  [['bebop', 'b290'], 'EF-PWR-003'],
  [['signature', '35mm', 'arri'], 'EF-OPT-001'],
  [['zeiss', 'supreme', '85mm', 'optics'], 'EF-OPT-002'],
  [['cooke', 'anamorphic', '50mm'], 'EF-OPT-003'],
  [['lighting', 'light', 'led'], 'EF-LGT-001'],
];

function resolveSlotFromMessage(message: string, currentSlot: SlotWindow): SlotWindow {
  if (MORNING_SLOT_RE.test(message)) return 'MORNING_08_12';
  if (AFTERNOON_SLOT_RE.test(message)) return 'AFTERNOON_12_16';
  if (EVENING_SLOT_RE.test(message)) return 'EVENING_16_20';
  const fallbacks: SlotWindow[] = ['MORNING_08_12', 'AFTERNOON_12_16', 'EVENING_16_20'];
  return fallbacks.find((slot) => slot !== currentSlot) ?? 'AFTERNOON_12_16';
}

function resolveAddAssetFromMessage(
  message: string,
  booking: BookingDetailDto,
  catalogAssets: AssetDto[],
): AssetDto | null {
  const existingIds = new Set<number>(booking.items.map((i) => i.assetId));
  const byTag = new Map<string, AssetDto>(
    catalogAssets.map((a) => [a.assetTag.toUpperCase(), a]),
  );

  const tagMatch = message.match(ASSET_TAG_RE);
  if (tagMatch && tagMatch[1]) {
    const matched = byTag.get(tagMatch[1].toUpperCase());
    if (matched) return matched;
  }

  const lower = message.toLowerCase();
  for (const asset of catalogAssets) {
    if (lower.includes(asset.skuCode.toLowerCase())) {
      return asset;
    }
  }

  for (const [keywords, preferredTag] of KEYWORD_ASSET_MAP) {
    if (keywords.some((kw) => lower.includes(kw))) {
      const candidate = byTag.get(preferredTag);
      if (candidate && !existingIds.has(candidate.id)) return candidate;
      if (candidate) {
        const alt = catalogAssets.find(
          (a) => a.category === candidate.category && !existingIds.has(a.id),
        );
        return alt ?? candidate;
      }
    }
  }
  return null;
}

function resolveFaultAssetTag(
  message: string,
  booking: BookingDetailDto,
  catalogAssets: AssetDto[],
): string | undefined {
  const tagMatch = message.match(ASSET_TAG_RE);
  if (tagMatch && tagMatch[1]) return tagMatch[1].toUpperCase();

  const lower = message.toLowerCase();
  const assetById = new Map<number, AssetDto>(catalogAssets.map((a) => [a.id, a]));
  for (const item of booking.items) {
    const asset = assetById.get(item.assetId);
    const words = item.assetName.split(/\s+/).filter((w) => w.length >= 4);
    if (
      item.assetTag.toLowerCase().includes(lower) ||
      lower.includes(item.assetTag.toLowerCase()) ||
      lower.includes(item.serialNumber.toLowerCase()) ||
      (asset && lower.includes(asset.skuCode.toLowerCase())) ||
      words.some((w) => lower.includes(w.toLowerCase()))
    ) {
      return item.assetTag;
    }
  }
  return booking.items[0]?.assetTag;
}

interface ParsedSandboxTriage {
  parsedIntent: TriageIntent;
  proposedPatch: ProposedPatchDto;
  confidenceScore: number;
  conflictFree: boolean;
  conflictDetail: string | null;
}

function parseAndEvaluateTriage(
  state: DemoSandboxState,
  booking: BookingDetailDto,
  rawMessage: string,
): ParsedSandboxTriage {
  const msg = rawMessage.trim();
  const assetById = new Map<number, AssetDto>(state.assets.map((a) => [a.id, a]));

  // 1. REPORT_FAULT
  if (FAULT_RE.test(msg)) {
    const faultTag = resolveFaultAssetTag(msg, booking, state.assets);
    return {
      parsedIntent: 'REPORT_FAULT',
      proposedPatch: {
        ...(faultTag ? { faultAssetTag: faultTag } : {}),
        deltaAmountEur: 0,
        summary: `Flag fault report on ${faultTag ?? 'booking equipment'} for technician inspection.`,
      },
      confidenceScore: 0.92,
      conflictFree: true,
      conflictDetail: null,
    };
  }

  // 2. EXTEND_DATES
  if (EXTEND_RE.test(msg)) {
    const dateMatch = msg.match(SINGLE_ISO_DATE_RE);
    let newEndDate = '';
    let extraDays = 2;

    if (dateMatch && dateMatch[1]) {
      const candidateIso = dateMatch[1];
      const candidateTs = new Date(`${candidateIso}T00:00:00Z`).getTime();
      if (Number.isNaN(candidateTs)) {
        const detail = `Invalid requested ISO date '${candidateIso}'.`;
        return {
          parsedIntent: 'MANUAL_REVIEW',
          proposedPatch: { deltaAmountEur: 0, summary: detail },
          confidenceScore: 0.5,
          conflictFree: false,
          conflictDetail: detail,
        };
      }
      if (candidateIso <= booking.endDate) {
        const detail = `Requested date ${candidateIso} is not after current end date ${booking.endDate}`;
        return {
          parsedIntent: 'MANUAL_REVIEW',
          proposedPatch: { deltaAmountEur: 0, summary: detail },
          confidenceScore: 0.65,
          conflictFree: false,
          conflictDetail: detail,
        };
      }
      newEndDate = candidateIso;
      extraDays = diffDaysUtc(booking.endDate, newEndDate);
    } else {
      const daysMatch = msg.match(DAYS_RE);
      extraDays = daysMatch && daysMatch[1] ? Math.max(1, Number(daysMatch[1])) : 2;
      newEndDate = addDaysIsoDate(booking.endDate, extraDays);
    }

    const dailySum = booking.items.reduce((acc, item) => acc + item.quotedDailyRateEur, 0);
    const deltaAmountEur = Number((dailySum * extraDays).toFixed(2));
    const conflicts: string[] = [];
    for (const item of booking.items) {
      const asset = assetById.get(item.assetId);
      if (asset) {
        const c = findAssetConflict(state, asset, booking.startDate, newEndDate, booking.id);
        if (c) conflicts.push(c);
      }
    }

    return {
      parsedIntent: 'EXTEND_DATES',
      proposedPatch: {
        newEndDate,
        deltaAmountEur,
        summary: `Extend rental by ${extraDays} day(s) through ${newEndDate} (+EUR ${deltaAmountEur.toFixed(2)}).`,
      },
      confidenceScore: 0.94,
      conflictFree: conflicts.length === 0,
      conflictDetail: conflicts.length > 0 ? conflicts.join(' ').slice(0, 512) : null,
    };
  }

  // 3. RESCHEDULE_SLOT
  if (SLOT_RE.test(msg)) {
    const isReturn = RETURN_WORD_RE.test(msg);
    const currentSlot = isReturn ? booking.returnSlot : booking.dispatchSlot;
    const targetSlot = resolveSlotFromMessage(msg, currentSlot);
    return {
      parsedIntent: 'RESCHEDULE_SLOT',
      proposedPatch: isReturn
        ? {
            newReturnSlot: targetSlot,
            deltaAmountEur: 0,
            summary: `Reschedule return slot to ${targetSlot}.`,
          }
        : {
            newDispatchSlot: targetSlot,
            deltaAmountEur: 0,
            summary: `Reschedule dispatch slot to ${targetSlot}.`,
          },
      confidenceScore: 0.91,
      conflictFree: true,
      conflictDetail: null,
    };
  }

  // 4. ADD_ASSET
  if (ADD_RE.test(msg)) {
    const targetAsset = resolveAddAssetFromMessage(msg, booking, state.assets);
    if (targetAsset) {
      const rentalDays = computeRentalDays(booking.startDate, booking.endDate);
      const deltaAmountEur = Number((targetAsset.dailyRateEur * rentalDays).toFixed(2));
      const alreadyOnBooking = booking.items.some((i) => i.assetId === targetAsset.id);
      let conflictDetail: string | null = null;
      if (alreadyOnBooking) {
        conflictDetail = `Asset ${targetAsset.assetTag} is already attached to booking ${booking.bookingRef}.`;
      } else {
        conflictDetail = findAssetConflict(
          state,
          targetAsset,
          booking.startDate,
          booking.endDate,
          booking.id,
        );
      }
      return {
        parsedIntent: 'ADD_ASSET',
        proposedPatch: {
          addAssetId: targetAsset.id,
          addAssetTag: targetAsset.assetTag,
          deltaAmountEur,
          summary: `Add ${targetAsset.assetTag} (${targetAsset.name}) for ${rentalDays} day(s) (+EUR ${deltaAmountEur.toFixed(2)}).`,
        },
        confidenceScore: 0.89,
        conflictFree: conflictDetail === null,
        conflictDetail,
      };
    }
  }

  return {
    parsedIntent: 'MANUAL_REVIEW',
    proposedPatch: {
      deltaAmountEur: 0,
      summary: 'Unclassified customer request routed for manual operations review.',
    },
    confidenceScore: 0.45,
    conflictFree: true,
    conflictDetail: null,
  };
}

// ============================================================================
// Exported 1-to-1 Browser API Equivalents
// ============================================================================

export async function demoFetchHealth(): Promise<HealthResponseDto> {
  return {
    status: 'ok',
    mysql: true,
    redis: true,
    celeryWorkers: 1,
    aiParserMode: 'deterministic-rule-parser',
    timestamp: new Date().toISOString(),
  };
}

export async function demoFetchCustomers(): Promise<CustomersListResponseDto> {
  const state = loadState();
  return { items: cloneJson(state.customers) };
}

export async function demoFetchAssets(
  params: AssetsQueryParams = {},
): Promise<AssetsListResponseDto> {
  const state = loadState();
  const hasRange = Boolean(params.availableFrom && params.availableTo);
  const fromIso = params.availableFrom ?? '';
  const toIso = params.availableTo ?? '';

  if (hasRange && toIso < fromIso) {
    throw new DemoSandboxError("'availableTo' cannot precede 'availableFrom'.", 400);
  }

  const evaluated: AssetDto[] = [];
  for (const asset of state.assets) {
    if (params.category && asset.category !== (params.category as AssetCategory)) continue;
    if (params.conditionStatus && asset.conditionStatus !== params.conditionStatus) continue;

    const copy: AssetDto = { ...asset };
    if (hasRange) {
      copy.isAvailableForRange =
        findAssetConflict(state, asset, fromIso, toIso) === null;
      if (params.onlyAvailable && !copy.isAvailableForRange) continue;
    } else if (params.onlyAvailable && asset.conditionStatus === 'MAINTENANCE_HOLD') {
      continue;
    }

    evaluated.push(copy);
  }

  return { items: cloneJson(evaluated) };
}

export async function demoReleaseAssetMaintenance(
  assetId: number,
  note?: string,
): Promise<AssetDto> {
  const state = loadState();
  const asset = state.assets.find((a) => a.id === assetId);
  if (!asset) {
    throw new DemoSandboxError(`Asset ${assetId} not found.`, 404);
  }
  if (asset.conditionStatus !== 'MAINTENANCE_HOLD') {
    throw new DemoSandboxError(
      `Asset ${asset.assetTag} is in status '${asset.conditionStatus}', not 'MAINTENANCE_HOLD'.`,
      422,
    );
  }

  asset.conditionStatus = 'READY';
  asset.maintenanceNote = note && note.trim() ? note.trim().slice(0, 255) : null;
  asset.updatedAt = new Date().toISOString();
  saveState(state);
  return cloneJson(asset);
}

export async function demoFetchBookings(
  params: BookingsQueryParams = {},
): Promise<BookingsListResponseDto> {
  const state = loadState();
  const metrics = computeGlobalMetrics(state);
  const query = params.search?.trim().toLowerCase() ?? '';

  const filtered = state.bookings
    .map((b) => toBookingSummary(hydrateBookingDetail(state, b)))
    .filter((summary) => {
      if (params.status && summary.status !== params.status) return false;
      if (params.customerId !== undefined && summary.customerId !== params.customerId) {
        return false;
      }
      if (query) {
        const haystack = [
          summary.bookingRef,
          summary.customerCompanyName,
          summary.siteCity,
          ...summary.assetTags,
        ]
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      const startCmp = b.startDate.localeCompare(a.startDate);
      return startCmp !== 0 ? startCmp : b.createdAt.localeCompare(a.createdAt);
    });

  return {
    items: filtered,
    total: filtered.length,
    metrics,
  };
}

export async function demoFetchBookingDetail(bookingId: string): Promise<BookingDetailDto> {
  const state = loadState();
  const found = state.bookings.find((b) => b.id === bookingId);
  if (!found) {
    throw new DemoSandboxError(`Booking '${bookingId}' not found.`, 404);
  }
  return hydrateBookingDetail(state, found);
}

function createBookingInternal(
  state: DemoSandboxState,
  payload: CreateBookingPayload,
): BookingDetailDto {
  if (!Array.isArray(payload.assetIds) || payload.assetIds.length === 0) {
    throw new DemoSandboxError("Field 'assetIds' must be a non-empty array of asset IDs.", 400);
  }
  const uniqueIds = Array.from(new Set(payload.assetIds)).sort((a, b) => a - b);
  if (uniqueIds.length !== payload.assetIds.length) {
    throw new DemoSandboxError("Duplicate asset IDs are not allowed in 'assetIds'.", 400);
  }
  if (!payload.startDate || !payload.endDate || payload.endDate < payload.startDate) {
    throw new DemoSandboxError("'endDate' cannot be earlier than 'startDate'.", 400);
  }
  if (!VALID_SLOTS.has(payload.dispatchSlot) || !VALID_SLOTS.has(payload.returnSlot)) {
    throw new DemoSandboxError('Invalid dispatchSlot or returnSlot.', 400);
  }
  if (!payload.siteCity.trim() || !payload.sitePostcode.trim()) {
    throw new DemoSandboxError('Delivery site city and postcode are required.', 400);
  }

  const customer = state.customers.find((c) => c.id === payload.customerId);
  if (!customer) {
    throw new DemoSandboxError(`Customer ${payload.customerId} not found.`, 404);
  }

  const targetAssets: AssetDto[] = [];
  for (const id of uniqueIds) {
    const found = state.assets.find((a) => a.id === id);
    if (!found) {
      throw new DemoSandboxError(`Asset ${id} not found.`, 404);
    }
    targetAssets.push(found);
  }

  const conflictingTags: string[] = [];
  const conflictReasons: string[] = [];
  for (const asset of targetAssets) {
    const reason = findAssetConflict(state, asset, payload.startDate, payload.endDate);
    if (reason) {
      conflictingTags.push(asset.assetTag);
      conflictReasons.push(reason);
    }
  }
  if (conflictingTags.length > 0) {
    throw new DemoSandboxError(
      `One or more selected assets are unavailable: ${conflictReasons.join(' ')} (${conflictingTags.join(', ')})`,
      409,
      conflictingTags,
    );
  }

  const nowIso = new Date().toISOString();
  const year = nowIso.slice(0, 4);
  const bookingId = makeUuid();
  const bookingRef = `EF-${year}-${randomHex(6).toUpperCase()}`;
  const rentalDays = computeRentalDays(payload.startDate, payload.endDate);
  const dailySubtotal = targetAssets.reduce((acc, a) => acc + a.dailyRateEur, 0);
  const totalAmountEur = Number((dailySubtotal * rentalDays).toFixed(2));

  const items: BookingItemDto[] = targetAssets.map((asset) => {
    const item: BookingItemDto = {
      id: state.nextItemId,
      bookingId,
      assetId: asset.id,
      assetTag: asset.assetTag,
      assetName: asset.name,
      category: asset.category,
      serialNumber: asset.serialNumber,
      quotedDailyRateEur: asset.dailyRateEur,
      inspectionGrade: 'PENDING',
      inspectionNotes: null,
    };
    state.nextItemId += 1;
    return item;
  });

  const newBooking: BookingDetailDto = {
    id: bookingId,
    bookingRef,
    customerId: customer.id,
    customerCompanyName: customer.companyName,
    customerCountryCode: customer.countryCode,
    hubspotDealId: customer.hubspotDealId,
    status: 'RESERVED',
    startDate: payload.startDate,
    endDate: payload.endDate,
    dispatchSlot: payload.dispatchSlot,
    returnSlot: payload.returnSlot,
    siteCity: payload.siteCity.trim().slice(0, 120),
    sitePostcode: payload.sitePostcode.trim().slice(0, 24),
    totalAmountEur,
    invoiceStatus: 'UNBILLED',
    externalInvoiceRef: null,
    hubspotSyncStatus: 'SYNCED',
    itemCount: items.length,
    assetTags: items.map((i) => i.assetTag),
    pendingTriageCount: 0,
    notes: payload.notes?.trim() ? payload.notes.trim() : null,
    createdAt: nowIso,
    updatedAt: nowIso,
    customer,
    items,
    triageRequests: [],
    syncLogs: [],
  };

  appendSyncLog(state, newBooking, {
    entityType: 'BOOKING',
    targetSystem: 'HUBSPOT_CRM',
    operation: 'BOOKING_CREATED',
    status: 'SYNCED',
    payloadSent: {
      bookingId,
      bookingRef,
      hubspotDealId: customer.hubspotDealId,
      status: 'RESERVED',
      totalAmountEur,
    },
    responseReceived: {
      ok: true,
      system: 'HUBSPOT_CRM',
      externalDealId: customer.hubspotDealId,
      syncedAt: nowIso,
    },
    latencyMs: 42,
    createdAt: nowIso,
  });

  appendSyncLog(state, newBooking, {
    entityType: 'ROUTE_SLOT',
    targetSystem: 'DISPATCH_PLANNER',
    operation: 'SYNC_ROUTE_SLOT',
    status: 'SYNCED',
    payloadSent: {
      bookingRef,
      dispatchSlot: newBooking.dispatchSlot,
      returnSlot: newBooking.returnSlot,
      siteCity: newBooking.siteCity,
    },
    responseReceived: {
      ok: true,
      system: 'DISPATCH_PLANNER',
      bayAllocated: true,
      syncedAt: nowIso,
    },
    latencyMs: 31,
    createdAt: nowIso,
  });

  state.bookings.unshift(newBooking);
  saveState(state);
  return hydrateBookingDetail(state, newBooking);
}

export async function demoCreateBooking(
  payload: CreateBookingPayload,
): Promise<BookingDetailDto> {
  const state = loadState();
  return createBookingInternal(state, payload);
}

export async function demoTransitionBooking(
  bookingId: string,
  payload: TransitionBookingPayload,
): Promise<BookingDetailDto> {
  const state = loadState();
  const booking = state.bookings.find((b) => b.id === bookingId);
  if (!booking) {
    throw new DemoSandboxError(`Booking '${bookingId}' not found.`, 404);
  }

  const allowed = LEGAL_TRANSITIONS[booking.status];
  if (!allowed || !allowed.has(payload.targetStatus)) {
    throw new DemoSandboxError(
      `Illegal transition from '${booking.status}' to '${payload.targetStatus}'.`,
      422,
    );
  }

  const nowIso = new Date().toISOString();
  const assetById = new Map<number, AssetDto>(state.assets.map((a) => [a.id, a]));

  if (payload.targetStatus === 'DISPATCHED') {
    for (const item of booking.items) {
      const asset = assetById.get(item.assetId);
      if (asset) {
        asset.conditionStatus = 'OUT_ON_RENTAL';
        asset.updatedAt = nowIso;
      }
    }
  } else if (payload.targetStatus === 'IN_INSPECTION') {
    for (const item of booking.items) {
      const asset = assetById.get(item.assetId);
      if (asset) {
        asset.conditionStatus = 'IN_INSPECTION';
        asset.updatedAt = nowIso;
      }
    }
  } else if (payload.targetStatus === 'CANCELLED') {
    for (const item of booking.items) {
      const asset = assetById.get(item.assetId);
      if (asset && asset.conditionStatus !== 'MAINTENANCE_HOLD') {
        asset.conditionStatus = 'READY';
        asset.updatedAt = nowIso;
      }
    }
  } else if (payload.targetStatus === 'COMPLETED') {
    if (payload.itemInspections) {
      const itemsByAssetId = new Map<number, BookingItemDto>(
        booking.items.map((item) => [item.assetId, item]),
      );
      for (const entry of payload.itemInspections) {
        if (!VALID_COMPLETION_GRADES.has(entry.inspectionGrade)) {
          throw new DemoSandboxError(
            `Invalid inspectionGrade '${entry.inspectionGrade}'.`,
            400,
          );
        }
        const targetItem = itemsByAssetId.get(entry.assetId);
        if (!targetItem) {
          throw new DemoSandboxError(
            `Asset ${entry.assetId} does not belong to booking '${bookingId}'.`,
            400,
          );
        }
        targetItem.inspectionGrade = entry.inspectionGrade;
        targetItem.inspectionNotes = entry.inspectionNotes?.trim()
          ? entry.inspectionNotes.trim().slice(0, 512)
          : null;
      }
    }

    const hasPending = booking.items.some((item) => item.inspectionGrade === 'PENDING');
    if (hasPending) {
      throw new DemoSandboxError(
        'All booking items must be graded (non-PENDING) before completing inspection.',
        422,
      );
    }

    for (const item of booking.items) {
      const asset = assetById.get(item.assetId);
      if (!asset) continue;
      if (item.inspectionGrade === 'DAMAGE_HOLD') {
        asset.conditionStatus = 'MAINTENANCE_HOLD';
        asset.maintenanceNote = (
          item.inspectionNotes ?? 'Damage hold from inspection'
        ).slice(0, 255);
      } else {
        asset.conditionStatus = 'READY';
        asset.maintenanceNote = null;
      }
      asset.updatedAt = nowIso;
    }

    const year = nowIso.slice(0, 4);
    booking.invoiceStatus = 'INVOICED';
    booking.externalInvoiceRef =
      booking.externalInvoiceRef ?? `INV-EU-${year}-${randomHex(4).toUpperCase()}`;

    appendSyncLog(state, booking, {
      entityType: 'INVOICE',
      targetSystem: 'EU_ACCOUNTING_ERP',
      operation: 'CREATE_VAT_INVOICE',
      status: 'SYNCED',
      payloadSent: {
        bookingRef: booking.bookingRef,
        invoiceRef: booking.externalInvoiceRef,
        totalAmountEur: booking.totalAmountEur,
      },
      responseReceived: {
        ok: true,
        invoiceRef: booking.externalInvoiceRef,
        status: 'INVOICED',
      },
      latencyMs: 58,
      createdAt: nowIso,
    });

    appendSyncLog(state, booking, {
      entityType: 'INVOICE',
      targetSystem: 'PAYMENT_LINK',
      operation: 'ISSUE_SEPA_CHECKOUT',
      status: 'SYNCED',
      payloadSent: {
        bookingRef: booking.bookingRef,
        invoiceRef: booking.externalInvoiceRef,
        amountEur: booking.totalAmountEur,
      },
      responseReceived: {
        ok: true,
        sepaLinkReady: true,
      },
      latencyMs: 39,
      createdAt: nowIso,
    });
  }

  booking.status = payload.targetStatus;
  booking.hubspotSyncStatus = 'SYNCED';
  booking.updatedAt = nowIso;

  appendSyncLog(state, booking, {
    entityType: 'BOOKING',
    targetSystem: 'HUBSPOT_CRM',
    operation: `STATUS_${payload.targetStatus}`,
    status: 'SYNCED',
    payloadSent: {
      bookingId: booking.id,
      bookingRef: booking.bookingRef,
      status: payload.targetStatus,
      totalAmountEur: booking.totalAmountEur,
    },
    responseReceived: {
      ok: true,
      system: 'HUBSPOT_CRM',
      externalDealId: booking.hubspotDealId,
      syncedAt: nowIso,
    },
    latencyMs: 44,
    createdAt: nowIso,
  });

  saveState(state);
  return hydrateBookingDetail(state, booking);
}

export async function demoResyncBooking(
  bookingId: string,
  simulateFailure = false,
): Promise<BookingDetailDto> {
  const state = loadState();
  const booking = state.bookings.find((b) => b.id === bookingId);
  if (!booking) {
    throw new DemoSandboxError(`Booking '${bookingId}' not found.`, 404);
  }

  const nowMs = Date.now();
  const firstIso = new Date(nowMs).toISOString();
  const secondIso = new Date(nowMs + 10).toISOString();

  if (simulateFailure) {
    booking.hubspotSyncStatus = 'FAILED';
    booking.updatedAt = secondIso;

    appendSyncLog(state, booking, {
      entityType: 'BOOKING',
      targetSystem: 'HUBSPOT_CRM',
      operation: 'MANUAL_RESYNC',
      status: 'RETRYING',
      payloadSent: {
        bookingId: booking.id,
        bookingRef: booking.bookingRef,
        operation: 'MANUAL_RESYNC',
        attempt: 1,
      },
      responseReceived: { statusCode: 503, error: 'Service Unavailable' },
      latencyMs: 63,
      errorMessage: 'HTTP 503 from HubSpot CRM gateway — scheduling exponential backoff retry',
      createdAt: firstIso,
    });

    appendSyncLog(state, booking, {
      entityType: 'BOOKING',
      targetSystem: 'HUBSPOT_CRM',
      operation: 'MANUAL_RESYNC',
      status: 'FAILED',
      payloadSent: {
        bookingId: booking.id,
        bookingRef: booking.bookingRef,
        operation: 'MANUAL_RESYNC',
        attempt: 2,
      },
      responseReceived: { statusCode: 503, error: 'Service Unavailable' },
      latencyMs: 55,
      errorMessage: 'Simulated 503 upstream failure on mock hubspot receiver',
      createdAt: secondIso,
    });
  } else {
    booking.hubspotSyncStatus = 'SYNCED';
    if (
      booking.status === 'COMPLETED' &&
      (booking.invoiceStatus === 'DRAFT_QUEUED' || booking.invoiceStatus === 'SYNC_FAILED')
    ) {
      booking.invoiceStatus = 'INVOICED';
      booking.externalInvoiceRef =
        booking.externalInvoiceRef ??
        `INV-EU-${secondIso.slice(0, 4)}-${randomHex(4).toUpperCase()}`;
    }
    booking.updatedAt = secondIso;

    appendSyncLog(state, booking, {
      entityType: 'ROUTE_SLOT',
      targetSystem: 'DISPATCH_PLANNER',
      operation: 'SYNC_ROUTE_SLOT',
      status: 'SYNCED',
      payloadSent: {
        bookingRef: booking.bookingRef,
        dispatchSlot: booking.dispatchSlot,
        returnSlot: booking.returnSlot,
      },
      responseReceived: { ok: true, system: 'DISPATCH_PLANNER', syncedAt: firstIso },
      latencyMs: 37,
      createdAt: firstIso,
    });

    appendSyncLog(state, booking, {
      entityType: 'BOOKING',
      targetSystem: 'HUBSPOT_CRM',
      operation: 'MANUAL_RESYNC',
      status: 'SYNCED',
      payloadSent: {
        bookingId: booking.id,
        bookingRef: booking.bookingRef,
        endDate: booking.endDate,
        hubspotDealId: booking.hubspotDealId,
        operation: 'MANUAL_RESYNC',
        startDate: booking.startDate,
        status: booking.status,
        totalAmountEur: booking.totalAmountEur,
      },
      responseReceived: {
        externalDealId: booking.hubspotDealId,
        ok: true,
        syncedAt: secondIso,
        system: 'HUBSPOT_CRM',
      },
      latencyMs: 46,
      createdAt: secondIso,
    });
  }

  saveState(state);
  return hydrateBookingDetail(state, booking);
}

export async function demoFetchTriageRequests(
  status?: TriageStatus | '',
): Promise<TriageListResponseDto> {
  const state = loadState();
  const pendingCount = state.triageRequests.filter(
    (tr) => tr.status === 'QUEUED_FOR_AI' || tr.status === 'AWAITING_APPROVAL',
  ).length;

  const items = state.triageRequests
    .filter((tr) => !status || tr.status === status)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    items: cloneJson(items),
    pendingCount,
  };
}

function createTriageInternal(
  state: DemoSandboxState,
  bookingId: string,
  sourceChannel: TriageSourceChannel,
  rawMessage: string,
  enforceCustomerId?: number,
): TriageRequestDto {
  if (!bookingId.trim()) {
    throw new DemoSandboxError("Field 'bookingId' is required.", 400);
  }
  if (!rawMessage.trim()) {
    throw new DemoSandboxError("Field 'rawMessage' must be a non-empty string.", 400);
  }

  const booking = state.bookings.find((b) => b.id === bookingId.trim());
  if (!booking) {
    throw new DemoSandboxError(`Booking '${bookingId}' not found.`, 404);
  }
  if (enforceCustomerId !== undefined && booking.customerId !== enforceCustomerId) {
    throw new DemoSandboxError(
      'You do not have permission to submit a triage request for this booking.',
      403,
    );
  }
  if (booking.status === 'COMPLETED' || booking.status === 'CANCELLED') {
    throw new DemoSandboxError(
      `Cannot submit triage request for booking in status '${booking.status}'.`,
      422,
    );
  }

  const hydratedBooking = hydrateBookingDetail(state, booking);
  const parsed = parseAndEvaluateTriage(state, hydratedBooking, rawMessage);
  const nowIso = new Date().toISOString();

  const created: TriageRequestDto = {
    id: makeUuid(),
    bookingId: hydratedBooking.id,
    bookingRef: hydratedBooking.bookingRef,
    customerId: hydratedBooking.customerId,
    customerCompanyName: hydratedBooking.customerCompanyName,
    sourceChannel,
    rawMessage: rawMessage.trim(),
    parsedIntent: parsed.parsedIntent,
    proposedPatch: parsed.proposedPatch,
    conflictFree: parsed.conflictFree,
    conflictDetail: parsed.conflictDetail,
    confidenceScore: parsed.confidenceScore,
    parserMode: 'deterministic-rule-parser',
    status: 'AWAITING_APPROVAL',
    resolvedAt: null,
    createdAt: nowIso,
  };

  state.triageRequests.unshift(created);
  saveState(state);
  return cloneJson(created);
}

export async function demoSubmitTriageRequest(
  payload: SubmitTriagePayload,
): Promise<TriageRequestDto> {
  const state = loadState();
  return createTriageInternal(
    state,
    payload.bookingId,
    payload.sourceChannel,
    payload.rawMessage,
  );
}

export async function demoDecideTriageRequest(
  triageId: string,
  payload: DecideTriagePayload,
): Promise<TriageDecideResponseDto> {
  const state = loadState();
  const triage = state.triageRequests.find((tr) => tr.id === triageId);
  if (!triage) {
    throw new DemoSandboxError(`Triage request '${triageId}' not found.`, 404);
  }
  if (triage.status !== 'AWAITING_APPROVAL') {
    throw new DemoSandboxError(
      `Triage request is in status '${triage.status}', expected 'AWAITING_APPROVAL'.`,
      409,
    );
  }

  const nowIso = new Date().toISOString();
  if (payload.decision === 'REJECT') {
    triage.status = 'REJECTED';
    triage.resolvedAt = nowIso;
    saveState(state);
    return cloneJson(triage);
  }

  const booking = state.bookings.find((b) => b.id === triage.bookingId);
  if (!booking) {
    throw new DemoSandboxError(`Parent booking '${triage.bookingId}' not found.`, 404);
  }
  if (booking.status === 'COMPLETED' || booking.status === 'CANCELLED') {
    throw new DemoSandboxError(
      `Cannot apply triage patch to booking in status '${booking.status}'.`,
      422,
    );
  }

  let effectivePatch: ProposedPatchDto;
  if (payload.overridePatch) {
    effectivePatch = { ...payload.overridePatch };
  } else {
    if (triage.conflictFree === false) {
      throw new DemoSandboxError(
        triage.conflictDetail ?? 'Cannot approve triage item with unresolved conflict',
        409,
      );
    }
    if (triage.parsedIntent === 'MANUAL_REVIEW') {
      throw new DemoSandboxError(
        'Manual review triage items require an overridePatch to approve',
        422,
      );
    }
    if (!triage.proposedPatch) {
      throw new DemoSandboxError('No proposed patch available to approve.', 400);
    }
    effectivePatch = { ...triage.proposedPatch };
  }

  const nextEndDate = effectivePatch.newEndDate ?? booking.endDate;
  if (nextEndDate < booking.startDate) {
    throw new DemoSandboxError(
      `'newEndDate' (${nextEndDate}) cannot be before booking startDate (${booking.startDate}).`,
      400,
    );
  }
  if (effectivePatch.newDispatchSlot && !VALID_SLOTS.has(effectivePatch.newDispatchSlot)) {
    throw new DemoSandboxError('Invalid newDispatchSlot.', 400);
  }
  if (effectivePatch.newReturnSlot && !VALID_SLOTS.has(effectivePatch.newReturnSlot)) {
    throw new DemoSandboxError('Invalid newReturnSlot.', 400);
  }

  const assetById = new Map<number, AssetDto>(state.assets.map((a) => [a.id, a]));
  const existingAssetIds = new Set<number>(booking.items.map((i) => i.assetId));

  let addedAsset: AssetDto | undefined;
  if (effectivePatch.addAssetId !== undefined) {
    addedAsset = assetById.get(effectivePatch.addAssetId);
    if (!addedAsset) {
      throw new DemoSandboxError(`Asset ${effectivePatch.addAssetId} not found.`, 404);
    }
    if (existingAssetIds.has(addedAsset.id)) {
      throw new DemoSandboxError(
        `Asset ${addedAsset.assetTag} is already included on booking ${booking.bookingRef}.`,
        409,
      );
    }
    const addConflict = findAssetConflict(
      state,
      addedAsset,
      booking.startDate,
      nextEndDate,
      booking.id,
    );
    if (addConflict) {
      throw new DemoSandboxError(addConflict, 409);
    }
  }

  if (effectivePatch.newEndDate && effectivePatch.newEndDate > booking.endDate) {
    const conflicts: string[] = [];
    for (const item of booking.items) {
      const asset = assetById.get(item.assetId);
      if (asset) {
        const c = findAssetConflict(
          state,
          asset,
          booking.startDate,
          effectivePatch.newEndDate,
          booking.id,
        );
        if (c) conflicts.push(c);
      }
    }
    if (conflicts.length > 0) {
      throw new DemoSandboxError(conflicts.join(' '), 409);
    }
  }

  // Apply approved mutations
  if (effectivePatch.newEndDate) {
    booking.endDate = effectivePatch.newEndDate;
  }
  if (effectivePatch.newDispatchSlot) {
    booking.dispatchSlot = effectivePatch.newDispatchSlot;
  }
  if (effectivePatch.newReturnSlot) {
    booking.returnSlot = effectivePatch.newReturnSlot;
  }

  if (addedAsset) {
    booking.items.push({
      id: state.nextItemId,
      bookingId: booking.id,
      assetId: addedAsset.id,
      assetTag: addedAsset.assetTag,
      assetName: addedAsset.name,
      category: addedAsset.category,
      serialNumber: addedAsset.serialNumber,
      quotedDailyRateEur: addedAsset.dailyRateEur,
      inspectionGrade: 'PENDING',
      inspectionNotes: null,
    });
    state.nextItemId += 1;
    effectivePatch.addAssetTag = addedAsset.assetTag;
    if (UTILIZED_BOOKING_STATUSES.has(booking.status)) {
      addedAsset.conditionStatus = 'OUT_ON_RENTAL';
      addedAsset.updatedAt = nowIso;
    }
  }

  const faultTag = effectivePatch.faultAssetTag?.trim().toUpperCase();
  if (triage.parsedIntent === 'REPORT_FAULT' || faultTag) {
    const noteBody =
      payload.overridePatch === undefined && triage.rawMessage.trim()
        ? triage.rawMessage.trim()
        : effectivePatch.summary.trim() || triage.rawMessage.trim();
    const faultLine = `[FAULT ${faultTag ?? 'EQUIPMENT'}] ${noteBody}`;
    booking.notes = booking.notes ? `${booking.notes}\n${faultLine}` : faultLine;
    if (faultTag) {
      for (const item of booking.items) {
        if (item.assetTag.toUpperCase() === faultTag) {
          item.inspectionNotes = (
            item.inspectionNotes ? `${item.inspectionNotes}\n${faultLine}` : faultLine
          ).slice(0, 512);
        }
      }
    }
  }

  const effectiveRentalDays = computeRentalDays(booking.startDate, booking.endDate);
  const dailySubtotal = booking.items.reduce((acc, item) => acc + item.quotedDailyRateEur, 0);
  booking.totalAmountEur = Number((dailySubtotal * effectiveRentalDays).toFixed(2));
  booking.hubspotSyncStatus = 'SYNCED';
  booking.updatedAt = nowIso;

  triage.proposedPatch = effectivePatch;
  triage.conflictFree = true;
  triage.conflictDetail = null;
  triage.status = 'APPROVED_APPLIED';
  triage.resolvedAt = nowIso;

  appendSyncLog(state, booking, {
    entityType: 'BOOKING',
    targetSystem: 'HUBSPOT_CRM',
    operation: 'TRIAGE_PATCH_APPLIED',
    status: 'SYNCED',
    payloadSent: {
      bookingId: booking.id,
      bookingRef: booking.bookingRef,
      endDate: booking.endDate,
      totalAmountEur: booking.totalAmountEur,
      triageId: triage.id,
    },
    responseReceived: {
      ok: true,
      system: 'HUBSPOT_CRM',
      externalDealId: booking.hubspotDealId,
      syncedAt: nowIso,
    },
    latencyMs: 41,
    createdAt: nowIso,
  });

  appendSyncLog(state, booking, {
    entityType: 'ROUTE_SLOT',
    targetSystem: 'DISPATCH_PLANNER',
    operation: 'SYNC_ROUTE_SLOT',
    status: 'SYNCED',
    payloadSent: {
      bookingRef: booking.bookingRef,
      dispatchSlot: booking.dispatchSlot,
      returnSlot: booking.returnSlot,
    },
    responseReceived: { ok: true, system: 'DISPATCH_PLANNER', syncedAt: nowIso },
    latencyMs: 29,
    createdAt: nowIso,
  });

  saveState(state);
  return {
    triage: cloneJson(triage),
    booking: hydrateBookingDetail(state, booking),
  };
}

function authenticatePortalCustomer(
  state: DemoSandboxState,
  portalToken: string,
): CustomerDto {
  const trimmed = portalToken.trim();
  if (!trimmed) {
    throw new DemoSandboxError('Missing X-Portal-Token authentication header.', 401);
  }
  const customer = state.customers.find((c) => c.portalAccessToken === trimmed);
  if (!customer) {
    throw new DemoSandboxError('Invalid studio portal token.', 401);
  }
  return customer;
}

export async function demoFetchPortalOverview(
  portalToken: string,
): Promise<PortalOverviewDto> {
  const state = loadState();
  const customer = authenticatePortalCustomer(state, portalToken);

  const bookings = state.bookings
    .filter((b) => b.customerId === customer.id)
    .map((b) => toBookingSummary(hydrateBookingDetail(state, b)))
    .sort((a, b) => b.startDate.localeCompare(a.startDate));

  const triageRequests = state.triageRequests
    .filter((tr) => tr.customerId === customer.id)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

  return {
    customer: cloneJson(customer),
    bookings,
    triageRequests: cloneJson(triageRequests),
  };
}

export async function demoCreatePortalBooking(
  portalToken: string,
  payload: CreatePortalBookingPayload,
): Promise<BookingDetailDto> {
  const state = loadState();
  const customer = authenticatePortalCustomer(state, portalToken);
  return createBookingInternal(state, {
    customerId: customer.id,
    ...payload,
  });
}

export async function demoSubmitPortalTriage(
  portalToken: string,
  payload: SubmitPortalTriagePayload,
): Promise<TriageRequestDto> {
  const state = loadState();
  const customer = authenticatePortalCustomer(state, portalToken);
  return createTriageInternal(
    state,
    payload.bookingId,
    'CLIENT_PORTAL',
    payload.rawMessage,
    customer.id,
  );
}
