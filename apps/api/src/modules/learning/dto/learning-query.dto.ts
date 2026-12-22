import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsInt, IsOptional, Max, Min } from 'class-validator';
import { SessionStatus, StudyMode, StudySource } from '../../../../generated/prisma/enums';

export class ListStudySessionsQueryDto {
  @ApiPropertyOptional({ enum: SessionStatus, description: 'Lọc theo trạng thái phiên học' })
  @IsOptional()
  @IsEnum(SessionStatus)
  status?: SessionStatus;

  @ApiPropertyOptional({ enum: StudyMode, description: 'Lọc theo chế độ học' })
  @IsOptional()
  @IsEnum(StudyMode)
  mode?: StudyMode;

  @ApiPropertyOptional({ enum: StudySource, description: 'Lọc theo nguồn phiên học' })
  @IsOptional()
  @IsEnum(StudySource)
  source?: StudySource;

  @ApiPropertyOptional({ default: 1, minimum: 1 })
  @IsOptional()
  @IsInt()
  @Min(1)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 50 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  limit: number = 20;
}
