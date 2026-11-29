import { toMapSlug } from './zone-map';

describe('toMapSlug', () => {
  it('공식 맵 이름을 slug로 변환한다', () => {
    expect(toMapSlug('Desert_Main')).toBe('miramar');
    expect(toMapSlug('Baltic_Main')).toBe('erangel');
    expect(toMapSlug('Tiger_Main')).toBe('taego');
    expect(toMapSlug('Neon_Main')).toBe('rondo');
  });

  it('대상 외 맵은 null', () => {
    expect(toMapSlug('Savage_Main')).toBeNull();
    expect(toMapSlug('Range_Main')).toBeNull();
  });
});
