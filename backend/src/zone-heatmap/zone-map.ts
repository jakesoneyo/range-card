// 자기장 히트맵 수집·집계 대상 맵 정의와 공용 상수.

export type MapSlug = 'erangel' | 'miramar' | 'rondo' | 'taego';

export const MAP_SLUGS: readonly MapSlug[] = [
  'erangel',
  'miramar',
  'rondo',
  'taego',
];

// 맵 한 변 길이(cm) — 8km
export const MAP_SIZE_CM = 816000;
// 히트맵 한 변 칸 수(칸 하나 ≈ 31.9m)
export const GRID_SIZE = 256;
// 이 판 수 미만인 페이즈는 통계적 의미가 약해 히트맵에서 제외
export const MIN_SAMPLE_COUNT = 30;

const PUBG_MAP_TO_SLUG: Record<string, MapSlug> = {
  Baltic_Main: 'erangel',
  Desert_Main: 'miramar',
  Neon_Main: 'rondo',
  Tiger_Main: 'taego',
};

/**
 * PUBG 텔레메트리의 공식 맵 이름을 slug로 변환.
 * 사녹·비켄디 등 수집 대상이 아닌 맵을 걸러내기 위해 null을 반환한다.
 */
export function toMapSlug(pubgMapName: string): MapSlug | null {
  // 'constructor' 같은 프로토타입 키가 맵으로 오인되지 않도록 own key만 허용
  return Object.hasOwn(PUBG_MAP_TO_SLUG, pubgMapName)
    ? PUBG_MAP_TO_SLUG[pubgMapName]
    : null;
}
