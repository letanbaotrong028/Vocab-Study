import { Injectable, Logger } from '@nestjs/common';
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
    const smtpHost = this.configService.get<string>('SMTP_HOST');
    const smtpPort = this.configService.get<number>('SMTP_PORT', 587);
    const smtpUser = this.configService.get<string>('SMTP_USER');
    const smtpPass = this.configService.get<string>('SMTP_PASS');

    this.fromAddress =
      this.configService.get<string>('SMTP_FROM') || 'VocabStudy <no-reply@vocabstudy.local>';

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
    const subject =
      params.purpose === 'VERIFY_EMAIL'
        ? '[VocabStudy] Mã xác minh tài khoản'
        : '[VocabStudy] Mã đặt lại mật khẩu';

    const actionLabel =
      params.purpose === 'VERIFY_EMAIL' ? 'xác minh tài khoản' : 'đặt lại mật khẩu';

    const text = [
      `Xin chào,`,
      ``,
      `Mã OTP để ${actionLabel} VocabStudy của bạn là: ${params.otp}`,
      `Mã có hiệu lực trong ${params.expiresMinutes} phút. Không chia sẻ mã này cho bất kỳ ai.`,
    ].join('\n');

    if (this.transporter) {
      await this.transporter.sendMail({
        from: this.fromAddress,
        to: params.to,
        subject,
        text,
      });
      return;
    }

    const nodeEnv = this.configService.get<string>('NODE_ENV', 'development');
    if (nodeEnv === 'production') {
      this.logger.error(
        `SMTP_HOST is not configured in production; OTP email for ${params.purpose} was not delivered.`,
      );
      return;
    }

    this.logger.log(
      `[DEV OTP] purpose=${params.purpose} to=${params.to} otp=${params.otp} expiresIn=${params.expiresMinutes}m`,
    );
  }
}
