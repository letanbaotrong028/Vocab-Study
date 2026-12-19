import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsEnum, ValidateIf } from 'class-validator';
import { Theme } from '../../../../generated/prisma/enums';

/**
 * MVP invariant (API_SPEC.md Section 3.4):
 * `timezone` is intentionally NOT accepted here (locked to Asia/Ho_Chi_Minh in MVP).
 * Passing `timezone` is rejected with 400 by ValidationPipe (forbidNonWhitelisted: true).
 */
export class UpdatePreferencesDto {
  @ApiPropertyOptional({
    enum: Theme,
    example: Theme.NAVY,
    description: 'Giao diện 4 theme: LIGHT, CREAM, NAVY, DARK',
  })
  @ValidateIf((obj: UpdatePreferencesDto) => obj.theme !== undefined)
  @IsEnum(Theme)
  theme?: Theme;

  @ApiPropertyOptional({
    example: true,
    description: 'Hiển thị hoặc ẩn tài khoản trên bảng xếp hạng công khai',
  })
  @ValidateIf((obj: UpdatePreferencesDto) => obj.leaderboardVisible !== undefined)
  @Transform(({ obj, key }: { obj: Record<string, unknown>; key: string }) => obj[key])
  @IsBoolean()
  leaderboardVisible?: boolean;
}
