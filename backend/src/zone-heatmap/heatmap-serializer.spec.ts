import type { ZoneHeatmap } from '@prisma/client';
import { serializeHeatmap } from './heatmap-serializer';

const row = (phase: number, fill: number): ZoneHeatmap =>
  ({
    mapSlug: 'erangel',
    phase,
    sampleCount: 40 + phase,
    grid: Buffer.alloc(4, fill),
    aggregatedAt: new Date('2026-11-24T00:00:00.000Z'),
  }) as ZoneHeatmap;

describe('serializeHeatmap', () => {
  it('phase 오름차순 + base64 grid', () => {
    const out = serializeHeatmap('erangel', [row(2, 7), row(1, 9)]);
    expect(out.mapSlug).toBe('erangel');
    expect(out.aggregatedAt).toBe('2026-11-24T00:00:00.000Z');
    expect(out.phases.map((p) => p.phase)).toEqual([1, 2]);
    expect(out.phases[0].sampleCount).toBe(41);
    expect([...Buffer.from(out.phases[0].grid, 'base64')]).toEqual([
      9, 9, 9, 9,
    ]);
  });

  it('rows가 비면 예외', () => {
    expect(() => serializeHeatmap('erangel', [])).toThrow();
  });
});
