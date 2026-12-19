import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { SrsState } from '../../../../generated/prisma/enums';

export const VOCABULARY_SCOPES = ['saved', 'mine', 'global'] as const;
export type VocabularyScope = (typeof VOCABULARY_SCOPES)[number];

export const VOCABULARY_SORT_FIELDS = ['createdAt', 'term', 'savedAt'] as const;
export type VocabularySortField = (typeof VOCABULARY_SORT_FIELDS)[number];

export const SORT_ORDERS = ['asc', 'desc'] as const;
export type SortOrder = (typeof SORT_ORDERS)[number];

function trimToOptionalString({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export class ListVocabularyQueryDto {
  @ApiPropertyOptional({
    enum: VOCABULARY_SCOPES,
    default: 'saved',
    description: 'Phạm vi lọc: saved (đã lưu), mine (từ PRIVATE của tôi), global (kho hệ thống)',
  })
  @IsOptional()
  @IsIn(VOCABULARY_SCOPES)
  scope: VocabularyScope = 'saved';

  @ApiPropertyOptional({
    example: 'empir',
    maxLength: 100,
    description: 'Tìm kiếm chuỗi con trên từ vựng (tận dụng index pg_trgm) hoặc nghĩa',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    example: 'adjective',
    maxLength: 32,
    description: 'Lọc theo từ loại (noun, verb, adjective, adverb...)',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim().length > 0 ? value.trim().toLowerCase() : undefined,
  )
  @IsString()
  @MaxLength(32)
  partOfSpeech?: string;

  @ApiPropertyOptional({
    enum: SrsState,
    description: 'Lọc theo trạng thái ôn tập SRS của người dùng hiện tại',
  })
  @IsOptional()
  @IsEnum(SrsState)
  srsState?: SrsState;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit: number = 20;

  @ApiPropertyOptional({
    enum: VOCABULARY_SORT_FIELDS,
    description: 'Trường sắp xếp (mặc định savedAt với scope=saved, createdAt với scope khác)',
  })
  @IsOptional()
  @IsIn(VOCABULARY_SORT_FIELDS)
  sortBy?: VocabularySortField;

  @ApiPropertyOptional({ enum: SORT_ORDERS, default: 'desc' })
  @IsOptional()
  @IsIn(SORT_ORDERS)
  sortOrder?: SortOrder;
}

export class LookupVocabularyQueryDto {
  @ApiProperty({
    example: 'empir',
    minLength: 1,
    maxLength: 100,
    description: 'Từ khóa cần tra cứu nhanh trong kho GLOBAL (và PRIVATE cá nhân nếu đã đăng nhập)',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Tham số q không được để trống' })
  @MaxLength(100)
  q!: string;

  @ApiPropertyOptional({ example: 'en', default: 'en', maxLength: 8 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim().length > 0 ? value.trim().toLowerCase() : 'en',
  )
  @IsString()
  @MaxLength(8)
  language: string = 'en';

  @ApiPropertyOptional({ default: 10, minimum: 1, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 10;
}

export class ExportCsvQueryDto {
  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Tùy chọn: chỉ xuất từ trong bộ từ cụ thể',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsUUID()
  deckId?: string;
}

export class ImportCsvBodyDto {
  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    description: 'Tùy chọn: tự động gắn các từ import vào bộ từ nguồn PRIVATE của bạn',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsUUID()
  deckId?: string;
}
