# 페이즈별 자기장 히트맵 + 지도 타일 개선 — 설계

- 날짜: 2026-11-24
- 상태: 설계 확정 (구현 계획 작성 전)
- 범위: 하위 프로젝트 2개 — **(1) 지도 타일 개선 → (2) 페이즈별 자기장 히트맵** 순서로 진행

## 1. 목표

경쟁전 매치의 **N페이즈 자기장(흰 원)이 어디에 잡혔는지**를 맵 위 히트맵으로 보여준다.
값은 **커버리지 확률**이다: 각 칸이 "N페이즈 흰 원 안에 들어간 판 비율(%)". 플레이어 입장에서
"여기 있으면 N페이즈에 안전할 확률"로 바로 읽힌다.

- 경쟁전은 e스포츠 대회와 같은 자기장 룰셋을 쓰므로 경쟁전(`matchType=competitive`)만 사용한다.
- **최우선 비기능 요구사항: 반응 속도.** 페이즈를 넘기거나 맵을 바꿀 때 재계산·재그리기로
  느려지면 안 된다. 모든 무거운 계산은 사전에 끝내고, 상호작용 시점엔 표시 전환만 한다.
- 히트맵이 지도 위에 올라가므로 **지도 확대 시 깨지는 문제를 먼저 해결**한다.

### 비목표 (YAGNI — 필요해지면 추가)

- 원 중심 밀도(B 방식) 표시 — 원본 원을 저장하므로 재집계만으로 추가 가능
- 기간/패치별 필터 — 누적 집계의 한계(아래 9절)가 실제 문제가 될 때
- Cloudflare Pages 이전 — AdSense 신청 직전에 별도 작업(9절)
- 론도 지도 이미지 최신화(42.2 지형 개편 미반영) — 기존 backlog 12번

## 2. 검증된 사실 (2026-11-24 스파이크)

| 항목       | 결과                                                                                             |
| ---------- | ------------------------------------------------------------------------------------------------ |
| 레이트리밋 | 공식 문서: "/matches and telemetry endpoints are not rate limited". 예산 소모는 `/samples`뿐     |
| 표본량     | 스팀 `/samples` 하루 499~1058 ID, 그중 약 16%가 경쟁전, 4맵 고르게 분포. 카카오 샤드도 유사 비율 |
| 과거 조회  | `/samples?filter[createdAt-start]=<13일 전>` 200 응답 — 약 14일 백필 가능                        |
| 원 데이터  | `LogGameStatePeriodic.gameState.poisonGasWarningPosition/Radius` = 다음 흰 원                    |
| 좌표       | cm 단위, 좌상단 원점, 8km 맵은 0~816,000 — 기존 DB 픽셀 규약과 원점 동일                         |
| 프로토타입 | 미라마 경쟁전 74판으로 A/B 비교 확인, 매치당 페이즈 4~9개                                        |

**미확인 1건**: 론도(`Neon_Main`)는 공식 문서 좌표 범위 표에 없다. 구현 시 수집된 텔레메트리
좌표 최댓값으로 816,000cm 가정을 검증한다.

## 3. 하위 프로젝트 1 — 지도 타일 개선

### 현재 구조와 원인 후보

`MapCanvas.tsx`는 2048px `ImageOverlay`를 항상 깔고, 그 위에 8192px 원본을 256px로 자른
**단일 레벨** TileLayer(`minNativeZoom=maxNativeZoom=2`)를 zoom ≥ 0에서 덮는다.

1. 피라미드가 없어 zoom 0~~1에서 8192 타일을 1/4~~1/2로 축소해 수백 장 요청 → 로딩 중 깨짐/깜빡임
2. `zoomSnap=0.25` 소수 줌 + 축소 렌더 → Leaflet 타일 이음매(흰 선)
3. `maxZoom=3`이 원본 해상도 초과 → 2배 업스케일로 픽셀 뭉개짐

**구현 첫 단계는 브라우저 재현으로 실제 원인을 확정하는 것이다**(추측으로 고치지 않음).

### 해결안

- 8192 원본으로 **5단 피라미드** 생성: 512 / 1024 / 2048 / 4096 / 8192 (맵당 4+16+64+256+1024 = 1,364장).
  CRS.Simple 줌 -2~~2에 각각 대응, `zoomOffset=2`로 URL의 `{z}`를 0~~4로 맞춘다.
