/**
 * 맵 뷰어 — 지도 + 레이어 토글 + 박격포 계산기 + (로그인 시) 관리자 편집.
 * 관리자 인증은 전용 라우트 없이 구석 자물쇠 아이콘 → AdminLoginModal로만 진입한다.
 */
import { useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router";
import { ArrowLeft, Lock, ShieldCheck } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { useMap, useMaps } from "../api/maps";
import { prefetchZoneHeatmaps, useZoneHeatmap } from "../api/zoneHeatmap";
import { usePublicSpawnPoints } from "../api/spawnPoints";
import { useMapUiStore } from "../stores/mapUiStore";
import { useAdminAuthStore } from "../stores/adminAuth.store";
import { LAYER_TYPE_GROUPS } from "../lib/spawnPointMeta";
import type { PixelPoint } from "../lib/geo";
import { MapCanvas } from "../components/map/MapCanvas";
import { MapTabBar } from "../components/map/MapTabBar";
import { LayerTogglePanel } from "../components/map/LayerTogglePanel";
import { MortarCalculatorPanel } from "../components/map/MortarCalculatorPanel";
import { AdminLoginModal } from "../components/map/AdminLoginModal";
import { AdminEditPanel } from "../components/map/AdminEditPanel";

export function MapViewerPage() {
  const { slug } = useParams<{ slug: string }>();
  const {
    data: map,
    isLoading: isMapLoading,
    isError: isMapError,
  } = useMap(slug);

  const layers = useMapUiStore((state) => state.layers);
  const mode = useMapUiStore((state) => state.mode);
  const setMode = useMapUiStore((state) => state.setMode);
  const registerMortarClick = useMapUiStore(
    (state) => state.registerMortarClick,
  );
  const setPendingAdminPoint = useMapUiStore(
    (state) => state.setPendingAdminPoint,
  );

  const showZoneHeatmap = useMapUiStore((state) => state.showZoneHeatmap);
  const storedPhase = useMapUiStore((state) => state.zonePhase);
  const setZonePhase = useMapUiStore((state) => state.setZonePhase);
  const queryClient = useQueryClient();
  const { data: maps } = useMaps();
  const { data: heatmap } = useZoneHeatmap(map?.slug);
  const maxPhase = heatmap?.phases.length ?? 0;
  // 맵 전환 직후 한 프레임이라도 phase > max면 전 오버레이가 투명해지므로 렌더 시점에 clamp
  const zonePhase = Math.max(1, Math.min(storedPhase, maxPhase));

  // 현재 맵 로드 후 나머지 맵을 선로딩해 맵 탭 전환 시 대기 없게 한다.
  useEffect(() => {
    if (heatmap === undefined || !maps) return;
    prefetchZoneHeatmaps(
      queryClient,
      maps.map((m) => m.slug).filter((s) => s !== slug),
    );
  }, [heatmap, maps, slug, queryClient]);

  // 맵마다 페이즈 수가 달라 전환 시 현재 페이즈를 새 범위로 clamp
  useEffect(() => {
    if (maxPhase > 0)
      setZonePhase(useMapUiStore.getState().zonePhase, maxPhase);
  }, [maxPhase, setZonePhase]);

  useEffect(() => {
    if (!showZoneHeatmap || maxPhase === 0) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target as HTMLElement;
      // 체크박스·슬라이더는 클릭 뒤에도 포커스가 남으므로 글자 입력용 요소만 제외
      const typing =
        t.isContentEditable ||
        /^(TEXTAREA|SELECT)$/.test(t.tagName) ||
        (t instanceof HTMLInputElement &&
          !/^(checkbox|radio|range|button)$/.test(t.type));
      if (typing) return;
      if (/^[1-9]$/.test(e.key)) setZonePhase(Number(e.key), maxPhase);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showZoneHeatmap, maxPhase, setZonePhase]);

  const token = useAdminAuthStore((state) => state.token);
  const logout = useAdminAuthStore((state) => state.logout);
  const [isLoginModalOpen, setLoginModalOpen] = useState(false);

  const activeTypes = useMemo(
    () =>
      (
        Object.keys(LAYER_TYPE_GROUPS) as (keyof typeof LAYER_TYPE_GROUPS)[]
      ).flatMap((key) => (layers[key] ? LAYER_TYPE_GROUPS[key] : [])),
    [layers],
  );

  const { data: spawnPoints = [], isLoading: isSpawnPointsLoading } =
    usePublicSpawnPoints(map?.slug, activeTypes);

  function handleMapClick(point: PixelPoint) {
    if (mode === "mortar") registerMortarClick(point);
    if (mode === "admin-edit") setPendingAdminPoint(point);
  }

  function handleLockClick() {
    if (!token) {
      setLoginModalOpen(true);
      return;
    }
    setMode(mode === "admin-edit" ? "view" : "admin-edit");
  }

  if (isMapLoading) {
    return <p className="p-10 text-sm text-sub">지도를 불러오는 중...</p>;
  }
  if (isMapError || !map) {
    return (
      <div className="p-10">
        <p className="text-sm text-marker-secret">
          지도를 불러오지 못했습니다.
        </p>
        <Link
          to="/"
          className="mt-2 inline-block text-sm text-accent underline"
        >
          메인으로 돌아가기
        </Link>
      </div>
    );
  }

  return (
    <div className="mx-auto flex h-[calc(100dvh-68px)] max-w-6xl flex-col px-6 py-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <Link to="/" className="text-sub hover:text-ink">
            <ArrowLeft size={18} />
          </Link>
          <h1 className="font-wordmark text-2xl text-ink">{map.name}</h1>
        </div>
        <button
          type="button"
          onClick={handleLockClick}
          title={token ? "관리자 편집 모드 전환" : "관리자 로그인"}
          className={`clip-corner-sm border p-2 transition-colors ${
            mode === "admin-edit"
              ? "border-accent bg-accent/15 text-accent"
              : "border-border bg-panel text-sub hover:text-ink"
          }`}
        >
          {token ? <ShieldCheck size={16} /> : <Lock size={16} />}
        </button>
      </div>

      <div className="mt-3">
        <MapTabBar />
      </div>

      <div className="mt-4 flex min-h-0 flex-1 flex-col gap-4 lg:flex-row">
        <div className="min-h-[420px] min-w-0 flex-1">
          <MapCanvas
            map={map}
            spawnPoints={spawnPoints}
            onPixelClick={handleMapClick}
            zoneHeatmap={
              showZoneHeatmap && heatmap
                ? { heatmap, phase: zonePhase }
                : undefined
            }
          />
        </div>
        <aside className="w-full shrink-0 overflow-y-auto lg:w-[280px]">
          <LayerTogglePanel
            spawnPoints={spawnPoints}
            isLoading={isSpawnPointsLoading}
            heatmap={heatmap}
          />
          <MortarCalculatorPanel map={map} />
          {token && mode === "admin-edit" && (
            <AdminEditPanel map={map} token={token} />
          )}
          {token && (
            <button
              type="button"
              onClick={logout}
              className="mt-4 w-full text-center text-xs text-sub hover:text-ink"
            >
              관리자 로그아웃
            </button>
          )}
        </aside>
      </div>

      <AdminLoginModal
        isOpen={isLoginModalOpen}
        onClose={() => setLoginModalOpen(false)}
      />
    </div>
  );
}
