import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsIn, IsInt, Max, Min } from 'class-validator';
import { MediaPurpose } from '../../../../generated/prisma/enums';
import { ALLOWED_IMAGE_MIMES, type AllowedImageMime } from '../media-magic.util';

export class PresignMediaDto {
  @ApiProperty({
    enum: MediaPurpose,
    example: MediaPurpose.AVATAR,
    description: 'Mục đích sử dụng ảnh (AVATAR <= 2MB; DECK_COVER/ROADMAP_COVER <= 5MB)',
  })
  @IsEnum(MediaPurpose)
  purpose!: MediaPurpose;

  @ApiProperty({
    enum: ALLOWED_IMAGE_MIMES,
    example: 'image/png',
    description: 'Định dạng MIME ảnh hợp lệ (chỉ chấp nhận JPEG, PNG, WebP; cấm tuyệt đối SVG)',
  })
  @IsIn(ALLOWED_IMAGE_MIMES, {
    message: 'Chỉ hỗ trợ định dạng ảnh image/jpeg, image/png hoặc image/webp (cấm SVG)',
  })
  contentType!: AllowedImageMime;

  @ApiProperty({
    example: 102400,
    minimum: 1,
    maximum: 5 * 1024 * 1024,
    description: 'Dung lượng tệp tính theo byte (AVATAR tối đa 2MB, Cover tối đa 5MB)',
  })
  @IsInt()
  @Min(1)
  @Max(5 * 1024 * 1024)
  sizeBytes!: number;
}
