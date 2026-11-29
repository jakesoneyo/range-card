/**
 * 자기장 원 일일 수집 스크립트: npm run zone:collect -- --days=3
 * 앱 컨텍스트(DI)만 띄워 ZoneCollectorService.collect를 1회 실행하고 요약을 출력한다.
 */
import { NestFactory } from '@nestjs/core';
import { ZoneBatchModule } from '../src/zone-heatmap/zone-batch.module';
import { ZoneCollectorService } from '../src/zone-heatmap/zone-collector.service';

/** `--days=N` 또는 `--days N`. 미지정 시 3. 1~13 정수가 아니면 null. */
function parseDays(argv: string[]): number | null {
  const i = argv.findIndex((a) => a === '--days' || a.startsWith('--days='));
  if (i === -1) return 3;
  const raw = argv[i].includes('=') ? argv[i].split('=')[1] : argv[i + 1];
  const n = Number(raw);
  return raw && Number.isInteger(n) && n >= 1 && n <= 13 ? n : null;
}

async function main() {
  const days = parseDays(process.argv.slice(2));
  if (days === null) {
    console.error('사용법: npm run zone:collect -- --days=<1~13 정수>');
    process.exit(1);
  }
  const app = await NestFactory.createApplicationContext(ZoneBatchModule);
  try {
    const s = await app.get(ZoneCollectorService).collect({ days });
    console.log(
      `[zone-collect] 조회 ID ${s.sampledIds} / 신규 경쟁전 ${s.newCompetitive} / 실패 ${s.failed} / 맵별 저장 ${JSON.stringify(s.savedByMap)}`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error('[zone-collect] 실패:', err);
  process.exitCode = 1;
});
