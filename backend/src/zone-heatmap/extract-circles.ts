// 매치 텔레메트리에서 페이즈별 흰 원(다음 자기장 목표)을 뽑아낸다.

export interface PhaseCircle {
  phase: number;
  x: number;
  y: number;
  radius: number;
}

type Circle = Omit<PhaseCircle, 'phase'>;

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null;

const isNum = (v: unknown): v is number =>
  typeof v === 'number' && Number.isFinite(v);

function toCircle(event: unknown): Circle | null {
  if (!isRecord(event) || event._T !== 'LogGameStatePeriodic') return null;
  const state = event.gameState;
  if (!isRecord(state)) return null;
  const pos = state.poisonGasWarningPosition;
  const radius = state.poisonGasWarningRadius;
  if (!isRecord(pos) || !isNum(pos.x) || !isNum(pos.y) || !isNum(radius)) {
    return null;
  }
  return radius > 0 ? { x: pos.x, y: pos.y, radius } : null;
}

/**
 * 주기 상태 이벤트(LogGameStatePeriodic)에서 흰 원을 등장 순서대로 phase 1부터 매긴다.
 * 같은 원이 이벤트마다 반복되므로 직전 원과 1cm 이내로 같으면 중복으로 보고 건너뛴다.
 * 반경 0 이하(자기장 미정 구간)나 필드 누락·비정상 값은 무시한다.
 * @param events 파싱된 텔레메트리 이벤트 배열(외부 입력이라 unknown)
 * @returns phase 오름차순 원 목록
 */
export function extractPhaseCircles(events: unknown[]): PhaseCircle[] {
  const out: PhaseCircle[] = [];
  for (const event of events) {
    const c = toCircle(event);
    if (!c) continue;
    const prev = out[out.length - 1];
    if (
      prev &&
      Math.abs(prev.radius - c.radius) < 1 &&
      Math.hypot(prev.x - c.x, prev.y - c.y) < 1
    ) {
      continue;
    }
    out.push({ phase: out.length + 1, ...c });
  }
  return out;
}
