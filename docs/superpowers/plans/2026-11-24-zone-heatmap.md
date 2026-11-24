# 페이즈별 자기장 히트맵 + 지도 타일 개선 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 지도 확대 깨짐을 타일 피라미드로 해결하고, 경쟁전 텔레메트리로 만든 페이즈별 자기장 커버리지 히트맵을 즉시 반응하는 레이어로 추가한다.

**Architecture:** 백엔드 스크립트가 매일 경쟁전 매치의 페이즈별 흰 원을 Postgres에 멱등 수집하고, 매월 1일 맵·페이즈별 256×256 커버리지 그리드를 집계해 `frontend/public/heatmaps/<slug>.json` 정적 파일로 발행한다. 프론트는 맵당 파일 1개를 받아 페이즈별 PNG를 한 번만 만들고, 페이즈 전환은 opacity 토글만 한다. 지도는 5단 타일 피라미드 단일 TileLayer로 바꾼다.

**Tech Stack:** NestJS 11 + Prisma 6 + Postgres, Jest/Testcontainers, React 19 + react-leaflet 5 + TanStack Query 5 + Zustand 5 + Zod 4, Vitest, Python Pillow(타일), GitHub Actions.

**Spec:** `docs/superpowers/specs/2026-11-24-zone-heatmap-design.md`

## Global Constraints

- **새 런타임 의존성 추가 금지**(프론트·백엔드 모두). gzip은 Node `zlib` / 브라우저 `DecompressionStream`, 동시성 제한·재시도는 직접 작성.
- 게임 좌표 단위 cm, 8km 맵 크기 `MAP_SIZE_CM = 816000`, 그리드 `GRID_SIZE = 256`, 최소 표본 `MIN_SAMPLE_COUNT = 30`.
- 맵 매핑: `Desert_Main→miramar`, `Baltic_Main→erangel`, `Tiger_Main→taego`, `Neon_Main→rondo`. 그 외 맵은 무시.
- 수집 대상: `matchType === 'competitive'`, 샤드 `steam`·`kakao`.
- 그리드 값: `uint8` 0~100(%), 저장·전송은 gzip 바이트(전송 시 base64).
- 정적 파일 형식: `{ mapSlug, aggregatedAt, phases: [{ phase, sampleCount, grid }] }` — 백엔드 API와 동일, 직렬화 함수 하나에서 생성.
- 코드 주석 규칙(워크스페이스 CLAUDE.md): 파일 상단 역할 1~2줄, 공개 함수 JSDoc(왜·파라미터·반환·예외), 자명한 주석 금지.
- 커밋: Conventional Commits, **한국어** 메시지(기존 히스토리와 일치), 의미 단위. **push·배포는 사람 승인 후**.
- Prisma 생성 타입을 그대로 사용 — DTO에서 모델 필드 손으로 재정의 금지.

## Review Focus

1. **맵 전환 시 현재 페이즈 > 새 맵 최대 페이즈** → 새 맵의 마지막 페이즈로 clamp(빈 지도 X). → Task 9 테스트
2. **텔레메트리의 같은 원이 소수점 미세 차이로 반복** → 1cm 이내는 같은 원으로 보고 페이즈를 늘리지 않음. → Task 4 테스트
3. **원이 맵 경계 밖으로 걸침**(x − r < 0 등) → 그리드 인덱스 clamp, 예외·음수 인덱스 없음. → Task 5 테스트
4. **집계 전 맵의 정적 파일 404** → 에러가 아니라 `null`(토글 비활성 "집계 준비중"). → Task 8 테스트
5. **collect 재실행·일부 텔레메트리 실패** → 중복 0건, 실패 매치는 부분 행 없이 통째로 미저장. → Task 7 e2e

---

## Part 1 — 지도 타일

### Task 1: 확대 깨짐 재현·원인 확정

**Files:**

- Modify: `docs/superpowers/specs/2026-11-24-zone-heatmap-design.md` (§3 끝에 "진단 결과" 소절 추가)

