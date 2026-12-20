import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DeckKind,
  DeckVisibility,
  ReportStatus,
  SrsState,
} from '../../../../generated/prisma/enums';
import { SenseExampleResponseDto } from '../../vocabulary/dto/vocabulary-response.dto';

export class DeckPaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 12 })
  total!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}

export class DeckAuthorSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'Minh Anh' })
  displayName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  avatarUrl!: string | null;
}

export class DeckFolderRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'IELTS Reading' })
  name!: string;
}

export class DeckSummaryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'IELTS Academic Band 7.5' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ enum: DeckKind, example: DeckKind.USER })
  kind!: DeckKind;

  @ApiProperty({ enum: DeckVisibility, example: DeckVisibility.PRIVATE })
  visibility!: DeckVisibility;

  @ApiProperty({ example: false })
  isPublicationSnapshot!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  originalDeckId!: string | null;

  @ApiPropertyOptional({ type: DeckFolderRefDto, nullable: true })
  folder!: DeckFolderRefDto | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  activePublicDeckId!: string | null;

  @ApiProperty({ example: 25 })
  itemCount!: number;

  @ApiProperty({ example: 10 })
  learnedCount!: number;

  @ApiProperty({ example: 4 })
  masteredCount!: number;

  @ApiProperty({ example: 40 })
  progressPercent!: number;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class MyDeckListResponseDto {
  @ApiProperty({ type: [DeckSummaryDto] })
  items!: DeckSummaryDto[];

  @ApiProperty({ type: DeckPaginationMetaDto })
  meta!: DeckPaginationMetaDto;
}

export class PublicDeckListItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'IELTS Academic Band 7.5' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ enum: DeckKind, example: DeckKind.USER })
  kind!: DeckKind;

  @ApiProperty({ example: 30 })
  itemCount!: number;

  @ApiProperty({ example: 15 })
  bookmarkCount!: number;

  @ApiProperty({ example: false })
  isBookmarked!: boolean;

  @ApiPropertyOptional({ type: Date, nullable: true })
  publishedAt!: Date | null;

  @ApiProperty({ type: DeckAuthorSummaryDto })
  author!: DeckAuthorSummaryDto;
}

export class PublicDeckListResponseDto {
  @ApiProperty({ type: [PublicDeckListItemDto] })
  items!: PublicDeckListItemDto[];

  @ApiProperty({ type: DeckPaginationMetaDto })
  meta!: DeckPaginationMetaDto;
}

export class BookmarkedDeckListItemDto {
  @ApiProperty()
  deckId!: string;

  @ApiProperty({ example: 'IELTS Academic Band 7.5' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ enum: DeckKind, example: DeckKind.USER })
  kind!: DeckKind;

  @ApiProperty({ example: 30 })
  itemCount!: number;

  @ApiProperty({ example: 15 })
  bookmarkCount!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  publishedAt!: Date | null;

  @ApiProperty()
  savedAt!: Date;

  @ApiProperty({ type: DeckAuthorSummaryDto })
  author!: DeckAuthorSummaryDto;

  @ApiProperty({
    example: false,
    description: 'true nếu bản xuất bản đã bị ngừng xuất bản (archive sau republish hoặc bị gỡ)',
  })
  isDeprecated!: boolean;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'ID bản xuất bản công khai mới nhất nếu chủ sở hữu đã republish phiên bản mới',
  })
  latestPublicDeckId!: string | null;
}

export class BookmarkedDeckListResponseDto {
  @ApiProperty({ type: [BookmarkedDeckListItemDto] })
  items!: BookmarkedDeckListItemDto[];

  @ApiProperty({ type: DeckPaginationMetaDto })
  meta!: DeckPaginationMetaDto;
}

export class DeckItemDetailDto {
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

  @ApiPropertyOptional({ example: true })
  isSaved?: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  personalNote?: string | null;

  @ApiPropertyOptional({ enum: SrsState })
  srsState?: SrsState;
}

