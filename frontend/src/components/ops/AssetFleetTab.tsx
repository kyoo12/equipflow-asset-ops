import { CheckCircle2, Loader2, MapPin, Wrench } from 'lucide-react';
import type {
  AssetCategory,
  AssetConditionStatus,
  AssetDto,
} from '../../types/api';
import {
  ASSET_CATEGORY_LABELS,
  formatDateTimeUtc,
  formatEur,
  formatStatusLabel,
  getAssetConditionBadgeClass,
  getAssetConditionDotClass,
} from '../../utils/format';
import { CategorySchematicSvg } from '../common/CategorySchematicSvg';

interface AssetFleetTabProps {
  assets: AssetDto[];
  categoryFilter: AssetCategory | '';
  conditionFilter: AssetConditionStatus | '';
  onCategoryFilterChange: (category: AssetCategory | '') => void;
  onConditionFilterChange: (condition: AssetConditionStatus | '') => void;
  onReleaseHold: (assetId: number) => void;
  pendingAssetIds: Set<number>;
}

const CATEGORY_OPTIONS: Array<{ value: AssetCategory | ''; label: string }> = [
  { value: '', label: 'All Categories' },
  { value: 'OPTICS', label: 'Optics' },
  { value: 'LIGHTING', label: 'Lighting' },
  { value: 'POWER', label: 'Power' },
  { value: 'MEASUREMENT', label: 'Measurement' },
  { value: 'RIGGING', label: 'Rigging' },
];

const CONDITION_OPTIONS: Array<{ value: AssetConditionStatus | ''; label: string }> = [
  { value: '', label: 'All Conditions' },
  { value: 'READY', label: 'Ready' },
  { value: 'OUT_ON_RENTAL', label: 'Out on Rental' },
  { value: 'IN_INSPECTION', label: 'In Inspection' },
  { value: 'MAINTENANCE_HOLD', label: 'Maintenance Hold' },
];

export function AssetFleetTab({
  assets,
  categoryFilter,
  conditionFilter,
  onCategoryFilterChange,
  onConditionFilterChange,
  onReleaseHold,
  pendingAssetIds,
}: AssetFleetTabProps) {
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
        <div className="flex flex-wrap items-center gap-1.5">
          {CATEGORY_OPTIONS.map((opt) => (
            <button
              key={opt.value || 'ALL_CAT'}
              type="button"
              onClick={() => onCategoryFilterChange(opt.value)}
              className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                categoryFilter === opt.value
                  ? 'border-[#D99B52]/50 bg-zinc-850 text-zinc-100'
                  : 'border-white/[0.07] bg-zinc-950 text-zinc-300 hover:border-white/[0.16] hover:text-zinc-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        <select
          value={conditionFilter}
          onChange={(e) =>
            onConditionFilterChange(e.target.value as AssetConditionStatus | '')
          }
          aria-label="Filter assets by condition status"
          className="rounded-lg border border-zinc-800 bg-zinc-950 px-3 py-2 text-xs text-zinc-200 focus:border-amber-500/60 focus:outline-none"
        >
          {CONDITION_OPTIONS.map((opt) => (
            <option key={opt.value || 'ALL_COND'} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      {assets.length === 0 ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-900 px-6 py-16 text-center">
          <p className="text-sm font-medium text-zinc-300">
            No serialized equipment units match the active filters
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
          {assets.map((asset) => {
            const isPending = pendingAssetIds.has(asset.id);
            const isHold = asset.conditionStatus === 'MAINTENANCE_HOLD';

            return (
              <article
                key={asset.id}
                className={`flex flex-col justify-between rounded-xl border bg-zinc-900 p-4 transition-colors ${
                  isHold
                    ? 'border-rose-500/40'
                    : 'border-zinc-800 hover:border-zinc-700'
                }`}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <span className="rounded border border-white/[0.09] bg-zinc-950 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-zinc-100">
                      {asset.assetTag}
                    </span>
                    <span
                      className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono text-[10px] font-medium ${getAssetConditionBadgeClass(
                        asset.conditionStatus,
                      )}`}
                    >
                      <span className={`h-1.5 w-1.5 rounded-full ${getAssetConditionDotClass(asset.conditionStatus)}`} />
                      {formatStatusLabel(asset.conditionStatus)}
                    </span>
                  </div>

                  <div className="mt-3 flex items-center justify-between rounded-lg border border-white/[0.07] bg-zinc-850 px-3 py-2.5">
                    <CategorySchematicSvg category={asset.category} className="h-11 w-20 text-zinc-200" />
                    <div className="text-right font-mono text-[10px]">
                      <div className="uppercase tracking-[0.08em] text-zinc-400">{ASSET_CATEGORY_LABELS[asset.category]}</div>
                      <div className="mt-0.5 text-zinc-300">{asset.skuCode}</div>
                    </div>
                  </div>

                  <h3 className="mt-3 text-sm font-semibold text-zinc-100">
                    {asset.name}
                  </h3>

                  <div className="mt-2 space-y-1 font-mono text-[11px] tabular-nums text-zinc-400">
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-500">Serial:</span>
                      <span className="text-zinc-200">{asset.serialNumber}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-500">SKU:</span>
                      <span className="text-zinc-300">{asset.skuCode}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-500">Category:</span>
                      <span className="text-zinc-300">
                        {ASSET_CATEGORY_LABELS[asset.category]}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-zinc-500">Zone:</span>
                      <span className="inline-flex items-center gap-1 text-zinc-300">
                        <MapPin className="h-3 w-3 text-zinc-500" />
                        {asset.warehouseZone}
                      </span>
                    </div>
                  </div>

                  {asset.maintenanceNote && (
                    <div className="mt-3 rounded-lg border border-rose-500/30 bg-rose-500/5 p-2.5 text-[11px] text-rose-200">
                      <div className="flex items-center gap-1.5 font-medium text-rose-300">
                        <Wrench className="h-3 w-3" />
                        <span>Hold Note</span>
                      </div>
                      <p className="mt-1 text-rose-200/90">{asset.maintenanceNote}</p>
                    </div>
                  )}
                </div>

                <div className="mt-4 border-t border-zinc-800 pt-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="block text-[10px] uppercase tracking-wider text-zinc-500">
                        Daily Rate
                      </span>
                      <span className="font-mono text-sm font-semibold tabular-nums text-zinc-100">
                        {formatEur(asset.dailyRateEur)}
                      </span>
                    </div>

                    {isHold ? (
                      <button
                        type="button"
                        disabled={isPending}
                        onClick={() => onReleaseHold(asset.id)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-[#D99B52] px-3 py-1.5 text-xs font-semibold text-zinc-950 transition-colors hover:bg-[#E3AA66] disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {isPending ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        <span>Release Hold</span>
                      </button>
                    ) : (
                      <span className="font-mono text-[10px] tabular-nums text-zinc-500">
                        Updated {formatDateTimeUtc(asset.updatedAt).slice(0, 16)}
                      </span>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
