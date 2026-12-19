import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Equals, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export class AnonymizeAccountDto {
  @ApiProperty({
    example: 'DELETE',
    description: 'Bắt buộc nhập chính xác chuỗi "DELETE" để xác nhận xóa/ẩn danh tài khoản',
  })
  @Equals('DELETE', {
    message: 'Vui lòng nhập chính xác "DELETE" để xác nhận xóa tài khoản',
  })
  confirmationText!: 'DELETE';

  @ApiPropertyOptional({
    example: 'CurrentPass123!',
    description: 'Bắt buộc với tài khoản đã có mật khẩu',
  })
  @IsOptional()
  @IsString()
  @MaxLength(128)
  currentPassword?: string;

  @ApiPropertyOptional({
    example: 'eyJhbGciOiJSUzI1NiIs...',
    description:
      'Dành cho tài khoản Google (không có mật khẩu): Google ID token mới phát hành (iat <= 5 phút)',
  })
  @IsOptional()
  @IsString()
  @MinLength(20)
  reauthGoogleIdToken?: string;

  @ApiPropertyOptional({
    example: '123456',
    description:
      'Dành cho tài khoản Google (không có mật khẩu): mã OTP 6 số nhận từ POST /users/me/anonymize/request-otp',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{6}$/, { message: 'Mã OTP xác thực lại phải gồm đúng 6 chữ số' })
  reauthOtp?: string;
}
