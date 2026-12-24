import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { RolesGuard } from '../../common/guards/roles.guard';
import { AdminService } from './admin.service';
import {
  AdminAnonymizeUserDto,
  AdminCreateGlobalVocabDto,
  AdminCreateOfficialDeckDto,
  AdminCreateRoadmapDto,
  AdminResolveReportDto,
  AdminTransferOfficialDeckDto,
  AdminUpdateGlobalVocabEntryDto,
  AdminUpdateGlobalVocabSenseDto,
  AdminUpdateOfficialDeckDto,
  AdminUpdateRoadmapDto,
  AdminUpdateUserStatusDto,
  AdminUpsertSettingDto,
} from './dto/admin-mutation.dto';
import {
  AdminListAuditLogsQueryDto,
  AdminListGlobalVocabQueryDto,
  AdminListOfficialDecksQueryDto,
  AdminListReportsQueryDto,
  AdminListRoadmapsQueryDto,
  AdminListUsersQueryDto,
} from './dto/admin-query.dto';
import {
  AdminAnonymizeUserResponseDto,
  AdminAuditLogListResponseDto,
  AdminDeleteRoadmapResponseDto,
  AdminGlobalSenseDto,
  AdminGlobalVocabEntryDto,
  AdminGlobalVocabListResponseDto,
  AdminOfficialDeckDto,
  AdminOfficialDeckListResponseDto,
  AdminOverviewResponseDto,
  AdminReportItemDto,
  AdminReportListResponseDto,
  AdminRoadmapDto,
  AdminRoadmapListResponseDto,
  AdminSystemSettingDto,
  AdminTransferOfficialDeckResponseDto,
  AdminUpdateUserStatusResponseDto,
  AdminUserListResponseDto,
} from './dto/admin-response.dto';

