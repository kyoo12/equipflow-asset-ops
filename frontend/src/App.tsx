import { useCallback, useEffect, useState } from 'react';
import { AlertCircle, X } from 'lucide-react';
import {
  fetchCustomers,
  IS_DEMO_SANDBOX,
  resetDemoSandboxData,
} from './api/client';
import { OpsControlRoom } from './components/ops/OpsControlRoom';
import { ClientPortal } from './components/portal/ClientPortal';
import { type AppSurfaceMode, TopModeHeader } from './components/TopModeHeader';
import type { CustomerDto } from './types/api';

function updateSet<T>(prev: Set<T>, id: T, active: boolean): Set<T> {
  const next = new Set(prev);
  if (active) next.add(id);
  else next.delete(id);
  return next;
}

export function App() {
  const [mode, setMode] = useState<AppSurfaceMode>('ops');
  const [customers, setCustomers] = useState<CustomerDto[]>([]);
  const [pendingTriageCount, setPendingTriageCount] = useState(0);
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [demoResetSeq, setDemoResetSeq] = useState(0);

  // Cross-Component Pending Locks
  const [pendingBookingIds, setPendingBookingIds] = useState<Set<string>>(new Set());
  const [pendingTriageIds, setPendingTriageIds] = useState<Set<string>>(new Set());
  const [pendingAssetIds, setPendingAssetIds] = useState<Set<number>>(new Set());

  useEffect(() => {
    let cancelled = false;
    fetchCustomers()
      .then((res) => {
        if (!cancelled) setCustomers(res.items);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setBannerError(
            err instanceof Error
              ? err.message
              : 'Failed to load EU studio customer catalog',
          );
        }
      });
    return () => {
      cancelled = true;
    };
  }, [demoResetSeq]);

  const handleResetDemoData = useCallback(() => {
    void resetDemoSandboxData().then(() => {
      setBannerError(null);
      setPendingBookingIds(new Set());
      setPendingTriageIds(new Set());
      setPendingAssetIds(new Set());
      setDemoResetSeq((n) => n + 1);
    });
  }, []);

  const handleBookingPending = useCallback((bookingId: string, active: boolean) => {
    setPendingBookingIds((prev) => updateSet(prev, bookingId, active));
  }, []);

  const handleTriagePending = useCallback((triageId: string, active: boolean) => {
    setPendingTriageIds((prev) => updateSet(prev, triageId, active));
  }, []);

  const handleAssetPending = useCallback((assetId: number, active: boolean) => {
    setPendingAssetIds((prev) => updateSet(prev, assetId, active));
  }, []);

  const isPortal = mode === 'portal';

  return (
    <div
      className={
        isPortal
          ? 'light-scroll min-h-screen bg-[#F4F3EF] text-[#141413] [color-scheme:light]'
          : 'min-h-screen bg-[#0B0C0E] pb-16 text-zinc-100 [color-scheme:dark]'
      }
    >
      <TopModeHeader
        mode={mode}
        onModeChange={setMode}
        pendingTriageCount={pendingTriageCount}
        onResetDemoData={IS_DEMO_SANDBOX ? handleResetDemoData : undefined}
      />

      <main className="mx-auto max-w-[1600px] px-4 py-5 sm:px-6">
        {bannerError && (
          <div
            className={`no-print print-hide-when-manifest mb-4 flex items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
              isPortal
                ? 'border-rose-300 bg-rose-50 text-rose-900'
                : 'border-rose-500/40 bg-rose-500/15 text-rose-200'
            }`}
          >
            <div className="flex items-center gap-2">
              <AlertCircle
                className={`h-4 w-4 shrink-0 ${
                  isPortal ? 'text-rose-700' : 'text-rose-300'
                }`}
              />
              <span>{bannerError}</span>
            </div>
            <button
              type="button"
              onClick={() => setBannerError(null)}
              aria-label="Dismiss error"
              className={`rounded p-1 ${
                isPortal
                  ? 'text-rose-800 hover:bg-rose-100'
                  : 'text-rose-200 hover:bg-rose-500/20'
              }`}
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {mode === 'ops' ? (
          <OpsControlRoom
            key={`ops-${demoResetSeq}`}
            customers={customers}
            pendingBookingIds={pendingBookingIds}
            pendingTriageIds={pendingTriageIds}
            pendingAssetIds={pendingAssetIds}
            onBookingPending={handleBookingPending}
            onTriagePending={handleTriagePending}
            onAssetPending={handleAssetPending}
            onMetricsTriageCountChange={setPendingTriageCount}
            onBannerError={setBannerError}
          />
        ) : (
          <ClientPortal
            key={`portal-${demoResetSeq}`}
            customers={customers}
            onBannerError={setBannerError}
          />
        )}
      </main>
    </div>
  );
}

export default App;
