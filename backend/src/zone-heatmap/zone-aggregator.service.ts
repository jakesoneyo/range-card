// 월간 집계기 — 누적 ZoneCircle을 맵·페이즈별 커버리지 그리드(ZoneHeatmap)로 바꾸고 정적 JSON으로 발행한다.
import { Injectable } from '@nestjs/common';
import { mkdir, writeFile } from 'fs/promises';
import { join } from 'path';
import { PrismaService } from '../prisma/prisma.service';
import { computeCoverageGrid, encodeGrid } from './coverage-grid';
import { serializeHeatmap, ZoneHeatmapFile } from './heatmap-serializer';
import { MAP_SLUGS, MapSlug, MIN_SAMPLE_COUNT } from './zone-map';

@Injectable()
export class ZoneAggregatorService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * 모든 맵의 히트맵을 누적 원 전체로 다시 계산해 교체한다.
   * 맵 단위 트랜잭션(전체 삭제 후 삽입)이라 페이즈가 반쯤 갱신되거나 30판 미만으로
   * 떨어진 페이즈가 남지 않는다. 모든 페이즈가 미달이어도 삭제는 수행해 낡은 결과를 비운다.
   * 메모리를 아끼려고 맵 하나씩만 원을 적재한다.
   * @param now 이번 배치의 aggregatedAt(ETag 원천이라 모든 행에 동일하게 기록)
   * @returns 맵별 저장된 페이즈 수
   */
  async aggregateAll(now = new Date()): Promise<Record<MapSlug, number>> {
    const result = {} as Record<MapSlug, number>;
    for (const mapSlug of MAP_SLUGS) {
      const circles = await this.prisma.zoneCircle.findMany({
        where: { match: { mapSlug } },
        select: { phase: true, x: true, y: true, radius: true },
      });
      const byPhase = new Map<number, typeof circles>();
      for (const c of circles) {
        const list = byPhase.get(c.phase);
        if (list) list.push(c);
        else byPhase.set(c.phase, [c]);
      }
      const data = [...byPhase]
        .filter(([, list]) => list.length >= MIN_SAMPLE_COUNT)
        .map(([phase, list]) => ({
          mapSlug,
          phase,
          sampleCount: list.length,
          // Prisma Bytes 타입이 SharedArrayBuffer 가능성이 있는 Buffer를 거부해 복사본으로 변환
          grid: new Uint8Array(encodeGrid(computeCoverageGrid(list))),
          aggregatedAt: now,
        }));
      await this.prisma.$transaction([
        this.prisma.zoneHeatmap.deleteMany({ where: { mapSlug } }),
        this.prisma.zoneHeatmap.createMany({ data }),
      ]);
      result[mapSlug] = data.length;
    }
    return result;
  }

  /**
   * 한 맵의 저장된 히트맵을 응답/파일 공용 형태로 읽는다.
   * @returns 집계가 없으면 null
   */
  async findHeatmap(mapSlug: MapSlug): Promise<ZoneHeatmapFile | null> {
    const rows = await this.prisma.zoneHeatmap.findMany({ where: { mapSlug } });
    return rows.length ? serializeHeatmap(mapSlug, rows) : null;
  }

  /**
   * 프론트 CDN용 `<outDir>/<slug>.json`을 쓴다. 용량 절감을 위해 pretty-print하지 않는다.
   * @returns 파일을 쓴 맵(집계가 있는 맵만)
   */
  async writeStaticFiles(outDir: string): Promise<MapSlug[]> {
    await mkdir(outDir, { recursive: true });
    const written: MapSlug[] = [];
    for (const slug of MAP_SLUGS) {
      const file = await this.findHeatmap(slug);
      if (!file) continue;
      await writeFile(join(outDir, `${slug}.json`), JSON.stringify(file));
      written.push(slug);
    }
    return written;
  }
}