- `ImageOverlay` + TileLayer 2단 구조를 **단일 TileLayer로 교체**. 줌마다 네이티브 해상도 타일을 쓴다.
- 줌 3(업스케일 구간)은 막거나 `maxNativeZoom`을 넘는 업스케일임을 명시 — 재현 결과 보고 결정.
- 소수 줌 이음매는 재현으로 확인된 경우에만 CSS 보정.
- `tools/make-map-tiles.py`를 피라미드 생성으로 확장(기존 Leaflet Y축 반전 파일명 규약 유지).
- 배포 파일 약 5.4천 개 → Vercel 업로드는 `--archive=tgz` 사용.

### 진단 결과 (Task 1, 2026-11-27)

방법: 로컬 backend+frontend, Chrome에서 `/maps/miramar`. 줌 버튼/휠로 -2 → 3 단계 이동하며 DOM 타일 수·표시 크기·Network 요청 확인.

| 줌 | 오버레이 폭 | DOM 타일 수 / 표시 크기 | 관찰 |
| -- | -- | -- | -- |
| -2 | 512px | 0 (타일 레이어 미표시) | 정상 |
| -1 | 1024px | 0 | 정상, 2048px 이미지 축소 |
| 0 | 2048px | 168장 / 64px | 정상 렌더, 요청 폭증 |
| 0.5 / 1 | 2896 / 4096px | 168 / 120장, 90.5 / 128px | 1은 이음매 없음 |
| 0.75 | 3444px | 144장 / 107.6px | **가는 흰 가로·세로 선 보임** |
| 2 | 8192px | 64장 / 256px | 선명, 이상 없음 |
| 3 | 16384px | 36장 / 512px | **뭉개짐(픽셀 번짐)** 육안 확인 |

타일 요청: `/maps/tiles/` 총 349건(줌 0 진입 시점에 격자 x 7~24 × y -25~-8 = 324장, 줌 3에서 패닝 1회에 +25장). 화면에 보이는 것은 168장인데 줌 0 진입 때 그 약 2배를 요청.

- **원인 1 (zoom 0~1 수백 장 요청 → 로딩 깨짐·깜빡임): 요청 폭증은 재현됨, 깜빡임·빈칸은 재현 안 됨.** 줌 0에서 64px로 축소 표시되는 타일을 324장 요청. 단 localhost에서는 타일이 즉시 로드되어(패닝 직후 미로딩 0장) 빈칸 없음, 아래 2048 ImageOverlay가 폴백 역할. 느린 네트워크 스로틀은 검증 못 함(깜빡임은 미확인, 요청 폭증이 해로운 건 확실).
- **원인 2 (소수 줌 이음매): 재현됨.** 줌 0.75(타일 107.6px)에서 타일 경계에 얇은 밝은 선. 정수 줌(0, 1, 2)에서는 안 보임.
- **원인 3 (줌 3 업스케일 뭉개짐): 재현됨.** 줌 3 타일 512px 표시 = 256px 원본의 2배 확대, 도로·건물 가장자리 번짐.
- 추가 증상: 없음(타일 어긋남·라벨 누락·잘못된 타일 없음). 환경 메모: 백엔드 `CORS_ORIGIN`이 5174라서 프론트를 5174로 띄워야 API가 통과(제품 문제 아님, 로컬 설정).

**Task 2 필요한 항목**
- 5단 피라미드 + 단일 TileLayer (`zoomOffset=2`): 필요. 줌 0~1 과요청과 이중 구조 해소.
- 소수 줌 이음매 CSS 보정: 필요(원인 2 재현됨). 피라미드로 타일 표시 배율이 정수에 가까워져도 `zoomSnap=0.25`는 그대로라 소수 줌 이음매는 남음 → 피라미드 적용 후 재확인하고 남으면 CSS 보정.
- 줌 3: `maxZoom=2`로 캡 필요(원인 3 재현됨, 원본 해상도 초과).

**불필요/보류**: 로딩 중 빈칸 대응(예: keepBuffer·플레이스홀더)은 재현 안 돼 불필요.

## 4. 하위 프로젝트 2 — 데이터 모델 (Prisma)

```prisma
model ZoneMatch {
  matchId     String       @id          // PUBG match id
  shard       String                    // steam | kakao
  mapSlug     String                    // erangel | miramar | rondo | taego
  playedAt    DateTime
  collectedAt DateTime     @default(now())
  circles     ZoneCircle[]

  @@index([mapSlug])
}

model ZoneCircle {
  matchId String
  match   ZoneMatch @relation(fields: [matchId], references: [matchId], onDelete: Cascade)
  phase   Int       // 1부터. 매치 내 서로 다른 흰 원이 나온 순서
  x       Float     // cm, 텔레메트리 원본값
  y       Float
  radius  Float

  @@id([matchId, phase])
}

model ZoneHeatmap {
  mapSlug      String
  phase        Int
  sampleCount  Int       // 이 페이즈까지 진행된 판 수
  grid         Bytes     // 256×256 uint8(0~100%), zlib gzip 압축 상태로 저장
  aggregatedAt DateTime

  @@id([mapSlug, phase])
}
```

