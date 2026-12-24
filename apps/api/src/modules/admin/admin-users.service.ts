import { Injectable, NotFoundException, UnprocessableEntityException } from '@nestjs/common';
import type { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { MediaService } from '../media/media.service';
import { rethrowMappedAdminPgError } from './admin-settings.util';
import type { AdminAnonymizeUserDto, AdminUpdateUserStatusDto } from './dto/admin-mutation.dto';
import type { AdminListUsersQueryDto } from './dto/admin-query.dto';
import type {
  AdminAnonymizeUserResponseDto,
  AdminOverviewResponseDto,
  AdminUpdateUserStatusResponseDto,
  AdminUserListResponseDto,
} from './dto/admin-response.dto';

@Injectable()
export class AdminUsersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly mediaService: MediaService,
  ) {}

  async getOverview(): Promise<AdminOverviewResponseDto> {
    const [
      totalUsers,
      activeUsers,
      suspendedUsers,
      globalVocabularyEntries,
      officialDecks,
      activePublicCommunityDecks,
      publishedRoadmaps,
      openReports,
    ] = await Promise.all([
      this.prisma.user.count(),
      this.prisma.user.count({ where: { status: 'ACTIVE' } }),
      this.prisma.user.count({ where: { status: 'SUSPENDED' } }),
      this.prisma.vocabularyEntry.count({
        where: { visibility: 'GLOBAL', ownerUserId: null, archivedAt: null },
      }),
      this.prisma.deck.count({
        where: { kind: 'OFFICIAL', archivedAt: null },
      }),
      this.prisma.deck.count({
        where: {
          kind: 'USER',
          visibility: 'PUBLIC',
          moderationStatus: 'ACTIVE',
          archivedAt: null,
          owner: { status: 'ACTIVE' },
        },
      }),
      this.prisma.learningPath.count({ where: { isPublished: true } }),
      this.prisma.contentReport.count({ where: { status: { in: ['OPEN', 'REVIEWING'] } } }),
    ]);

    return {
      totalUsers,
      activeUsers,
      suspendedUsers,
      globalVocabularyEntries,
      officialDecks,
      activePublicCommunityDecks,
      publishedRoadmaps,
      openReports,
    };
  }

  async listUsers(query: AdminListUsersQueryDto): Promise<AdminUserListResponseDto> {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const skip = (page - 1) * limit;
    const search = query.search?.trim();

    const where: Prisma.UserWhereInput = {
      ...(query.status ? { status: query.status } : {}),
      ...(query.role ? { role: query.role } : {}),
      ...(search
        ? {
            OR: [
              { email: { contains: search.toLowerCase(), mode: 'insensitive' } },
              { displayName: { contains: search, mode: 'insensitive' } },
            ],
          }
        : {}),
    };

    const [rows, total] = await Promise.all([
      this.prisma.user.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        skip,
        take: limit,
        select: {
          id: true,
          email: true,
          displayName: true,
          avatarUrl: true,
          role: true,
          status: true,
          emailVerifiedAt: true,
          createdAt: true,
          deletedAt: true,
          stats: {
            select: {
              xpTotal: true,
              completedSessions: true,
            },
          },
        },
      }),
      this.prisma.user.count({ where }),
    ]);

    return {
      items: rows.map((row) => ({
        id: row.id,
        email: row.email,
        displayName: row.displayName,
        avatarUrl: row.avatarUrl,
        role: row.role,
        status: row.status,
        emailVerifiedAt: row.emailVerifiedAt,
        createdAt: row.createdAt,
        deletedAt: row.deletedAt,
        xpTotal: row.stats?.xpTotal ?? 0,
        completedSessions: row.stats?.completedSessions ?? 0,
      })),
      meta: {
        page,
        limit,
        total,
        totalPages: total === 0 ? 0 : Math.ceil(total / limit),
      },
    };
  }

  async updateUserStatus(
    actorAdminId: string,
    targetUserId: string,
    dto: AdminUpdateUserStatusDto,
  ): Promise<AdminUpdateUserStatusResponseDto> {
    if (actorAdminId === targetUserId && dto.status === 'SUSPENDED') {
      throw new UnprocessableEntityException(
        'Quản trị viên không thể tự khóa tài khoản của chính mình',
      );
    }

    return this.prisma.$transaction(async (tx) => {
      const target = await tx.user.findUnique({
        where: { id: targetUserId },
        select: { id: true, status: true, role: true },
      });

      if (!target) {
        throw new NotFoundException('Không tìm thấy tài khoản người dùng');
      }

      if (target.status === 'DELETED') {
        throw new UnprocessableEntityException(
          'Không thể thay đổi trạng thái hoặc kích hoạt lại tài khoản đã xóa (DELETED)',
        );
      }

      if (target.status === 'PENDING_VERIFICATION') {
        throw new UnprocessableEntityException(
          'Chỉ được chuyển đổi trạng thái qua lại giữa ACTIVE và SUSPENDED',
        );
      }

      const previousStatus = target.status;
      const now = new Date();
      let revokedSessionsCount = 0;

      if (previousStatus !== dto.status) {
        await tx.user.update({
          where: { id: targetUserId },
          data: { status: dto.status },
        });
      }

      if (dto.status === 'SUSPENDED') {
        const revoked = await tx.authSession.updateMany({
          where: { userId: targetUserId, revokedAt: null },
          data: { revokedAt: now },
        });
        revokedSessionsCount = revoked.count;
      }

      await tx.adminAuditLog.create({
        data: {
          actorAdminId,
          action: 'UPDATE_USER_STATUS',
          targetType: 'USER',
          targetId: targetUserId,
          metadata: {
            previousStatus,
            newStatus: dto.status,
            revokedSessionsCount,
            reason: dto.reason ?? null,
          } as Prisma.InputJsonValue,
        },
      });

      return {
        id: targetUserId,
        previousStatus,
        status: dto.status,
        revokedSessionsCount,
      };
    });
  }

  async anonymizeUser(
    actorAdminId: string,
    targetUserId: string,
    dto: AdminAnonymizeUserDto,
  ): Promise<AdminAnonymizeUserResponseDto> {
    if (actorAdminId === targetUserId) {
      throw new UnprocessableEntityException(
        'Vui lòng dùng POST /users/me/anonymize để tự ẩn danh tài khoản của chính mình',
      );
    }

    let objectKeysToDelete: string[];
    try {
      objectKeysToDelete = await this.prisma.$transaction(async (tx) => {
        const target = await tx.user.findUnique({
          where: { id: targetUserId },
          select: { id: true, status: true, role: true },
        });

        if (!target) {
          throw new NotFoundException('Không tìm thấy tài khoản người dùng');
        }

        if (target.status === 'DELETED') {
          throw new UnprocessableEntityException('Tài khoản này đã được ẩn danh trước đó');
        }

        const officialDeckCount = await tx.deck.count({
          where: { ownerUserId: targetUserId, kind: 'OFFICIAL' },
        });
        if (officialDeckCount > 0) {
          throw new UnprocessableEntityException(
            'Cần chuyển quyền sở hữu toàn bộ bộ từ OFFICIAL trước khi ẩn danh tài khoản này',
          );
        }

        const ownedMedia = await tx.mediaAsset.findMany({
          where: { ownerUserId: targetUserId, status: { not: 'DELETED' } },
          select: { id: true, objectKey: true },
        });

        if (ownedMedia.length > 0) {
          await tx.mediaAsset.updateMany({
            where: { id: { in: ownedMedia.map((m) => m.id) } },
            data: { status: 'DELETED', publicUrl: null },
          });
        }

        await tx.$executeRaw`SELECT vocabstudy_anonymize_user(${targetUserId}::uuid)`;

        await tx.adminAuditLog.create({
          data: {
            actorAdminId,
            action: 'ANONYMIZE_USER',
            targetType: 'USER',
            targetId: targetUserId,
            metadata: {
              previousStatus: target.status,
              targetRole: target.role,
              reason: dto.reason ?? null,
            } as Prisma.InputJsonValue,
          },
        });

        return ownedMedia.map((m) => m.objectKey);
      });
    } catch (error) {
      rethrowMappedAdminPgError(error);
    }

    if (objectKeysToDelete.length > 0) {
      await this.mediaService.deleteStoredObjectsBestEffort(objectKeysToDelete);
    }

    return {
      id: targetUserId,
      status: 'DELETED',
      anonymized: true,
    };
  }
}
