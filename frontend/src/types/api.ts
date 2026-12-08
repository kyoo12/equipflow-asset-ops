export type CrmSyncStatus = 'SYNCED' | 'PENDING_SYNC' | 'SYNC_ERROR';
export type AssetCategory = 'OPTICS' | 'LIGHTING' | 'POWER' | 'MEASUREMENT' | 'RIGGING';
export type AssetConditionStatus =
  | 'READY'
  | 'OUT_ON_RENTAL'
  | 'IN_INSPECTION'
  | 'MAINTENANCE_HOLD';

export type BookingStatus =
  | 'RESERVED'
  | 'DISPATCHED'
  | 'ACTIVE_ON_SITE'
  | 'RETURN_SCHEDULED'
  | 'IN_INSPECTION'
  | 'COMPLETED'
  | 'CANCELLED';

export type SlotWindow = 'MORNING_08_12' | 'AFTERNOON_12_16' | 'EVENING_16_20';
export type InvoiceStatus = 'UNBILLED' | 'DRAFT_QUEUED' | 'INVOICED' | 'PAID' | 'SYNC_FAILED';
export type HubspotSyncStatus = 'PENDING' | 'SYNCED' | 'FAILED';
export type InspectionGrade = 'PENDING' | 'PASS_CLEAN' | 'MINOR_WEAR' | 'DAMAGE_HOLD';
export type TriageSourceChannel = 'CLIENT_PORTAL' | 'INBOUND_EMAIL_SIM' | 'OPS_DESK';
export type TriageIntent =
  | 'EXTEND_DATES'
  | 'RESCHEDULE_SLOT'
  | 'ADD_ASSET'
  | 'REPORT_FAULT'
  | 'MANUAL_REVIEW';

export type TriageStatus =
  | 'QUEUED_FOR_AI'
  | 'AWAITING_APPROVAL'
  | 'APPROVED_APPLIED'
  | 'REJECTED';

export type SyncEntityType = 'BOOKING' | 'CUSTOMER' | 'INVOICE' | 'ROUTE_SLOT';
export type SyncTargetSystem =
  | 'HUBSPOT_CRM'
  | 'EU_ACCOUNTING_ERP'
  | 'PAYMENT_LINK'
  | 'DISPATCH_PLANNER';

export type SyncLogStatus = 'PENDING' | 'SYNCED' | 'RETRYING' | 'FAILED';
export type AiParserMode = 'gemini-structured' | 'deterministic-rule-parser';

export interface CustomerDto {
  id: number;
  companyName: string;
  contactName: string;
  contactEmail: string;
  countryCode: string;
  vatNumber: string;
  hubspotContactId: string;
  hubspotDealId: string | null;
  portalAccessToken: string;
  crmSyncStatus: CrmSyncStatus;
  lastSyncedAt: string | null;
  createdAt: string;
}

export interface AssetDto {
  id: number;
  assetTag: string;
  serialNumber: string;
  skuCode: string;
  name: string;
  category: AssetCategory;
  dailyRateEur: number;
  conditionStatus: AssetConditionStatus;
  warehouseZone: string;
  maintenanceNote: string | null;
  isAvailableForRange?: boolean;
  updatedAt: string;
}

export interface BookingItemDto {
  id: number;
  bookingId: string;
  assetId: number;
  assetTag: string;
  assetName: string;
  category: AssetCategory;
  serialNumber: string;
  quotedDailyRateEur: number;
  inspectionGrade: InspectionGrade;
  inspectionNotes: string | null;
}

export interface ProposedPatchDto {
  newEndDate?: string;
  newDispatchSlot?: SlotWindow;
  newReturnSlot?: SlotWindow;
  addAssetId?: number;
  addAssetTag?: string;
  faultAssetTag?: string;
  deltaAmountEur: number;
  summary: string;
}

export interface TriageRequestDto {
  id: string;
  bookingId: string;
  bookingRef: string;
  customerId: number;
  customerCompanyName: string;
  sourceChannel: TriageSourceChannel;
  rawMessage: string;
  parsedIntent: TriageIntent | null;
  proposedPatch: ProposedPatchDto | null;
  conflictFree: boolean | null;
  conflictDetail: string | null;
  confidenceScore: number | null;
  parserMode: string | null;
  status: TriageStatus;
  resolvedAt: string | null;
  createdAt: string;
}

