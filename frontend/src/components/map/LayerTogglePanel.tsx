/**
 * 우측 레이어 토글 사이드바 — 고정차량/고정보트/비밀의 방·지하벙커 체크박스 +
 * 박격포 계산기 모드 스위치. 사이드바 배경엔 미세한 대각선 그라디언트(panel-2 → 어두운 톤).
 */
import {
  CarFront,
  Anchor,
  KeyRound,
  Warehouse,
  Plane,
  Fuel,
  Crosshair,
  Grid3x3,
  Flame,
} from "lucide-react";
import { useMapUiStore, type LayerToggles } from "../../stores/mapUiStore";
import type { SpawnPoint } from "../../lib/schemas";
import { LAYER_LABELS, LAYER_TYPE_GROUPS } from "../../lib/spawnPointMeta";
import { LayerEmptyState } from "./LayerEmptyState";
import type { LoadedHeatmap } from "../../lib/zoneHeatmap";
import { Panel } from "../ui/Panel";

// 지도 마커 아이콘(SpawnPointMarker)과 동일한 세트로 통일 — 비밀의 방/지하벙커는
// 둘 다 "열쇠로 들어간다"는 같은 설정이라 KeyRound 하나로 묶는다. 차고집은 지도 마커에선
// CarFront(점선 테두리)를 재사용하지만, 사이드바에서는 고정차량과 시각적으로 헷갈리지
// 않도록 Warehouse를 쓴다. 글라이더는 Plane, 주유소는 Fuel — 둘 다 직관적으로 매칭되는
// 아이콘이 있어 별도 대체 로직 없이 그대로 사용.
const LAYER_ICONS: Record<keyof LayerToggles, typeof CarFront> = {
  vehicleFixed: CarFront,
  boatFixed: Anchor,
  secretBunker: KeyRound,
  garageHouse: Warehouse,
  glider: Plane,
  gasStation: Fuel,
};

const LAYER_KEYS = Object.keys(LAYER_TYPE_GROUPS) as (keyof LayerToggles)[];

export function LayerTogglePanel({
  spawnPoints,
  isLoading,
  heatmap,
}: {
  spawnPoints: SpawnPoint[];
  isLoading: boolean;
  /** undefined = 로딩 중, null = 해당 맵 집계 없음. */
  heatmap: LoadedHeatmap | null | undefined;
}) {
  const layers = useMapUiStore((state) => state.layers);
  const toggleLayer = useMapUiStore((state) => state.toggleLayer);
  const showGrid = useMapUiStore((state) => state.showGrid);
  const toggleGrid = useMapUiStore((state) => state.toggleGrid);
  const showZoneHeatmap = useMapUiStore((state) => state.showZoneHeatmap);
  const toggleZoneHeatmap = useMapUiStore((state) => state.toggleZoneHeatmap);
  const storedPhase = useMapUiStore((state) => state.zonePhase);
  const zonePhase = Math.max(
    1,
    Math.min(storedPhase, heatmap?.phases.length ?? 1),
  );
  const setZonePhase = useMapUiStore((state) => state.setZonePhase);
  const mode = useMapUiStore((state) => state.mode);
  const setMode = useMapUiStore((state) => state.setMode);

  return (
    <Panel className="bg-gradient-to-br from-panel-2 to-bg p-4">
      <h2 className="font-wordmark text-sm text-sub">레이어</h2>
      <ul className="mt-3 space-y-3">
        {LAYER_KEYS.map((key) => {
          const Icon = LAYER_ICONS[key];
          const label = LAYER_LABELS[key];
          const types = LAYER_TYPE_GROUPS[key];
          const checked = layers[key];
          const count = spawnPoints.filter((sp) =>
            types.includes(sp.type),
          ).length;
          return (
            <li key={key}>
              <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggleLayer(key)}
                  className="accent-accent h-4 w-4"
                />
                <Icon size={16} className="text-sub" />
                {label}
              </label>
              {checked && !isLoading && count === 0 && (
                <div className="mt-1 pl-6">
                  <LayerEmptyState layerLabel={label} />
                </div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="mt-4 border-t border-border pt-4">
        <label className="flex cursor-pointer items-center gap-2 text-sm text-ink">
          <input
            type="checkbox"
            checked={showGrid}
            onChange={toggleGrid}
            className="accent-accent h-4 w-4"
          />
          <Grid3x3 size={16} className="text-sub" />
          그리드(A1~H8)
        </label>
        <label
          className={`mt-3 flex items-center gap-2 text-sm text-ink ${heatmap ? "cursor-pointer" : "opacity-50"}`}
        >
          <input
            type="checkbox"
            checked={showZoneHeatmap && Boolean(heatmap)}
            disabled={!heatmap}
            onChange={toggleZoneHeatmap}
            className="accent-accent h-4 w-4"
          />
          <Flame size={16} className="text-sub" />
          자기장 히트맵(경쟁전)
        </label>
        {heatmap === null && (
          <p className="mt-1 pl-6 text-xs text-sub">집계 준비중</p>
        )}
        {heatmap && showZoneHeatmap && (
          <div className="mt-2 pl-6">
            <div className="flex items-center gap-2">
              <input
                type="range"
                aria-label="자기장 페이즈"
                min={1}
                max={heatmap.phases.length}
                value={zonePhase}
                onChange={(e) =>
                  setZonePhase(Number(e.target.value), heatmap.phases.length)
                }
                className="accent-accent w-full"
              />
              <span className="w-12 shrink-0 text-xs text-ink">
                {zonePhase}페이즈
              </span>
            </div>
            <p className="mt-1 text-xs text-sub">
              경쟁전 {Math.max(...heatmap.phases.map((p) => p.sampleCount))}판 ·
              집계일 {heatmap.aggregatedAt.slice(0, 10)} · 색은 페이즈 내 상대값
            </p>
          </div>
        )}
      </div>

      <div className="mt-5 border-t border-border pt-4">
        <button
          type="button"
          onClick={() => setMode(mode === "mortar" ? "view" : "mortar")}
          className={`font-wordmark clip-corner-sm flex w-full items-center justify-center gap-2 border px-3 py-2 text-sm transition-colors ${
            mode === "mortar"
              ? "border-accent bg-accent/15 text-accent"
              : "border-border bg-panel text-sub hover:text-ink"
          }`}
        >
          <Crosshair size={16} />
          박격포 계산기
        </button>
      </div>
    </Panel>
  );
}
