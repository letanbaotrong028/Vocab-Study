import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SrsState, StudyMode } from '../../../../generated/prisma/enums';
import { SenseExampleResponseDto } from '../../vocabulary/dto/vocabulary-response.dto';
import { ROADMAP_DECK_STATUSES, type RoadmapDeckStatus } from '../roadmap-progress.util';

export class RoadmapPaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 4 })
  total!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}

export class RoadmapProgressDto {
  @ApiProperty({ example: 1 })
  completedDecks!: number;

  @ApiProperty({ example: 1 })
  inProgressDecks!: number;

  @ApiProperty({ example: 2 })
  totalDecks!: number;

  @ApiProperty({ example: 50, description: 'Phần trăm số bộ từ đã hoàn thành (0-100)' })
  completionPercent!: number;
}

export class RoadmapListItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'ielts-academic-foundation' })
  slug!: string;

  @ApiProperty({ example: 'Lộ trình IELTS Academic Foundation' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'IELTS' })
  category!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'B1-B2' })
  level!: string | null;

  @ApiProperty({ example: 2 })
  deckCount!: number;

  @ApiProperty({ example: 10 })
  wordCount!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  publishedAt!: Date | null;

  @ApiPropertyOptional({
    type: RoadmapProgressDto,
    nullable: true,
    description: 'Tiến độ học cá nhân (null khi chưa đăng nhập)',
  })
  progress!: RoadmapProgressDto | null;
}

export class RoadmapListResponseDto {
  @ApiProperty({ type: [RoadmapListItemDto] })
  items!: RoadmapListItemDto[];

  @ApiProperty({ type: RoadmapPaginationMetaDto })
  meta!: RoadmapPaginationMetaDto;
}

export class RoadmapDeckSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 1 })
  position!: number;

  @ApiProperty({ example: 'IELTS Academic — Education & Research' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ example: 5 })
  itemCount!: number;

  @ApiProperty({ enum: ROADMAP_DECK_STATUSES, example: 'IN_PROGRESS' })
  status!: RoadmapDeckStatus;

  @ApiProperty({ example: 3, description: 'Số từ có reviewCount > 0 (state !== NEW)' })
  learnedCount!: number;

  @ApiProperty({ example: 2, description: 'Số từ đạt trạng thái REVIEW hoặc MASTERED' })
  qualifiedCount!: number;

  @ApiProperty({ example: 1, description: 'Số từ đạt trạng thái MASTERED' })
  masteredCount!: number;

  @ApiProperty({ example: 5, description: 'Tổng số từ active trong bộ từ' })
  totalCount!: number;

  @ApiProperty({
    example: 40,
    description: 'Phần trăm từ đạt chuẩn hoàn thành (qualifiedCount/totalCount)',
  })
  completionPercent!: number;
}

export class RoadmapDetailResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'ielts-academic-foundation' })
  slug!: string;

  @ApiProperty({ example: 'Lộ trình IELTS Academic Foundation' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'IELTS' })
  category!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'B1-B2' })
  level!: string | null;

  @ApiProperty({ example: 2 })
  deckCount!: number;

  @ApiProperty({ example: 10 })
  wordCount!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  publishedAt!: Date | null;

  @ApiPropertyOptional({
    type: RoadmapProgressDto,
    nullable: true,
    description: 'Tiến độ tổng thể lộ trình (null khi chưa đăng nhập)',
  })
  progress!: RoadmapProgressDto | null;

  @ApiProperty({ type: [RoadmapDeckSummaryDto] })
  decks!: RoadmapDeckSummaryDto[];
}

export class RoadmapRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'ielts-academic-foundation' })
  slug!: string;

  @ApiProperty({ example: 'Lộ trình IELTS Academic Foundation' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  category!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  level!: string | null;
}

export class RoadmapAdjacentDeckRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 2 })
  position!: number;

  @ApiProperty({ example: 'IELTS Academic — Environment & Sustainability' })
  title!: string;
}

export class RoadmapDeckNavigationDto {
  @ApiPropertyOptional({ type: RoadmapAdjacentDeckRefDto, nullable: true })
  previousDeck!: RoadmapAdjacentDeckRefDto | null;

  @ApiPropertyOptional({ type: RoadmapAdjacentDeckRefDto, nullable: true })
  nextDeck!: RoadmapAdjacentDeckRefDto | null;
}

export class RoadmapDeckWordItemDto {
  @ApiProperty()
  itemId!: string;

  @ApiProperty({ example: 1 })
  position!: number;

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

  @ApiProperty({ type: [String] })
  synonyms!: string[];

  @ApiProperty({ type: [String] })
  antonyms!: string[];

  @ApiProperty({ example: 1 })
  contentVersion!: number;

  @ApiProperty({ type: [SenseExampleResponseDto] })
  examples!: SenseExampleResponseDto[];

  @ApiPropertyOptional({ example: false, description: 'Chỉ trả về khi người dùng đã đăng nhập' })
  isSaved?: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'Chỉ trả về khi người dùng đã đăng nhập',
  })
  personalNote?: string | null;

  @ApiPropertyOptional({
    enum: SrsState,
    description: 'Trạng thái SRS hiện tại (chỉ trả về khi người dùng đã đăng nhập)',
  })
  srsState?: SrsState;
}

export class RoadmapDeckDetailResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 1 })
  position!: number;

  @ApiProperty({ example: 'IELTS Academic — Education & Research' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ type: RoadmapRefDto })
  roadmap!: RoadmapRefDto;

  @ApiProperty({ type: RoadmapDeckNavigationDto })
  navigation!: RoadmapDeckNavigationDto;

  @ApiProperty({ enum: ROADMAP_DECK_STATUSES, example: 'IN_PROGRESS' })
  status!: RoadmapDeckStatus;

  @ApiProperty({ example: 3 })
  learnedCount!: number;

  @ApiProperty({ example: 2 })
  qualifiedCount!: number;

  @ApiProperty({ example: 1 })
  masteredCount!: number;

  @ApiProperty({ example: 5 })
  totalCount!: number;

  @ApiProperty({ example: 40 })
  completionPercent!: number;

  @ApiProperty({
    enum: StudyMode,
    isArray: true,
    example: [
      StudyMode.FLASHCARD,
      StudyMode.QUIZ,
      StudyMode.LISTENING,
      StudyMode.TYPING,
      StudyMode.MATCHING,
    ],
    description: 'Danh sách các chế độ học khả dụng cho bộ từ này',
  })
  availableModes!: StudyMode[];

  @ApiProperty({ example: 5, description: 'Số mục từ khớp bộ lọc search/srsState hiện tại' })
  filteredCount!: number;

  @ApiProperty({ type: [RoadmapDeckWordItemDto] })
  items!: RoadmapDeckWordItemDto[];
}
