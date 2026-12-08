import type {
  ApiErrorBody,
  AssetCategory,
  AssetConditionStatus,
  AssetDto,
  AssetsListResponseDto,
  BookingDetailDto,
  BookingsListResponseDto,
  BookingStatus,
  CreateBookingPayload,
  CreatePortalBookingPayload,
  CustomersListResponseDto,
  DecideTriagePayload,
  HealthResponseDto,
  PortalOverviewDto,
  SubmitPortalTriagePayload,
  SubmitTriagePayload,
  TransitionBookingPayload,
  TriageApproveResponseDto,
  TriageDecideResponseDto,
  TriageListResponseDto,
  TriageRequestDto,
  TriageStatus,
} from '../types/api';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly conflictingAssetTags?: string[];

  constructor(message: string, status: number, conflictingAssetTags?: string[]) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.conflictingAssetTags = conflictingAssetTags;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers ?? {}),
    },
  });

  if (!response.ok) {
    let errorBody: ApiErrorBody | null = null;
    try {
      errorBody = (await response.json()) as ApiErrorBody;
    } catch {
      errorBody = null;
    }
    const detail =
      errorBody?.error ??
      errorBody?.message ??
      `Request failed with status ${response.status}`;
    const tagsSuffix =
      errorBody?.conflictingAssetTags && errorBody.conflictingAssetTags.length > 0
        ? ` (${errorBody.conflictingAssetTags.join(', ')})`
        : '';
    throw new ApiClientError(
      `${detail}${tagsSuffix}`,
      response.status,
      errorBody?.conflictingAssetTags,
    );
  }

  return (await response.json()) as T;
}

export function isTriageApproveResponse(
  payload: TriageDecideResponseDto,
): payload is TriageApproveResponseDto {
  return 'triage' in payload && 'booking' in payload;
}

export async function fetchHealth(): Promise<HealthResponseDto> {
  const response = await fetch('/api/v1/health');
  let body: HealthResponseDto | null = null;
  try {
    body = (await response.json()) as HealthResponseDto;
  } catch {
    body = null;
  }
  if (body && typeof body.mysql === 'boolean' && typeof body.redis === 'boolean') {
    return body;
  }
  throw new ApiClientError('Health endpoint unavailable', response.status);
}

export function fetchCustomers(): Promise<CustomersListResponseDto> {
  return requestJson<CustomersListResponseDto>('/api/v1/customers');
}

export interface AssetsQueryParams {
  category?: AssetCategory | '';
  conditionStatus?: AssetConditionStatus | '';
  availableFrom?: string;
  availableTo?: string;
  onlyAvailable?: boolean;
}

export function fetchAssets(params: AssetsQueryParams = {}): Promise<AssetsListResponseDto> {
  const search = new URLSearchParams();
  if (params.category) search.set('category', params.category);
  if (params.conditionStatus) search.set('conditionStatus', params.conditionStatus);
  if (params.availableFrom && params.availableTo) {
    search.set('availableFrom', params.availableFrom);
    search.set('availableTo', params.availableTo);
  }
  if (params.onlyAvailable !== undefined) {
    search.set('onlyAvailable', params.onlyAvailable ? 'true' : 'false');
  }
  const qs = search.toString();
  return requestJson<AssetsListResponseDto>(`/api/v1/assets${qs ? `?${qs}` : ''}`);
}

export function releaseAssetMaintenance(
  assetId: number,
  note?: string,
): Promise<AssetDto> {
  return requestJson<AssetDto>(`/api/v1/assets/${assetId}/release-maintenance`, {
    method: 'POST',
    body: JSON.stringify(note ? { note } : {}),
  });
}

export interface BookingsQueryParams {
  status?: BookingStatus | '';
  customerId?: number;
  search?: string;
}

export function fetchBookings(
  params: BookingsQueryParams = {},
): Promise<BookingsListResponseDto> {
  const search = new URLSearchParams();
  if (params.status) search.set('status', params.status);
  if (params.customerId !== undefined) search.set('customerId', String(params.customerId));
  if (params.search && params.search.trim()) search.set('search', params.search.trim());
  const qs = search.toString();
  return requestJson<BookingsListResponseDto>(`/api/v1/bookings${qs ? `?${qs}` : ''}`);
}

export function fetchBookingDetail(bookingId: string): Promise<BookingDetailDto> {
  return requestJson<BookingDetailDto>(`/api/v1/bookings/${encodeURIComponent(bookingId)}`);
}

export function createBooking(payload: CreateBookingPayload): Promise<BookingDetailDto> {
  return requestJson<BookingDetailDto>('/api/v1/bookings', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function transitionBooking(
  bookingId: string,
  payload: TransitionBookingPayload,
): Promise<BookingDetailDto> {
  return requestJson<BookingDetailDto>(
    `/api/v1/bookings/${encodeURIComponent(bookingId)}/transition`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function resyncBooking(
  bookingId: string,
  simulateFailure = false,
): Promise<BookingDetailDto> {
  const headers: Record<string, string> = {};
  if (simulateFailure) {
    headers['X-EquipFlow-Sim-Failure'] = '503';
  }
  return requestJson<BookingDetailDto>(
    `/api/v1/bookings/${encodeURIComponent(bookingId)}/resync`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({ simulateFailure }),
    },
  );
}

export function fetchTriageRequests(
  status?: TriageStatus | '',
): Promise<TriageListResponseDto> {
  const qs = status ? `?status=${encodeURIComponent(status)}` : '';
  return requestJson<TriageListResponseDto>(`/api/v1/triage${qs}`);
}

export function submitTriageRequest(
  payload: SubmitTriagePayload,
): Promise<TriageRequestDto> {
  return requestJson<TriageRequestDto>('/api/v1/triage', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function decideTriageRequest(
  triageId: string,
  payload: DecideTriagePayload,
): Promise<TriageDecideResponseDto> {
  return requestJson<TriageDecideResponseDto>(
    `/api/v1/triage/${encodeURIComponent(triageId)}/decide`,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    },
  );
}

export function fetchPortalOverview(portalToken: string): Promise<PortalOverviewDto> {
  return requestJson<PortalOverviewDto>('/api/v1/portal/overview', {
    headers: {
      'X-Portal-Token': portalToken,
    },
  });
}

export function createPortalBooking(
  portalToken: string,
  payload: CreatePortalBookingPayload,
): Promise<BookingDetailDto> {
  return requestJson<BookingDetailDto>('/api/v1/portal/bookings', {
    method: 'POST',
    headers: {
      'X-Portal-Token': portalToken,
    },
    body: JSON.stringify(payload),
  });
}

export function submitPortalTriage(
  portalToken: string,
  payload: SubmitPortalTriagePayload,
): Promise<TriageRequestDto> {
  return requestJson<TriageRequestDto>('/api/v1/portal/triage', {
    method: 'POST',
    headers: {
      'X-Portal-Token': portalToken,
    },
    body: JSON.stringify(payload),
  });
}
