import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import {
  deterministicSettingTargetUuid,
  normalizeSettingKey,
  PUBLIC_SETTING_KEYS,
  rethrowMappedAdminPgError,
  validateAdminSettingValue,
} from './admin-settings.util';
import type { AdminResolveReportDto, AdminUpsertSettingDto } from './dto/admin-mutation.dto';
import type { AdminListAuditLogsQueryDto, AdminListReportsQueryDto } from './dto/admin-query.dto';
import type {
  AdminAuditLogListResponseDto,
  AdminReportItemDto,
  AdminReportListResponseDto,
  AdminSystemSettingDto,
  PublicSettingsResponseDto,
} from './dto/admin-response.dto';

@Injectable()
export class AdminModerationService {
  constructor(private readonly prisma: PrismaService) {}

  async listReports(query: AdminListReportsQueryDto): Promise<AdminReportListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.ContentReportWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.deckId ? { deckId: query.deckId } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.contentReport.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        select: this.reportSelect(),
      }),
      this.prisma.contentReport.count({ where }),
    ]);

    return {
      items: rows,
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async resolveReport(
    actorAdminId: string,
    reportId: string,
    dto: AdminResolveReportDto,
  ): Promise<AdminReportItemDto> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.contentReport.findUnique({
          where: { id: reportId },
          select: {
            id: true,
            status: true,
            deckId: true,
            deck: {
              select: {
                id: true,
                moderationStatus: true,
              },
            },
          },
        });

        if (!existing) {
          throw new NotFoundException('Không tìm thấy báo cáo vi phạm');
        }

        const isAlreadyClosed = existing.status === 'RESOLVED' || existing.status === 'REJECTED';
        if (isAlreadyClosed && dto.status === 'REVIEWING') {
          throw new ConflictException(
            'Báo cáo đã được đóng (RESOLVED/REJECTED), không thể chuyển ngược về REVIEWING',
          );
        }

        const previousDeckModerationStatus = existing.deck.moderationStatus;
        if (dto.deckModerationStatus !== undefined) {
          // PostgreSQL `trg_linked_deck_state` blocks hiding OFFICIAL decks in published roadmaps.
          await tx.deck.update({
            where: { id: existing.deckId },
            data: { moderationStatus: dto.deckModerationStatus },
          });
        }

        const isClosing = dto.status === 'RESOLVED' || dto.status === 'REJECTED';
        const updated = await tx.contentReport.update({
          where: { id: reportId },
          data: {
            status: dto.status,
            ...(dto.resolutionNote !== undefined ? { resolutionNote: dto.resolutionNote } : {}),
            resolvedById: isClosing ? actorAdminId : null,
            resolvedAt: isClosing ? new Date() : null,
          },
          select: this.reportSelect(),
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'RESOLVE_CONTENT_REPORT',
            targetType: 'CONTENT_REPORT',
            targetId: reportId,
            metadata: {
              deckId: existing.deckId,
              previousStatus: existing.status,
              newStatus: dto.status,
              previousDeckModerationStatus,
              newDeckModerationStatus: dto.deckModerationStatus ?? previousDeckModerationStatus,
              resolutionNote: dto.resolutionNote ?? null,
            } as Prisma.InputJsonValue,
          },
        });

        return updated;
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async getPublicSettings(): Promise<PublicSettingsResponseDto> {
    const rows = await this.prisma.systemSetting.findMany({
      where: { key: { in: [...PUBLIC_SETTING_KEYS] } },
      select: { key: true, value: true },
    });

    const settings: Record<string, string | null> = {};
    for (const key of PUBLIC_SETTING_KEYS) {
      settings[key] = null;
    }

    for (const row of rows) {
      if (typeof row.value === 'string' && row.value.startsWith('https://')) {
        settings[row.key] = row.value;
      }
    }

    return {
      communityFacebookUrl: settings['community.facebook_url'] ?? null,
      settings,
    };
  }

  async getSetting(rawKey: string): Promise<AdminSystemSettingDto> {
    const key = normalizeSettingKey(rawKey);
    const row = await this.prisma.systemSetting.findUnique({
      where: { key },
      select: {
        key: true,
        value: true,
        description: true,
        updatedAt: true,
        updatedBy: {
          select: { id: true, email: true, displayName: true },
        },
      },
    });

    return {
      key,
      value: typeof row?.value === 'string' ? row.value : null,
      description: row?.description ?? null,
      updatedAt: row?.updatedAt ?? null,
      updatedBy: row?.updatedBy ?? null,
    };
  }

  async upsertSetting(
    actorAdminId: string,
    rawKey: string,
    dto: AdminUpsertSettingDto,
  ): Promise<AdminSystemSettingDto> {
    const key = normalizeSettingKey(rawKey);
    const validatedValue = validateAdminSettingValue(key, dto.value);
    const targetUuid = deterministicSettingTargetUuid(key);

    try {
      return await this.prisma.$transaction(async (tx) => {
        const existing = await tx.systemSetting.findUnique({
          where: { key },
          select: { value: true, description: true },
        });
        const previousValue = typeof existing?.value === 'string' ? existing.value : null;

        if (validatedValue === null) {
          // Delete row instead of storing JSON null so `system_settings_community_facebook_ck` stays valid.
          await tx.systemSetting.deleteMany({ where: { key } });

          await tx.adminAuditLog.create({
            data: {
              actorAdminId,
              action: 'UPSERT_SYSTEM_SETTING',
              targetType: 'SYSTEM_SETTING',
              targetId: targetUuid,
              metadata: {
                key,
                previousValue,
                newValue: null,
                cleared: true,
              } as Prisma.InputJsonValue,
            },
          });

          return {
            key,
            value: null,
            description: dto.description ?? existing?.description ?? null,
            updatedAt: null,
            updatedBy: null,
          };
        }

        const saved = await tx.systemSetting.upsert({
          where: { key },
          update: {
            value: validatedValue,
            ...(dto.description !== undefined ? { description: dto.description } : {}),
            updatedById: actorAdminId,
          },
          create: {
            key,
            value: validatedValue,
            description: dto.description ?? null,
            updatedById: actorAdminId,
          },
          select: {
            key: true,
            value: true,
            description: true,
            updatedAt: true,
            updatedBy: {
              select: { id: true, email: true, displayName: true },
            },
          },
        });

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'UPSERT_SYSTEM_SETTING',
            targetType: 'SYSTEM_SETTING',
            targetId: targetUuid,
            metadata: {
              key,
              previousValue,
              newValue: validatedValue,
              cleared: false,
            } as Prisma.InputJsonValue,
          },
        });

        return {
          key: saved.key,
          value: typeof saved.value === 'string' ? saved.value : null,
          description: saved.description,
          updatedAt: saved.updatedAt,
          updatedBy: saved.updatedBy,
        };
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }
  }

  async listAuditLogs(query: AdminListAuditLogsQueryDto): Promise<AdminAuditLogListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;

    const where: Prisma.AdminAuditLogWhereInput = {
      ...(query.actorAdminId ? { actorAdminId: query.actorAdminId } : {}),
      ...(query.action ? { action: query.action.trim() } : {}),
      ...(query.targetType ? { targetType: query.targetType.trim() } : {}),
      ...(query.targetId ? { targetId: query.targetId } : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.adminAuditLog.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        skip,
        take: limit,
        select: {
          id: true,
          action: true,
          targetType: true,
          targetId: true,
          metadata: true,
          createdAt: true,
          actorAdmin: {
            select: { id: true, email: true, displayName: true },
          },
        },
      }),
      this.prisma.adminAuditLog.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        action: row.action,
        targetType: row.targetType,
        targetId: row.targetId,
        metadata: this.asNullableJsonRecord(row.metadata),
        actorAdmin: row.actorAdmin,
        createdAt: row.createdAt,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  private reportSelect() {
    return {
      id: true,
      reason: true,
      details: true,
      status: true,
      resolutionNote: true,
      createdAt: true,
      resolvedAt: true,
      reporter: {
        select: { id: true, email: true, displayName: true },
      },
      resolvedBy: {
        select: { id: true, email: true, displayName: true },
      },
      deck: {
        select: {
          id: true,
          title: true,
          kind: true,
          visibility: true,
          moderationStatus: true,
          archivedAt: true,
          owner: {
            select: { id: true, email: true, displayName: true },
          },
        },
      },
    };
  }

  private asNullableJsonRecord(value: Prisma.JsonValue | null): Record<string, unknown> | null {
    if (value && typeof value === 'object' && !Array.isArray(value)) {
      return value as Record<string, unknown>;
    }
    return null;
  }
}
