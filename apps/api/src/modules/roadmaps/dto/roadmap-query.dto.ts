import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';
import { SrsState } from '../../../../generated/prisma/enums';

export const ROADMAP_SORT_FIELDS = ['publishedAt', 'title', 'createdAt'] as const;
export type RoadmapSortField = (typeof ROADMAP_SORT_FIELDS)[number];

export const ROADMAP_DECK_ITEM_SORT_FIELDS = ['position', 'term', 'srsState'] as const;
export type RoadmapDeckItemSortField = (typeof ROADMAP_DECK_ITEM_SORT_FIELDS)[number];

export const ROADMAP_SORT_ORDERS = ['asc', 'desc'] as const;
export type RoadmapSortOrder = (typeof ROADMAP_SORT_ORDERS)[number];

function trimToOptionalString({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

export class ListRoadmapsQueryDto {
  @ApiPropertyOptional({
    example: 'IELTS',
    maxLength: 64,
    description: 'Lọc theo danh mục lộ trình (không phân biệt hoa thường)',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(64)
  category?: string;

  @ApiPropertyOptional({
    example: 'B1-B2',
    maxLength: 32,
    description: 'Lọc theo trình độ lộ trình (không phân biệt hoa thường)',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(32)
  level?: string;

  @ApiPropertyOptional({
    example: 'academic',
    maxLength: 100,
    description: 'Tìm kiếm theo tên, mô tả, danh mục hoặc trình độ lộ trình',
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

  @ApiPropertyOptional({
    enum: ROADMAP_SORT_FIELDS,
    default: 'publishedAt',
    description: 'Trường sắp xếp danh sách lộ trình',
  })
  @IsOptional()
  @IsIn(ROADMAP_SORT_FIELDS)
  sortBy: RoadmapSortField = 'publishedAt';

  @ApiPropertyOptional({
    enum: ROADMAP_SORT_ORDERS,
    description: 'Thứ tự sắp xếp (mặc định asc với title, desc với publishedAt/createdAt)',
  })
  @IsOptional()
  @IsIn(ROADMAP_SORT_ORDERS)
  sortOrder?: RoadmapSortOrder;
}

export class RoadmapDeckDetailQueryDto {
  @ApiPropertyOptional({
    example: 'mitigate',
    maxLength: 100,
    description:
      'Tìm kiếm từ vựng trong bộ theo từ gốc, nghĩa tiếng Việt hoặc định nghĩa tiếng Anh',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({
    enum: SrsState,
    description: 'Lọc danh sách từ trong bộ theo trạng thái SRS của người dùng hiện tại',
  })
  @IsOptional()
  @IsEnum(SrsState)
  srsState?: SrsState;

  @ApiPropertyOptional({
    enum: ROADMAP_DECK_ITEM_SORT_FIELDS,
    default: 'position',
    description: 'Sắp xếp theo thứ tự trong bộ (position), bảng chữ cái (term) hoặc trạng thái SRS',
  })
  @IsOptional()
  @IsIn(ROADMAP_DECK_ITEM_SORT_FIELDS)
  sortBy: RoadmapDeckItemSortField = 'position';

  @ApiPropertyOptional({
    enum: ROADMAP_SORT_ORDERS,
    default: 'asc',
    description: 'Chiều sắp xếp (asc hoặc desc)',
  })
  @IsOptional()
  @IsIn(ROADMAP_SORT_ORDERS)
  sortOrder: RoadmapSortOrder = 'asc';
}
