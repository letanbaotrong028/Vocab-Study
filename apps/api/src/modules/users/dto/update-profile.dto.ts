import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsOptional, IsString, MaxLength, MinLength, ValidateIf } from 'class-validator';

export class UpdateProfileDto {
  @ApiPropertyOptional({
    example: 'Minh Anh',
    minLength: 1,
    maxLength: 80,
    description: 'Tên hiển thị mới (1-80 ký tự, không chỉ chứa khoảng trắng)',
  })
  @ValidateIf((obj: UpdateProfileDto) => obj.displayName !== undefined)
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(1, { message: 'Tên hiển thị không được để trống' })
  @MaxLength(80, { message: 'Tên hiển thị tối đa 80 ký tự' })
  displayName?: string;

  @ApiPropertyOptional({
    example: 'https://media.vocabstudy.local/avatar/user-id/media-id.png',
    nullable: true,
    maxLength: 2048,
    description:
      'URL ảnh đại diện HTTPS (từ POST /media/confirm hoặc host được phép). Truyền null để gỡ avatar.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(2048)
  avatarUrl?: string | null;
}