- [ ] **Step 1:** `backend` + `frontend` 로컬 실행(README "로컬 실행"), 미라마 뷰어에서 줌 -2 → 3까지 휠로 단계별 확대. 각 줌에서 스크린샷 + DevTools Network 타일 요청 수 기록.
- [ ] **Step 2:** 스펙 §3 원인 후보 1~3 각각 재현 여부 판정(흰 이음매 선 / 로딩 중 빈칸·깜빡임 / 줌 3 뭉개짐). 후보 밖 증상이면 그것도 기록.
- [ ] **Step 3:** 진단 결과를 스펙에 기록하고 Task 2 해결안 중 필요 없는 항목(예: 이음매 CSS)을 명시.
- [ ] **Step 4: Commit** — `docs: 지도 확대 깨짐 재현 결과 기록`

### Task 2: 5단 타일 피라미드 + 단일 TileLayer

**Files:**

- Modify: `tools/make-map-tiles.py`
- Modify: `frontend/src/components/map/MapCanvas.tsx`
- Delete: `frontend/src/lib/useImageLoadState.ts` (소비자가 MapCanvas뿐 — 아래에서 제거됨)
- Modify: `frontend/src/index.css` (Task 1에서 이음매가 재현된 경우만)
- Regenerate: `frontend/public/maps/tiles/<slug>/{z}/{x}_{y}.webp` (기존 평면 1024장 삭제)

**Interfaces:**

- Produces: 타일 URL 규약 `/maps/tiles/${slug}/{z}/{x}_{y}.webp`, `{z}` ∈ 0..4 (0=512px … 4=8192px), Y 파일명은 기존 Leaflet 반전 규약(`row - rows`).

- [ ] **Step 1:** 원본 8192px 4장 확보 → `captures/raw/<slug>.png`(gitignore 대상). 출처는 `github.com/pubg/api-assets`의 `Assets/Maps/*_Main_High_Res.png`(정확한 파일명은 저장소에서 확인). 기존 맵 이미지와 같은 라벨 포함 버전이어야 함.
- [ ] **Step 2:** `make_pyramid(source_path: str, out_dir: str, levels: int = 5, quality: int = 85) -> dict[int, int]`(z → 타일 수) 구현. 레벨 z의 이미지 크기 = `8192 >> (4 - z)`, `Image.LANCZOS`로 축소 후 기존 `make_tiles` 로직으로 `out_dir/<z>/`에 저장. `__main__`에 self-check: `assert counts == {0: 4, 1: 16, 2: 64, 3: 256, 4: 1024}`.
- [ ] **Step 3:** 4맵 생성 실행, self-check 통과 확인: `python3 tools/make-map-tiles.py captures/raw/miramar.png frontend/public/maps/tiles/miramar` → 출력에 레벨별 개수.
- [ ] **Step 4:** `MapCanvas`를 단일 `TileLayer`로 교체: `url=/maps/tiles/${slug}/{z}/{x}_{y}.webp`, `tileSize=256`, `zoomOffset=2`, `minZoom=-2`, `maxNativeZoom=2`, `noWrap`, `bounds`. `MapContainer maxZoom=2`(업스케일 구간 제거 — Task 1 결과가 다르면 그에 따름). `ImageOverlay`, `TILED_MAPS`, `TILE_NATIVE_ZOOM`, placeholder `Rectangle`, 이미지 준비중 오버레이, `useImageLoadState` import 제거. 파일 상단 주석을 새 구조로 갱신.
- [ ] **Step 5:** Task 1에서 이음매가 재현됐다면 `index.css`에 `.leaflet-tile-container img { width: 256.5px !important; height: 256.5px !important; }` 계열 보정 추가.
- [ ] **Step 6: 검증** — `cd frontend && npm run lint && npm run test && npm run build` 통과. 브라우저에서 Task 1과 같은 줌 단계 재확인: 이음매·빈칸·뭉개짐 없음, 축소 상태 타일 요청 수가 한 자릿수~수십 장.
- [ ] **Step 7: Commit** — `feat(frontend): 지도 타일을 5단 피라미드 단일 레이어로 교체` (타일 파일 + 스크립트 + 코드 함께)

---

## Part 2 — 히트맵 백엔드

### Task 3: Prisma 모델 + 맵 상수

**Files:**

- Modify: `backend/prisma/schema.prisma`
- Create: `backend/prisma/migrations/<timestamp>_zone_heatmap/migration.sql` (생성됨)
- Create: `backend/src/zone-heatmap/zone-map.ts`
- Test: `backend/src/zone-heatmap/zone-map.spec.ts`

**Interfaces:**

