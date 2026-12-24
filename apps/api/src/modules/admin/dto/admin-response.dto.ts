import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  DeckKind,
  DeckVisibility,
  ModerationStatus,
  ReportStatus,
  UserRole,
  UserStatus,
} from '../../../../generated/prisma/enums';

export class AdminPaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 10 })
  total!: number;

  @ApiProperty({ example: 1 })
  totalPages!: number;
}

export class PublicSettingsResponseDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'https://www.facebook.com/vocabstudy.official',
    description: 'Liên kết cộng đồng Facebook chính thức (null nếu chưa cấu hình)',
  })
  communityFacebookUrl!: string | null;

  @ApiProperty({ type: Object })
  settings!: Record<string, string | null>;
}

export class AdminOverviewResponseDto {
  @ApiProperty({ example: 120 })
  totalUsers!: number;

  @ApiProperty({ example: 112 })
  activeUsers!: number;

  @ApiProperty({ example: 3 })
  suspendedUsers!: number;

  @ApiProperty({ example: 500 })
  globalVocabularyEntries!: number;

  @ApiProperty({ example: 15 })
  officialDecks!: number;

  @ApiProperty({ example: 42 })
  activePublicCommunityDecks!: number;

  @ApiProperty({ example: 4 })
  publishedRoadmaps!: number;

  @ApiProperty({ example: 2 })
  openReports!: number;
}

export class AdminUserItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  displayName!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  avatarUrl!: string | null;

  @ApiProperty({ enum: UserRole })
  role!: UserRole;

  @ApiProperty({ enum: UserStatus })
  status!: UserStatus;

  @ApiPropertyOptional({ type: Date, nullable: true })
  emailVerifiedAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  deletedAt!: Date | null;

  @ApiProperty({ example: 150 })
  xpTotal!: number;

  @ApiProperty({ example: 5 })
  completedSessions!: number;
}

export class AdminUserListResponseDto {
  @ApiProperty({ type: [AdminUserItemDto] })
  items!: AdminUserItemDto[];

  @ApiProperty({ type: AdminPaginationMetaDto })
  meta!: AdminPaginationMetaDto;
}

export class AdminUpdateUserStatusResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: UserStatus })
  previousStatus!: UserStatus;

  @ApiProperty({ enum: UserStatus })
  status!: UserStatus;

  @ApiProperty({ example: 2, description: 'Số phiên đăng nhập đã bị thu hồi' })
  revokedSessionsCount!: number;
}

export class AdminAnonymizeUserResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: UserStatus, example: UserStatus.DELETED })
  status!: UserStatus;

  @ApiProperty({ example: true })
  anonymized!: boolean;
}

export class AdminGlobalExampleDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  position!: number;

  @ApiProperty()
  sentenceEn!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  translationVi!: string | null;
}

export class AdminGlobalSenseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  senseOrder!: number;

  @ApiPropertyOptional({ type: String, nullable: true })
  partOfSpeech!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  meaningVi!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  definitionEn!: string | null;

  @ApiProperty({ type: [String] })
  synonyms!: string[];

  @ApiProperty({ type: [String] })
  antonyms!: string[];

  @ApiProperty()
  contentVersion!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  archivedAt!: Date | null;

  @ApiProperty({ type: [AdminGlobalExampleDto] })
  examples!: AdminGlobalExampleDto[];
}

export class AdminGlobalVocabEntryDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  term!: string;

  @ApiProperty()
  normalizedTerm!: string;

  @ApiProperty()
  language!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  ipa!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  audioUrl!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  sourceNote!: string | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  archivedAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ type: [AdminGlobalSenseDto] })
  senses!: AdminGlobalSenseDto[];
}

export class AdminGlobalVocabListResponseDto {
  @ApiProperty({ type: [AdminGlobalVocabEntryDto] })
  items!: AdminGlobalVocabEntryDto[];

  @ApiProperty({ type: AdminPaginationMetaDto })
  meta!: AdminPaginationMetaDto;
}

export class AdminUserRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  email!: string;

  @ApiProperty()
  displayName!: string;
}

export class AdminOfficialDeckDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiProperty({ enum: DeckKind, example: DeckKind.OFFICIAL })
  kind!: DeckKind;

  @ApiProperty({ enum: DeckVisibility })
  visibility!: DeckVisibility;

  @ApiProperty({ enum: ModerationStatus })
  moderationStatus!: ModerationStatus;

  @ApiProperty({ type: AdminUserRefDto })
  owner!: AdminUserRefDto;

  @ApiProperty({ example: 10 })
  itemCount!: number;

  @ApiProperty({ example: 1 })
  linkedRoadmapsCount!: number;

  @ApiPropertyOptional({ type: Date, nullable: true })
  publishedAt!: Date | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  archivedAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class AdminOfficialDeckListResponseDto {
  @ApiProperty({ type: [AdminOfficialDeckDto] })
  items!: AdminOfficialDeckDto[];

  @ApiProperty({ type: AdminPaginationMetaDto })
  meta!: AdminPaginationMetaDto;
}

