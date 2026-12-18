import { INestApplication, ValidationPipe } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/http-exception.filter';
import { PrismaService } from '../src/prisma/prisma.service';

describe('Health & Global HTTP Pipeline (E2E)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    process.env.DATABASE_URL ??=
      'postgresql://vocabstudy:vocabstudy_dev_password@localhost:5432/vocabstudy?schema=public';
    process.env.JWT_ACCESS_SECRET ??= 'e2e-test-jwt-access-secret-at-least-32-chars-long';
    process.env.OTP_PEPPER ??= 'e2e-test-otp-hmac-pepper-at-least-32-chars-long';
    process.env.REFRESH_TOKEN_PEPPER ??= 'e2e-test-refresh-hmac-pepper-at-least-32-chars';

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue({
        checkConnection: jest.fn().mockResolvedValue('up'),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.use(cookieParser());
    app.enableCors({
      origin: ['http://localhost:3000'],
      credentials: true,
    });
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new AllExceptionsFilter());

    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('GET /api/v1/health returns 200 with expected payload and CORS header', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/health')
      .set('Origin', 'http://localhost:3000')
      .expect(200);

    expect(response.headers['access-control-allow-origin']).toBe('http://localhost:3000');
    expect(response.body).toEqual(
      expect.objectContaining({
        status: 'ok',
        service: 'vocabstudy-api',
        database: 'up',
      }),
    );
  });

  it('GET /api/v1/non-existent returns standardized 404 JSON from AllExceptionsFilter', async () => {
    const response = await request(app.getHttpServer()).get('/api/v1/non-existent').expect(404);

    expect(response.body).toEqual(
      expect.objectContaining({
        statusCode: 404,
        error: 'Not Found',
        path: '/api/v1/non-existent',
      }),
    );
    expect(typeof response.body.timestamp).toBe('string');
  });
});
