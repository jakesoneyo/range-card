/**
 * 월간 히트맵 집계 스크립트: npm run zone:aggregate
 * ZoneHeatmap을 재계산하고 frontend/public/heatmaps/<slug>.json을 발행한다.
 */
import { NestFactory } from '@nestjs/core';
import { resolve } from 'path';
import { ZoneBatchModule } from '../src/zone-heatmap/zone-batch.module';
import { ZoneAggregatorService } from '../src/zone-heatmap/zone-aggregator.service';

async function main() {
  const app = await NestFactory.createApplicationContext(ZoneBatchModule);
  try {
    const aggregator = app.get(ZoneAggregatorService);
    const counts = await aggregator.aggregateAll();
    const written = await aggregator.writeStaticFiles(
      resolve(__dirname, '../../frontend/public/heatmaps'),
    );
    console.log(
      `[zone-aggregate] 맵별 저장 페이즈 ${JSON.stringify(counts)} / 발행 파일 ${written.join(', ') || '없음'}`,
    );
  } finally {
    await app.close();
  }
}

main().catch((err: unknown) => {
  console.error('[zone-aggregate] 실패:', err);
  process.exitCode = 1;
});
