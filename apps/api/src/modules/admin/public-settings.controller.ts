import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { AdminService } from './admin.service';
import { PublicSettingsResponseDto } from './dto/admin-response.dto';

@ApiTags('Public Settings')
@UseGuards(ThrottlerGuard)
@Controller('settings')
export class PublicSettingsController {
  constructor(private readonly adminService: AdminService) {}

  @Get('public')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Lấy cấu hình công khai đã được duyệt (vd: community.facebook_url; trả null nếu chưa thiết lập, không tạo liên kết giả)',
  })
  @ApiOkResponse({ type: PublicSettingsResponseDto })
  getPublicSettings(): Promise<PublicSettingsResponseDto> {
    return this.adminService.getPublicSettings();
  }
}
