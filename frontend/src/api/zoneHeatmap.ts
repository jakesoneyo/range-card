/**
 * 자기장 히트맵 정적 JSON 로딩 — 디코드 + 페이즈별 PNG 1회 생성 후 TanStack Query로 캐시.
 * 정적 파일이라 apiClient(백엔드) 대신 fetch 사용.
 */
import { useQuery, type QueryClient } from "@tanstack/react-query";
import {
  GRID_SIZE,
  ZoneHeatmapFileSchema,
  decodeGrid,
  gridToRgba,
  type LoadedHeatmap,
} from "../lib/zoneHeatmap";

/**
 * 정적 파일이 없으면(아직 집계 전인 맵) null, 그 외 실패는 throw.
 * SPA rewrite 때문에 없는 파일도 200 text/html로 오므로 JSON이 아닌 응답도 "없음"으로 본다.
 */
export async function loadZoneHeatmap(
  slug: string,
): Promise<LoadedHeatmap | null> {
  const res = await fetch(`/heatmaps/${slug}.json`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`히트맵 로드 실패: ${res.status}`);
  if (!res.headers.get("content-type")?.includes("json")) return null;
  const file = ZoneHeatmapFileSchema.parse(await res.json());
  const phases = await Promise.all(
    file.phases.map(async (p) => {
      const grid = await decodeGrid(p.grid);
      // 백엔드 GRID_SIZE와 어긋나면 ImageData가 모호한 에러를 내므로 여기서 명확히 실패시킨다
      if (grid.length !== GRID_SIZE ** 2) {
        throw new Error(`히트맵 그리드 크기 불일치: ${grid.length}`);
      }
      const canvas = new OffscreenCanvas(GRID_SIZE, GRID_SIZE);
      canvas
        .getContext("2d")!
        .putImageData(
          new ImageData(
            gridToRgba(grid) as ImageDataArray,
            GRID_SIZE,
            GRID_SIZE,
          ),
          0,
          0,
        );
      const blob = await canvas.convertToBlob({ type: "image/png" });
      // ponytail: blob URL 미해제 — 4맵 × ≤9페이즈 ≈ 36개 소형 PNG가 상한, 세션 내 누수 무시 가능
      return { ...p, grid, imageUrl: URL.createObjectURL(blob) };
    }),
  );
  return { aggregatedAt: file.aggregatedAt, phases };
}

const zoneHeatmapQuery = (slug: string) => ({
  queryKey: ["zone-heatmap", slug],
  queryFn: () => loadZoneHeatmap(slug),
  staleTime: 86_400_000,
  // 선로딩한 맵이 5분 뒤 GC되면 전환이 즉시가 아니게 되고 blob URL도 새로 쌓인다
  gcTime: Infinity,
});

export function useZoneHeatmap(slug: string | undefined) {
  return useQuery({ ...zoneHeatmapQuery(slug ?? ""), enabled: Boolean(slug) });
}

/** 맵 전환 시 대기 없도록 나머지 맵을 백그라운드 선로딩. */
export function prefetchZoneHeatmaps(
  queryClient: QueryClient,
  slugs: string[],
) {
  slugs.forEach(
    (slug) => void queryClient.prefetchQuery(zoneHeatmapQuery(slug)),
  );
}
