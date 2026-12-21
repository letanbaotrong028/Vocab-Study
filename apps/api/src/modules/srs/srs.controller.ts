import { Controller, Get, Param, ParseUUIDPipe, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { ListDueSrsQueryDto, SrsProgressHistoryQueryDto } from './dto/srs-query.dto';
import {
  SrsDueListResponseDto,
  SrsSenseProgressResponseDto,
  SrsSummaryResponseDto,
} from './dto/srs-response.dto';
import { SrsService } from './srs.service';

@ApiTags('SRS')
@ApiBearerAuth('bearer')
@UseGuards(ThrottlerGuard, JwtAuthGuard)
@Controller('srs')
export class SrsController {
  constructor(private readonly srsService: SrsService) {}

  @Get('due')
  @ApiOperation({
    summary: 'Danh sách từ đến hạn ôn tập SRS (dueAt <= now), ưu tiên quá hạn lâu nhất trước',
  })
  @ApiOkResponse({ type: SrsDueListResponseDto })
  @ApiBadRequestResponse({ description: 'Tham số truy vấn không hợp lệ' })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy deckId hoặc không có quyền truy cập' })
  listDue(
    @CurrentUser('id') userId: string,
    @Query() query: ListDueSrsQueryDto,
  ): Promise<SrsDueListResponseDto> {
    return this.srsService.listDue(userId, query);
  }

  @Get('summary')
  @ApiOperation({
    summary:
      'Tổng hợp trạng thái SRS theo NEW / LEARNING / REVIEW / MASTERED, số từ đến hạn và tổng lượt ôn',
  })
  @ApiOkResponse({ type: SrsSummaryResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  getSummary(@CurrentUser('id') userId: string): Promise<SrsSummaryResponseDto> {
    return this.srsService.getSummary(userId);
  }

  @Get('progress/:senseId')
  @ApiParam({ name: 'senseId', description: 'UUID của nghĩa từ vựng cần xem tiến độ SM-2' })
  @ApiOperation({
    summary: 'Chi tiết tiến độ SM-2 hiện tại và lịch sử review_logs gần nhất của 1 mục từ',
  })
  @ApiOkResponse({ type: SrsSenseProgressResponseDto })
  @ApiBadRequestResponse({ description: 'senseId hoặc limit không hợp lệ' })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy nghĩa từ vựng hoặc không có quyền truy cập' })
  getSenseProgress(
    @CurrentUser('id') userId: string,
    @Param('senseId', new ParseUUIDPipe()) senseId: string,
    @Query() query: SrsProgressHistoryQueryDto,
  ): Promise<SrsSenseProgressResponseDto> {
    return this.srsService.getSenseProgress(userId, senseId, query);
  }
}
