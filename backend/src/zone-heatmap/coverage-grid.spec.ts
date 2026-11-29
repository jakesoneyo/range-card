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

  const CELL = 816000 / 256;
  const at = (g: Uint8Array, row: number, col: number) => g[row * 256 + col];
  const cell = (cm: number) => Math.floor(cm / CELL);

  it('x,y가 다른 원은 행=y, 열=x 위치에 찍힌다(전치 아님)', () => {
    const g = computeCoverageGrid([{ x: 100000, y: 700000, radius: 5000 }]);
    expect(at(g, cell(700000), cell(100000))).toBe(100);
    expect(at(g, cell(100000), cell(700000))).toBe(0);
  });

  it('칸 중심은 포함하고 칸 모서리 원은 네 이웃 칸 중심을 모두 제외한다', () => {
    const i = 100;
    const center = computeCoverageGrid([
      { x: (i + 0.5) * CELL, y: (i + 0.5) * CELL, radius: 1 },
    ]);
    expect(at(center, i, i)).toBe(100);

    const corner = computeCoverageGrid([
      { x: i * CELL, y: i * CELL, radius: 1 },
    ]);
    for (const [r, c] of [
      [i - 1, i - 1],
      [i - 1, i],
      [i, i - 1],
      [i, i],
    ]) {
      expect(at(corner, r, c)).toBe(0);
    }
  });

  it('맵 우하단 끝 원도 예외 없이 마지막 칸을 채운다', () => {
    const g = computeCoverageGrid([{ x: 816000, y: 816000, radius: 50000 }]);
    expect(at(g, 255, 255)).toBe(100);
  });

  it('3개 중 1개에만 든 칸은 33으로 반올림', () => {
    const g = computeCoverageGrid([
      { x: 100000, y: 100000, radius: 5000 },
      { x: 400000, y: 400000, radius: 5000 },
      { x: 700000, y: 700000, radius: 5000 },
    ]);
    expect(at(g, cell(100000), cell(100000))).toBe(33);

    const g2 = computeCoverageGrid([
      { x: 100000, y: 100000, radius: 5000 },
      { x: 100000, y: 100000, radius: 5000 },
      { x: 700000, y: 700000, radius: 5000 },
    ]);
    expect(at(g2, cell(100000), cell(100000))).toBe(67);
  });

  it('빈 입력이면 전부 0', () => {
    expect(computeCoverageGrid([]).every((v) => v === 0)).toBe(true);
  });

  it('encode→decode 라운드트립', () => {
    const g = computeCoverageGrid([{ x: 408000, y: 408000, radius: 100000 }]);
    expect(decodeGrid(encodeGrid(g))).toEqual(g);
  });
});
