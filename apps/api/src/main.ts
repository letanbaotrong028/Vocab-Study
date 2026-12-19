import { Logger, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  const port = configService.get<number>('PORT', 3001);
  const apiPrefix = configService.get<string>('API_PREFIX', 'api/v1');
  const corsOriginRaw = configService.get<string>('CORS_ORIGIN', 'http://localhost:3000');
  const swaggerEnabled = configService.get<boolean>('SWAGGER_ENABLED', true);

  app.setGlobalPrefix(apiPrefix);
  app.use(cookieParser());

  const corsOrigins = corsOriginRaw
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: corsOrigins,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'Idempotency-Key'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());
  app.enableShutdownHooks();

  if (swaggerEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('VocabStudy API')
      .setDescription(
        'REST API cho nền tảng học từ vựng tiếng Anh VocabStudy (NestJS Modular Monolith + PostgreSQL + Prisma 7).',
      )
      .setVersion('0.1.0')
      .addBearerAuth(
        {
          type: 'http',
          scheme: 'bearer',
          bearerFormat: 'JWT',
          description: 'Nhập JWT Access Token',
        },
        'bearer',
      )
      .addCookieAuth(
        'vocabstudy_refresh_token',
        {
          type: 'apiKey',
          in: 'cookie',
          name: 'vocabstudy_refresh_token',
          description: 'HttpOnly Refresh Token cookie (tự động gắn qua Set-Cookie khi đăng nhập)',
        },
        'vocabstudy_refresh_token',
      )
      .addTag('Health', 'Kiểm tra trạng thái API và kết nối cơ sở dữ liệu')
      .addTag('Auth', 'Đăng ký, xác minh OTP email, đăng nhập, Google Sign-In, quên mật khẩu')
      .addTag('Media', 'Upload ảnh Presigned (R2/S3 & Local dev), kiểm tra magic bytes, xóa media')
      .addTag('Users', 'Hồ sơ cá nhân, cài đặt theme, đổi mật khẩu, ẩn danh tài khoản, dashboard')
      .addTag('Roadmaps', 'Lộ trình học chính thức')
      .addTag('Decks', 'Bộ từ cá nhân và bộ từ công khai')
      .addTag('Vocabulary', 'Kho từ vựng cá nhân và chi tiết từ')
      .addTag('Learning', 'Các chế độ học tập (Flashcard, Quiz, Listening, Typing, Matching)')
      .addTag('SRS', 'Ôn tập ngắt quãng SM-2 và danh sách từ đến hạn')
      .addTag('Gamification', 'XP, Level, Streak, Thành tích, Bảng xếp hạng')
      .addTag('Admin', 'Quản trị hệ thống và kiểm duyệt nội dung')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: {
        persistAuthorization: true,
        withCredentials: true,
      },
    });
  }

  await app.listen(port);
  logger.log(`VocabStudy API running at http://localhost:${port}/${apiPrefix}`);
  if (swaggerEnabled) {
    logger.log(`Swagger UI available at http://localhost:${port}/api/docs`);
  }
}

void bootstrap();