@ApiTags('Admin')
@ApiBearerAuth('bearer')
@UseGuards(ThrottlerGuard, JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
@ApiForbiddenResponse({ description: 'Yêu cầu quyền ADMIN đang hoạt động (ACTIVE)' })
@Controller('admin')
export class AdminController {
  constructor(private readonly adminService: AdminService) {}

  // =========================================================================
  // OVERVIEW & USERS
  // =========================================================================

  @Get('overview')
  @ApiOperation({ summary: 'Thống kê tổng quan quản trị hệ thống' })
  @ApiOkResponse({ type: AdminOverviewResponseDto })
  getOverview(): Promise<AdminOverviewResponseDto> {
    return this.adminService.getOverview();
  }

  @Get('users')
  @ApiOperation({ summary: 'Danh sách & tìm kiếm người dùng (lọc status, role, search)' })
  @ApiOkResponse({ type: AdminUserListResponseDto })
  @ApiBadRequestResponse({ description: 'Tham số truy vấn không hợp lệ' })
  listUsers(@Query() query: AdminListUsersQueryDto): Promise<AdminUserListResponseDto> {
    return this.adminService.listUsers(query);
  }

  @Patch('users/:userId/status')
  @ApiParam({ name: 'userId', description: 'UUID người dùng cần cập nhật trạng thái' })
  @ApiOperation({
    summary:
      'Chuyển trạng thái qua lại ACTIVE <-> SUSPENDED (thu hồi toàn bộ phiên khi khóa, cấm mở lại DELETED)',
  })
  @ApiOkResponse({ type: AdminUpdateUserStatusResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy người dùng' })
  @ApiUnprocessableEntityResponse({
    description: 'Tài khoản đã DELETED / PENDING_VERIFICATION hoặc Admin tự khóa mình',
  })
  updateUserStatus(
    @CurrentUser('id') actorAdminId: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminUpdateUserStatusDto,
  ): Promise<AdminUpdateUserStatusResponseDto> {
    return this.adminService.updateUserStatus(actorAdminId, userId, dto);
  }

  @Post('users/:userId/anonymize')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'userId', description: 'UUID người dùng cần ẩn danh' })
  @ApiOperation({
    summary:
      'Ẩn danh tài khoản qua vocabstudy_anonymize_user (chặn nếu còn sở hữu OFFICIAL deck) + ghi AdminAuditLog',
  })
  @ApiOkResponse({ type: AdminAnonymizeUserResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy người dùng' })
  @ApiUnprocessableEntityResponse({
    description: 'Người dùng còn giữ OFFICIAL deck, đã DELETED hoặc tự ẩn danh',
  })
  anonymizeUser(
    @CurrentUser('id') actorAdminId: string,
    @Param('userId', new ParseUUIDPipe()) userId: string,
    @Body() dto: AdminAnonymizeUserDto,
  ): Promise<AdminAnonymizeUserResponseDto> {
    return this.adminService.anonymizeUser(actorAdminId, userId, dto);
  }

  // =========================================================================
  // GLOBAL VOCABULARY CRUD
  // =========================================================================

  @Get('vocabulary/global')
  @ApiOperation({ summary: 'Danh sách & tìm kiếm kho từ vựng GLOBAL' })
  @ApiOkResponse({ type: AdminGlobalVocabListResponseDto })
  listGlobalVocabulary(
    @Query() query: AdminListGlobalVocabQueryDto,
  ): Promise<AdminGlobalVocabListResponseDto> {
    return this.adminService.listGlobalVocabulary(query);
  }

  @Post('vocabulary/global')
  @ApiOperation({ summary: 'Tạo mục từ vựng GLOBAL (ownerUserId = NULL) kèm senses & examples' })
  @ApiCreatedResponse({ type: AdminGlobalVocabEntryDto })
  @ApiConflictResponse({ description: 'Từ vựng GLOBAL cùng ngôn ngữ đã tồn tại' })
  createGlobalVocabulary(
    @CurrentUser('id') actorAdminId: string,
    @Body() dto: AdminCreateGlobalVocabDto,
  ): Promise<AdminGlobalVocabEntryDto> {
    return this.adminService.createGlobalVocabulary(actorAdminId, dto);
  }

  @Patch('vocabulary/global/senses/:senseId')
  @ApiParam({ name: 'senseId', description: 'UUID nghĩa từ GLOBAL' })
  @ApiOperation({
    summary: 'Cập nhật nghĩa/ví dụ của 1 sense GLOBAL (tự tăng contentVersion + 1)',
  })
  @ApiOkResponse({ type: AdminGlobalSenseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy nghĩa từ GLOBAL' })
  updateGlobalVocabularySense(
    @CurrentUser('id') actorAdminId: string,
    @Param('senseId', new ParseUUIDPipe()) senseId: string,
    @Body() dto: AdminUpdateGlobalVocabSenseDto,
  ): Promise<AdminGlobalSenseDto> {
    return this.adminService.updateGlobalVocabularySense(actorAdminId, senseId, dto);
  }

  @Patch('vocabulary/global/:entryId')
  @ApiParam({ name: 'entryId', description: 'UUID mục từ GLOBAL' })
  @ApiOperation({ summary: 'Cập nhật metadata mục từ GLOBAL (term, ipa, audioUrl, sourceNote)' })
  @ApiOkResponse({ type: AdminGlobalVocabEntryDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy mục từ GLOBAL' })
  @ApiConflictResponse({ description: 'Trùng term GLOBAL đang hoạt động' })
  updateGlobalVocabularyEntry(
    @CurrentUser('id') actorAdminId: string,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
    @Body() dto: AdminUpdateGlobalVocabEntryDto,
  ): Promise<AdminGlobalVocabEntryDto> {
    return this.adminService.updateGlobalVocabularyEntry(actorAdminId, entryId, dto);
  }

  @Delete('vocabulary/global/senses/:senseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'senseId', description: 'UUID nghĩa từ GLOBAL' })
  @ApiOperation({ summary: 'Soft-archive một nghĩa từ GLOBAL (không xóa cứng)' })
  @ApiNoContentResponse({ description: 'Đã lưu trữ nghĩa từ GLOBAL' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy nghĩa từ GLOBAL' })
  archiveGlobalVocabularySense(
    @CurrentUser('id') actorAdminId: string,
    @Param('senseId', new ParseUUIDPipe()) senseId: string,
  ): Promise<void> {
    return this.adminService.archiveGlobalVocabularySense(actorAdminId, senseId);
  }

  @Delete('vocabulary/global/:entryId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'entryId', description: 'UUID mục từ GLOBAL' })
  @ApiOperation({ summary: 'Soft-archive mục từ GLOBAL (và các senses con, không xóa cứng)' })
  @ApiNoContentResponse({ description: 'Đã lưu trữ mục từ GLOBAL' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy mục từ GLOBAL' })
  archiveGlobalVocabularyEntry(
    @CurrentUser('id') actorAdminId: string,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
  ): Promise<void> {
    return this.adminService.archiveGlobalVocabularyEntry(actorAdminId, entryId);
  }

  // =========================================================================
  // OFFICIAL DECKS CRUD + TRANSFER
  // =========================================================================

  @Get('decks/official')
  @ApiOperation({ summary: 'Danh sách bộ từ OFFICIAL' })
  @ApiOkResponse({ type: AdminOfficialDeckListResponseDto })
  listOfficialDecks(
    @Query() query: AdminListOfficialDecksQueryDto,
  ): Promise<AdminOfficialDeckListResponseDto> {
    return this.adminService.listOfficialDecks(query);
  }

  @Post('decks/official')
  @ApiOperation({ summary: 'Tạo bộ từ OFFICIAL (chỉ chứa các nghĩa từ GLOBAL đang hoạt động)' })
  @ApiCreatedResponse({ type: AdminOfficialDeckDto })
  @ApiUnprocessableEntityResponse({
    description: 'Chứa từ không phải GLOBAL hoặc ảnh bìa không hợp lệ',
  })
  createOfficialDeck(
    @CurrentUser('id') actorAdminId: string,
    @Body() dto: AdminCreateOfficialDeckDto,
  ): Promise<AdminOfficialDeckDto> {
    return this.adminService.createOfficialDeck(actorAdminId, dto);
  }

  @Patch('decks/official/:deckId')
  @ApiParam({ name: 'deckId', description: 'UUID bộ từ OFFICIAL' })
  @ApiOperation({
    summary: 'Cập nhật thông tin / thêm-gỡ-sắp xếp từ GLOBAL trong bộ từ OFFICIAL',
  })
  @ApiOkResponse({ type: AdminOfficialDeckDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ OFFICIAL' })
  updateOfficialDeck(
    @CurrentUser('id') actorAdminId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Body() dto: AdminUpdateOfficialDeckDto,
  ): Promise<AdminOfficialDeckDto> {
    return this.adminService.updateOfficialDeck(actorAdminId, deckId, dto);
  }

  @Delete('decks/official/:deckId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiParam({ name: 'deckId', description: 'UUID bộ từ OFFICIAL' })
  @ApiOperation({
    summary: 'Lưu trữ bộ từ OFFICIAL (trigger DB chặn nếu đang thuộc lộ trình đã xuất bản)',
  })
  @ApiNoContentResponse({ description: 'Đã lưu trữ bộ từ OFFICIAL' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ OFFICIAL' })
  @ApiUnprocessableEntityResponse({ description: 'Bộ từ đang thuộc lộ trình đã xuất bản' })
  archiveOfficialDeck(
    @CurrentUser('id') actorAdminId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
  ): Promise<void> {
    return this.adminService.archiveOfficialDeck(actorAdminId, deckId);
  }

  @Post('decks/official/:deckId/transfer')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'deckId', description: 'UUID bộ từ OFFICIAL cần chuyển quyền sở hữu' })
  @ApiOperation({
    summary:
      'Chuyển quyền sở hữu bộ OFFICIAL sang Admin ACTIVE khác qua vocabstudy_transfer_official_deck',
  })
  @ApiOkResponse({ type: AdminTransferOfficialDeckResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ OFFICIAL đang hoạt động' })
  @ApiUnprocessableEntityResponse({
    description: 'Quản trị viên đích không hợp lệ hoặc trùng người gọi',
  })
  transferOfficialDeck(
    @CurrentUser('id') actorAdminId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Body() dto: AdminTransferOfficialDeckDto,
  ): Promise<AdminTransferOfficialDeckResponseDto> {
    return this.adminService.transferOfficialDeck(actorAdminId, deckId, dto);
  }

  // =========================================================================
  // ROADMAPS CRUD + PUBLISH
  // =========================================================================

  @Get('roadmaps')
  @ApiOperation({ summary: 'Danh sách toàn bộ lộ trình học (nháp + đã xuất bản)' })
  @ApiOkResponse({ type: AdminRoadmapListResponseDto })
  listRoadmaps(@Query() query: AdminListRoadmapsQueryDto): Promise<AdminRoadmapListResponseDto> {
    return this.adminService.listRoadmaps(query);
  }

  @Post('roadmaps')
  @ApiOperation({ summary: 'Tạo lộ trình học mới ở trạng thái nháp (isPublished = false)' })
  @ApiCreatedResponse({ type: AdminRoadmapDto })
  @ApiConflictResponse({ description: 'Slug lộ trình đã tồn tại' })
  createRoadmap(
    @CurrentUser('id') actorAdminId: string,
    @Body() dto: AdminCreateRoadmapDto,
  ): Promise<AdminRoadmapDto> {
    return this.adminService.createRoadmap(actorAdminId, dto);
  }

  @Patch('roadmaps/:pathId')
  @ApiParam({ name: 'pathId', description: 'UUID lộ trình học' })
  @ApiOperation({ summary: 'Cập nhật thông tin lộ trình & sắp xếp lại danh sách bộ từ OFFICIAL' })
  @ApiOkResponse({ type: AdminRoadmapDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy lộ trình học' })
  @ApiConflictResponse({ description: 'Slug lộ trình bị trùng' })
  updateRoadmap(
    @CurrentUser('id') actorAdminId: string,
    @Param('pathId', new ParseUUIDPipe()) pathId: string,
    @Body() dto: AdminUpdateRoadmapDto,
  ): Promise<AdminRoadmapDto> {
    return this.adminService.updateRoadmap(actorAdminId, pathId, dto);
  }

  @Post('roadmaps/:pathId/publish')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'pathId', description: 'UUID lộ trình học cần xuất bản' })
  @ApiOperation({
    summary:
      'Xuất bản lộ trình (trigger DB kiểm tra toàn bộ bộ từ bên trong phải OFFICIAL + PUBLIC + ACTIVE)',
  })
  @ApiOkResponse({ type: AdminRoadmapDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy lộ trình học' })
  @ApiUnprocessableEntityResponse({
    description: 'Lộ trình rỗng hoặc chứa bộ từ chưa công khai/bị ẩn',
  })
  publishRoadmap(
    @CurrentUser('id') actorAdminId: string,
    @Param('pathId', new ParseUUIDPipe()) pathId: string,
  ): Promise<AdminRoadmapDto> {
    return this.adminService.publishRoadmap(actorAdminId, pathId);
  }

  @Delete('roadmaps/:pathId')
  @HttpCode(HttpStatus.OK)
  @ApiParam({ name: 'pathId', description: 'UUID lộ trình học' })
  @ApiOperation({
    summary: 'Hủy xuất bản lộ trình đang công khai (isPublished -> false) hoặc xóa lộ trình nháp',
  })
  @ApiOkResponse({ type: AdminDeleteRoadmapResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy lộ trình học' })
  deleteOrUnpublishRoadmap(
    @CurrentUser('id') actorAdminId: string,
    @Param('pathId', new ParseUUIDPipe()) pathId: string,
  ): Promise<AdminDeleteRoadmapResponseDto> {
    return this.adminService.deleteOrUnpublishRoadmap(actorAdminId, pathId);
  }

  // =========================================================================
  // REPORTS, SETTINGS & AUDIT LOGS
  // =========================================================================

  @Get('reports')
  @ApiOperation({ summary: 'Danh sách báo cáo vi phạm (lọc theo status, deckId)' })
  @ApiOkResponse({ type: AdminReportListResponseDto })
  listReports(@Query() query: AdminListReportsQueryDto): Promise<AdminReportListResponseDto> {
    return this.adminService.listReports(query);
  }

  @Patch('reports/:reportId')
  @ApiParam({ name: 'reportId', description: 'UUID báo cáo vi phạm' })
  @ApiOperation({
    summary:
      'Xử lý báo cáo vi phạm (REVIEWING/RESOLVED/REJECTED) + tùy chọn ẩn/gỡ deck (HIDDEN/REMOVED)',
  })
  @ApiOkResponse({ type: AdminReportItemDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy báo cáo vi phạm' })
  @ApiConflictResponse({ description: 'Không thể mở lại báo cáo đã đóng về REVIEWING' })
  @ApiUnprocessableEntityResponse({
    description: 'Không thể ẩn bộ OFFICIAL thuộc lộ trình đã xuất bản',
  })
  resolveReport(
    @CurrentUser('id') actorAdminId: string,
    @Param('reportId', new ParseUUIDPipe()) reportId: string,
    @Body() dto: AdminResolveReportDto,
  ): Promise<AdminReportItemDto> {
    return this.adminService.resolveReport(actorAdminId, reportId, dto);
  }

  @Get('settings/:key')
  @ApiParam({ name: 'key', example: 'community.facebook_url' })
  @ApiOperation({ summary: 'Đọc cấu hình hệ thống theo khóa trong danh sách cho phép' })
  @ApiOkResponse({ type: AdminSystemSettingDto })
  @ApiBadRequestResponse({ description: 'Khóa cấu hình không hợp lệ hoặc không được phép' })
  getSetting(@Param('key') key: string): Promise<AdminSystemSettingDto> {
    return this.adminService.getSetting(key);
  }

  @Put('settings/:key')
  @ApiParam({ name: 'key', example: 'community.facebook_url' })
  @ApiOperation({
    summary:
      'Cập nhật hoặc gỡ cấu hình hệ thống (vd: community.facebook_url phải là https:// hoặc null để gỡ)',
  })
  @ApiOkResponse({ type: AdminSystemSettingDto })
  @ApiBadRequestResponse({ description: 'Khóa cấu hình hoặc giá trị URL không hợp lệ' })
  upsertSetting(
    @CurrentUser('id') actorAdminId: string,
    @Param('key') key: string,
    @Body() dto: AdminUpsertSettingDto,
  ): Promise<AdminSystemSettingDto> {
    return this.adminService.upsertSetting(actorAdminId, key, dto);
  }

  @Get('audit-logs')
  @ApiOperation({ summary: 'Tra cứu nhật ký quản trị (admin_audit_logs)' })
  @ApiOkResponse({ type: AdminAuditLogListResponseDto })
  listAuditLogs(@Query() query: AdminListAuditLogsQueryDto): Promise<AdminAuditLogListResponseDto> {
    return this.adminService.listAuditLogs(query);
  }
}
