import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ChangePasswordDto {
  @ApiPropertyOptional({
    example: 'CurrentPass123!',
    description:
      'Bắt buộc nếu tài khoản đã có mật khẩu. Tài khoản chỉ đăng nhập Google có thể bỏ trống để đặt mật khẩu lần đầu.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  currentPassword?: string;

  @ApiProperty({
    example: 'NewStrongPass456!',
    minLength: 8,
    maxLength: 128,
    description: 'Mật khẩu mới tối thiểu 8 ký tự, gồm chữ hoa, chữ thường và chữ số',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message: 'Mật khẩu mới phải chứa ít nhất 1 chữ thường, 1 chữ hoa và 1 chữ số',
  })
  newPassword!: string;
}