export class DeckDetailActiveResponseDto {
  @ApiProperty({ example: 'ACTIVE' })
  status!: 'ACTIVE';

  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'IELTS Academic Band 7.5' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ enum: DeckKind, example: DeckKind.USER })
  kind!: DeckKind;

  @ApiProperty({ enum: DeckVisibility, example: DeckVisibility.PRIVATE })
  visibility!: DeckVisibility;

  @ApiProperty({ example: false })
  isPublicationSnapshot!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  originalDeckId!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  activePublicDeckId!: string | null;

  @ApiPropertyOptional({ type: DeckFolderRefDto, nullable: true })
  folder!: DeckFolderRefDto | null;

  @ApiProperty({ type: DeckAuthorSummaryDto })
  author!: DeckAuthorSummaryDto;

  @ApiProperty({ example: true })
  isOwnedByMe!: boolean;

  @ApiProperty({
    example: true,
    description:
      'Chỉ true với bộ nguồn PRIVATE của chính chủ (snapshot PUBLIC và OFFICIAL là false)',
  })
  canEdit!: boolean;

  @ApiProperty({ example: false })
  isBookmarked!: boolean;

  @ApiProperty({ example: 0 })
  bookmarkCount!: number;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiProperty({ example: 4 })
  learnedCount!: number;

  @ApiProperty({ example: 2 })
  masteredCount!: number;

  @ApiProperty({ example: 40 })
  progressPercent!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  publishedAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ type: [DeckItemDetailDto] })
  items!: DeckItemDetailDto[];
}

export class DeckDetailDeprecatedResponseDto {
  @ApiProperty({ example: 'DEPRECATED' })
  status!: 'DEPRECATED';

  @ApiProperty()
  deckId!: string;

  @ApiProperty({ example: 'Bản đã ngừng xuất bản' })
  message!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    description: 'ID bản xuất bản công khai mới nhất nếu có',
  })
  latestPublicDeckId!: string | null;
}

export type DeckDetailResponseDto = DeckDetailActiveResponseDto | DeckDetailDeprecatedResponseDto;

export class AddedDeckItemRefDto {
  @ApiProperty()
  itemId!: string;

  @ApiProperty()
  senseId!: string;

  @ApiProperty({ example: 1 })
  position!: number;
}

export class AddDeckItemsResponseDto {
  @ApiProperty()
  deckId!: string;

  @ApiProperty({ example: 2 })
  addedCount!: number;

  @ApiProperty({ example: 1 })
  skippedDuplicatesCount!: number;

  @ApiProperty({ type: [AddedDeckItemRefDto] })
  items!: AddedDeckItemRefDto[];
}

export class ReorderDeckItemsResponseDto {
  @ApiProperty()
  deckId!: string;

  @ApiProperty({ example: 3 })
  itemCount!: number;

  @ApiProperty({ type: [String] })
  orderedItemIds!: string[];
}

export class PublishDeckResponseDto {
  @ApiProperty()
  sourceDeckId!: string;

  @ApiProperty()
  publicDeckId!: string;

  @ApiProperty({ example: true })
  isNewlyPublished!: boolean;

  @ApiProperty()
  publishedAt!: Date;
}

export class RepublishDeckResponseDto {
  @ApiProperty()
  sourceDeckId!: string;

  @ApiProperty()
  publicDeckId!: string;

  @ApiProperty({ example: 'repub-2026-12-20-001' })
  requestKey!: string;

  @ApiProperty({ example: '2026-12-20T07:15:00.000Z' })
  publishedAt!: string;
}

export class CloneDeckResponseDto {
  @ApiProperty()
  sourceDeckId!: string;

  @ApiProperty()
  clonedDeckId!: string;

  @ApiProperty({ example: 'IELTS Academic Band 7.5 (Bản sao)' })
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  folderId!: string | null;

  @ApiProperty({ example: 25 })
  itemCount!: number;

  @ApiProperty({ example: '2026-12-20T07:15:00.000Z' })
  createdAt!: string;
}

export class BookmarkDeckResponseDto {
  @ApiProperty()
  deckId!: string;

  @ApiProperty({ example: true })
  bookmarked!: boolean;

  @ApiProperty()
  savedAt!: Date;
}

export class CreateDeckReportResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  deckId!: string;

  @ApiProperty({ example: 'INCORRECT_TRANSLATION' })
  reason!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  details!: string | null;

  @ApiProperty({ enum: ReportStatus, example: ReportStatus.OPEN })
  status!: ReportStatus;

  @ApiProperty()
  createdAt!: Date;
}
