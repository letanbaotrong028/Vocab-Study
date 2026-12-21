import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { RecallRating, SrsState } from '../../../../generated/prisma/enums';
import { SenseExampleResponseDto } from '../../vocabulary/dto/vocabulary-response.dto';

export class SrsPaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 12 })
  total!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}

export class SrsDueItemDto {
  @ApiProperty()
  senseId!: string;

  @ApiProperty()
  entryId!: string;

  @ApiProperty({ example: 'empirical' })
  term!: string;

  @ApiProperty({ example: 'en' })
  language!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '/ɪmˈpɪr.ɪ.kəl/' })
  ipa!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  audioUrl!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'adjective' })
  partOfSpeech!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'dựa trên thực nghiệm' })
  meaningVi!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  definitionEn!: string | null;

  @ApiProperty({ type: [SenseExampleResponseDto] })
  examples!: SenseExampleResponseDto[];

  @ApiProperty({ enum: SrsState, example: SrsState.REVIEW })
  state!: SrsState;

  @ApiProperty({ example: 2 })
  repetitionCount!: number;

  @ApiProperty({ example: 6 })
  intervalDays!: number;

  @ApiProperty({ example: 2.5 })
  easeFactor!: number;

  @ApiProperty({ type: Date })
  dueAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  lastReviewedAt!: Date | null;

  @ApiProperty({ example: 2 })
  reviewCount!: number;

  @ApiProperty({ example: 0 })
  lapseCount!: number;

  @ApiProperty({ example: 2 })
  rowVersion!: number;

  @ApiProperty({ example: true })
  isSaved!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  personalNote!: string | null;
}

export class SrsDueListResponseDto {
  @ApiProperty({ type: [SrsDueItemDto] })
  items!: SrsDueItemDto[];

  @ApiProperty({ type: SrsPaginationMetaDto })
  meta!: SrsPaginationMetaDto;
}

export class SrsStateCountsDto {
  @ApiProperty({ example: 15 })
  NEW!: number;

  @ApiProperty({ example: 8 })
  LEARNING!: number;

  @ApiProperty({ example: 24 })
  REVIEW!: number;

  @ApiProperty({ example: 12 })
  MASTERED!: number;
}

export class SrsSummaryResponseDto {
  @ApiProperty({ type: SrsStateCountsDto })
  counts!: SrsStateCountsDto;

  @ApiProperty({ example: 7, description: 'Số từ đến hạn ôn ngay lúc này (dueAt <= now)' })
  dueCountToday!: number;

  @ApiProperty({ example: 4, description: 'Số từ sắp đến hạn trong 24 giờ tới' })
  upcomingDue24h!: number;

  @ApiProperty({
    example: 59,
    description: 'Tổng số từ đang theo dõi (NEW + LEARNING + REVIEW + MASTERED)',
  })
  totalTrackedWords!: number;

  @ApiProperty({ example: 142, description: 'Tổng số lượt ôn tập SRS đã thực hiện' })
  totalReviews!: number;
}

export class SrsProgressSenseRefDto {
  @ApiProperty()
  senseId!: string;

  @ApiProperty()
  entryId!: string;

  @ApiProperty({ example: 'empirical' })
  term!: string;

  @ApiProperty({ example: 'en' })
  language!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  ipa!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  audioUrl!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  partOfSpeech!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  meaningVi!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  definitionEn!: string | null;

  @ApiProperty({ example: false })
  isSaved!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  personalNote!: string | null;
}

export class SrsProgressMetricsDto {
  @ApiProperty({ enum: SrsState, example: SrsState.REVIEW })
  state!: SrsState;

  @ApiProperty({ example: 2 })
  repetitionCount!: number;

  @ApiProperty({ example: 6 })
  intervalDays!: number;

  @ApiProperty({ example: 2.5 })
  easeFactor!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  dueAt!: Date | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  lastReviewedAt!: Date | null;

  @ApiProperty({ example: 2 })
  reviewCount!: number;

  @ApiProperty({ example: 0 })
  lapseCount!: number;

  @ApiProperty({ example: 2 })
  rowVersion!: number;

  @ApiProperty({ example: false })
  isDue!: boolean;
}

export class SrsReviewLogItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  studyAnswerId!: string;

  @ApiProperty({ enum: RecallRating, example: RecallRating.GOOD })
  rating!: RecallRating;

  @ApiProperty({ type: Object })
  beforeState!: Record<string, unknown>;

  @ApiProperty({ type: Object })
  afterState!: Record<string, unknown>;

  @ApiProperty()
  reviewedAt!: Date;
}

export class SrsSenseProgressResponseDto {
  @ApiProperty({ type: SrsProgressSenseRefDto })
  sense!: SrsProgressSenseRefDto;

  @ApiProperty({ type: SrsProgressMetricsDto })
  progress!: SrsProgressMetricsDto;

  @ApiProperty({ type: [SrsReviewLogItemDto] })
  reviewLogs!: SrsReviewLogItemDto[];
}
