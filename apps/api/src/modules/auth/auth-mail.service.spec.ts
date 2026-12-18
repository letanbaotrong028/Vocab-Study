import { ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AuthMailService } from './auth-mail.service';

describe('AuthMailService (Unit)', () => {
  function createMailService(env: Record<string, unknown>) {
    const config = {
      get: jest.fn((key: string, fallback?: unknown) => env[key] ?? fallback),
    } as unknown as ConfigService;
    return new AuthMailService(config);
  }

  it('throws 503 ServiceUnavailableException in production when SMTP_HOST is missing', async () => {
    const service = createMailService({ NODE_ENV: 'production' });

    await expect(
      service.sendOtpEmail({
        to: 'user@example.com',
        otp: '123456',
        purpose: 'VERIFY_EMAIL',
        expiresMinutes: 10,
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });

  it('throws 503 ServiceUnavailableException when SMTP sendMail fails', async () => {
    const service = createMailService({
      NODE_ENV: 'production',
      SMTP_HOST: 'smtp.example.com',
      SMTP_PORT: 587,
      SMTP_FROM: 'VocabStudy <no-reply@vocabstudy.vn>',
    });

    const transporter = (service as unknown as { transporter: { sendMail: jest.Mock } })
      .transporter;
    jest.spyOn(transporter, 'sendMail').mockRejectedValueOnce(new Error('ECONNREFUSED'));

    await expect(
      service.sendOtpEmail({
        to: 'user@example.com',
        otp: '654321',
        purpose: 'RESET_PASSWORD',
        expiresMinutes: 10,
      }),
    ).rejects.toThrow(ServiceUnavailableException);
  });
});
