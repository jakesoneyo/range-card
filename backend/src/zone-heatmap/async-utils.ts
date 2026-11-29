// 수집기용 비동기 유틸 — 동시성 제한 맵과 지수 백오프 재시도.

/**
 * 동시에 최대 limit개만 실행하는 Promise.allSettled.
 * 한 항목이 실패해도 나머지를 계속 처리해야 하므로 결과를 settled 형태로 돌려준다(입력 순서 유지).
 */
export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results = new Array<PromiseSettledResult<R>>(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i]) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason: reason as unknown };
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

/**
 * 일시적 네트워크 오류 흡수용 재시도(대기: base, 2*base, ...).
 * @throws 모든 시도가 실패하면 마지막 에러
 */
export async function withRetry<T>(
  fn: () => Promise<T>,
  attempts = 3,
  baseDelayMs = 1000,
): Promise<T> {
  for (let i = 1; ; i++) {
    try {
      return await fn();
    } catch (err) {
      if (i >= attempts) throw err;
      await sleep(baseDelayMs * 2 ** (i - 1));
    }
  }
}

export const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));
