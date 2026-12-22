import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DeckKind,
  DeckVisibility,
  RecallRating,
  SessionStatus,
  SrsState,
  StudyMode,
  StudySource,
} from '../../../../generated/prisma/enums';

export class LearningPaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 5 })
  total!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}

export class LearningInProgressSessionDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: StudySource })
  source!: StudySource;

  @ApiProperty({ enum: StudyMode })
  mode!: StudyMode;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  pathId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckTitle!: string | null;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiProperty({ example: 4 })
  answeredCount!: number;

  @ApiProperty()
  startedAt!: Date;
}

export class LearningRecentDeckDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'IELTS Academic — Education & Research' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ enum: DeckKind })
  kind!: DeckKind;

  @ApiProperty({ enum: DeckVisibility })
  visibility!: DeckVisibility;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  lastStudiedAt!: Date | null;
}

export class StudySessionSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: StudySource })
  source!: StudySource;

  @ApiProperty({ enum: StudyMode })
  mode!: StudyMode;

  @ApiProperty({ enum: SessionStatus })
  status!: SessionStatus;

  @ApiProperty({ example: true })
  updatesSrs!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  pathId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckTitle!: string | null;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiProperty({ example: 10 })
  answeredCount!: number;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 8 })
  correctCount!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 80 })
  accuracyPercent!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true, example: 142500 })
  elapsedMs!: number | null;

  @ApiProperty({ example: 26 })
  xpGranted!: number;

  @ApiProperty()
  startedAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  completedAt!: Date | null;
}

export class LearningHubStatsDto {
  @ApiProperty({ example: 50 })
  xpTotal!: number;

  @ApiProperty({ example: 1 })
  level!: number;

  @ApiProperty({ example: 3 })
  currentStreak!: number;

  @ApiProperty({ example: 4 })
  completedSessions!: number;
}

export class LearningHubResponseDto {
  @ApiPropertyOptional({ type: LearningInProgressSessionDto, nullable: true })
  inProgressSession!: LearningInProgressSessionDto | null;

  @ApiProperty({ example: 6 })
  dueCountToday!: number;

  @ApiProperty({ type: [LearningRecentDeckDto] })
  recentDecks!: LearningRecentDeckDto[];

  @ApiProperty({ type: [StudySessionSummaryDto] })
  recentSessions!: StudySessionSummaryDto[];

  @ApiProperty({ type: LearningHubStatsDto })
  stats!: LearningHubStatsDto;
}

export class StudySessionListResponseDto {
  @ApiProperty({ type: [StudySessionSummaryDto] })
  items!: StudySessionSummaryDto[];

  @ApiProperty({ type: LearningPaginationMetaDto })
  meta!: LearningPaginationMetaDto;
}

export class StudySessionItemAnswerDto {
  @ApiProperty()
  id!: string;

  @ApiPropertyOptional({ type: Object, nullable: true })
  submittedAnswer!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  isCorrect!: boolean | null;

  @ApiPropertyOptional({ enum: RecallRating, nullable: true })
  recallRating!: RecallRating | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  responseMs!: number | null;

  @ApiProperty()
  answeredAt!: Date;
}

export class StudySessionItemResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  senseId!: string;

  @ApiProperty({ example: 1 })
  position!: number;

  @ApiProperty({ type: Object })
  promptSnapshot!: Record<string, unknown>;

  @ApiProperty({ example: false })
  answered!: boolean;

  @ApiPropertyOptional({ type: StudySessionItemAnswerDto, nullable: true })
  answer!: StudySessionItemAnswerDto | null;

  @ApiPropertyOptional({
    type: Object,
    nullable: true,
    description: 'Luôn là null khi câu hỏi chưa được trả lời; chỉ tiết lộ sau khi đã nộp đáp án',
  })
  revealedAnswer!: Record<string, unknown> | null;
}

