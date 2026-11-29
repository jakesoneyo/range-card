/**
 * 자기장 히트맵 정적 파일 스키마·그리드 디코드·색칠. 백엔드 ZoneHeatmapFile과 같은 형태(코드 공유 불가라 복제).
 */
import { z } from "zod";

export const GRID_SIZE = 256;

export const ZoneHeatmapFileSchema = z.object({
  mapSlug: z.string(),
  aggregatedAt: z.string(),
  phases: z
    .array(
      z.object({
        phase: z.number().int(),
        sampleCount: z.number().int(),
        grid: z.string(),
      }),
    )
    .min(1),
});

export interface LoadedPhase {
  phase: number;
  sampleCount: number;
  grid: Uint8Array;
  imageUrl: string;
}

export interface LoadedHeatmap {
  aggregatedAt: string;
  phases: LoadedPhase[];
}

/** base64(gzip) → 원본 바이트. 별도 의존성 없이 브라우저 내장 DecompressionStream 사용. */
export async function decodeGrid(base64: string): Promise<Uint8Array> {
  const gz = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const stream = new Blob([gz])
    .stream()
    .pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * 커버리지 → RGBA. 0은 완전 투명, 나머지는 페이즈 내 최대값 대비 비율로 노랑→주황→빨강 램프에
 * alpha 0.45~0.8. 후반 페이즈는 절대값이 낮아도 그라디언트가 보이도록 상대 정규화한다.
 * 칸마다 계산하지 않도록 페이즈당 1회만 호출해 PNG로 구워 둔다.
 */
export function gridToRgba(grid: Uint8Array): Uint8ClampedArray {
  const out = new Uint8ClampedArray(grid.length * 4);
  const max = grid.reduce((m, v) => (v > m ? v : m), 0);
  grid.forEach((v, i) => {
    if (v === 0) return;
    const t = v / max;
    // 노랑(255,220,0) → 주황(255,140,0) → 빨강(230,30,30)
    const [r, g, b] =
      t < 0.5
        ? [255, 220 - 160 * t, 0]
        : [255 - 50 * (t - 0.5), 140 - 220 * (t - 0.5), 60 * (t - 0.5)];
    out.set([r, g, b, (0.45 + 0.35 * t) * 255], i * 4);
  });
  return out;
}
