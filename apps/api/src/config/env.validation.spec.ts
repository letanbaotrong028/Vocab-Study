import { NodeEnvironment, validateEnvironment } from './env.validation';

describe('validateEnvironment (Unit)', () => {
  const validBase = {
    DATABASE_URL: 'postgresql://vocabstudy:pass@localhost:5432/vocabstudy?schema=public',
    JWT_ACCESS_SECRET: 'test-jwt-access-secret-at-least-32-chars-long',
    OTP_PEPPER: 'test-otp-pepper-secret-at-least-32-chars-long',
    REFRESH_TOKEN_PEPPER: 'test-refresh-pepper-secret-at-least-32-chars',
  };

  it('applies safe defaults when optional variables are omitted in development', () => {
    const result = validateEnvironment(validBase);

    expect(result.NODE_ENV).toBe(NodeEnvironment.Development);
    expect(result.PORT).toBe(3001);
    expect(result.API_PREFIX).toBe('api/v1');
    expect(result.CORS_ORIGIN).toBe('http://localhost:3000');
    expect(result.SWAGGER_ENABLED).toBe(true);
    expect(result.DATABASE_URL).toBe(validBase.DATABASE_URL);
    expect(result.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(result.REFRESH_TOKEN_TTL_DAYS).toBe(30);
    expect(result.OTP_TTL_MINUTES).toBe(10);
    expect(result.OTP_MAX_ATTEMPTS).toBe(5);
    expect(result.OTP_RESEND_COOLDOWN_SECONDS).toBe(60);
    expect(result.OTP_MAX_SENDS_PER_HOUR).toBe(5);
    expect(result.OTP_MAX_SENDS_PER_DAY).toBe(10);
  });

  it('requires SMTP_HOST and SMTP_FROM in production and fails fast when missing', () => {
    expect(() =>
      validateEnvironment({
        ...validBase,
        NODE_ENV: 'production',
      }),
    ).toThrow('Invalid environment configuration');

    const result = validateEnvironment({
      ...validBase,
      NODE_ENV: 'production',
      PORT: '4000',
      SWAGGER_ENABLED: 'false',
      SMTP_HOST: 'smtp.resend.com',
      SMTP_FROM: 'VocabStudy <no-reply@vocabstudy.vn>',
    });

    expect(result.NODE_ENV).toBe(NodeEnvironment.Production);
    expect(result.PORT).toBe(4000);
    expect(result.SWAGGER_ENABLED).toBe(false);
    expect(result.SMTP_HOST).toBe('smtp.resend.com');
  });

  it('throws when DATABASE_URL or auth secrets are missing or too short', () => {
    expect(() => validateEnvironment({})).toThrow('Invalid environment configuration');
    expect(() =>
      validateEnvironment({
        ...validBase,
        JWT_ACCESS_SECRET: 'too-short',
      }),
    ).toThrow('Invalid environment configuration');
  });

  it('throws when PORT is out of valid range', () => {
    expect(() =>
      validateEnvironment({
        ...validBase,
        PORT: '99999',
      }),
    ).toThrow('Invalid environment configuration');
  });

  it('throws when OTP_MAX_SENDS_PER_DAY is smaller than OTP_MAX_SENDS_PER_HOUR', () => {
    expect(() =>
      validateEnvironment({
        ...validBase,
        OTP_MAX_SENDS_PER_HOUR: '8',
        OTP_MAX_SENDS_PER_DAY: '5',
      }),
    ).toThrow('OTP_MAX_SENDS_PER_DAY must be >= OTP_MAX_SENDS_PER_HOUR');
  });

  it('requires https:// for MEDIA_PUBLIC_BASE_URL and S3 credentials when MEDIA_STORAGE_DRIVER=s3', () => {
    expect(() =>
      validateEnvironment({
        ...validBase,
        MEDIA_PUBLIC_BASE_URL: 'http://insecure.local',
      }),
    ).toThrow('MEDIA_PUBLIC_BASE_URL must start with https://');

    expect(() =>
      validateEnvironment({
        ...validBase,
        MEDIA_STORAGE_DRIVER: 's3',
      }),
    ).toThrow('S3_BUCKET, S3_ACCESS_KEY_ID, and S3_SECRET_ACCESS_KEY are required');

    const validS3 = validateEnvironment({
      ...validBase,
      MEDIA_STORAGE_DRIVER: 's3',
      MEDIA_PUBLIC_BASE_URL: 'https://cdn.vocabstudy.vn',
      S3_BUCKET: 'vocabstudy-media',
      S3_ACCESS_KEY_ID: 'key-id',
      S3_SECRET_ACCESS_KEY: 'secret-key',
    });
    expect(validS3.S3_BUCKET).toBe('vocabstudy-media');

    // Empty string (as injected by Docker Compose defaults) must be treated as omitted/auto-detect
    const emptyDriver = validateEnvironment({
      ...validBase,
      MEDIA_STORAGE_DRIVER: '',
    });
    expect(emptyDriver.MEDIA_STORAGE_DRIVER).toBeUndefined();
  });
});
