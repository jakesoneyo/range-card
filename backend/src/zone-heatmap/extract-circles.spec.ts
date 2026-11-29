import { extractPhaseCircles } from './extract-circles';

const gs = (x: number, y: number, r: number) => ({
  _T: 'LogGameStatePeriodic',
  gameState: {
    poisonGasWarningPosition: { x, y, z: 0 },
    poisonGasWarningRadius: r,
  },
});

describe('extractPhaseCircles', () => {
  it('서로 다른 흰 원을 등장 순서대로 phase 1부터 매긴다', () => {
    const out = extractPhaseCircles([
      gs(0, 0, 0),
      gs(100, 200, 5000),
      gs(100, 200, 5000),
      gs(150, 250, 3000),
    ]);
    expect(out).toEqual([
      { phase: 1, x: 100, y: 200, radius: 5000 },
      { phase: 2, x: 150, y: 250, radius: 3000 },
    ]);
  });

  it('1cm 이내 미세 차이는 같은 원으로 본다', () => {
    expect(
      extractPhaseCircles([gs(100, 200, 5000), gs(100.4, 200.3, 5000.6)]),
    ).toHaveLength(1);
  });

  it('다른 이벤트·필드 누락 이벤트는 무시한다', () => {
    expect(
      extractPhaseCircles([
        { _T: 'LogPlayerKillV2' },
        { _T: 'LogGameStatePeriodic', gameState: {} },
        null,
      ]),
    ).toEqual([]);
  });

  it('직전 원과만 비교하므로 A,B,A는 3개', () => {
    expect(
      extractPhaseCircles([
        gs(100, 200, 5000),
        gs(500, 500, 3000),
        gs(100, 200, 5000),
      ]),
    ).toHaveLength(3);
  });

  it('반경이 같아도 위치만 바뀌면 새 원', () => {
    expect(
      extractPhaseCircles([gs(100, 200, 5000), gs(600, 200, 5000)]),
    ).toHaveLength(2);
  });

  it('NaN·Infinity 반경이나 y 누락 이벤트는 무시', () => {
    const noY = {
      _T: 'LogGameStatePeriodic',
      gameState: {
        poisonGasWarningPosition: { x: 1, z: 0 },
        poisonGasWarningRadius: 100,
      },
    };
    expect(
      extractPhaseCircles([gs(1, 1, NaN), gs(1, 1, Infinity), noY]),
    ).toEqual([]);
  });
});
