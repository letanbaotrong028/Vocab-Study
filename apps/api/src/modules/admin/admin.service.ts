import { Injectable } from '@nestjs/common';
import { AdminContentService } from './admin-content.service';
import { AdminModerationService } from './admin-moderation.service';
import { AdminUsersService } from './admin-users.service';
import type {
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
import type {
  AdminListAuditLogsQueryDto,
  AdminListGlobalVocabQueryDto,
  AdminListOfficialDecksQueryDto,
  AdminListReportsQueryDto,
  AdminListRoadmapsQueryDto,
  AdminListUsersQueryDto,
} from './dto/admin-query.dto';

@Injectable()
export class AdminService {
  constructor(
    private readonly usersService: AdminUsersService,
    private readonly contentService: AdminContentService,
    private readonly moderationService: AdminModerationService,
  ) {}

  getOverview() {
    return this.usersService.getOverview();
  }

  listUsers(query: AdminListUsersQueryDto) {
    return this.usersService.listUsers(query);
  }

  updateUserStatus(actorAdminId: string, userId: string, dto: AdminUpdateUserStatusDto) {
    return this.usersService.updateUserStatus(actorAdminId, userId, dto);
  }

  anonymizeUser(actorAdminId: string, userId: string, dto: AdminAnonymizeUserDto) {
    return this.usersService.anonymizeUser(actorAdminId, userId, dto);
  }

  listGlobalVocabulary(query: AdminListGlobalVocabQueryDto) {
    return this.contentService.listGlobalVocabulary(query);
  }

  createGlobalVocabulary(actorAdminId: string, dto: AdminCreateGlobalVocabDto) {
    return this.contentService.createGlobalVocabulary(actorAdminId, dto);
  }

  updateGlobalVocabularyEntry(
    actorAdminId: string,
    entryId: string,
    dto: AdminUpdateGlobalVocabEntryDto,
  ) {
    return this.contentService.updateGlobalVocabularyEntry(actorAdminId, entryId, dto);
  }

  updateGlobalVocabularySense(
    actorAdminId: string,
    senseId: string,
    dto: AdminUpdateGlobalVocabSenseDto,
  ) {
    return this.contentService.updateGlobalVocabularySense(actorAdminId, senseId, dto);
  }

  archiveGlobalVocabularyEntry(actorAdminId: string, entryId: string) {
    return this.contentService.archiveGlobalVocabularyEntry(actorAdminId, entryId);
  }

  archiveGlobalVocabularySense(actorAdminId: string, senseId: string) {
    return this.contentService.archiveGlobalVocabularySense(actorAdminId, senseId);
  }

  listOfficialDecks(query: AdminListOfficialDecksQueryDto) {
    return this.contentService.listOfficialDecks(query);
  }

  createOfficialDeck(actorAdminId: string, dto: AdminCreateOfficialDeckDto) {
    return this.contentService.createOfficialDeck(actorAdminId, dto);
  }

  updateOfficialDeck(actorAdminId: string, deckId: string, dto: AdminUpdateOfficialDeckDto) {
    return this.contentService.updateOfficialDeck(actorAdminId, deckId, dto);
  }

  archiveOfficialDeck(actorAdminId: string, deckId: string) {
    return this.contentService.archiveOfficialDeck(actorAdminId, deckId);
  }

  transferOfficialDeck(actorAdminId: string, deckId: string, dto: AdminTransferOfficialDeckDto) {
    return this.contentService.transferOfficialDeck(actorAdminId, deckId, dto);
  }

  listRoadmaps(query: AdminListRoadmapsQueryDto) {
    return this.contentService.listRoadmaps(query);
  }

  createRoadmap(actorAdminId: string, dto: AdminCreateRoadmapDto) {
    return this.contentService.createRoadmap(actorAdminId, dto);
  }

  updateRoadmap(actorAdminId: string, pathId: string, dto: AdminUpdateRoadmapDto) {
    return this.contentService.updateRoadmap(actorAdminId, pathId, dto);
  }

  publishRoadmap(actorAdminId: string, pathId: string) {
    return this.contentService.publishRoadmap(actorAdminId, pathId);
  }

  deleteOrUnpublishRoadmap(actorAdminId: string, pathId: string) {
    return this.contentService.deleteOrUnpublishRoadmap(actorAdminId, pathId);
  }

  listReports(query: AdminListReportsQueryDto) {
    return this.moderationService.listReports(query);
  }

  resolveReport(actorAdminId: string, reportId: string, dto: AdminResolveReportDto) {
    return this.moderationService.resolveReport(actorAdminId, reportId, dto);
  }

  getPublicSettings() {
    return this.moderationService.getPublicSettings();
  }

  getSetting(key: string) {
    return this.moderationService.getSetting(key);
  }

  upsertSetting(actorAdminId: string, key: string, dto: AdminUpsertSettingDto) {
    return this.moderationService.upsertSetting(actorAdminId, key, dto);
  }

  listAuditLogs(query: AdminListAuditLogsQueryDto) {
    return this.moderationService.listAuditLogs(query);
  }
}