- Produces:
  - Prisma 모델 `ZoneMatch`, `ZoneCircle`, `ZoneHeatmap` — 스펙 §4 그대로(`ZoneCircle.match`는 `references: [matchId]`).
  - `export type MapSlug = 'erangel' | 'miramar' | 'rondo' | 'taego'`
  - `export const MAP_SLUGS: readonly MapSlug[]`
  - `export function toMapSlug(pubgMapName: string): MapSlug | null`
  - `export const MAP_SIZE_CM = 816000; GRID_SIZE = 256; MIN_SAMPLE_COUNT = 30;`

- [ ] **Step 1: 실패 테스트**

```ts
it("공식 맵 이름을 slug로 변환한다", () => {
  expect(toMapSlug("Desert_Main")).toBe("miramar");
  expect(toMapSlug("Baltic_Main")).toBe("erangel");
  expect(toMapSlug("Tiger_Main")).toBe("taego");
  expect(toMapSlug("Neon_Main")).toBe("rondo");
});
it("대상 외 맵은 null", () => {
  expect(toMapSlug("Savage_Main")).toBeNull();
  expect(toMapSlug("Range_Main")).toBeNull();
});
```

- [ ] **Step 2:** `cd backend && npx jest zone-map` → FAIL(모듈 없음)
- [ ] **Step 3:** `zone-map.ts` 구현 + 스키마 모델 추가 → `npx prisma migrate dev --name zone_heatmap`(로컬 Postgres, README의 docker 명령)
- [ ] **Step 4:** `npx jest zone-map` → PASS, `npm run build` 통과
- [ ] **Step 5: Commit** — `feat(backend): 자기장 히트맵 데이터 모델 추가`

### Task 4: 텔레메트리 → 페이즈 원 추출

**Files:**

- Create: `backend/src/zone-heatmap/extract-circles.ts`
- Test: `backend/src/zone-heatmap/extract-circles.spec.ts`

**Interfaces:**

- Produces: `export interface PhaseCircle { phase: number; x: number; y: number; radius: number }`, `export function extractPhaseCircles(events: unknown[]): PhaseCircle[]`

- [ ] **Step 1: 실패 테스트** — 헬퍼 `gs(x, y, r)` = `{ _T: 'LogGameStatePeriodic', gameState: { poisonGasWarningPosition: { x, y, z: 0 }, poisonGasWarningRadius: r } }`

```ts
it("서로 다른 흰 원을 등장 순서대로 phase 1부터 매긴다", () => {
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
it("1cm 이내 미세 차이는 같은 원으로 본다", () => {
  expect(
    extractPhaseCircles([gs(100, 200, 5000), gs(100.4, 200.3, 5000.6)]),
  ).toHaveLength(1);
});
it("다른 이벤트·필드 누락 이벤트는 무시한다", () => {
  expect(
    extractPhaseCircles([
      { _T: "LogPlayerKillV2" },
      { _T: "LogGameStatePeriodic", gameState: {} },
      null,
    ]),
  ).toEqual([]);
});
```

- [ ] **Step 2:** `npx jest extract-circles` → FAIL
- [ ] **Step 3:** 구현. `unknown` 입력이므로 타입 가드로 좁힘(외부 입력 — `any` 캐스팅 금지). 같은 원 판정: `|Δr| < 1 && hypot(Δx, Δy) < 1`, 직전 원과만 비교.
- [ ] **Step 4:** `npx jest extract-circles` → PASS
- [ ] **Step 5: Commit** — `feat(backend): 텔레메트리에서 페이즈별 자기장 원 추출`

### Task 5: 커버리지 그리드 + 직렬화

**Files:**

- Create: `backend/src/zone-heatmap/coverage-grid.ts`
- Create: `backend/src/zone-heatmap/heatmap-serializer.ts`
- Test: `backend/src/zone-heatmap/coverage-grid.spec.ts`, `backend/src/zone-heatmap/heatmap-serializer.spec.ts`

**Interfaces:**

