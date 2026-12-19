import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { SrsState, VocabularyVisibility } from '../../../../generated/prisma/enums';

export class SenseExampleResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 1 })
  position!: number;

  @ApiProperty({ example: 'The study provides empirical evidence for the theory.' })
  sentenceEn!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  translationVi!: string | null;
}

export class VocabularySenseResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 1 })
  senseOrder!: number;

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

export class VocabularyEntryDetailResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'empirical' })
  term!: string;

  @ApiProperty({ example: 'en' })
  language!: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '/ɪmˈpɪr.ɪ.kəl/' })
  ipa!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  audioUrl!: string | null;

  @ApiProperty({ enum: VocabularyVisibility, example: VocabularyVisibility.PRIVATE })
  visibility!: VocabularyVisibility;

  @ApiPropertyOptional({ type: String, nullable: true })
  sourceNote!: string | null;

  @ApiProperty({ example: true })
  isOwnedByMe!: boolean;

  @ApiProperty({ example: true })
  canEdit!: boolean;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;

  @ApiProperty({ type: [VocabularySenseResponseDto] })
  senses!: VocabularySenseResponseDto[];
}

export class VocabularyDeckRefDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  title!: string;
}

export class VocabularyListItemDto {
  @ApiProperty()
  entryId!: string;

  @ApiProperty()
  senseId!: string;

  @ApiProperty({ example: 'empirical' })
  term!: string;

  @ApiProperty({ example: 'en' })
  language!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  ipa!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  audioUrl!: string | null;

  @ApiProperty({ enum: VocabularyVisibility })
  visibility!: VocabularyVisibility;

  @ApiProperty()
  isOwnedByMe!: boolean;

  @ApiProperty()
  canEdit!: boolean;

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

  @ApiProperty({ type: [SenseExampleResponseDto] })
  examples!: SenseExampleResponseDto[];

  @ApiProperty()
  isSaved!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  personalNote!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  savedAt!: Date | null;

  @ApiProperty({ enum: SrsState })
  srsState!: SrsState;

  @ApiPropertyOptional({ type: String, nullable: true })
  dueAt!: Date | null;

  @ApiProperty({ type: [VocabularyDeckRefDto] })
  personalDecks!: VocabularyDeckRefDto[];
}

export class PaginationMetaDto {
  @ApiProperty({ example: 1 })
  page!: number;

  @ApiProperty({ example: 20 })
  limit!: number;

  @ApiProperty({ example: 42 })
  total!: number;

  @ApiProperty({ example: 3 })
  totalPages!: number;
}

export class VocabularyListResponseDto {
  @ApiProperty({ type: [VocabularyListItemDto] })
  items!: VocabularyListItemDto[];

  @ApiProperty({ type: PaginationMetaDto })
  meta!: PaginationMetaDto;
}

export class LookupVocabularyResponseDto {
  @ApiProperty({ example: 'empir' })
  query!: string;

  @ApiProperty({ type: [VocabularyEntryDetailResponseDto] })
  items!: VocabularyEntryDetailResponseDto[];
}

export class CreateVocabularyResponseDto {
  @ApiProperty({ type: VocabularyEntryDetailResponseDto })
  entry!: VocabularyEntryDetailResponseDto;

  @ApiProperty({ type: VocabularySenseResponseDto })
  createdSense!: VocabularySenseResponseDto;

  @ApiPropertyOptional({ type: String, nullable: true })
  deckItemId!: string | null;
}

export class SavedVocabularyResponseDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  senseId!: string;

  @ApiProperty()
  entryId!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  personalNote!: string | null;

  @ApiProperty()
  savedAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class ImportCsvErrorItemDto {
  @ApiProperty({ example: 5 })
  rowNumber!: number;

  @ApiPropertyOptional({ example: 'bad-row' })
  term?: string;

  @ApiProperty({ example: 'Cần có ít nhất meaningVi hoặc definitionEn' })
  reason!: string;
}

export class ImportCsvResponseDto {
  @ApiProperty({ example: 12 })
  importedCount!: number;

  @ApiProperty({ example: 2 })
  skippedDuplicatesCount!: number;

  @ApiProperty({ example: 1 })
  failedCount!: number;

  @ApiProperty({ type: [ImportCsvErrorItemDto] })
  errors!: ImportCsvErrorItemDto[];
}
