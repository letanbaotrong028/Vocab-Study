import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsInt, IsObject, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { RecallRating, StudyMode, StudySource } from '../../../../generated/prisma/enums';
import {
  LEARNING_DEFAULT_SESSION_LIMIT,
  LEARNING_MAX_SESSION_LIMIT,
} from '../learning-engine.util';

function trimToOptionalString({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export class StartStudySessionDto {
  @ApiProperty({
    enum: StudySource,
    example: StudySource.DECK,
    description:
      'DECK: học theo bộ từ (bắt buộc deckId); DAILY_REVIEW: ôn tập các từ đến hạn SRS (không truyền deckId)',
  })
  @IsEnum(StudySource)
  source!: StudySource;

  @ApiProperty({ enum: StudyMode, example: StudyMode.FLASHCARD })
  @IsEnum(StudyMode)
  mode!: StudyMode;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Bắt buộc khi source = DECK; cấm truyền khi source = DAILY_REVIEW',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsUUID(undefined, { message: 'deckId phải là UUID hợp lệ' })
  deckId?: string;

  @ApiPropertyOptional({
    example: '660e8400-e29b-41d4-a716-446655440000',
    description: 'Tùy chọn gắn ngữ cảnh lộ trình đã xuất bản khi học bộ từ OFFICIAL',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsUUID(undefined, { message: 'pathId phải là UUID hợp lệ' })
  pathId?: string;

  @ApiPropertyOptional({
    default: LEARNING_DEFAULT_SESSION_LIMIT,
    minimum: 1,
    maximum: LEARNING_MAX_SESSION_LIMIT,
    description: 'Số lượng câu hỏi tối đa trong buổi học (1–50)',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(LEARNING_MAX_SESSION_LIMIT)
  limit?: number;
}

export class SubmitStudyAnswerDto {
  @ApiPropertyOptional({
    enum: RecallRating,
    example: RecallRating.GOOD,
    description: 'Bắt buộc cho chế độ FLASHCARD; không truyền cho QUIZ/LISTENING/TYPING/MATCHING',
  })
  @IsOptional()
  @IsEnum(RecallRating)
  recallRating?: RecallRating;

  @ApiPropertyOptional({
    type: Object,
    example: { selectedOptionId: 'opt_1' },
    description:
      'Bắt buộc cho QUIZ/LISTENING ({ selectedOptionId }), TYPING ({ text }), MATCHING ({ selectedMatchId }); không truyền cho FLASHCARD',
  })
  @IsOptional()
  @IsObject({ message: 'submittedAnswer phải là một object JSON hợp lệ' })
  submittedAnswer?: Record<string, unknown>;

  @ApiPropertyOptional({
    example: 3200,
    minimum: 0,
    maximum: 3_600_000,
    description: 'Thời gian phản hồi câu hỏi (ms, tùy chọn, không dùng để tính XP)',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(3_600_000)
  responseMs?: number;
}

/**
 * Empty body contract for session completion: client MUST NOT send elapsedMs or XP.
 * Combined with global ValidationPipe({ forbidNonWhitelisted: true }), forged fields are rejected (400).
 */
export class CompleteStudySessionDto {}