- Consumes: `MAP_SIZE_CM`, `GRID_SIZE`, `MapSlug` (Task 3)
- Produces:
  - `export function computeCoverageGrid(circles: { x: number; y: number; radius: number }[], gridSize = GRID_SIZE, mapSizeCm = MAP_SIZE_CM): Uint8Array` — 칸 중심이 원 안인 비율(0~100, 반올림). 빈 입력이면 전부 0.
  - `export function encodeGrid(grid: Uint8Array): Buffer` (zlib `gzipSync`), `export function decodeGrid(buf: Buffer): Uint8Array`
  - `export interface ZoneHeatmapFile { mapSlug: MapSlug; aggregatedAt: string; phases: { phase: number; sampleCount: number; grid: string }[] }`
  - `export function serializeHeatmap(mapSlug: MapSlug, rows: ZoneHeatmap[]): ZoneHeatmapFile` — `ZoneHeatmap`은 `@prisma/client` 타입, `grid`는 base64, phase 오름차순, `aggregatedAt`은 rows 공통값 ISO 문자열.

- [ ] **Step 1: 실패 테스트**

```ts
it("맵 전체를 덮는 원 1개면 모든 칸 100", () => {
  const g = computeCoverageGrid([{ x: 408000, y: 408000, radius: 600000 }]);
  expect(g.length).toBe(256 * 256);
  expect(g.every((v) => v === 100)).toBe(true);
});
it("원 2개 중 1개에만 들어간 칸은 50", () => {
  const g = computeCoverageGrid([
    { x: 100000, y: 100000, radius: 20000 },
    { x: 700000, y: 700000, radius: 20000 },
  ]);
  const cell = (cm: number) => Math.floor(cm / (816000 / 256));
  expect(g[cell(100000) * 256 + cell(100000)]).toBe(50);
  expect(g[cell(408000) * 256 + cell(408000)]).toBe(0);
});
it("맵 경계 밖으로 걸친 원도 예외 없이 처리한다", () => {
  const g = computeCoverageGrid([{ x: 0, y: 0, radius: 50000 }]);
  expect(g[0]).toBe(100);
});
it("encode→decode 라운드트립", () => {
  const g = computeCoverageGrid([{ x: 408000, y: 408000, radius: 100000 }]);
  expect(decodeGrid(encodeGrid(g))).toEqual(g);
});
it("serializeHeatmap은 phase 오름차순 + base64 grid", () => {
  /* rows 2개(phase 2,1) → phases[0].phase === 1, Buffer.from(grid,'base64') 디코드 일치 */
});
```

- [ ] **Step 2:** `npx jest coverage-grid heatmap-serializer` → FAIL
- [ ] **Step 3:** 구현. 그리드는 원의 바운딩박스 칸만 순회(인덱스 0..gridSize-1 clamp), `Uint32Array` 카운트 후 마지막에 `%` 변환. 행 우선(`y * gridSize + x`), y는 위→아래(텔레메트리 좌상단 원점과 동일).
- [ ] **Step 4:** PASS 확인
- [ ] **Step 5: Commit** — `feat(backend): 커버리지 그리드 계산과 히트맵 직렬화`

### Task 6: PUBG 클라이언트 확장 + 수집 서비스·스크립트

**Files:**

- Modify: `backend/src/player-stats/pubg-api.client.ts`, `backend/src/player-stats/pubg-api.types.ts`, `backend/src/player-stats/player-stats.module.ts`(`exports: [PubgApiClient]`)
- Create: `backend/src/zone-heatmap/async-utils.ts`, `backend/src/zone-heatmap/zone-collector.service.ts`, `backend/src/zone-heatmap/zone-heatmap.module.ts`
- Create: `backend/scripts/zone-collect.ts`; Modify: `backend/package.json`(`"zone:collect"`)
- Modify: `backend/src/app.module.ts`(`ZoneHeatmapModule` 등록)
- Test: `backend/src/zone-heatmap/async-utils.spec.ts`, `backend/src/zone-heatmap/zone-collector.service.spec.ts`

**Interfaces:**

- Consumes: `extractPhaseCircles` (Task 4), `toMapSlug` (Task 3)
- Produces:
  - `PubgApiClient.getSampleMatchIds(shard: string, createdAtStart: Date): Promise<string[]>` — `/shards/{shard}/samples?filter[createdAt-start]=<ISO>` (레이트리밋 대상)
  - `PubgApiClient.getMatchSummary(shard: string, matchId: string): Promise<PubgMatchSummary>` — `{ matchId, matchType, mapName, createdAt: Date, telemetryUrl: string | null }`(`included`의 `type === 'asset'` URL)
  - `PubgApiClient.getTelemetry(url: string): Promise<unknown[]>` — 인증 헤더 없이 fetch
  - `mapWithConcurrency<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]>`
  - `withRetry<T>(fn: () => Promise<T>, attempts = 3, baseDelayMs = 1000): Promise<T>` — 지수 백오프(1s, 2s)
  - `ZoneCollectorService.collect(opts: { days: number; now?: Date }): Promise<CollectSummary>`, `CollectSummary = { sampledIds: number; newCompetitive: number; savedByMap: Record<MapSlug, number>; failed: number }`

