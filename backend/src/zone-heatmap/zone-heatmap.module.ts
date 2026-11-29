import { Module } from '@nestjs/common';
import { PlayerStatsModule } from '../player-stats/player-stats.module';
import { ZoneCollectorService } from './zone-collector.service';

/** 자기장 히트맵 수집·집계 모듈. PubgApiClient는 PlayerStatsModule에서 가져와 재사용한다. */
@Module({
  imports: [PlayerStatsModule],
  providers: [ZoneCollectorService],
})
export class ZoneHeatmapModule {}
