import { Global, Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { CsrfOriginGuard } from '../../common/guards/csrf-origin.guard';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AuthController } from './auth.controller';
import { AuthMailService } from './auth-mail.service';
import { AuthService } from './auth.service';
import { GoogleOAuthService } from './google-oauth.service';

@Global()
@Module({
  imports: [JwtModule.register({ global: true })],
  controllers: [AuthController],
  providers: [
    AuthService,
    AuthMailService,
    GoogleOAuthService,
    JwtAuthGuard,
    OptionalJwtAuthGuard,
    RolesGuard,
    CsrfOriginGuard,
  ],
  exports: [
    AuthService,
    AuthMailService,
    GoogleOAuthService,
    JwtAuthGuard,
    OptionalJwtAuthGuard,
    RolesGuard,
    CsrfOriginGuard,
    JwtModule,
  ],
})
export class AuthModule {}
