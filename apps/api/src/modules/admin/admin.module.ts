import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { AdminContentService } from './admin-content.service';
import { AdminController } from './admin.controller';
import { AdminModerationService } from './admin-moderation.service';
import { AdminService } from './admin.service';
import { AdminUsersService } from './admin-users.service';
import { PublicSettingsController } from './public-settings.controller';

@Module({
  imports: [MediaModule],
  controllers: [AdminController, PublicSettingsController],
  providers: [AdminService, AdminUsersService, AdminContentService, AdminModerationService],
  exports: [AdminService],
})
export class AdminModule {}
