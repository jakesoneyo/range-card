import { computeCoverageGrid, decodeGrid, encodeGrid } from './coverage-grid';

describe('computeCoverageGrid', () => {
  it('맵 전체를 덮는 원 1개면 모든 칸 100', () => {
    const g = computeCoverageGrid([{ x: 408000, y: 408000, radius: 600000 }]);
    expect(g.length).toBe(256 * 256);
    expect(g.every((v) => v === 100)).toBe(true);
  });

  it('원 2개 중 1개에만 들어간 칸은 50', () => {
    const g = computeCoverageGrid([
      { x: 100000, y: 100000, radius: 20000 },
      { x: 700000, y: 700000, radius: 20000 },
    ]);
    const cell = (cm: number) => Math.floor(cm / (816000 / 256));
    expect(g[cell(100000) * 256 + cell(100000)]).toBe(50);
    expect(g[cell(408000) * 256 + cell(408000)]).toBe(0);
  });

  it('맵 경계 밖으로 걸친 원도 예외 없이 처리한다', () => {
    const g = computeCoverageGrid([{ x: 0, y: 0, radius: 50000 }]);
    expect(g[0]).toBe(100);
  });

  it('빈 입력이면 전부 0', () => {
    expect(computeCoverageGrid([]).every((v) => v === 0)).toBe(true);
  });

  it('encode→decode 라운드트립', () => {
    const g = computeCoverageGrid([{ x: 408000, y: 408000, radius: 100000 }]);
    expect(decodeGrid(encodeGrid(g))).toEqual(g);
  });
});