- 맵 이름 매핑: `Desert_Main→miramar`, `Baltic_Main→erangel`, `Tiger_Main→taego`, `Neon_Main→rondo`.
  4맵 외(사녹·비켄디 등)는 수집 대상 아님.
- 원본 원(`ZoneCircle`)이 Single Source of Truth. `ZoneHeatmap`은 언제든 재생성 가능한 파생 데이터.

## 5. 수집 파이프라인 — `npm run zone:collect`

매일 실행. 단계:

1. 최근 **3일치** `/samples`(steam·kakao, 총 6콜) 조회. 첫 실행은 `--days=13`으로 백필.
   - 매일 3일치를 다시 훑는 이유: 일시 실패한 매치가 이틀 더 자동 재시도된다. 기존 `matchId`는
     건너뛰므로 중복 비용은 메타 조회뿐(레이트리밋 없음).
   - `/samples` 호출 간 간격을 둬 분당 10회 예산을 넘지 않는다.
2. 아직 DB에 없는 ID만 매치 메타 조회(동시성 30) → `matchType === 'competitive'` + 4맵만 남김.
3. 텔레메트리 다운로드(동시성 6, 실패 시 지수 백오프 3회) → `LogGameStatePeriodic`에서 원 추출:
   `poisonGasWarningRadius > 0`인 값 중 직전과 (x, y, r)이 다른 것만 순서대로 phase 1, 2, …
4. 매치 1건 = 1 트랜잭션(`ZoneMatch` + `ZoneCircle.createMany`). 원이 0개인 매치는 저장 안 함.
5. 3회 실패한 매치는 로그만 남기고 다음 매치로 진행(다음날 재시도됨).

종료 시 요약 로그: 조회 ID 수 / 신규 경쟁전 수 / 맵별 저장 수 / 실패 수.

## 6. 집계 — `npm run zone:aggregate`

매월 1일 + 첫 백필 직후 1회 실행.

- 맵·페이즈별로 전체 누적 `ZoneCircle` 사용(누적 집계).
- **커버리지 그리드 순수함수**: 256×256(칸 = 31.25m). 칸 중심이 원 안이면 +1, 최종값 =
  `round(count / sampleCount × 100)`. 원의 바운딩박스 범위 칸만 순회.
- `sampleCount < 30`인 페이즈는 노이즈가 커서 결과에서 제외.
- 결과로 `ZoneHeatmap`을 교체(맵 단위 트랜잭션: 해당 맵 행 전체 삭제 후 삽입 — 페이즈가 반쯤 갱신되거나 30판 미만으로 떨어진 페이즈가 남지 않음).
- 같은 직렬화 함수로 **정적 파일** `frontend/public/heatmaps/<slug>.json` 생성(7절).

## 7. 배포 형태 — 정적 파일 발행 (결정: A안)

백엔드가 라이브가 아니고, Render 무료 티어는 첫 요청에 30~50초 콜드스타트가 있어 반응 속도
요구와 정면 충돌한다. 데이터가 월 1회만 바뀌므로 **집계 결과를 정적 JSON으로 발행해 Vercel
CDN에서 서빙**한다. 추가 비용 0원.

- 파일 형식(API와 동일 — 공용 직렬화 함수 하나에서 생성):
  `{ mapSlug, aggregatedAt, phases: [{ phase, sampleCount, grid }] }`, `grid` = gzip 바이트의 base64
- `vercel.json`에 `/heatmaps/*` → `Cache-Control: public, max-age=3600, stale-while-revalidate=86400`
  (파일명에 해시가 없어 immutable 불가). ETag는 Vercel이 자동 처리.
- 백엔드 `GET /maps/:slug/zone-heatmap`도 유지 — Swagger·로컬 쇼케이스용. 같은 직렬화 함수 사용,
  `ETag = aggregatedAt`, 집계 없으면 404, slug는 기존 Zod 파이프로 검증.
- **프론트는 정적 파일만 읽는다**(코드 경로 하나).

## 8. 프론트 렌더링

새 의존성 없음.

- 로딩: `fetch` → base64 디코드 → 내장 `DecompressionStream('gzip')` → `Uint8Array` →
  페이즈별 **1회만** `OffscreenCanvas` 색칠 → 투명 PNG blob URL. TanStack Query로 캐시
  (`staleTime` 1일).
