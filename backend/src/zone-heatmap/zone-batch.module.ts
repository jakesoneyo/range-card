/**
 * 배치 스크립트(zone:collect / zone:aggregate) 전용 루트 모듈.
 * AppModule을 띄우면 JwtStrategy가 JWT_SECRET을 요구해 Actions(시크릿 없음)에서 부팅이 죽으므로, 인증·HTTP 모듈 없이 DI만 구성한다.
 */
import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { PrismaModule } from '../prisma/prisma.module';
import { ZoneHeatmapModule } from './zone-heatmap.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    ZoneHeatmapModule,
  ],
})
export class ZoneBatchModule {}
