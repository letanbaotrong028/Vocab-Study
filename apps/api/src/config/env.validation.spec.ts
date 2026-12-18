import { NodeEnvironment, validateEnvironment } from './env.validation';

describe('validateEnvironment (Unit)', () => {
  const validBase = {
    DATABASE_URL: 'postgresql://vocabstudy:pass@localhost:5432/vocabstudy?schema=public',
  };

  it('applies safe defaults when optional variables are omitted', () => {
    const result = validateEnvironment(validBase);

    expect(result.NODE_ENV).toBe(NodeEnvironment.Development);
    expect(result.PORT).toBe(3001);
    expect(result.API_PREFIX).toBe('api/v1');
    expect(result.CORS_ORIGIN).toBe('http://localhost:3000');
    expect(result.SWAGGER_ENABLED).toBe(true);
    expect(result.DATABASE_URL).toBe(validBase.DATABASE_URL);
  });

  it('parses custom PORT and SWAGGER_ENABLED=false correctly', () => {
    const result = validateEnvironment({
      ...validBase,
      NODE_ENV: 'production',
      PORT: '4000',
      SWAGGER_ENABLED: 'false',
    });

    expect(result.NODE_ENV).toBe(NodeEnvironment.Production);
    expect(result.PORT).toBe(4000);
    expect(result.SWAGGER_ENABLED).toBe(false);
  });

  it('throws when DATABASE_URL is missing', () => {
    expect(() => validateEnvironment({})).toThrow('Invalid environment configuration');
  });

  it('throws when PORT is out of valid range', () => {
    expect(() =>
      validateEnvironment({
        ...validBase,
        PORT: '99999',
      }),
    ).toThrow('Invalid environment configuration');
  });
});