- 현재 맵 표시 후 `prefetchQuery`로 나머지 3맵 백그라운드 선로딩 → 맵 전환 시 네트워크 대기 없음.
- **페이즈 전환 = opacity 토글만**: 페이즈별 `ImageOverlay`를 모두 마운트해 두고 현재 페이즈만
  opacity 1. 전환 시 디코딩·재계산·네트워크 0.
- hover 툴팁 "이 지점 42% · 312판": 메모리의 `Uint8Array`에서 O(1) 조회.
- UI: 기존 `LayerTogglePanel`에 "자기장 히트맵" 토글. 켜면 페이즈 슬라이더 + 키보드 `1`~`9`.
  범례에 "경쟁전 N판 · 집계일 YYYY-MM-DD". 정적 파일이 없는 맵은 토글 비활성 + "집계 준비중".
- 좌표: 그리드는 맵 전체(0~816,000cm)를 덮으므로 `ImageOverlay` bounds = 기존 맵 bounds 그대로.
  cm→px 변환은 `geo.ts`에 순수함수로 추가.

## 9. 운영 (GitHub Actions `zone-pipeline.yml`)

| job       | 스케줄                           | 동작                                                                      |
| --------- | -------------------------------- | ------------------------------------------------------------------------- |
| collect   | `0 18 * * *` (매일 03:00 KST)    | `zone:collect`                                                            |
| aggregate | `0 0 1 * *` (매월 1일 09:00 KST) | `zone:aggregate` → `frontend/public/heatmaps/*.json` 변경분을 main에 커밋 |

- 둘 다 `workflow_dispatch`(수동 실행) 허용. 시크릿: `DATABASE_URL`, `PUBG_API_KEY`.
- 커밋으로 프론트가 재배포되려면 Vercel Git 연동이 필요 — 구현 시 확인, 연동이 없으면
  `VERCEL_TOKEN`으로 `vercel deploy --prod` 단계를 추가.
- GitHub은 60일간 저장소 활동이 없으면 스케줄 워크플로를 끈다 → 월간 aggregate 커밋이 활동으로
  잡혀 자연히 방지된다.
- cron은 KST "1일 새벽"을 표현할 수 없어(UTC 전날 말일) UTC 1일 00:00 = KST 09:00으로 잡았다.

### 알려진 한계

- **누적 집계**: 패치로 자기장 설정이 바뀌면 옛 데이터가 섞인다. 문제가 되면 기간 창 필터 추가.
- **Vercel Hobby는 비상업 전용**: AdSense 광고 = 상업적 이용. 광고 게재 시점에 Vercel Pro($20/월)
  또는 Cloudflare Pages(무료·상업 허용) 이전 필요 — 이번 범위 밖.
- 스팀+카카오 샤드만 수집(콘솔 제외).

## 10. 테스트

- 백엔드 단위(Jest): 텔레메트리 → 페이즈 원 추출(중복 제거·반경 0 제외), 커버리지 그리드
  순수함수(알려진 원 → 기대 칸 비율), 맵 이름 매핑, 직렬화 라운드트립.
- 백엔드 e2e(Testcontainers): PUBG 클라이언트 스텁으로 collect 2회 → 중복 0건(멱등),
  aggregate 후 `GET /maps/:slug/zone-heatmap` 응답 + `If-None-Match` 304.
- 프론트(Vitest): gzip 그리드 디코드, cm→px 변환.
- 타일: 피라미드 레벨별 타일 수 검증(스크립트 self-check).
- CI(`ci.yml`)는 기존 그대로 위 테스트를 포함해 게이트.

## 11. 변경 파일 개요

- `tools/make-map-tiles.py` — 피라미드 생성
- `frontend/src/components/map/MapCanvas.tsx` — 단일 피라미드 TileLayer, 히트맵 레이어 마운트
- `frontend/src/components/map/ZoneHeatmapLayer.tsx`(신규), `LayerTogglePanel.tsx`
- `frontend/src/api/zoneHeatmap.ts`(신규), `frontend/src/lib/geo.ts`
- `frontend/vercel.json` — 캐시 헤더
- `backend/prisma/schema.prisma` + 마이그레이션
- `backend/src/zone-heatmap/`(신규 모듈: 원 추출·그리드·직렬화·컨트롤러)
- `backend/src/player-stats/pubg-api.client.ts` — samples/matches/telemetry 조회 추가(기존 클라이언트 재사용)
- `backend/scripts/zone-collect.ts`, `backend/scripts/zone-aggregate.ts`(신규)
- `.github/workflows/zone-pipeline.yml`(신규)
- `README.md`, `ARCHITECTURE.md`, `DATA-SOURCES.md` — 기능·파이프라인·한계 반영
