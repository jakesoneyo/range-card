/** mapWithConcurrency·withRetry 단위 테스트 — 동시성 상한과 재시도 횟수/마지막 에러 전파를 검증한다. */
import { mapWithConcurrency, withRetry } from './async-utils';

describe('mapWithConcurrency', () => {
  it('동시 실행 수가 limit을 넘지 않고 모든 항목을 처리한다', async () => {
    let running = 0;
    let max = 0;
    const results = await mapWithConcurrency(
      [1, 2, 3, 4, 5, 6, 7],
      3,
      async (n) => {
        running++;
        max = Math.max(max, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        return n * 2;
      },
    );
    expect(max).toBe(3);
    expect(
      results.map((r) => (r.status === 'fulfilled' ? r.value : null)),
    ).toEqual([2, 4, 6, 8, 10, 12, 14]);
  });

  it('일부 실패해도 나머지를 계속 처리한다', async () => {
    const results = await mapWithConcurrency([1, 2, 3], 2, (n) => {
      if (n === 2) return Promise.reject(new Error('boom'));
      return Promise.resolve(n);
    });
    expect(results.map((r) => r.status)).toEqual([
      'fulfilled',
      'rejected',
      'fulfilled',
    ]);
  });
});

describe('withRetry', () => {
  it('2회 실패 후 성공하면 값을 반환한다', async () => {
    const fn = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new Error('1'))
      .mockRejectedValueOnce(new Error('2'))
      .mockResolvedValue('ok');
    await expect(withRetry(fn, 3, 0)).resolves.toBe('ok');
    expect(fn).toHaveBeenCalledTimes(3);
  });

  it('3회 모두 실패하면 마지막 에러를 던진다', async () => {
    const fn = jest
      .fn<Promise<string>, []>()
      .mockRejectedValueOnce(new Error('1'))
      .mockRejectedValueOnce(new Error('2'))
      .mockRejectedValueOnce(new Error('3'));
    await expect(withRetry(fn, 3, 0)).rejects.toThrow('3');
    expect(fn).toHaveBeenCalledTimes(3);
  });
});
