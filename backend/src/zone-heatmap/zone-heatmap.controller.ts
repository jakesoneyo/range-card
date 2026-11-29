// GET /maps/:slug/zone-heatmap — 집계된 히트맵을 ETag 캐시와 함께 돌려주는 공개 읽기 API.
import {
  Controller,
  Get,
  Headers,
  NotFoundException,
  Param,
  Res,
} from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import type { Response } from 'express';
import { z } from 'zod';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import type { ZoneHeatmapFile } from './heatmap-serializer';
import { ZoneAggregatorService } from './zone-aggregator.service';
import { MAP_SLUGS } from './zone-map';
import type { MapSlug } from './zone-map';

const SlugSchema = z.enum(MAP_SLUGS as [MapSlug, ...MapSlug[]]);

@ApiTags('zone-heatmap')
@Controller('maps/:slug/zone-heatmap')
export class ZoneHeatmapController {
  constructor(private readonly aggregator: ZoneAggregatorService) {}

  /**
   * 맵의 페이즈별 자기장 커버리지 히트맵. 데이터가 월 1회만 바뀌므로 aggregatedAt을
   * ETag로 써서 재방문 시 304로 본문 전송을 생략한다.
   * @param slug 수집 대상 4맵 중 하나(아니면 400)
   * @param ifNoneMatch 클라이언트가 가진 ETag
   * @throws NotFoundException 유효한 slug지만 아직 집계가 없을 때
   */
  @Get()
  @ApiOperation({ summary: '맵별 자기장 히트맵(월간 집계)' })
  @ApiResponse({ status: 304, description: 'If-None-Match 일치' })
  @ApiResponse({ status: 404, description: '집계 없음' })
  async findOne(
    @Param('slug', new ZodValidationPipe(SlugSchema)) slug: MapSlug,
    @Headers('if-none-match') ifNoneMatch: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<ZoneHeatmapFile | undefined> {
    const file = await this.aggregator.findHeatmap(slug);
    if (!file) throw new NotFoundException(`${slug}: 집계된 히트맵이 없음`);

    // Express 자동 약한 ETag가 덮어쓰지 않도록 직접 헤더를 먼저 지정한다(200·304 공통)
    const etag = `"${Date.parse(file.aggregatedAt)}"`;
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    if (ifNoneMatch === etag) {
      res.status(304);
      return undefined;
    }
    return file;
  }
}
