import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import nodemailer, { type Transporter } from 'nodemailer';
import type { ChallengePurpose } from '../../../generated/prisma/enums';

export interface SendOtpEmailParams {
  to: string;
  otp: string;
  purpose: ChallengePurpose;
  expiresMinutes: number;
}

@Injectable()
export class AuthMailService {
  private readonly logger = new Logger(AuthMailService.name);
  private readonly transporter: Transporter | null;
  private readonly fromAddress: string;

  constructor(private readonly configService: ConfigService) {
    const smtpHost = this.configService.get<string>('SMTP_HOST')?.trim();
    const smtpPort = this.configService.get<number>('SMTP_PORT', 587);
    const smtpUser = this.configService.get<string>('SMTP_USER')?.trim();
    const smtpPass = this.configService.get<string>('SMTP_PASS');

    this.fromAddress =
      this.configService.get<string>('SMTP_FROM')?.trim() ||
      'VocabStudy <no-reply@vocabstudy.local>';

    if (smtpHost) {
      this.transporter = nodemailer.createTransport({
        host: smtpHost,
        port: smtpPort,
        secure: smtpPort === 465,
        auth: smtpUser && smtpPass ? { user: smtpUser, pass: smtpPass } : undefined,
      });
    } else {
      this.transporter = null;
    }
  }

  async sendOtpEmail(params: SendOtpEmailParams): Promise<void> {
    let subject: string;
    let actionLabel: string;
    switch (params.purpose) {
      case 'VERIFY_EMAIL':
        subject = '[VocabStudy] Mã xác minh tài khoản';
        actionLabel = 'xác minh tài khoản';
        break;
      case 'RESET_PASSWORD':
        subject = '[VocabStudy] Mã đặt lại mật khẩu';
        actionLabel = 'đặt lại mật khẩu';
        break;
      case 'DELETE_ACCOUNT':
        subject = '[VocabStudy] Mã xác nhận xóa tài khoản';
        actionLabel = 'xác nhận xóa vĩnh viễn tài khoản';
        break;
    }

    const text = [
      `Xin chào,`,
      ``,
      `Mã OTP để ${actionLabel} VocabStudy của bạn là: ${params.otp}`,
      `Mã có hiệu lực trong ${params.expiresMinutes} phút. Không chia sẻ mã này cho bất kỳ ai.`,
    ].join('\n');

    if (this.transporter) {
      try {
        await this.transporter.sendMail({
          from: this.fromAddress,
          to: params.to,
          subject,
          text,
        });
      } catch (error) {
        this.logger.error(
          `SMTP delivery failed for purpose=${params.purpose}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        throw new ServiceUnavailableException(
          'Không thể gửi email OTP lúc này. Vui lòng thử lại sau.',
        );
      }
      return;
    }

    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    if (nodeEnv === 'production') {
      this.logger.error(
        `SMTP_HOST is not configured in production; refusing to fake OTP delivery for ${params.purpose}.`,
      );
      throw new ServiceUnavailableException(
        'Dịch vụ gửi email chưa được cấu hình trên máy chủ. Vui lòng thử lại sau.',
      );
    }

    this.logger.log(
      `[DEV OTP] purpose=${params.purpose} to=${params.to} otp=${params.otp} expiresIn=${params.expiresMinutes}m`,
    );
  }
}
