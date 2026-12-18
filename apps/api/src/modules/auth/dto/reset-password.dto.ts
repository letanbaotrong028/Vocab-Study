import { ApiProperty } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class ResetPasswordDto {
  @ApiProperty({ example: 'learner@example.com' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim().toLowerCase() : value))
  @IsEmail({}, { message: 'Email không đúng định dạng' })
  @MaxLength(320)
  email!: string;

  @ApiProperty({ example: '482910', description: 'Mã OTP 6 chữ số nhận qua email' })
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Mã OTP phải gồm đúng 6 chữ số' })
  otp!: string;

  @ApiProperty({
    example: 'NewStrongPass456!',
    minLength: 8,
    description: 'Mật khẩu mới tối thiểu 8 ký tự gồm chữ hoa, chữ thường và chữ số',
  })
  @IsString()
  @MinLength(8, { message: 'Mật khẩu mới phải có ít nhất 8 ký tự' })
  @MaxLength(128)
  @Matches(/^(?=.*[a-z])(?=.*[A-Z])(?=.*\d).+$/, {
    message: 'Mật khẩu mới phải gồm ít nhất 1 chữ hoa, 1 chữ thường và 1 chữ số',
  })
  newPassword!: string;
}
