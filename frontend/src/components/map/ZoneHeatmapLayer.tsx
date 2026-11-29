/**
 * 페이즈별 자기장 히트맵 오버레이. 모든 페이즈 ImageOverlay를 미리 마운트해 두고 opacity만 바꿔
 * 전환 시 재계산·네트워크·재생성이 없다. hover는 메모리 그리드를 O(1)로 조회하고,
 * hover 상태·배지를 이 컴포넌트 안에 가둬 셀이 바뀌어도 MapCanvas(마커 ~150개)가 리렌더되지 않게 한다.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ImageOverlay, useMapEvent } from "react-leaflet";
import { latLngToPixel } from "../../lib/geo";
import { GRID_SIZE, type LoadedHeatmap } from "../../lib/zoneHeatmap";

interface ZoneHover {
  percent: number;
  sampleCount: number;
}

/**
 * @param heatmap 로드된 페이즈별 그리드·PNG
 * @param phase 현재 표시 페이즈(1부터)
 * @param imageSizePx 지도 bounds와 같아야 셀(0,0)이 지도 좌상단에 맞는다
 */
export function ZoneHeatmapLayer({
  heatmap,
  phase,
  imageSizePx,
}: {
  heatmap: LoadedHeatmap;
  phase: number;
  imageSizePx: number;
}) {
  const [hover, setHover] = useState<ZoneHover | null>(null);
  // 참조가 바뀌면 ImageOverlay가 setBounds를 다시 호출하므로 hover 리렌더마다 새로 만들지 않는다
  const bounds = useMemo<[[number, number], [number, number]]>(
    () => [
      [0, 0],
      [imageSizePx, imageSizePx],
    ],
    [imageSizePx],
  );
  // 마지막 커서 셀 — 마우스가 멈춘 채 페이즈만 바뀌어도 배지를 갱신하려고 보관
  const cell = useRef<number | null>(null);

  const emit = useCallback(() => {
    const p = heatmap.phases.find((x) => x.phase === phase);
    setHover(
      p && cell.current !== null
        ? { percent: p.grid[cell.current], sampleCount: p.sampleCount }
        : null,
    );
  }, [heatmap, phase]);

  useEffect(emit, [emit]);

  useMapEvent("mousemove", (event) => {
    const { x, y } = latLngToPixel(event.latlng, imageSizePx);
    const cx = Math.floor((x / imageSizePx) * GRID_SIZE);
    const cy = Math.floor((y / imageSizePx) * GRID_SIZE);
    const inside = cx >= 0 && cx < GRID_SIZE && cy >= 0 && cy < GRID_SIZE;
    const next = inside ? cy * GRID_SIZE + cx : null;
    if (next === cell.current) return;
    cell.current = next;
    emit();
  });
  useMapEvent("mouseout", () => {
    cell.current = null;
    emit();
  });

  return (
    <>
      {heatmap.phases.map((p) => (
        <ImageOverlay
          key={p.phase}
          url={p.imageUrl}
          bounds={bounds}
          opacity={p.phase === phase ? 1 : 0}
        />
      ))}
      {hover && (
        <div className="pointer-events-none absolute bottom-3 left-3 z-[1000] border border-border bg-panel/90 px-2 py-1 text-xs text-ink">
          이 지점 {hover.percent}% · {hover.sampleCount}판
        </div>
      )}
    </>
  );
}
