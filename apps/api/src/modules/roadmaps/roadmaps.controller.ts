import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { ListRoadmapsQueryDto, RoadmapDeckDetailQueryDto } from './dto/roadmap-query.dto';
import {
  RoadmapDeckDetailResponseDto,
  RoadmapDetailResponseDto,
  RoadmapListResponseDto,
} from './dto/roadmap-response.dto';
import { RoadmapsService } from './roadmaps.service';

@ApiTags('Roadmaps')
@UseGuards(ThrottlerGuard)
@Controller('roadmaps')
export class RoadmapsController {
  constructor(private readonly roadmapsService: RoadmapsService) {}

  @Get()
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Danh sách lộ trình học đã xuất bản (lọc category/level/search, kèm deckCount, wordCount và progress nếu đã đăng nhập)',
  })
  @ApiOkResponse({ type: RoadmapListResponseDto })
  @ApiBadRequestResponse({ description: 'Tham số truy vấn không hợp lệ' })
  listRoadmaps(
    @CurrentUser() user: AuthUser | undefined,
    @Query() query: ListRoadmapsQueryDto,
  ): Promise<RoadmapListResponseDto> {
    return this.roadmapsService.listRoadmaps(user, query);
  }

  @Get(':slug')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiParam({
    name: 'slug',
    example: 'ielts-academic-foundation',
    description: 'Slug duy nhất của lộ trình học đã xuất bản',
  })
  @ApiOperation({
    summary:
      'Chi tiết lộ trình và danh sách bộ từ OFFICIAL theo thứ tự position kèm trạng thái NOT_STARTED | IN_PROGRESS | COMPLETED',
  })
  @ApiOkResponse({ type: RoadmapDetailResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy lộ trình học đã xuất bản' })
  getRoadmapDetail(
    @CurrentUser() user: AuthUser | undefined,
    @Param('slug') slug: string,
  ): Promise<RoadmapDetailResponseDto> {
    return this.roadmapsService.getRoadmapDetail(user, slug);
  }

  @Get(':slug/decks/:deckId')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiParam({
    name: 'slug',
    example: 'ielts-academic-foundation',
    description: 'Slug duy nhất của lộ trình học đã xuất bản',
  })
  @ApiParam({
    name: 'deckId',
    description: 'UUID bộ từ OFFICIAL thuộc lộ trình',
  })
  @ApiOperation({
    summary:
      'Chi tiết bộ từ OFFICIAL trong lộ trình, danh sách từ vựng (lọc search/srsState, sắp xếp) và 5 chế độ học khả dụng',
  })
  @ApiOkResponse({ type: RoadmapDeckDetailResponseDto })
  @ApiBadRequestResponse({ description: 'deckId hoặc tham số truy vấn không hợp lệ' })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy lộ trình hoặc bộ từ không thuộc lộ trình này',
  })
  getRoadmapDeckDetail(
    @CurrentUser() user: AuthUser | undefined,
    @Param('slug') slug: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Query() query: RoadmapDeckDetailQueryDto,
  ): Promise<RoadmapDeckDetailResponseDto> {
    return this.roadmapsService.getRoadmapDeckDetail(user, slug, deckId, query);
  }
}
