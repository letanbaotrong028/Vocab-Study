import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { DeckVisibility, ModerationStatus } from '../../../../generated/prisma/enums';
import { ROADMAP_SLUG_REGEX } from '../admin-settings.util';

function trimString({ value }: { value: unknown }): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function trimNullableString({ value }: { value: unknown }): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  return value;
}

function trimStringArray({ value }: { value: unknown }): unknown {
  if (!Array.isArray(value)) {
    return value;
  }
  return value
    .map((item) => (typeof item === 'string' ? item.trim() : item))
    .filter((item) => typeof item !== 'string' || item.length > 0);
}

export class AdminUpdateUserStatusDto {
  @ApiProperty({
    enum: ['ACTIVE', 'SUSPENDED'],
    example: 'SUSPENDED',
    description: 'Chỉ cho phép chuyển qua lại giữa ACTIVE và SUSPENDED (cấm mở lại DELETED)',
  })
  @IsIn(['ACTIVE', 'SUSPENDED'], { message: 'status chỉ được phép là ACTIVE hoặc SUSPENDED' })
  status!: 'ACTIVE' | 'SUSPENDED';

  @ApiPropertyOptional({ example: 'Vi phạm quy tắc cộng đồng', maxLength: 500 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}

export class AdminAnonymizeUserDto {
  @ApiPropertyOptional({ example: 'Yêu cầu xóa dữ liệu cá nhân từ người dùng', maxLength: 500 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(500)
  reason?: string | null;
}

export class AdminGlobalExampleInputDto {
  @ApiProperty({ example: 'Schools should include digital literacy in the national curriculum.' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'sentenceEn không được để trống' })
  @MaxLength(1000)
  sentenceEn!: string;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'Các trường học nên đưa kỹ năng số vào chương trình giảng dạy quốc gia.',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(1000)
  translationVi?: string | null;
}

export class AdminGlobalSenseInputDto {
  @ApiPropertyOptional({ type: String, nullable: true, example: 'noun' })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(40)
  partOfSpeech?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'chương trình giảng dạy' })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(1000)
  meaningVi?: string | null;

  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'The subjects comprising a course of study in a school or college.',
  })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  definitionEn?: string | null;

  @ApiPropertyOptional({ type: [String], example: ['syllabus'] })
  @IsOptional()
  @Transform(trimStringArray)
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  synonyms?: string[];

  @ApiPropertyOptional({ type: [String], example: [] })
  @IsOptional()
  @Transform(trimStringArray)
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  antonyms?: string[];

  @ApiPropertyOptional({ type: [AdminGlobalExampleInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AdminGlobalExampleInputDto)
  examples?: AdminGlobalExampleInputDto[];
}

export class AdminCreateGlobalVocabDto {
  @ApiProperty({ example: 'ubiquitous' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'term không được để trống' })
  @MaxLength(160)
  term!: string;

  @ApiPropertyOptional({ default: 'en', example: 'en' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @MaxLength(16)
  language?: string;

  @ApiPropertyOptional({ type: String, nullable: true, example: '/juːˈbɪk.wɪ.təs/' })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(120)
  ipa?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2048)
  audioUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(500)
  sourceNote?: string | null;

  @ApiProperty({ type: [AdminGlobalSenseInputDto] })
  @IsArray()
  @ArrayMinSize(1, { message: 'Cần ít nhất 1 nghĩa từ vựng (senses)' })
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => AdminGlobalSenseInputDto)
  senses!: AdminGlobalSenseInputDto[];
}

export class AdminUpdateGlobalVocabEntryDto {
  @ApiPropertyOptional({ example: 'ubiquitous' })
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  term?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(120)
  ipa?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2048)
  audioUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(500)
  sourceNote?: string | null;
}

export class AdminUpdateGlobalVocabSenseDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(40)
  partOfSpeech?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(1000)
  meaningVi?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  definitionEn?: string | null;

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(trimStringArray)
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  synonyms?: string[];

  @ApiPropertyOptional({ type: [String] })
  @IsOptional()
  @Transform(trimStringArray)
  @IsArray()
  @ArrayMaxSize(30)
  @IsString({ each: true })
  @MaxLength(120, { each: true })
  antonyms?: string[];

