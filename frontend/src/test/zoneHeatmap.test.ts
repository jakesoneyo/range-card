/** 히트맵 디코드·색칠·스키마·404 로딩 검증. */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ZoneHeatmapFileSchema,
  decodeGrid,
  gridToRgba,
} from "../lib/zoneHeatmap";
import { loadZoneHeatmap } from "../api/zoneHeatmap";

describe("zoneHeatmap", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("decodeGrid는 gzip base64를 원본 바이트로 복원", async () => {
    const gz = new Blob([Uint8Array.of(0, 50, 100)])
      .stream()
      .pipeThrough(new CompressionStream("gzip"));
    const bytes = new Uint8Array(await new Response(gz).arrayBuffer());
    const b64 = btoa(String.fromCharCode(...bytes));
    expect(Array.from(await decodeGrid(b64))).toEqual([0, 50, 100]);
  });

  it("gridToRgba: 0은 alpha 0, 100은 alpha > 0", () => {
    const px = gridToRgba(Uint8Array.of(0, 100));
    expect(px[3]).toBe(0);
    expect(px[7]).toBeGreaterThan(0);
  });

  it("ZoneHeatmapFileSchema는 phases 누락 시 실패", () => {
    expect(
      ZoneHeatmapFileSchema.safeParse({ mapSlug: "miramar", aggregatedAt: "x" })
        .success,
    ).toBe(false);
  });

  it("정적 파일 404면 null", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 404 })),
    );
    expect(await loadZoneHeatmap("miramar")).toBeNull();
  });
});
