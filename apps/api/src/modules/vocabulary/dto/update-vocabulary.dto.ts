import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { SenseExampleInputDto } from './create-vocabulary.dto';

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

export class UpdateVocabularyEntryDto {
  @ApiPropertyOptional({ example: 'empirical', minLength: 1, maxLength: 256 })
  @ValidateIf((obj: UpdateVocabularyEntryDto) => obj.term !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Từ vựng không được để trống' })
  @MaxLength(256)
  term?: string;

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

  @ApiPropertyOptional({ example: 'Ghi chú nguồn từ', nullable: true, maxLength: 500 })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(500)
  sourceNote?: string | null;
}

export class UpdateVocabularySenseDto {
  @ApiPropertyOptional({ example: 'adjective', nullable: true, maxLength: 32 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
      const trimmed = value.trim().toLowerCase();
      return trimmed.length > 0 ? trimmed : null;
    }
    return value;
  })
  @IsString()
  @MaxLength(32)
  partOfSpeech?: string | null;

  @ApiPropertyOptional({ example: 'mang tính thực nghiệm', nullable: true, maxLength: 2000 })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2000)
  meaningVi?: string | null;

  @ApiPropertyOptional({
    example: 'verifiable by observation or experience',
    nullable: true,
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2000)
  definitionEn?: string | null;

  @ApiPropertyOptional({ type: [String], example: ['experimental'] })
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

  @ApiPropertyOptional({
    type: [SenseExampleInputDto],
    description: 'Nếu truyền lên sẽ thay thế toàn bộ danh sách câu ví dụ của nghĩa này',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => SenseExampleInputDto)
  examples?: SenseExampleInputDto[];
}

export class SaveVocabularyDto {
  @ApiPropertyOptional({
    example: 'Ghi chú cá nhân để nhớ nhanh từ này',
    nullable: true,
    maxLength: 1000,
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(1000)
  personalNote?: string | null;
}