- [ ] **Step 1: 실패 테스트** — async-utils: 동시 실행 수가 `limit`을 넘지 않음(카운터로 최대치 측정), `withRetry`는 2회 실패 후 성공 시 값 반환·3회 모두 실패 시 마지막 에러 throw(`baseDelayMs: 0`).
      collector(클라이언트·Prisma mock): ① 이미 DB에 있는 matchId는 `getMatchSummary` 호출 안 함 ② `official`·`Savage_Main` 매치는 저장 안 함 ③ 텔레메트리 3회 실패 매치는 `failed`에 집계되고 나머지는 저장됨 ④ `days: 3` → `getSampleMatchIds` 6회(샤드 2 × 3일, 날짜는 `now` 기준 1·2·3일 전 00:00Z) ⑤ 한 샤드·날짜의 samples가 `PubgRateLimitedError`면 그 조합만 건너뛰고 계속.
- [ ] **Step 2:** `npx jest async-utils zone-collector` → FAIL
- [ ] **Step 3:** 클라이언트 메서드 추가(기존 private `request<T>` 재사용, 응답 타입은 `pubg-api.types.ts`에 필요한 필드만). collector 흐름은 스펙 §5 그대로: samples 호출 사이 `7000ms` 대기(분당 10회 예산), 메타 동시성 30, 텔레메트리 동시성 6 + `withRetry`, 매치 1건 = `prisma.$transaction([zoneMatch.create, zoneCircle.createMany])`, 원 0개면 저장 안 함. 신규 ID 판별은 `zoneMatch.findMany({ where: { matchId: { in: ids } }, select: { matchId: true } })` 한 번. 대기 시간은 생성자 주입 가능하게 두어 테스트에서 0.
- [ ] **Step 4:** `scripts/zone-collect.ts`: `NestFactory.createApplicationContext(AppModule)` → `collect({ days: Number(arg --days ?? 3) })` → 요약 로그 → `app.close()`. `--days`는 1~13 정수만 허용(그 외 종료코드 1).
- [ ] **Step 5:** PASS 확인 + 로컬 실제 실행 `npm run zone:collect -- --days=1` → 요약 로그에 맵별 저장 수 > 0
- [ ] **Step 6: Commit** — `feat(backend): 경쟁전 자기장 원 일일 수집 파이프라인`

### Task 7: 집계 서비스 + 정적 파일 + API + e2e

**Files:**

- Create: `backend/src/zone-heatmap/zone-aggregator.service.ts`, `backend/src/zone-heatmap/zone-heatmap.controller.ts`
- Create: `backend/scripts/zone-aggregate.ts`; Modify: `backend/package.json`(`"zone:aggregate"`)
- Modify: `backend/src/zone-heatmap/zone-heatmap.module.ts`
- Test: `backend/test/zone-heatmap.e2e-spec.ts`

**Interfaces:**

- Consumes: `computeCoverageGrid`, `encodeGrid`, `serializeHeatmap`, `ZoneHeatmapFile` (Task 5), `ZoneCollectorService` (Task 6)
- Produces:
  - `ZoneAggregatorService.aggregateAll(now = new Date()): Promise<Record<MapSlug, number>>`(맵별 저장된 페이즈 수)
  - `ZoneAggregatorService.writeStaticFiles(outDir: string): Promise<MapSlug[]>` — 집계가 있는 맵만 `<outDir>/<slug>.json` 기록
  - `GET /maps/:slug/zone-heatmap` → `ZoneHeatmapFile`, 헤더 `ETag: "<aggregatedAt epoch ms>"`, `Cache-Control: public, max-age=86400`, `If-None-Match` 일치 시 304, 집계 없음 404, slug ∉ `MAP_SLUGS`면 400(Zod `z.enum`)

