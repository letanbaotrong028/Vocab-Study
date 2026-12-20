import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { DeckKind } from '../../../../generated/prisma/enums';

export const MY_DECK_SORT_FIELDS = ['updatedAt', 'createdAt', 'title'] as const;
export type MyDeckSortField = (typeof MY_DECK_SORT_FIELDS)[number];

export const PUBLIC_DECK_SORT_FIELDS = ['popular', 'newest'] as const;
export type PublicDeckSortField = (typeof PUBLIC_DECK_SORT_FIELDS)[number];

export const DECK_SORT_ORDERS = ['asc', 'desc'] as const;
export type DeckSortOrder = (typeof DECK_SORT_ORDERS)[number];

const FOLDER_FILTER_REGEX =
  /^(root|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

function trimToOptionalString({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export class ListMyDecksQueryDto {
  @ApiPropertyOptional({
    example: 'root',
    description: 'Lọc theo ID thư mục (UUID) hoặc "root" để lấy các bộ từ không thuộc thư mục nào',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @Matches(FOLDER_FILTER_REGEX, {
    message: 'folderId phải là UUID hợp lệ hoặc giá trị "root"',
  })
  folderId?: string;

  @ApiPropertyOptional({
    example: 'IELTS',
    maxLength: 100,
    description: 'Tìm kiếm theo tiêu đề hoặc mô tả bộ từ',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  search?: string;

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

  @ApiPropertyOptional({ enum: MY_DECK_SORT_FIELDS, default: 'updatedAt' })
  @IsOptional()
  @IsIn(MY_DECK_SORT_FIELDS)
  sortBy: MyDeckSortField = 'updatedAt';

  @ApiPropertyOptional({ enum: DECK_SORT_ORDERS, default: 'desc' })
  @IsOptional()
  @IsIn(DECK_SORT_ORDERS)
  sortOrder?: DeckSortOrder;
}

export class ListBookmarksQueryDto {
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
}

export class ListPublicDecksQueryDto {
  @ApiPropertyOptional({
    example: 'academic',
    maxLength: 100,
    description: 'Tìm kiếm theo tiêu đề hoặc mô tả bộ từ công khai',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    enum: DeckKind,
    description: 'Tùy chọn lọc theo loại bộ từ (USER hoặc OFFICIAL)',
  })
  @IsOptional()
  @IsEnum(DeckKind)
  kind?: DeckKind;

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
    enum: PUBLIC_DECK_SORT_FIELDS,
    default: 'popular',
    description: 'Sắp xếp: popular (nhiều lượt bookmark nhất) hoặc newest (mới xuất bản nhất)',
  })
  @IsOptional()
  @IsIn(PUBLIC_DECK_SORT_FIELDS)
  sortBy: PublicDeckSortField = 'popular';
}
