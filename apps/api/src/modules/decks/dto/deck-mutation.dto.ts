import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
  ValidateIf,
} from 'class-validator';

export const DECK_REPORT_REASONS = [
  'SPAM',
  'INAPPROPRIATE_CONTENT',
  'INCORRECT_TRANSLATION',
  'COPYRIGHT',
  'HARASSMENT',
  'OTHER',
] as const;

export type DeckReportReason = (typeof DECK_REPORT_REASONS)[number];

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

export class CreateDeckDto {
  @ApiProperty({
    example: 'IELTS Academic Band 7.5',
    minLength: 1,
    maxLength: 160,
    description: 'Tiêu đề bộ từ cá nhân (1-160 ký tự)',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Tiêu đề bộ từ không được để trống' })
  @MaxLength(160, { message: 'Tiêu đề bộ từ tối đa 160 ký tự' })
  title!: string;

  @ApiPropertyOptional({
    example: 'Tổng hợp từ vựng học thuật thường gặp trong IELTS Reading & Writing',
    nullable: true,
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2000, { message: 'Mô tả tối đa 2000 ký tự' })
  description?: string | null;

  @ApiPropertyOptional({
    example: 'http://localhost:3001/api/v1/media/local-files/550e8400-e29b-41d4-a716-446655440000',
    nullable: true,
    maxLength: 2048,
    description: 'URL ảnh bìa đã được xác nhận qua POST /media/confirm với purpose=DECK_COVER',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2048)
  coverUrl?: string | null;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    nullable: true,
    description: 'ID thư mục cá nhân chứa bộ từ này',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsUUID(undefined, { message: 'folderId phải là UUID hợp lệ' })
  folderId?: string | null;
}

export class UpdateDeckDto {
  @ApiPropertyOptional({
    example: 'IELTS Academic Band 8.0',
    minLength: 1,
    maxLength: 160,
  })
  @ValidateIf((obj: UpdateDeckDto) => obj.title !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Tiêu đề bộ từ không được để trống' })
  @MaxLength(160, { message: 'Tiêu đề bộ từ tối đa 160 ký tự' })
  title?: string;

  @ApiPropertyOptional({
    example: 'Cập nhật mô tả bộ từ',
    nullable: true,
    maxLength: 2000,
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2000, { message: 'Mô tả tối đa 2000 ký tự' })
  description?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    maxLength: 2048,
    description: 'URL ảnh bìa DECK_COVER đã xác nhận (truyền null để gỡ ảnh bìa)',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(2048)
  coverUrl?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'ID thư mục mới (truyền null để đưa bộ từ ra ngoài thư mục gốc)',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsUUID(undefined, { message: 'folderId phải là UUID hợp lệ' })
  folderId?: string | null;
}

export class AddDeckItemsDto {
  @ApiProperty({
    type: [String],
    example: ['550e8400-e29b-41d4-a716-446655440000'],
    description:
      'Danh sách senseId (1-100 phần tử) cần thêm vào bộ nguồn PRIVATE. Từ PUBLIC của người khác sẽ tự động deep-copy; từ GLOBAL được chia sẻ trực tiếp.',
  })
  @IsArray()
  @ArrayMinSize(1, { message: 'Cần cung cấp ít nhất 1 senseId' })
  @ArrayMaxSize(100, { message: 'Tối đa 100 senseIds mỗi lần thêm' })
  @IsUUID(undefined, { each: true, message: 'Mỗi phần tử trong senseIds phải là UUID hợp lệ' })
  senseIds!: string[];
}

export class ReorderDeckItemsDto {
  @ApiProperty({
    type: [String],
    example: ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'],
    description: 'Danh sách đầy đủ và không trùng lặp các deck item ID theo thứ tự mới (1..N)',
  })
  @IsArray()
  @ArrayMinSize(1, { message: 'orderedItemIds không được để trống' })
  @ArrayMaxSize(2000, { message: 'orderedItemIds vượt quá giới hạn tối đa 2000 mục từ' })
  @IsUUID(undefined, {
    each: true,
    message: 'Mỗi phần tử trong orderedItemIds phải là UUID hợp lệ',
  })
  orderedItemIds!: string[];
}

export class CloneDeckDto {
  @ApiPropertyOptional({
    example: 'IELTS Academic (Bản của tôi)',
    minLength: 1,
    maxLength: 160,
    description: 'Tiêu đề tùy chọn cho bộ từ mới (nếu bỏ qua sẽ dùng "<title gốc> (Bản sao)")',
  })
  @ValidateIf((obj: CloneDeckDto) => obj.title !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Tiêu đề bộ từ không được để trống' })
  @MaxLength(160, { message: 'Tiêu đề bộ từ tối đa 160 ký tự' })
  title?: string;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    nullable: true,
    description: 'ID thư mục cá nhân để lưu bộ từ sao chép',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsUUID(undefined, { message: 'folderId phải là UUID hợp lệ' })
  folderId?: string | null;
}

export class CreateDeckReportDto {
  @ApiProperty({
    enum: DECK_REPORT_REASONS,
    example: 'INCORRECT_TRANSLATION',
    description: 'Lý do báo cáo bộ từ công khai',
  })
  @IsIn(DECK_REPORT_REASONS, {
    message: `reason phải thuộc một trong các giá trị: ${DECK_REPORT_REASONS.join(', ')}`,
  })
  reason!: DeckReportReason;

  @ApiPropertyOptional({
    example: 'Nhiều từ trong bộ bị dịch sai nghĩa tiếng Việt.',
    nullable: true,
    maxLength: 1000,
    description: 'Chi tiết bổ sung về vi phạm (tối đa 1000 ký tự)',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @IsString()
  @MaxLength(1000, { message: 'details tối đa 1000 ký tự' })
  details?: string | null;
}
