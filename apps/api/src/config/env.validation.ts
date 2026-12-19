import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  Min,
  MinLength,
  ValidateIf,
  validateSync,
} from 'class-validator';

export enum NodeEnvironment {
  Development = 'development',
  Production = 'production',
  Test = 'test',
}

export enum MediaStorageDriver {
  Local = 'local',
  S3 = 's3',
}

function toOptionalNumber(fallback: number) {
  return ({ value }: { value: unknown }) =>
    value !== undefined && value !== '' ? Number(value) : fallback;
}

export class EnvironmentVariables {
  @IsEnum(NodeEnvironment)
  @IsOptional()
  NODE_ENV: NodeEnvironment = NodeEnvironment.Development;

  @Transform(toOptionalNumber(3001))
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  PORT: number = 3001;

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  API_PREFIX: string = 'api/v1';

  @IsString()
  @IsNotEmpty()
  @IsOptional()
  CORS_ORIGIN: string = 'http://localhost:3000';

  @Transform(({ value }) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.toLowerCase() !== 'false';
    return true;
  })
  @IsBoolean()
  @IsOptional()
  SWAGGER_ENABLED: boolean = true;

  @IsString()
  @IsNotEmpty()
  DATABASE_URL!: string;

  @IsString()
  @MinLength(32)
  JWT_ACCESS_SECRET!: string;

  @Transform(toOptionalNumber(900))
  @IsInt()
  @Min(60)
  @Max(86400)
  @IsOptional()
  JWT_ACCESS_TTL_SECONDS: number = 900;

  @Transform(toOptionalNumber(30))
  @IsInt()
  @Min(1)
  @Max(365)
  @IsOptional()
  REFRESH_TOKEN_TTL_DAYS: number = 30;

  @IsString()
  @MinLength(32)
  OTP_PEPPER!: string;

  @IsString()
  @MinLength(32)
  REFRESH_TOKEN_PEPPER!: string;

  @Transform(toOptionalNumber(10))
  @IsInt()
  @Min(1)
  @Max(60)
  @IsOptional()
  OTP_TTL_MINUTES: number = 10;

  @Transform(toOptionalNumber(5))
  @IsInt()
  @Min(1)
  @Max(20)
  @IsOptional()
  OTP_MAX_ATTEMPTS: number = 5;

  @Transform(toOptionalNumber(60))
  @IsInt()
  @Min(0)
  @Max(600)
  @IsOptional()
  OTP_RESEND_COOLDOWN_SECONDS: number = 60;

  @Transform(toOptionalNumber(5))
  @IsInt()
  @Min(1)
  @Max(100)
  @IsOptional()
  OTP_MAX_SENDS_PER_HOUR: number = 5;

  @Transform(toOptionalNumber(10))
  @IsInt()
  @Min(1)
  @Max(200)
  @IsOptional()
  OTP_MAX_SENDS_PER_DAY: number = 10;

  @IsString()
  @IsOptional()
  GOOGLE_CLIENT_ID?: string;

  @ValidateIf((env: EnvironmentVariables) => env.NODE_ENV === NodeEnvironment.Production)
  @IsString()
  @IsNotEmpty({ message: 'SMTP_HOST is required in production' })
  SMTP_HOST?: string;

  @Transform(toOptionalNumber(587))
  @IsInt()
  @Min(1)
  @Max(65535)
  @IsOptional()
  SMTP_PORT: number = 587;

  @IsString()
  @IsOptional()
  SMTP_USER?: string;

  @IsString()
  @IsOptional()
  SMTP_PASS?: string;

  @ValidateIf((env: EnvironmentVariables) => env.NODE_ENV === NodeEnvironment.Production)
  @IsString()
  @IsNotEmpty({ message: 'SMTP_FROM is required in production' })
  SMTP_FROM?: string;

  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' && value.trim() === '' ? undefined : value,
  )
  @IsEnum(MediaStorageDriver)
  @IsOptional()
  MEDIA_STORAGE_DRIVER?: MediaStorageDriver;

  @IsString()
  @IsOptional()
  MEDIA_PUBLIC_BASE_URL: string = 'https://media.vocabstudy.local';

  @IsString()
  @IsOptional()
  MEDIA_PUBLIC_API_BASE_URL: string = 'http://localhost:3001';

  @IsString()
  @IsOptional()
  MEDIA_ALLOWED_HOSTS: string = 'lh3.googleusercontent.com';

  @IsString()
  @IsOptional()
  MEDIA_LOCAL_DIR: string = '.local-media';

  @Transform(toOptionalNumber(300))
  @IsInt()
  @Min(60)
  @Max(900)
  @IsOptional()
  MEDIA_PRESIGN_TTL_SECONDS: number = 300;

  @IsString()
  @IsOptional()
  S3_ENDPOINT?: string;

  @IsString()
  @IsOptional()
  S3_REGION: string = 'auto';

  @IsString()
  @IsOptional()
  S3_BUCKET?: string;

  @IsString()
  @IsOptional()
  S3_ACCESS_KEY_ID?: string;

  @IsString()
  @IsOptional()
  S3_SECRET_ACCESS_KEY?: string;

  @Transform(({ value }) => {
    if (typeof value === 'boolean') return value;
    if (typeof value === 'string') return value.toLowerCase() === 'true';
    return false;
  })
  @IsBoolean()
  @IsOptional()
  S3_FORCE_PATH_STYLE: boolean = false;
}

export function validateEnvironment(config: Record<string, unknown>): EnvironmentVariables {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: false,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
  });

  if (errors.length > 0) {
    const details = errors
      .map((err) => `${err.property}: ${Object.values(err.constraints ?? {}).join(', ')}`)
      .join('; ');
    throw new Error(`Invalid environment configuration: ${details}`);
  }

  if (validatedConfig.OTP_MAX_SENDS_PER_DAY < validatedConfig.OTP_MAX_SENDS_PER_HOUR) {
    throw new Error(
      'Invalid environment configuration: OTP_MAX_SENDS_PER_DAY must be >= OTP_MAX_SENDS_PER_HOUR',
    );
  }

  const trimmedMediaBase = validatedConfig.MEDIA_PUBLIC_BASE_URL?.trim();
  if (trimmedMediaBase && !trimmedMediaBase.startsWith('https://')) {
    throw new Error(
      'Invalid environment configuration: MEDIA_PUBLIC_BASE_URL must start with https://',
    );
  }

  if (validatedConfig.MEDIA_STORAGE_DRIVER === MediaStorageDriver.S3) {
    if (
      !validatedConfig.S3_BUCKET?.trim() ||
      !validatedConfig.S3_ACCESS_KEY_ID?.trim() ||
      !validatedConfig.S3_SECRET_ACCESS_KEY?.trim()
    ) {
      throw new Error(
        'Invalid environment configuration: S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required when MEDIA_STORAGE_DRIVER=s3',
      );
    }
  }

  return validatedConfig;
}
