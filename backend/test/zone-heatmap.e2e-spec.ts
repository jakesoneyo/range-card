import { execSync } from 'child_process';
import { mkdtemp, readdir, readFile, rm } from 'fs/promises';
import type { Server } from 'http';
import { tmpdir } from 'os';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import {
  PostgreSqlContainer,
  StartedPostgreSqlContainer,
} from '@testcontainers/postgresql';
import { PrismaClient } from '@prisma/client';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PubgApiClient } from '../src/player-stats/pubg-api.client';
import { ZoneAggregatorService } from '../src/zone-heatmap/zone-aggregator.service';
import { ZoneCollectorService } from '../src/zone-heatmap/zone-collector.service';

const MIRAMAR_IDS = Array.from({ length: 31 }, (_, i) => `mir-${i}`);
const ALL_IDS = [...MIRAMAR_IDS, 'eran-official', 'tele-fail'];

/** phase마다 서로 다른 흰 원을 담은 LogGameStatePeriodic 이벤트 열. */
const telemetryWithPhases = (phases: number) =>
  Array.from({ length: phases }, (_, i) => ({
    _T: 'LogGameStatePeriodic',
    gameState: {
      poisonGasWarningPosition: { x: 400_000, y: 400_000 },
      poisonGasWarningRadius: 100_000 / (i + 1),
    },
  }));

/** 외부 PUBG API 스텁: steam만 ID를 돌려주고 kakao는 빈 목록. */
const pubgStub = {
  getSampleMatchIds: (shard: string) =>
    Promise.resolve(shard === 'steam' ? ALL_IDS : []),
  getMatchSummary: (_shard: string, matchId: string) =>
    Promise.resolve({
      matchId,
      matchType: matchId === 'eran-official' ? 'official' : 'competitive',
      mapName: matchId === 'eran-official' ? 'Baltic_Main' : 'Desert_Main',
      createdAt: new Date('2026-11-20T00:00:00Z'),
      telemetryUrl: `https://telemetry/${matchId}`,
    }),
  getTelemetry: (url: string) => {
    const id = url.split('/').pop()!;
    if (id === 'tele-fail') return Promise.reject(new Error('telemetry down'));
    return Promise.resolve(telemetryWithPhases(id === 'mir-0' ? 3 : 2));
  },
};

/** 수집 → 집계 → 읽기 API → 정적 파일 발행 전체 흐름을 실제 Postgres 위에서 검증한다. */
describe('Zone heatmap pipeline (e2e, Testcontainers Postgres)', () => {
  let container: StartedPostgreSqlContainer;
  let app: INestApplication;
  let httpServer: Server;
  let prisma: PrismaClient;
  let outDir: string;

  beforeAll(async () => {
    container = await new PostgreSqlContainer('postgres:16-alpine').start();
    process.env.DATABASE_URL = container.getConnectionUri();
    process.env.JWT_SECRET ??= 'test-secret';
    process.env.ZONE_SAMPLES_INTERVAL_MS = '0';
    process.env.ZONE_RETRY_BASE_MS = '0';
    execSync('npx prisma migrate deploy', {
      cwd: __dirname + '/..',
      env: { ...process.env },
      stdio: 'inherit',
    });
    prisma = new PrismaClient();
    outDir = await mkdtemp(join(tmpdir(), 'heatmaps-'));

    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(PubgApiClient)
      .useValue(pubgStub)
      .compile();
    app = moduleRef.createNestApplication();
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    httpServer = app.getHttpServer() as Server;
  }, 90_000);

  afterAll(async () => {
    await app?.close();
    await prisma?.$disconnect();
    await container?.stop();
    if (outDir) await rm(outDir, { recursive: true, force: true });
  });

  let miramarBody: unknown;

  it('수집을 2회 돌려도 31판만 저장되고 실패 매치는 행이 없다', async () => {
    const collector = app.get(ZoneCollectorService);
    await collector.collect({ days: 1 });
    await collector.collect({ days: 1 });
    expect(await prisma.zoneMatch.count()).toBe(31);
    expect(
      await prisma.zoneMatch.count({ where: { matchId: 'tele-fail' } }),
    ).toBe(0);
  });

  it('집계는 30판 이상인 miramar phase 1·2만 저장한다', async () => {
    const counts = await app.get(ZoneAggregatorService).aggregateAll();
    expect(counts).toEqual({ erangel: 0, miramar: 2, rondo: 0, taego: 0 });
    const rows = await prisma.zoneHeatmap.findMany();
    expect(rows.map((r) => `${r.mapSlug}:${r.phase}`).sort()).toEqual([
      'miramar:1',
      'miramar:2',
    ]);
  });

  let etag: string;

  it('GET miramar는 200 + ETag + phases [1, 2], sampleCount 31', async () => {
    const res = await request(httpServer)
      .get('/maps/miramar/zone-heatmap')
      .expect(200);
    const body = res.body as {
      phases: { phase: number; sampleCount: number }[];
    };
    expect(body.phases.map((p) => p.phase)).toEqual([1, 2]);
    expect(body.phases[0].sampleCount).toBe(31);
    expect(res.headers['cache-control']).toBe('public, max-age=86400');
    etag = res.headers['etag'];
    expect(etag).toMatch(/^"\d+"$/);
    miramarBody = res.body;
  });

  it('If-None-Match가 일치하면 본문 없는 304', async () => {
    const res = await request(httpServer)
      .get('/maps/miramar/zone-heatmap')
      .set('If-None-Match', etag)
      .expect(304);
    expect(res.headers['etag']).toBe(etag);
    expect(res.headers['cache-control']).toBe('public, max-age=86400');
    expect(res.text).toBeFalsy();
  });

  it('집계 없는 맵은 404, 대상 외 slug는 400', async () => {
    await request(httpServer).get('/maps/erangel/zone-heatmap').expect(404);
    await request(httpServer).get('/maps/sanhok/zone-heatmap').expect(400);
  });

  it('정적 파일은 집계가 있는 맵(miramar.json)만 만들고 API body와 같다', async () => {
    const written = await app
      .get(ZoneAggregatorService)
      .writeStaticFiles(outDir);
    expect(written).toEqual(['miramar']);
    expect(await readdir(outDir)).toEqual(['miramar.json']);
    expect(
      JSON.parse(await readFile(join(outDir, 'miramar.json'), 'utf8')),
    ).toEqual(miramarBody);
  });
});