- [ ] **Step 1: 실패 e2e** — 기존 `spawn-points.e2e-spec.ts`의 컨테이너·마이그레이션 셋업 재사용, `overrideProvider(PubgApiClient)` 스텁(miramar 경쟁전 31판 — phase 1~2 원, 그중 1판은 phase 3까지 / erangel `official` 1판 / 텔레메트리 실패 1판):
      ① `collect({ days: 1 })` 2회 → `zoneMatch.count() === 31`, 실패 매치 행 0
      ② `aggregateAll()` → miramar phase 1·2만 저장(phase 3은 1판 < 30), erangel 없음
      ③ `GET /maps/miramar/zone-heatmap` 200, `phases.map(p => p.phase) === [1, 2]`, `sampleCount === 31`
      ④ 같은 요청에 `If-None-Match: <ETag>` → 304
      ⑤ `GET /maps/erangel/zone-heatmap` 404, `GET /maps/sanhok/zone-heatmap` 400
      ⑥ `writeStaticFiles(tmpDir)` → `miramar.json`만 생성, 내용이 ③ 응답 body와 동일
- [ ] **Step 2:** `npm run test:e2e -- zone-heatmap` → FAIL
- [ ] **Step 3:** 구현. `aggregateAll`: 맵별 `ZoneCircle`을 phase로 그룹(`findMany` + `where: { match: { mapSlug } }`), phase별 `sampleCount = 원 개수`, `< MIN_SAMPLE_COUNT` 제외, 맵 단위 `$transaction([deleteMany({ mapSlug }), createMany(...)])` — 모든 행 `aggregatedAt = now`. 컨트롤러는 `MapSpawnPointsController` 패턴(`@Controller('maps/:slug/zone-heatmap')`, `@Param('slug', new ZodValidationPipe(...))`), Swagger 데코레이터 포함.
- [ ] **Step 4:** `scripts/zone-aggregate.ts`: `aggregateAll()` → `writeStaticFiles(path.resolve(__dirname, '../../frontend/public/heatmaps'))` → 맵별 요약 로그.
- [ ] **Step 5:** `npm test && npm run test:e2e` 전체 PASS
- [ ] **Step 6: Commit** — `feat(backend): 월간 히트맵 집계와 정적 파일 발행`

---

## Part 3 — 히트맵 프론트

### Task 8: 히트맵 디코드·색칠 + 로딩 훅

**Files:**

- Create: `frontend/src/lib/zoneHeatmap.ts`, `frontend/src/api/zoneHeatmap.ts`
- Modify: `frontend/src/lib/geo.ts`
- Test: `frontend/src/test/zoneHeatmap.test.ts`, `frontend/src/test/geo.test.ts`

**Interfaces:**

- Produces:
  - `geo.ts`: `export const MAP_SIZE_CM = 816000; export function cmToPixel(cm: number, imageSizePx: number): number`
  - `zoneHeatmap.ts`: `ZoneHeatmapFileSchema`(Zod, 백엔드 `ZoneHeatmapFile`과 같은 형태), `decodeGrid(base64: string): Promise<Uint8Array>`(`DecompressionStream('gzip')`), `gridToRgba(grid: Uint8Array): Uint8ClampedArray`(0 → 완전 투명, 1~~100 → 프로토타입 램프: 노랑 → 주황 → 빨강, alpha 0.45~~0.8), `export interface LoadedPhase { phase: number; sampleCount: number; grid: Uint8Array; imageUrl: string }`, `export interface LoadedHeatmap { aggregatedAt: string; phases: LoadedPhase[] }`
  - `api/zoneHeatmap.ts`: `useZoneHeatmap(slug: string | undefined): UseQueryResult<LoadedHeatmap | null>`, `prefetchZoneHeatmaps(queryClient: QueryClient, slugs: string[]): void` — `queryKey: ['zone-heatmap', slug]`, `staleTime: 86_400_000`, `fetch('/heatmaps/${slug}.json')`(정적 파일이라 `apiClient` 아님), 404 → `null`, 그 외 실패 → throw. 페이즈 PNG는 queryFn 안에서 `OffscreenCanvas(256,256)` → `convertToBlob` → `URL.createObjectURL` 1회.

- [ ] **Step 1: 실패 테스트**

