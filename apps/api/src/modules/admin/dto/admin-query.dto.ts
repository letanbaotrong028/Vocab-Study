import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { ReportStatus, UserRole, UserStatus } from '../../../../generated/prisma/enums';
import { ADMIN_MAX_LIMIT, ADMIN_MAX_PAGE } from '../admin-settings.util';

function trimToOptionalString({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string') {
    return value;
  }
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseOptionalBoolean({
  obj,
  key,
  value,
}: {
  obj?: Record<string, unknown>;
  key: string;
  value: unknown;
}): unknown {
  // With ValidationPipe({ transformOptions: { enableImplicitConversion: true } }),
  // class-transformer converts "false" -> Boolean("false") === true before @Transform runs.
  // Always inspect the raw incoming property on `obj[key]` first!
  const raw = obj && key in obj ? obj[key] : value;
  if (raw === undefined || raw === null || raw === '') {
    return undefined;
  }
  if (typeof raw === 'boolean') {
    return raw;
  }
  if (typeof raw === 'string') {
    const lower = raw.trim().toLowerCase();
    if (lower === 'true' || lower === '1') {
      return true;
    }
    if (lower === 'false' || lower === '0') {
      return false;
    }
  }
  return raw;
}

export class AdminPaginationQueryDto {
  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: ADMIN_MAX_PAGE })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(ADMIN_MAX_PAGE)
  page: number = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: ADMIN_MAX_LIMIT })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(ADMIN_MAX_LIMIT)
  limit: number = 20;
}

export class AdminListUsersQueryDto extends AdminPaginationQueryDto {
  @ApiPropertyOptional({ enum: UserStatus })
  @IsOptional()
  @IsEnum(UserStatus)
  status?: UserStatus;

  @ApiPropertyOptional({ enum: UserRole })
  @IsOptional()
  @IsEnum(UserRole)
  role?: UserRole;

  @ApiPropertyOptional({ description: 'Tìm kiếm theo email hoặc tên hiển thị' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class AdminListGlobalVocabQueryDto extends AdminPaginationQueryDto {
  @ApiPropertyOptional({
    description: 'Tìm kiếm theo từ gốc, nghĩa tiếng Việt hoặc định nghĩa tiếng Anh',
  })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ example: 'en' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(16)
  language?: string;

  @ApiPropertyOptional({
    default: false,
    description: 'Bao gồm cả từ GLOBAL đã lưu trữ (archived)',
  })
  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  includeArchived: boolean = false;
}

export class AdminListOfficialDecksQueryDto extends AdminPaginationQueryDto {
  @ApiPropertyOptional({ description: 'Tìm kiếm theo tiêu đề hoặc mô tả bộ từ OFFICIAL' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  search?: string;

  @ApiPropertyOptional({ default: false, description: 'Bao gồm cả bộ từ OFFICIAL đã lưu trữ' })
  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  includeArchived: boolean = false;
}

export class AdminListRoadmapsQueryDto extends AdminPaginationQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo trạng thái xuất bản (true/false)' })
  @IsOptional()
  @Transform(parseOptionalBoolean)
  @IsBoolean()
  isPublished?: boolean;

  @ApiPropertyOptional({ example: 'IELTS' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(64)
  category?: string;

  @ApiPropertyOptional({ description: 'Tìm kiếm theo tiêu đề, mô tả hoặc slug' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  search?: string;
}

export class AdminListReportsQueryDto extends AdminPaginationQueryDto {
  @ApiPropertyOptional({ enum: ReportStatus })
  @IsOptional()
  @IsEnum(ReportStatus)
  status?: ReportStatus;

  @ApiPropertyOptional({ description: 'Lọc báo cáo theo deckId cụ thể' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsUUID()
  deckId?: string;
}

export class AdminListAuditLogsQueryDto extends AdminPaginationQueryDto {
  @ApiPropertyOptional({ description: 'Lọc theo UUID quản trị viên thực hiện' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsUUID()
  actorAdminId?: string;

  @ApiPropertyOptional({ example: 'UPDATE_USER_STATUS' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(100)
  action?: string;

  @ApiPropertyOptional({ example: 'DECK' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsString()
  @MaxLength(64)
  targetType?: string;

  @ApiPropertyOptional({ description: 'Lọc theo UUID đối tượng đích' })
  @IsOptional()
  @Transform(trimToOptionalString)
  @IsUUID()
  targetId?: string;
}
