// DB의 ZoneHeatmap 행들을 프론트 응답 형태(JSON, grid는 base64)로 변환한다.
import type { ZoneHeatmap } from '@prisma/client';
import type { MapSlug } from './zone-map';

export interface ZoneHeatmapFile {
  mapSlug: MapSlug;
  aggregatedAt: string;
  phases: { phase: number; sampleCount: number; grid: string }[];
}

/**
 * 한 맵의 페이즈 행들을 phase 오름차순 응답으로 직렬화한다.
 * grid는 DB에서 gzip 바이트 그대로 base64로 내보내 프론트가 풀어 쓴다.
 * @param rows 같은 집계 배치의 행들(aggregatedAt이 공통)
 * @throws Error rows가 비어 있을 때 — 데이터 있는 맵만 직렬화해야 한다
 */
export function serializeHeatmap(
  mapSlug: MapSlug,
  rows: ZoneHeatmap[],
): ZoneHeatmapFile {
  if (rows.length === 0)
    throw new Error(`${mapSlug}: 직렬화할 히트맵 행이 없음`);
  return {
    mapSlug,
    aggregatedAt: rows[0].aggregatedAt.toISOString(),
    phases: [...rows]
      .sort((a, b) => a.phase - b.phase)
      .map((r) => ({
        phase: r.phase,
        sampleCount: r.sampleCount,
        grid: Buffer.from(r.grid).toString('base64'),
      })),
  };
}