```ts
it("cmToPixel: 816000cm는 imageSizePx", () => {
  expect(cmToPixel(816000, 2048)).toBe(2048);
  expect(cmToPixel(408000, 2048)).toBe(1024);
});
it("decodeGrid는 gzip base64를 원본 바이트로 복원", async () => {
  /* node:zlib gzipSync(Uint8Array.of(0, 50, 100)) → base64 → decodeGrid → [0,50,100] */
});
it("gridToRgba: 0은 alpha 0, 100은 alpha > 0", () => {
  const px = gridToRgba(Uint8Array.of(0, 100));
  expect(px[3]).toBe(0);
  expect(px[7]).toBeGreaterThan(0);
});
it("ZoneHeatmapFileSchema는 phases 누락 시 실패", () => {
  expect(
    ZoneHeatmapFileSchema.safeParse({ mapSlug: "miramar", aggregatedAt: "x" })
      .success,
  ).toBe(false);
});
it("정적 파일 404면 null", async () => {
  /* globalThis.fetch를 404 응답으로 stub → 훅 queryFn(별도 export loadZoneHeatmap(slug)) 결과 null */
});
```

(`loadZoneHeatmap(slug: string): Promise<LoadedHeatmap | null>`를 `api/zoneHeatmap.ts`에서 export해 queryFn으로 사용. PNG 생성 부분은 `OffscreenCanvas`가 없는 테스트 환경에서 404 경로만 검증.)

- [ ] **Step 2:** `cd frontend && npm run test` → FAIL
- [ ] **Step 3:** 구현
- [ ] **Step 4:** `npm run test` PASS
- [ ] **Step 5: Commit** — `feat(frontend): 자기장 히트맵 정적 파일 로딩과 디코드`

### Task 9: 히트맵 레이어 UI

**Files:**

- Create: `frontend/src/components/map/ZoneHeatmapLayer.tsx`
- Modify: `frontend/src/stores/mapUiStore.ts`, `frontend/src/components/map/MapCanvas.tsx`, `frontend/src/components/map/LayerTogglePanel.tsx`, `frontend/src/pages/MapViewerPage.tsx`, `frontend/vercel.json`
- Test: `frontend/src/test/mapUiStore.test.ts`

**Interfaces:**

- Consumes: `useZoneHeatmap`, `prefetchZoneHeatmaps`, `LoadedHeatmap` (Task 8)
- Produces:
  - `mapUiStore`: `showZoneHeatmap: boolean`(기본 false), `zonePhase: number`(기본 1), `toggleZoneHeatmap()`, `setZonePhase(phase: number, maxPhase: number)` — `1..maxPhase`로 clamp
  - `ZoneHeatmapLayer({ heatmap, phase, imageSizePx, onHover }: { heatmap: LoadedHeatmap; phase: number; imageSizePx: number; onHover: (v: { percent: number; sampleCount: number } | null) => void })`

- [ ] **Step 1: 실패 테스트**

```ts
it("setZonePhase는 1..maxPhase로 clamp", () => {
  useMapUiStore.getState().setZonePhase(9, 6);
  expect(useMapUiStore.getState().zonePhase).toBe(6);
  useMapUiStore.getState().setZonePhase(0, 6);
  expect(useMapUiStore.getState().zonePhase).toBe(1);
});
```

- [ ] **Step 2:** `npm run test` → FAIL
- [ ] **Step 3:** store 구현 → PASS
- [ ] **Step 4:** `ZoneHeatmapLayer`: 페이즈별 `ImageOverlay`(맵 bounds)를 **전부 마운트**하고 `opacity = phase === p.phase ? 1 : 0` — 전환 시 새로 만들지 않음. `useMapEvent('mousemove')`로 latlng → `latLngToPixel` → 그리드 인덱스(`floor(px / imageSizePx * 256)`) → `onHover`, `mouseout`이면 `null`.
- [ ] **Step 5:** `MapCanvas`에 optional prop `zoneHeatmap?: { heatmap: LoadedHeatmap; phase: number }` 추가 → 있으면 레이어 렌더, hover 값은 지도 좌하단 배지 "이 지점 42% · 312판"으로 표시.
- [ ] **Step 6:** `LayerTogglePanel`에 그리드 토글 아래 "자기장 히트맵(경쟁전)" 체크박스 추가. 켜지면 `<input type="range">` 페이즈 슬라이더(min 1, max = 가용 페이즈 수, `aria-label="자기장 페이즈"`) + 범례 "경쟁전 N판 · 집계일 YYYY-MM-DD". prop `heatmap: LoadedHeatmap | null | undefined` — `null`이면 체크박스 disabled + "집계 준비중".
- [ ] **Step 7:** `MapViewerPage`: `useZoneHeatmap(map?.slug)`; 성공 후 `prefetchZoneHeatmaps(queryClient, 나머지 3 slug)`(`useMaps()` 목록 기준); 맵이 바뀌면 `setZonePhase(zonePhase, 새 maxPhase)`로 clamp; `keydown` `1`~`9` → `setZonePhase`(히트맵 켜짐 + 포커스가 input/textarea가 아닐 때만).
- [ ] **Step 8:** `vercel.json`에 `"headers": [{ "source": "/heatmaps/(.*)", "headers": [{ "key": "Cache-Control", "value": "public, max-age=3600, stale-while-revalidate=86400" }] }]` 추가(기존 rewrites 유지).
- [ ] **Step 9: 검증** — `npm run lint && npm run test && npm run build`. 로컬에서 Task 7 `zone:aggregate`로 만든 `public/heatmaps/*.json`으로 확인: 슬라이더·숫자키 전환이 즉시 반영(DevTools Performance에서 전환 시 네트워크 요청 0, long task 없음), 맵 탭 전환 시 히트맵 즉시 표시, 집계 없는 맵은 "집계 준비중".
- [ ] **Step 10: Commit** — `feat(frontend): 페이즈별 자기장 히트맵 레이어`