  @ApiPropertyOptional({ type: [AdminGlobalExampleInputDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => AdminGlobalExampleInputDto)
  examples?: AdminGlobalExampleInputDto[];
}

export class AdminCreateOfficialDeckDto {
  @ApiProperty({ example: 'IELTS Academic — Technology & Innovation' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'title không được để trống' })
  @MaxLength(160)
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2048)
  coverUrl?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'Danh sách UUID các nghĩa từ GLOBAL ban đầu (tối đa 2000)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @IsUUID(undefined, { each: true })
  senseIds?: string[];
}

export class AdminUpdateOfficialDeckDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2048)
  coverUrl?: string | null;

  @ApiPropertyOptional({ enum: DeckVisibility })
  @IsOptional()
  @IsEnum(DeckVisibility)
  visibility?: DeckVisibility;

  @ApiPropertyOptional({ type: [String], description: 'Thêm danh sách GLOBAL senseIds' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @IsUUID(undefined, { each: true })
  addSenseIds?: string[];

  @ApiPropertyOptional({ type: [String], description: 'Gỡ danh sách senseIds khỏi bộ từ' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @IsUUID(undefined, { each: true })
  removeSenseIds?: string[];

  @ApiPropertyOptional({
    type: [String],
    description: 'Sắp xếp lại toàn bộ senseIds hiện có theo đúng thứ tự mới (1..N)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(2000)
  @IsUUID(undefined, { each: true })
  orderedSenseIds?: string[];
}

export class AdminTransferOfficialDeckDto {
  @ApiProperty({
    description: 'UUID tài khoản ADMIN đang ACTIVE sẽ nhận quyền sở hữu bộ từ OFFICIAL',
  })
  @IsUUID()
  newAdminId!: string;
}

export class AdminCreateRoadmapDto {
  @ApiProperty({ example: 'toeic-business-essential' })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @Matches(ROADMAP_SLUG_REGEX, {
    message: 'slug chỉ gồm chữ thường, chữ số và dấu gạch ngang (vd: ielts-band-7)',
  })
  @MaxLength(120)
  slug!: string;

  @ApiProperty({ example: 'Lộ trình TOEIC Business Essential' })
  @Transform(trimString)
  @IsString()
  @IsNotEmpty({ message: 'title không được để trống' })
  @MaxLength(160)
  title!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2048)
  coverUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'TOEIC' })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(64)
  category?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, example: 'B1-B2' })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(40)
  level?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'Danh sách UUID các bộ từ OFFICIAL theo đúng thứ tự position (1..N)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  deckIds?: string[];
}

export class AdminUpdateRoadmapDto {
  @ApiPropertyOptional({ example: 'toeic-business-essential' })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim().toLowerCase() : value,
  )
  @IsString()
  @Matches(ROADMAP_SLUG_REGEX, {
    message: 'slug chỉ gồm chữ thường, chữ số và dấu gạch ngang',
  })
  @MaxLength(120)
  slug?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trimString)
  @IsString()
  @IsNotEmpty()
  @MaxLength(160)
  title?: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2000)
  description?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(2048)
  coverUrl?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(64)
  category?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(40)
  level?: string | null;

  @ApiPropertyOptional({
    type: [String],
    description: 'Thay thế & sắp xếp lại danh sách UUID các bộ từ OFFICIAL (1..N)',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  deckIds?: string[];
}

export class AdminResolveReportDto {
  @ApiProperty({
    enum: ['REVIEWING', 'RESOLVED', 'REJECTED'],
    example: 'RESOLVED',
  })
  @IsIn(['REVIEWING', 'RESOLVED', 'REJECTED'], {
    message: 'status chỉ được phép là REVIEWING | RESOLVED | REJECTED',
  })
  status!: 'REVIEWING' | 'RESOLVED' | 'REJECTED';

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 1000 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(1000)
  resolutionNote?: string | null;

  @ApiPropertyOptional({
    enum: ModerationStatus,
    description:
      'Tùy chọn cập nhật trạng thái kiểm duyệt của bộ từ bị báo cáo (ACTIVE/HIDDEN/REMOVED)',
  })
  @IsOptional()
  @IsEnum(ModerationStatus)
  deckModerationStatus?: ModerationStatus;
}

export class AdminUpsertSettingDto {
  @ApiPropertyOptional({
    type: String,
    nullable: true,
    example: 'https://www.facebook.com/vocabstudy.official',
    description: 'Giá trị chuỗi mới (null hoặc rỗng để gỡ thiết lập, không hiển thị link giả)',
  })
  @ValidateIf((_, value) => value !== null)
  @IsString({ message: 'value phải là chuỗi hoặc null' })
  value!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 500 })
  @IsOptional()
  @Transform(trimNullableString)
  @ValidateIf((_, value) => value !== null && value !== undefined)
  @IsString()
  @MaxLength(500)
  description?: string | null;
}
