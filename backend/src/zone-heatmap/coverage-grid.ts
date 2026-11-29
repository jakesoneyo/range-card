// 원 여러 개를 격자에 겹쳐 "칸 중심이 원 안에 든 비율(%)" 그리드로 만들고 gzip 직렬화한다.
import { gunzipSync, gzipSync } from 'zlib';
import { GRID_SIZE, MAP_SIZE_CM } from './zone-map';

/**
 * 원 집합의 칸별 커버리지(0~100)를 계산한다. 행 우선(y * gridSize + x), y는 위→아래.
 * 원마다 바운딩박스 칸만 순회해 전체 격자 × 원 수 비용을 피한다.
 * @returns 길이 gridSize², 빈 입력이면 전부 0
 */
export function computeCoverageGrid(
  circles: { x: number; y: number; radius: number }[],
  gridSize = GRID_SIZE,
  mapSizeCm = MAP_SIZE_CM,
): Uint8Array {
  const cellCm = mapSizeCm / gridSize;
  const counts = new Uint32Array(gridSize * gridSize);
  const clamp = (i: number) => Math.min(gridSize - 1, Math.max(0, i));

  for (const { x, y, radius } of circles) {
    const x0 = clamp(Math.floor((x - radius) / cellCm));
    const x1 = clamp(Math.floor((x + radius) / cellCm));
    const y0 = clamp(Math.floor((y - radius) / cellCm));
    const y1 = clamp(Math.floor((y + radius) / cellCm));
    for (let gy = y0; gy <= y1; gy++) {
      for (let gx = x0; gx <= x1; gx++) {
        if (
          Math.hypot((gx + 0.5) * cellCm - x, (gy + 0.5) * cellCm - y) <= radius
        ) {
          counts[gy * gridSize + gx]++;
        }
      }
    }
  }

  const total = circles.length;
  const grid = new Uint8Array(counts.length);
  if (total > 0) {
    for (let i = 0; i < counts.length; i++) {
      grid[i] = Math.round((counts[i] * 100) / total);
    }
  }
  return grid;
}

/** DB 저장용으로 그리드를 gzip 압축한다(대부분 0이라 압축률이 높다). */
export function encodeGrid(grid: Uint8Array): Buffer {
  return gzipSync(grid);
}

/** {@link encodeGrid}의 역변환. */
export function decodeGrid(buf: Buffer): Uint8Array {
  return new Uint8Array(gunzipSync(buf));
}