---

## Part 4 — 운영

### Task 10: 스케줄 워크플로 + 초기 백필 + 문서

**Files:**

- Create: `.github/workflows/zone-pipeline.yml`
- Create: `frontend/public/heatmaps/*.json` (초기 집계 결과)
- Modify: `README.md`, `ARCHITECTURE.md`, `DATA-SOURCES.md`, `_portfolio-index/backlog.md`(워크스페이스 — 별도 저장소면 커밋 제외)

- [ ] **Step 1:** 워크플로: `on.schedule` 두 개 — `'0 18 * * *'`(collect), `'0 0 1 * *'`(aggregate) + `workflow_dispatch`(input `job: collect|aggregate`, `days`). job별 `if: github.event.schedule == '...' || inputs.job == '...'`. backend `npm ci` → `npx prisma migrate deploy` → `npm run zone:collect` / `npm run zone:aggregate`. aggregate job은 `permissions: contents: write`, `frontend/public/heatmaps` 변경 시에만 `github-actions[bot]`으로 커밋·push(`chore: 자기장 히트맵 월간 집계 YYYY-MM`). 시크릿 `DATABASE_URL`, `PUBG_API_KEY`.
- [ ] **Step 2:** Vercel 프로젝트 Git 연동 여부 확인(대시보드 또는 `vercel project ls`/`vercel git`). 연동이 없으면 aggregate job에 `VERCEL_TOKEN`·`VERCEL_ORG_ID`·`VERCEL_PROJECT_ID`로 `vercel deploy --prod --archive=tgz` 단계 추가.
- [ ] **Step 3:** Neon DB에 대해 로컬에서 초기 백필: `npm run zone:collect -- --days=13` → `npm run zone:aggregate`. 결과 맵별 페이즈 수·sampleCount 기록.
- [ ] **Step 4:** 론도 좌표 범위 검증 쿼리: `SELECT max(x + radius), max(y + radius) FROM "ZoneCircle" c JOIN "ZoneMatch" m USING ("matchId") WHERE m."mapSlug" = 'rondo';` — 816000 근처를 넘으면 맵 크기 상수가 맵별로 달라야 하므로 **중단하고 보고**.
- [ ] **Step 5:** 문서: README 핵심 기능 표에 히트맵 행 + 데이터 출처, ARCHITECTURE에 수집·집계·정적 발행 다이어그램(mermaid) 1개, DATA-SOURCES에 텔레메트리·samples 사용 근거와 한계(누적 집계, 14일 보존, Vercel Hobby 비상업). backlog 해당 항목 갱신.
- [ ] **Step 6: Commit** — `feat: 자기장 히트맵 수집·집계 스케줄 워크플로` + `docs: 자기장 히트맵 기능·파이프라인 문서화`(두 커밋)
- [ ] **Step 7: 승인 게이트** — push·배포·GitHub 시크릿 등록은 사용자 승인 후. 승인 시 `/ship`으로 프론트 배포, 워크플로 `workflow_dispatch`로 collect 1회 수동 실행해 성공 확인.
