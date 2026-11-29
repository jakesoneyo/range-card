/**
 * react-leaflet + L.CRS.Simple 기반 맵 뷰어. 8192px 원본을 5단 타일 피라미드(z=0..4)로 미리 잘라
 * (`tools/make-map-tiles.py`, `public/maps/tiles/<slug>/{z}/{x}_{y}.webp`) 단일 TileLayer 하나로 그린다.
 * zoomOffset=2라서 Leaflet 줌 -2..2가 타일 레벨 0..4에 1:1로 대응 — 줌마다 화면 해상도에 맞는
 * 레벨만 요청해 축소 시 요청 폭증과 업스케일 번짐이 없다. 줌 2(=8192px)가 원본 해상도라 maxZoom=2로 캡.
 */
import { useState } from "react";
import { MapContainer, TileLayer, useMapEvent } from "react-leaflet";
import L, { CRS } from "leaflet";
import { latLngToPixel, type PixelPoint } from "../../lib/geo";
import type { MapEntity, SpawnPoint } from "../../lib/schemas";
import { useMapUiStore } from "../../stores/mapUiStore";
import { SpawnPointMarker } from "./SpawnPointMarker";
import { GridOverlay } from "./GridOverlay";
import { ZoneHeatmapLayer, type ZoneHover } from "./ZoneHeatmapLayer";
import type { LoadedHeatmap } from "../../lib/zoneHeatmap";

function ClickHandler({
  imageSizePx,
  onPixelClick,
}: {
  imageSizePx: number;
  onPixelClick: (point: PixelPoint) => void;
}) {
  useMapEvent("click", (event) => {
    onPixelClick(latLngToPixel(event.latlng, imageSizePx));
  });
  return null;
}

export function MapCanvas({
  map,
  spawnPoints,
  onPixelClick,
  zoneHeatmap,
}: {
  map: MapEntity;
  spawnPoints: SpawnPoint[];
  onPixelClick?: (point: PixelPoint) => void;
  zoneHeatmap?: { heatmap: LoadedHeatmap; phase: number };
}) {
  const showGrid = useMapUiStore((state) => state.showGrid);
  const [hover, setHover] = useState<ZoneHover | null>(null);
  // 정사각형 맵이라 y축 반전 여부와 무관하게 바운딩박스 자체는 [0, imageSizePx]^2로 동일.
  const bounds: L.LatLngBoundsExpression = [
    [0, 0],
    [map.imageSizePx, map.imageSizePx],
  ];
  return (
    <div className="relative h-full w-full overflow-hidden border border-border">
      <MapContainer
        crs={CRS.Simple}
        bounds={bounds}
        maxBounds={bounds}
        maxBoundsViscosity={0.8}
        minZoom={-2}
        maxZoom={2}
        // 정수 단위로만 줌 레벨을 스냅하면(기본값) fitBounds가 계산한 "꽉 채우는" 줌이
        // 한 단계 아래로 내림되어 이미지가 뷰포트 가운데 작게 뜨는 문제가 생긴다.
        // 0.25 단위로 더 세밀하게 스냅해서 실제로 꽉 차게 맞춘다.
        zoomSnap={0.25}
        zoomDelta={0.5}
        scrollWheelZoom
        className="h-full w-full bg-panel-2"
        attributionControl={false}
      >
        <TileLayer
          url={`/maps/tiles/${map.slug}/{z}/{x}_{y}.webp`}
          tileSize={256}
          zoomOffset={2}
          minZoom={-2}
          maxNativeZoom={2}
          bounds={bounds}
          noWrap
        />
        {onPixelClick && (
          <ClickHandler
            imageSizePx={map.imageSizePx}
            onPixelClick={onPixelClick}
          />
        )}
        {zoneHeatmap && (
          <ZoneHeatmapLayer
            heatmap={zoneHeatmap.heatmap}
            phase={zoneHeatmap.phase}
            imageSizePx={map.imageSizePx}
            onHover={setHover}
          />
        )}
        {spawnPoints.map((spawnPoint) => (
          <SpawnPointMarker
            key={spawnPoint.id}
            spawnPoint={spawnPoint}
            imageSizePx={map.imageSizePx}
          />
        ))}
        {showGrid && <GridOverlay imageSizePx={map.imageSizePx} />}
      </MapContainer>
      {zoneHeatmap && hover && (
        <div
          role="status"
          className="pointer-events-none absolute bottom-3 left-3 z-[1000] border border-border bg-panel/90 px-2 py-1 text-xs text-ink"
        >
          이 지점 {hover.percent}% · {hover.sampleCount}판
        </div>
      )}
    </div>
  );
}
