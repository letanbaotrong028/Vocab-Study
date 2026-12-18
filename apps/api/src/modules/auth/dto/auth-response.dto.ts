import { ApiProperty } from '@nestjs/swagger';
import { Theme, UserRole, UserStatus } from '../../../../generated/prisma/enums';

export class AuthUserSummaryDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiProperty({ example: 'demo@vocabstudy.local' })
  email!: string;

  @ApiProperty({ example: 'Demo Learner' })
  displayName!: string;

  @ApiProperty({ nullable: true, example: null })
  avatarUrl!: string | null;

  @ApiProperty({ enum: UserRole, example: UserRole.USER })
  role!: UserRole;

  @ApiProperty({ enum: Theme, example: Theme.LIGHT })
  theme!: Theme;
}

export class AuthResponseDto {
  @ApiProperty({
    description: 'JWT Access Token (ngắn hạn 15 phút), chỉ lưu trong RAM phía client',
  })
  accessToken!: string;

  @ApiProperty({ example: 900, description: 'Thời gian sống của Access Token (giây)' })
  expiresIn!: number;

  @ApiProperty({ type: AuthUserSummaryDto })
  user!: AuthUserSummaryDto;
}

export class RefreshResponseDto {
  @ApiProperty({ description: 'JWT Access Token mới sau khi xoay vòng Refresh Token cookie' })
  accessToken!: string;

  @ApiProperty({ example: 900 })
  expiresIn!: number;
}

export class RegisterResponseDto {
  @ApiProperty({ example: 'Đăng ký thành công. Vui lòng kiểm tra email để nhập mã OTP xác minh.' })
  message!: string;

  @ApiProperty({ example: 'learner@example.com' })
  email!: string;

  @ApiProperty({ example: 600, description: 'Thời hạn hiệu lực của mã OTP (giây)' })
  expiresInSeconds!: number;
}

export class MessageResponseDto {
  @ApiProperty({ example: 'Yêu cầu đã được xử lý.' })
  message!: string;
}

export class CurrentAuthSessionDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  id!: string;

  @ApiProperty({ example: 'demo@vocabstudy.local' })
  email!: string;

  @ApiProperty({ example: 'Demo Learner' })
  displayName!: string;

  @ApiProperty({ nullable: true, example: null })
  avatarUrl!: string | null;

  @ApiProperty({ enum: UserRole, example: UserRole.USER })
  role!: UserRole;

  @ApiProperty({ enum: UserStatus, example: UserStatus.ACTIVE })
  status!: UserStatus;
}
