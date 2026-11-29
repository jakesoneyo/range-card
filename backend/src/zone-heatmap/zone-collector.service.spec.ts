/**
 * ZoneCollectorService 단위 테스트 — 신규 ID 필터, 경쟁전·4맵 필터, 텔레메트리 실패 격리,
 * 샘플 날짜 계산, 레이트리밋 조합 스킵을 검증한다. 클라이언트·Prisma는 mock.
 */
import { ZoneCollectorService } from './zone-collector.service';
import {
  PubgApiError,
  PubgRateLimitedError,
} from '../player-stats/pubg-api.errors';

const NOW = new Date('2026-11-24T15:30:00Z');

/** 유효한 원 2개가 나오는 최소 텔레메트리 */
const TELEMETRY = [
  {
    _T: 'LogGameStatePeriodic',
    gameState: {
      poisonGasWarningPosition: { x: 100, y: 200 },
      poisonGasWarningRadius: 5000,
    },
  },
];

function meta(matchId: string, matchType: string, mapName: string) {
  return {
    matchId,
    matchType,
    mapName,
    createdAt: new Date('2026-11-23T10:00:00Z'),
    telemetryUrl: `https://t/${matchId}`,
  };
}

function build(existing: string[] = []) {
  const prisma = {
    zoneMatch: {
      findMany: jest
        .fn()
        .mockResolvedValue(existing.map((matchId) => ({ matchId }))),
      create: jest.fn((args: unknown) => args),
    },
    zoneCircle: { createMany: jest.fn((args: unknown) => args) },
    $transaction: jest.fn().mockResolvedValue([]),
  };
  const client = {
    getSampleMatchIds: jest.fn().mockResolvedValue([]),
    getMatchSummary: jest.fn(),
    getTelemetry: jest.fn().mockResolvedValue(TELEMETRY),
  };
  // 대기 시간 0 — 실제 대기 없이 테스트
  const config = { get: jest.fn().mockReturnValue(0) };
  const service = new ZoneCollectorService(
    prisma as never,
    client as never,
    config as never,
  );
  return { service, prisma, client };
}

describe('ZoneCollectorService', () => {
  it('이미 DB에 있는 matchId는 getMatchSummary를 호출하지 않는다', async () => {
    const { service, client } = build(['old']);
    client.getSampleMatchIds.mockResolvedValue(['old', 'new']);
    client.getMatchSummary.mockResolvedValue(
      meta('new', 'competitive', 'Desert_Main'),
    );
    await service.collect({ days: 1, now: NOW });
    expect(client.getMatchSummary).toHaveBeenCalledTimes(1);
    expect(client.getMatchSummary).toHaveBeenCalledWith('steam', 'new');
  });

  it('official·비대상 맵 매치는 저장하지 않는다', async () => {
    const { service, client, prisma } = build();
    client.getSampleMatchIds.mockImplementation((shard: string) =>
      Promise.resolve(shard === 'steam' ? ['a', 'b', 'c'] : []),
    );
    client.getMatchSummary.mockImplementation((_s: string, id: string) =>
      Promise.resolve(
        id === 'a'
          ? meta(id, 'official', 'Desert_Main')
          : id === 'b'
            ? meta(id, 'competitive', 'Savage_Main')
            : meta(id, 'competitive', 'Baltic_Main'),
      ),
    );
    const s = await service.collect({ days: 1, now: NOW });
    expect(client.getTelemetry).toHaveBeenCalledTimes(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(s.newCompetitive).toBe(1);
    expect(s.savedByMap.erangel).toBe(1);
  });

  it('텔레메트리가 3회 실패한 매치는 failed로 집계하고 나머지는 저장한다', async () => {
    const { service, client, prisma } = build();
    client.getSampleMatchIds.mockImplementation((shard: string) =>
      Promise.resolve(shard === 'steam' ? ['bad', 'good'] : []),
    );
    client.getMatchSummary.mockImplementation((_s: string, id: string) =>
      Promise.resolve(meta(id, 'competitive', 'Tiger_Main')),
    );
    client.getTelemetry.mockImplementation((url: string) =>
      url.endsWith('bad')
        ? Promise.reject(new Error('x'))
        : Promise.resolve(TELEMETRY),
    );
    const s = await service.collect({ days: 1, now: NOW });
    expect(s.failed).toBe(1);
    expect(s.savedByMap.taego).toBe(1);
    expect(prisma.$transaction).toHaveBeenCalledTimes(1);
    expect(client.getTelemetry).toHaveBeenCalledTimes(4); // bad 3회 + good 1회
  });

  it('days: 3이면 샤드 2 x 3일 = 6회 samples를 now 기준 1·2·3일 전 00:00Z로 호출한다', async () => {
    const { service, client } = build();
    await service.collect({ days: 3, now: NOW });
    expect(client.getSampleMatchIds).toHaveBeenCalledTimes(6);
    const starts = client.getSampleMatchIds.mock.calls.map(
      (c: [string, Date]) => `${c[0]} ${c[1].toISOString()}`,
    );
    expect(starts).toEqual(
      expect.arrayContaining([
        'steam 2026-11-23T00:00:00.000Z',
        'steam 2026-11-22T00:00:00.000Z',
        'steam 2026-11-21T00:00:00.000Z',
        'kakao 2026-11-23T00:00:00.000Z',
        'kakao 2026-11-22T00:00:00.000Z',
        'kakao 2026-11-21T00:00:00.000Z',
      ]),
    );
  });

  it('samples가 레이트리밋이면 그 조합만 건너뛰고 계속한다', async () => {
    const { service, client } = build();
    client.getSampleMatchIds
      .mockRejectedValueOnce(new PubgRateLimitedError())
      .mockResolvedValue(['m1']);
    client.getMatchSummary.mockResolvedValue(
      meta('m1', 'competitive', 'Desert_Main'),
    );
    const s = await service.collect({ days: 1, now: NOW });
    expect(client.getSampleMatchIds).toHaveBeenCalledTimes(2);
    expect(s.sampledIds).toBe(1);
  });

  it('samples가 일반 에러(PubgApiError·Error)여도 그 조합만 건너뛰고 계속한다', async () => {
    const { service, client } = build();
    client.getSampleMatchIds
      .mockRejectedValueOnce(new PubgApiError('500'))
      .mockRejectedValueOnce(new Error('network'))
      .mockResolvedValue(['m1']);
    client.getMatchSummary.mockResolvedValue(
      meta('m1', 'competitive', 'Desert_Main'),
    );
    const s = await service.collect({ days: 2, now: NOW });
    expect(client.getSampleMatchIds).toHaveBeenCalledTimes(4);
    expect(s.sampledIds).toBe(1);
  });

  it('트랜잭션에 zoneMatch.create·zoneCircle.createMany 데이터를 전달한다', async () => {
    const { service, client, prisma } = build();
    client.getSampleMatchIds.mockImplementation((shard: string) =>
      Promise.resolve(shard === 'kakao' ? ['m1'] : []),
    );
    client.getMatchSummary.mockResolvedValue(
      meta('m1', 'competitive', 'Desert_Main'),
    );
    await service.collect({ days: 1, now: NOW });
    expect(prisma.zoneMatch.create).toHaveBeenCalledWith({
      data: {
        matchId: 'm1',
        shard: 'kakao',
        mapSlug: 'miramar',
        playedAt: new Date('2026-11-23T10:00:00Z'),
      },
    });
    expect(prisma.zoneCircle.createMany).toHaveBeenCalledWith({
      data: [{ matchId: 'm1', phase: 1, x: 100, y: 200, radius: 5000 }],
    });
  });
});
