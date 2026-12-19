import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function trimNullableString({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return value;
}

export class SenseExampleInputDto {
  @ApiProperty({ example: 'The study provides empirical evidence for the theory.' })
  @Transform(trimString)
  @IsString()
  @MinLength(1, { message: 'Câu ví dụ tiếng Anh không được để trống' })
  @MaxLength(500)
  sentenceEn!: string;

  @ApiPropertyOptional({ example: 'Nghiên cứu cung cấp bằng chứng thực nghiệm cho giả thuyết.' })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(500)
  translationVi?: string | null;

  @ApiPropertyOptional({ example: 1, minimum: 1, maximum: 32767 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(32767)
  position?: number;
}

export class CreateVocabularySenseDto {
  @ApiPropertyOptional({ example: 'adjective', maxLength: 32 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim().length > 0 ? value.trim().toLowerCase() : null,
  )
  @IsString()
  @MaxLength(32)
  partOfSpeech?: string | null;

  @ApiPropertyOptional({ example: 'dựa trên thực nghiệm', maxLength: 2000 })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2000)
  meaningVi?: string | null;

  @ApiPropertyOptional({
    example: 'based on observation or experience rather than pure theory',
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2000)
  definitionEn?: string | null;

  @ApiPropertyOptional({ type: [String], example: ['observational', 'experimental'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  synonyms?: string[];

  @ApiPropertyOptional({ type: [String], example: ['theoretical'] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @MaxLength(100, { each: true })
  antonyms?: string[];

  @ApiPropertyOptional({ type: [SenseExampleInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SenseExampleInputDto)
  examples?: SenseExampleInputDto[];
}

export class CreateVocabularyEntryDto {
  @ApiProperty({ example: 'empirical', minLength: 1, maxLength: 256 })
  @Transform(trimString)
  @IsString()
  @MinLength(1, { message: 'Từ vựng không được để trống' })
  @MaxLength(256)
  term!: string;

  @ApiPropertyOptional({ example: 'en', default: 'en', maxLength: 8 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @Matches(/^[a-z]{2,8}$/, { message: 'Mã ngôn ngữ phải gồm 2-8 ký tự chữ thường (vd: en)' })
  language?: string;

  @ApiPropertyOptional({ example: '/ɪmˈpɪr.ɪ.kəl/', nullable: true, maxLength: 256 })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(256)
  ipa?: string | null;

  @ApiPropertyOptional({
    example: 'https://cdn.vocabstudy.vn/audio/empirical.mp3',
    nullable: true,
    maxLength: 2048,
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2048)
  audioUrl?: string | null;

  @ApiPropertyOptional({ example: 'IELTS Reading Passage 2', nullable: true, maxLength: 500 })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(500)
  sourceNote?: string | null;

  @ApiProperty({ type: CreateVocabularySenseDto })
  @ValidateNested()
  @Type(() => CreateVocabularySenseDto)
  sense!: CreateVocabularySenseDto;

  @ApiPropertyOptional({ example: 'Hay xuất hiện trong đề thi IELTS Task 2', maxLength: 1000 })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(1000)
  personalNote?: string | null;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Tùy chọn: gắn nghĩa vừa tạo vào bộ từ nguồn PRIVATE của bạn',
  })
  @IsOptional()
  @IsUUID()
  deckId?: string;
}