export class StudySessionDetailResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: StudySource })
  source!: StudySource;

  @ApiProperty({ enum: StudyMode })
  mode!: StudyMode;

  @ApiProperty({ enum: SessionStatus })
  status!: SessionStatus;

  @ApiProperty({
    example: true,
    description:
      'true với DAILY_REVIEW (mọi chế độ) hoặc DECK + FLASHCARD; false với luyện tập thuần',
  })
  updatesSrs!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  pathId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckTitle!: string | null;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiProperty({ example: 2 })
  answeredCount!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  correctCount!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  accuracyPercent!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  elapsedMs!: number | null;

  @ApiProperty({ example: 0 })
  xpGranted!: number;

  @ApiProperty()
  startedAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  completedAt!: Date | null;

  @ApiProperty({ type: [StudySessionItemResponseDto] })
  items!: StudySessionItemResponseDto[];
}

export class AppliedSrsProgressDto {
  @ApiProperty({ enum: SrsState })
  state!: SrsState;

  @ApiProperty({ example: 1 })
  repetitionCount!: number;

  @ApiProperty({ example: 1 })
  intervalDays!: number;

  @ApiProperty({ example: 2.5 })
  easeFactor!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  dueAt!: Date | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  lastReviewedAt!: Date | null;

  @ApiProperty({ example: 1 })
  reviewCount!: number;

  @ApiProperty({ example: 0 })
  lapseCount!: number;

  @ApiProperty({ example: 1 })
  rowVersion!: number;
}

export class SubmitStudyAnswerResponseDto {
  @ApiProperty()
  sessionId!: string;

  @ApiProperty()
  itemId!: string;

  @ApiProperty()
  answerId!: string;

  @ApiProperty({ example: false })
  alreadyAnswered!: boolean;

  @ApiProperty({ example: 3 })
  answeredCount!: number;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiPropertyOptional({ type: Boolean, nullable: true })
  isCorrect!: boolean | null;

  @ApiPropertyOptional({ enum: RecallRating, nullable: true })
  recallRating!: RecallRating | null;

  @ApiPropertyOptional({ type: Object, nullable: true })
  submittedAnswer!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'EXACT' })
  feedbackCode!: string | null;

  @ApiProperty({ type: Object })
  revealedAnswer!: Record<string, unknown>;

  @ApiPropertyOptional({ type: AppliedSrsProgressDto, nullable: true })
  srsProgress!: AppliedSrsProgressDto | null;

  @ApiProperty()
  answeredAt!: Date;
}

export class UnlockedAchievementDto {
  @ApiProperty({ example: 'FIRST_STUDY_DAY' })
  code!: string;

  @ApiProperty({ example: 'Ngày học đầu tiên' })
  title!: string;

  @ApiProperty({ example: 20 })
  xpReward!: number;
}

export class WordToReviewDto {
  @ApiProperty()
  senseId!: string;

  @ApiProperty({ example: 'empirical' })
  term!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'dựa trên thực nghiệm' })
  meaningVi!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  definitionEn!: string | null;
}

export class CompletionUserStatsDto {
  @ApiProperty({ example: 50 })
  xpTotal!: number;

  @ApiProperty({ example: 1 })
  level!: number;

  @ApiProperty({ example: 1 })
  currentStreak!: number;
}

export class CompleteStudySessionResponseDto {
  @ApiProperty()
  sessionId!: string;

  @ApiProperty({ example: true })
  wasNewlyCompleted!: boolean;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiProperty({ example: 8 })
  correctCount!: number;

  @ApiProperty({ example: 2 })
  incorrectCount!: number;

  @ApiProperty({ example: 80 })
  accuracyPercent!: number;

  @ApiProperty({ example: 142500 })
  elapsedMs!: number;

  @ApiProperty({ example: 26 })
  xpGranted!: number;

  @ApiProperty({ example: 20 })
  achievementXpGranted!: number;

  @ApiProperty({ type: [UnlockedAchievementDto] })
  newAchievements!: UnlockedAchievementDto[];

  @ApiProperty({ type: [WordToReviewDto] })
  wordsToReview!: WordToReviewDto[];

  @ApiProperty({ type: CompletionUserStatsDto })
  stats!: CompletionUserStatsDto;
}

export class AbandonStudySessionResponseDto {
  @ApiProperty()
  sessionId!: string;

  @ApiProperty({ enum: SessionStatus, example: SessionStatus.ABANDONED })
  status!: SessionStatus;

  @ApiProperty({ example: false })
  wasAlreadyAbandoned!: boolean;

  @ApiProperty({ example: 2 })
  answeredCount!: number;

  @ApiProperty({ example: 10 })
  itemCount!: number;
}