export class AdminTransferOfficialDeckResponseDto {
  @ApiProperty()
  deckId!: string;

  @ApiProperty()
  previousOwnerId!: string;

  @ApiProperty()
  newOwnerId!: string;

  @ApiProperty()
  title!: string;
}

export class AdminRoadmapDeckRefDto {
  @ApiProperty()
  deckId!: string;

  @ApiProperty()
  position!: number;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: DeckVisibility })
  visibility!: DeckVisibility;

  @ApiProperty({ enum: ModerationStatus })
  moderationStatus!: ModerationStatus;

  @ApiPropertyOptional({ type: Date, nullable: true })
  archivedAt!: Date | null;
}

export class AdminRoadmapDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  slug!: string;

  @ApiProperty()
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  coverUrl!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  category!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  level!: string | null;

  @ApiProperty()
  isPublished!: boolean;

  @ApiPropertyOptional({ type: Date, nullable: true })
  publishedAt!: Date | null;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ type: [AdminRoadmapDeckRefDto] })
  decks!: AdminRoadmapDeckRefDto[];
}

export class AdminRoadmapListResponseDto {
  @ApiProperty({ type: [AdminRoadmapDto] })
  items!: AdminRoadmapDto[];

  @ApiProperty({ type: AdminPaginationMetaDto })
  meta!: AdminPaginationMetaDto;
}

export class AdminDeleteRoadmapResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ enum: ['UNPUBLISHED', 'DELETED'] })
  action!: 'UNPUBLISHED' | 'DELETED';

  @ApiProperty({ example: false })
  isPublished!: boolean;
}

export class AdminReportDeckRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ enum: DeckKind })
  kind!: DeckKind;

  @ApiProperty({ enum: DeckVisibility })
  visibility!: DeckVisibility;

  @ApiProperty({ enum: ModerationStatus })
  moderationStatus!: ModerationStatus;

  @ApiPropertyOptional({ type: Date, nullable: true })
  archivedAt!: Date | null;

  @ApiProperty({ type: AdminUserRefDto })
  owner!: AdminUserRefDto;
}

export class AdminReportItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  reason!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  details!: string | null;

  @ApiProperty({ enum: ReportStatus })
  status!: ReportStatus;

  @ApiPropertyOptional({ type: String, nullable: true })
  resolutionNote!: string | null;

  @ApiProperty({ type: AdminUserRefDto })
  reporter!: AdminUserRefDto;

  @ApiPropertyOptional({ type: AdminUserRefDto, nullable: true })
  resolvedBy!: AdminUserRefDto | null;

  @ApiProperty({ type: AdminReportDeckRefDto })
  deck!: AdminReportDeckRefDto;

  @ApiProperty()
  createdAt!: Date;

  @ApiPropertyOptional({ type: Date, nullable: true })
  resolvedAt!: Date | null;
}

export class AdminReportListResponseDto {
  @ApiProperty({ type: [AdminReportItemDto] })
  items!: AdminReportItemDto[];

  @ApiProperty({ type: AdminPaginationMetaDto })
  meta!: AdminPaginationMetaDto;
}

export class AdminSystemSettingDto {
  @ApiProperty({ example: 'community.facebook_url' })
  key!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  value!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: Date, nullable: true })
  updatedAt!: Date | null;

  @ApiPropertyOptional({ type: AdminUserRefDto, nullable: true })
  updatedBy!: AdminUserRefDto | null;
}

export class AdminAuditLogItemDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  action!: string;

  @ApiProperty()
  targetType!: string;

  @ApiProperty()
  targetId!: string;

  @ApiPropertyOptional({ type: Object, nullable: true })
  metadata!: Record<string, unknown> | null;

  @ApiPropertyOptional({ type: AdminUserRefDto, nullable: true })
  actorAdmin!: AdminUserRefDto | null;

  @ApiProperty()
  createdAt!: Date;
}

export class AdminAuditLogListResponseDto {
  @ApiProperty({ type: [AdminAuditLogItemDto] })
  items!: AdminAuditLogItemDto[];

  @ApiProperty({ type: AdminPaginationMetaDto })
  meta!: AdminPaginationMetaDto;
}
