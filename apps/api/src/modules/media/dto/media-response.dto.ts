import { ApiProperty } from '@nestjs/swagger';
import { MediaPurpose } from '../../../../generated/prisma/enums';

export class PresignMediaResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  mediaId!: string;

  @ApiProperty({ example: 'http://localhost:3001/api/v1/media/local-upload/550e8400...' })
  uploadUrl!: string;

  @ApiProperty({ example: 'PUT' })
  method!: 'PUT';

  @ApiProperty({
    type: 'object',
    additionalProperties: { type: 'string' },
    example: { 'Content-Type': 'image/png' },
  })
  headers!: Record<string, string>;

  @ApiProperty({ example: 300, description: 'Thời hạn URL upload (giây)' })
  expiresIn!: number;
}

export class ConfirmMediaResponseDto {
  @ApiProperty({ example: '550e8400-e29b-41d4-a716-446655440000' })
  mediaId!: string;

  @ApiProperty({ example: 'https://media.vocabstudy.local/avatar/user-id/media-id.png' })
  url!: string;

  @ApiProperty({ enum: MediaPurpose, example: MediaPurpose.AVATAR })
  purpose!: MediaPurpose;

  @ApiProperty({ example: 'image/png' })
  mimeType!: string;

  @ApiProperty({ example: 102400 })
  sizeBytes!: number;
}

export class LocalUploadResponseDto {
  @ApiProperty({ example: true })
  uploaded!: boolean;

  @ApiProperty({ example: 102400 })
  sizeBytes!: number;
}
