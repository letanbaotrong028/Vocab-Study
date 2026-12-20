import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
} from 'class-validator';

const INT32_MAX = 2_147_483_647;

function trimOptionalUuidOrNull({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return value;
}

export class CreateDeckFolderDto {
  @ApiProperty({
    example: 'IELTS Reading',
    minLength: 1,
    maxLength: 120,
    description: 'Tên thư mục (1-120 ký tự, không chỉ chứa khoảng trắng)',
  })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Tên thư mục không được để trống' })
  @MaxLength(120, { message: 'Tên thư mục tối đa 120 ký tự' })
  name!: string;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    nullable: true,
    description: 'ID thư mục cha (bỏ qua hoặc truyền null để tạo ở cấp gốc; tối đa 5 cấp)',
  })
  @IsOptional()
  @Transform(trimOptionalUuidOrNull)
  @IsUUID(undefined, { message: 'parentId phải là UUID hợp lệ' })
  parentId?: string | null;

  @ApiPropertyOptional({
    example: 0,
    minimum: 0,
    maximum: INT32_MAX,
    description: 'Vị trí sắp xếp trong cùng cấp thư mục (mặc định nối vào cuối)',
  })
  @ValidateIf((obj: CreateDeckFolderDto) => obj.position !== undefined)
  @IsInt({ message: 'position phải là số nguyên' })
  @Min(0, { message: 'position phải lớn hơn hoặc bằng 0' })
  @Max(INT32_MAX)
  position?: number;
}

export class UpdateDeckFolderDto {
  @ApiPropertyOptional({
    example: 'IELTS Writing Task 2',
    minLength: 1,
    maxLength: 120,
    description: 'Tên thư mục mới',
  })
  @ValidateIf((obj: UpdateDeckFolderDto) => obj.name !== undefined)
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Tên thư mục không được để trống' })
  @MaxLength(120, { message: 'Tên thư mục tối đa 120 ký tự' })
  name?: string;

  @ApiPropertyOptional({
    example: '550e8400-e29b-41d4-a716-446655440000',
    nullable: true,
    description:
      'Di chuyển sang thư mục cha mới (truyền null để đưa về cấp gốc; chống vòng lặp & tối đa 5 cấp)',
  })
  @IsOptional()
  @Transform(trimOptionalUuidOrNull)
  @IsUUID(undefined, { message: 'parentId phải là UUID hợp lệ' })
  parentId?: string | null;

  @ApiPropertyOptional({
    example: 1,
    minimum: 0,
    maximum: INT32_MAX,
    description: 'Vị trí sắp xếp mới',
  })
  @ValidateIf((obj: UpdateDeckFolderDto) => obj.position !== undefined)
  @IsInt({ message: 'position phải là số nguyên' })
  @Min(0, { message: 'position phải lớn hơn hoặc bằng 0' })
  @Max(INT32_MAX)
  position?: number;
}

export class DeckFolderNodeDto {
  @ApiProperty()
  id!: string;

  @ApiProperty({ example: 'IELTS Reading' })
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  parentId!: string | null;

  @ApiProperty({ example: 0 })
  position!: number;

  @ApiProperty({ example: 1, description: 'Cấp độ sâu của thư mục (gốc = 1, tối đa = 5)' })
  depth!: number;

  @ApiProperty({ example: 3, description: 'Số bộ từ cá nhân đang nằm trực tiếp trong thư mục này' })
  deckCount!: number;

  @ApiProperty()
  createdAt!: Date;

  @ApiProperty()
  updatedAt!: Date;
}

export class DeckFolderTreeNodeDto extends DeckFolderNodeDto {
  @ApiProperty({ type: () => [DeckFolderTreeNodeDto] })
  children!: DeckFolderTreeNodeDto[];
}

export class DeckFolderTreeResponseDto {
  @ApiProperty({ type: [DeckFolderTreeNodeDto] })
  items!: DeckFolderTreeNodeDto[];
}
