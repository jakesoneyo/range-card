/**
 * 픽셀 좌표 ↔ Leaflet latlng 변환. Leaflet 비의존 순수함수 — 라운드트립 단위테스트 가능,
 * MapCanvas 등 Leaflet 사용처에서 L.latLng(...)로 감싸 쓴다.
 *
 * 컨벤션(고정): DB엔 이미지 좌상단 원점 픽셀 (x, y) [0, imageSizePx] 저장.
 * Leaflet L.CRS.Simple은 좌하단 원점 + y축이 위로 증가하는 좌표계라 y를 반전한다.
 */

export interface PixelPoint {
  x: number;
  y: number;
}

export interface LatLngPoint {
  lat: number;
  lng: number;
}

/** 픽셀 좌표(좌상단 원점) → Leaflet latlng(좌하단 원점, y축 반전). 마커 렌더링용. */
export function pixelToLatLng(
  x: number,
  y: number,
  imageSizePx: number,
): LatLngPoint {
  return { lat: imageSizePx - y, lng: x };
}

/** Leaflet latlng → 픽셀 좌표(좌상단 원점). 지도 클릭 → 좌표입력(계산기·관리자 편집) 공용 역변환. */
export function latLngToPixel(
  latlng: LatLngPoint,
  imageSizePx: number,
): PixelPoint {
  return { x: latlng.lng, y: imageSizePx - latlng.lat };
}

/** 배틀그라운드 맵 한 변 길이(cm) — 텔레메트리 좌표 상한. 백엔드 정의와 별도 유지(프론트는 백엔드 코드를 import 못 함). */
export const MAP_SIZE_CM = 816000;

/** 텔레메트리 cm 좌표 → 이미지 픽셀(좌상단 원점, 축 반전 없음). */
export function cmToPixel(cm: number, imageSizePx: number): number {
  return (cm / MAP_SIZE_CM) * imageSizePx;
}
