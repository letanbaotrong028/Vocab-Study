import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { validateIdempotencyKeyHeader } from '../../common/utils/idempotency.util';
import {
  CompleteStudySessionDto,
  StartStudySessionDto,
  SubmitStudyAnswerDto,
} from './dto/learning-mutation.dto';
import { ListStudySessionsQueryDto } from './dto/learning-query.dto';
import {
  AbandonStudySessionResponseDto,
  CompleteStudySessionResponseDto,
  LearningHubResponseDto,
  StudySessionDetailResponseDto,
  StudySessionListResponseDto,
  SubmitStudyAnswerResponseDto,
} from './dto/learning-response.dto';
import { LearningService } from './learning.service';

@ApiTags('Learning')
@ApiBearerAuth('bearer')
@UseGuards(ThrottlerGuard, JwtAuthGuard)
@Controller('learning')
export class LearningController {
  constructor(private readonly learningService: LearningService) {}

  @Get('hub')
  @ApiOperation({
    summary:
      'Learning Hub: buổi học đang dở (IN_PROGRESS), số từ đến hạn ôn (dueCountToday), bộ từ gần đây & lịch sử ngắn',
  })
  @ApiOkResponse({ type: LearningHubResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  getHub(@CurrentUser('id') userId: string): Promise<LearningHubResponseDto> {
    return this.learningService.getHub(userId);
  }

  @Post('sessions')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Khóa idempotency bắt buộc (1-100 ký tự, regex ^[A-Za-z0-9._:-]{1,100}$)',
  })
  @ApiOperation({
    summary:
      'Bắt đầu phiên học mới (DECK hoặc DAILY_REVIEW, 5 chế độ: FLASHCARD/QUIZ/LISTENING/TYPING/MATCHING)',
  })
  @ApiCreatedResponse({
    type: StudySessionDetailResponseDto,
    description: 'Đã tạo phiên học mới (201)',
  })
  @ApiOkResponse({
    type: StudySessionDetailResponseDto,
    description: 'Retry cùng Idempotency-Key và cùng tham số trả lại phiên học đã tạo (200)',
  })
  @ApiBadRequestResponse({
    description:
      'Thiếu Idempotency-Key hoặc vi phạm ràng buộc DECK/DAILY_REVIEW (DECK thiếu deckId, DAILY_REVIEW có deckId/pathId)',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ hoặc lộ trình hợp lệ' })
  @ApiConflictResponse({ description: 'Idempotency-Key đã dùng với tham số khác' })
  @ApiUnprocessableEntityResponse({
    description: 'Bộ từ rỗng, chưa có từ đến hạn, hoặc không đủ 2 cặp rõ ràng cho MATCHING',
  })
  async startSession(
    @CurrentUser('id') userId: string,
    @Headers('idempotency-key') rawIdempotencyKey: string | string[] | undefined,
    @Body() dto: StartStudySessionDto,
    @Res({ passthrough: true }) res: Response,
  ): Promise<StudySessionDetailResponseDto> {
    const idempotencyKey = validateIdempotencyKeyHeader(rawIdempotencyKey);
    const result = await this.learningService.startSession(userId, idempotencyKey, dto);
    res.status(result.statusCode);
    return result.body;
  }

  @Get('sessions')
  @ApiOperation({ summary: 'Lịch sử các phiên học của người dùng hiện tại (có lọc & phân trang)' })
  @ApiOkResponse({ type: StudySessionListResponseDto })
  @ApiBadRequestResponse({ description: 'Tham số truy vấn không hợp lệ' })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  listSessions(
    @CurrentUser('id') userId: string,
    @Query() query: ListStudySessionsQueryDto,
  ): Promise<StudySessionListResponseDto> {
    return this.learningService.listSessions(userId, query);
  }

  @Get('sessions/:sessionId')
  @ApiParam({ name: 'sessionId', description: 'UUID phiên học' })
  @ApiOperation({
    summary:
      'Chi tiết phiên học để tiếp tục (chỉ tiết lộ revealedAnswer cho các câu đã trả lời, tuyệt đối ẩn answerSpec của câu chưa trả lời)',
  })
  @ApiOkResponse({ type: StudySessionDetailResponseDto })
  @ApiBadRequestResponse({ description: 'sessionId không phải UUID hợp lệ' })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy phiên học hoặc không thuộc chủ sở hữu' })
  getSessionDetail(
    @CurrentUser('id') userId: string,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
  ): Promise<StudySessionDetailResponseDto> {
    return this.learningService.getSessionDetail(userId, sessionId);
  }

  @Post('sessions/:sessionId/items/:itemId/answer')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'sessionId', description: 'UUID phiên học' })
  @ApiParam({ name: 'itemId', description: 'UUID câu hỏi trong phiên học' })
  @ApiOperation({
    summary:
      'Nộp câu trả lời cho 1 câu hỏi (chấm điểm ở server, tự cập nhật SRS nếu phiên thuộc DAILY_REVIEW hoặc DECK+FLASHCARD)',
  })
  @ApiOkResponse({ type: SubmitStudyAnswerResponseDto })
  @ApiBadRequestResponse({
    description: 'Sai loại payload theo mode hoặc lựa chọn/văn bản không hợp lệ',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy phiên học hoặc câu hỏi' })
  @ApiConflictResponse({
    description:
      'Phiên đã kết thúc/hủy, câu hỏi đã được trả lời với đáp án khác, hoặc xung đột SRS',
  })
  submitAnswer(
    @CurrentUser('id') userId: string,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
    @Body() dto: SubmitStudyAnswerDto,
  ): Promise<SubmitStudyAnswerResponseDto> {
    return this.learningService.submitAnswer(userId, sessionId, itemId, dto);
  }

  @Post('sessions/:sessionId/complete')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'sessionId', description: 'UUID phiên học' })
  @ApiOperation({
    summary:
      'Hoàn thành phiên học (server tự tính elapsedMs & XP, gọi vocabstudy_complete_study_session, mở khóa Achievement idempotent)',
  })
  @ApiOkResponse({ type: CompleteStudySessionResponseDto })
  @ApiBadRequestResponse({
    description: 'sessionId hoặc body không hợp lệ (không nhận XP/elapsedMs từ client)',
  })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy phiên học' })
  @ApiConflictResponse({ description: 'Phiên học đã bị hủy (ABANDONED)' })
  @ApiUnprocessableEntityResponse({ description: 'Chưa trả lời đầy đủ tất cả câu hỏi trong phiên' })
  completeSession(
    @CurrentUser('id') userId: string,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
    @Body() _dto: CompleteStudySessionDto,
  ): Promise<CompleteStudySessionResponseDto> {
    return this.learningService.completeSession(userId, sessionId);
  }

  @Post('sessions/:sessionId/abandon')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'sessionId', description: 'UUID phiên học' })
  @ApiOperation({ summary: 'Hủy phiên học đang diễn ra (IN_PROGRESS -> ABANDONED, idempotent)' })
  @ApiOkResponse({ type: AbandonStudySessionResponseDto })
  @ApiBadRequestResponse({ description: 'sessionId không phải UUID hợp lệ' })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy phiên học' })
  @ApiConflictResponse({ description: 'Không thể hủy phiên học đã hoàn thành (COMPLETED)' })
  abandonSession(
    @CurrentUser('id') userId: string,
    @Param('sessionId', new ParseUUIDPipe()) sessionId: string,
  ): Promise<AbandonStudySessionResponseDto> {
    return this.learningService.abandonSession(userId, sessionId);
  }
}
