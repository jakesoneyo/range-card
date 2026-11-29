// 일일 수집기 — PUBG 샘플 매치에서 경쟁전·4맵만 골라 텔레메트리의 페이즈별 흰 원을 DB에 저장한다.
import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { PrismaService } from '../prisma/prisma.service';
import { PubgApiClient } from '../player-stats/pubg-api.client';
import { PubgMatchSummary } from '../player-stats/pubg-api.types';
import { mapWithConcurrency, parseMs, sleep, withRetry } from './async-utils';
import { extractPhaseCircles } from './extract-circles';
import { MAP_SLUGS, MapSlug, toMapSlug } from './zone-map';

const SHARDS = ['steam', 'kakao'];
const META_CONCURRENCY = 30;
const TELEMETRY_CONCURRENCY = 6;
const DAY_MS = 86_400_000;

export interface CollectSummary {
  sampledIds: number;
  newCompetitive: number;
  savedByMap: Record<MapSlug, number>;
  failed: number;
}

@Injectable()
export class ZoneCollectorService {
  private readonly logger = new Logger(ZoneCollectorService.name);
  private readonly samplesIntervalMs: number;
  private readonly retryBaseMs: number;

  constructor(
    private readonly prisma: PrismaService,
    private readonly pubg: PubgApiClient,
    config: ConfigService,
  ) {
    this.samplesIntervalMs = parseMs(
      config.get<string | number>('ZONE_SAMPLES_INTERVAL_MS'),
      7000,
    );
    this.retryBaseMs = parseMs(
      config.get<string | number>('ZONE_RETRY_BASE_MS'),
      1000,
    );
  }

  /**
   * 최근 days일치 샘플을 훑어 신규 경쟁전 매치의 흰 원을 저장한다.
   * 멱등: 이미 저장된 matchId는 건너뛰고, 매치 1건은 한 트랜잭션이라 부분 저장이 없다.
   * 실패한 매치는 아무것도 쓰지 않으므로 다음 실행에서 samples에 남아 있으면 재시도된다.
   * @param opts.days 오늘(UTC) 기준 며칠 전까지 조회할지
   * @param opts.now 테스트용 기준 시각
   */
  async collect(opts: { days: number; now?: Date }): Promise<CollectSummary> {
    const now = opts.now ?? new Date();
    const midnight = Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
    );
    const summary: CollectSummary = {
      sampledIds: 0,
      newCompetitive: 0,
      savedByMap: Object.fromEntries(MAP_SLUGS.map((m) => [m, 0])) as Record<
        MapSlug,
        number
      >,
      failed: 0,
    };

    // 샤드 → 첫 발견 샤드 기록(메타 조회·저장에 필요)
    const shardById = new Map<string, string>();
    let first = true;
    for (let d = 1; d <= opts.days; d++) {
      for (const shard of SHARDS) {
        // samples만 레이트리밋 대상(분당 10회) — 호출 사이에만 간격을 둔다
        if (!first) await sleep(this.samplesIntervalMs);
        first = false;
        try {
          const ids = await this.pubg.getSampleMatchIds(
            shard,
            new Date(midnight - d * DAY_MS),
          );
          for (const id of ids)
            if (!shardById.has(id)) shardById.set(id, shard);
        } catch (err) {
          // 레이트리밋 포함 모든 실패는 해당 샤드·날짜만 건너뛴다(다음 실행에서 재조회됨)
          const date = new Date(midnight - d * DAY_MS)
            .toISOString()
            .slice(0, 10);
          this.logger.warn(
            `samples 실패 — ${shard} ${date} 건너뜀: ${err instanceof Error ? err.message : String(err)}`,
          );
        }
      }
    }
    summary.sampledIds = shardById.size;

    const known = await this.prisma.zoneMatch.findMany({
      where: { matchId: { in: [...shardById.keys()] } },
      select: { matchId: true },
    });
    const knownIds = new Set(known.map((k) => k.matchId));
    const newIds = [...shardById.keys()].filter((id) => !knownIds.has(id));

    const metas = await mapWithConcurrency(newIds, META_CONCURRENCY, (id) =>
      this.pubg.getMatchSummary(shardById.get(id)!, id),
    );
    const targets: { meta: PubgMatchSummary; slug: MapSlug; url: string }[] =
      [];
    for (const r of metas) {
      if (r.status === 'rejected') {
        summary.failed++;
        continue;
      }
      const slug = toMapSlug(r.value.mapName);
      const url = r.value.telemetryUrl;
      if (r.value.matchType === 'competitive' && slug && url) {
        targets.push({ meta: r.value, slug, url });
      }
    }
    summary.newCompetitive = targets.length;

    const saved = await mapWithConcurrency(
      targets,
      TELEMETRY_CONCURRENCY,
      async ({ meta, slug, url }) => {
        const events = await withRetry(
          () => this.pubg.getTelemetry(url),
          3,
          this.retryBaseMs,
        );
        const circles = extractPhaseCircles(events);
        if (circles.length === 0) return null;
        // 매치+원을 한 트랜잭션으로 — 중간 실패 시 부분 행이 남지 않는다
        await this.prisma.$transaction([
          this.prisma.zoneMatch.create({
            data: {
              matchId: meta.matchId,
              shard: shardById.get(meta.matchId)!,
              mapSlug: slug,
              playedAt: meta.createdAt,
            },
          }),
          this.prisma.zoneCircle.createMany({
            data: circles.map((c) => ({ matchId: meta.matchId, ...c })),
          }),
        ]);
        return slug;
      },
    );
    for (const r of saved) {
      if (r.status === 'rejected') {
        summary.failed++;
        this.logger.warn(
          `매치 저장 실패(다음 실행에서 재시도): ${String(r.reason)}`,
        );
      } else if (r.value) {
        summary.savedByMap[r.value]++;
      }
    }
    return summary;
  }
}