export interface IntegrationSyncLogDto {
  id: number;
  entityType: SyncEntityType;
  entityId: string;
  targetSystem: SyncTargetSystem;
  operation: string;
  celeryTaskId: string | null;
  status: SyncLogStatus;
  payloadSent: Record<string, unknown>;
  responseReceived: Record<string, unknown> | null;
  latencyMs: number;
  errorMessage: string | null;
  createdAt: string;
}

export interface BookingSummaryDto {
  id: string;
  bookingRef: string;
  customerId: number;
  customerCompanyName: string;
  customerCountryCode: string;
  hubspotDealId: string | null;
  status: BookingStatus;
  startDate: string;
  endDate: string;
  dispatchSlot: SlotWindow;
  returnSlot: SlotWindow;
  siteCity: string;
  sitePostcode: string;
  totalAmountEur: number;
  invoiceStatus: InvoiceStatus;
  externalInvoiceRef: string | null;
  hubspotSyncStatus: HubspotSyncStatus;
  itemCount: number;
  assetTags: string[];
  pendingTriageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface BookingDetailDto extends BookingSummaryDto {
  notes: string | null;
  customer: CustomerDto;
  items: BookingItemDto[];
  triageRequests: TriageRequestDto[];
  syncLogs: IntegrationSyncLogDto[];
}

export interface HealthResponseDto {
  status: 'ok' | 'degraded';
  mysql: boolean;
  redis: boolean;
  celeryWorkers: number;
  aiParserMode: AiParserMode;
  timestamp: string;
}

export interface BookingsMetricsDto {
  activeDispatchesCount: number;
  totalFleetCount: number;
  utilizedFleetCount: number;
  fleetUtilizationPct: number;
  pendingTriageCount: number;
  inspectionOrHoldCount: number;
  syncHealthyPct: number;
}

export interface CustomersListResponseDto {
  items: CustomerDto[];
}

export interface AssetsListResponseDto {
  items: AssetDto[];
}

export interface BookingsListResponseDto {
  items: BookingSummaryDto[];
  total: number;
  metrics: BookingsMetricsDto;
}

export interface TriageListResponseDto {
  items: TriageRequestDto[];
  pendingCount: number;
}

export interface TriageApproveResponseDto {
  triage: TriageRequestDto;
  booking: BookingDetailDto;
}

export type TriageDecideResponseDto = TriageApproveResponseDto | TriageRequestDto;

export interface PortalOverviewDto {
  customer: CustomerDto;
  bookings: BookingSummaryDto[];
  triageRequests: TriageRequestDto[];
}

export interface CreateBookingPayload {
  customerId: number;
  assetIds: number[];
  startDate: string;
  endDate: string;
  dispatchSlot: SlotWindow;
  returnSlot: SlotWindow;
  siteCity: string;
  sitePostcode: string;
  notes?: string;
}

export interface CreatePortalBookingPayload {
  assetIds: number[];
  startDate: string;
  endDate: string;
  dispatchSlot: SlotWindow;
  returnSlot: SlotWindow;
  siteCity: string;
  sitePostcode: string;
  notes?: string;
}

export interface ItemInspectionInput {
  assetId: number;
  inspectionGrade: Exclude<InspectionGrade, 'PENDING'>;
  inspectionNotes?: string;
}

export interface TransitionBookingPayload {
  targetStatus: BookingStatus;
  itemInspections?: ItemInspectionInput[];
}

export interface SubmitTriagePayload {
  bookingId: string;
  sourceChannel: TriageSourceChannel;
  rawMessage: string;
}

export interface SubmitPortalTriagePayload {
  bookingId: string;
  rawMessage: string;
}

export interface DecideTriagePayload {
  decision: 'APPROVE' | 'REJECT';
  overridePatch?: ProposedPatchDto;
}

export interface ApiErrorBody {
  error?: string;
  message?: string;
  conflictingAssetTags?: string[];
}
