import { randomUUID } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { Prisma } from '../../../generated/prisma/client';
import type { MediaPurpose } from '../../../generated/prisma/enums';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { PrismaService } from '../../prisma/prisma.service';
import type { ConfirmMediaDto } from './dto/confirm-media.dto';
import type {
  ConfirmMediaResponseDto,
  LocalUploadResponseDto,
  PresignMediaResponseDto,
} from './dto/media-response.dto';
import type { PresignMediaDto } from './dto/presign-media.dto';
import {
  detectImageMimeFromMagicBytes,
  isAllowedImageMime,
  MEDIA_MAX_SIZE_BY_PURPOSE,
  MIME_TO_EXTENSION,
} from './media-magic.util';
import { MediaStorageService } from './media-storage.service';

@Injectable()
export class MediaService {
  private readonly allowedExternalHosts: Set<string>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: MediaStorageService,
    private readonly configService: ConfigService,
  ) {
    const rawHosts = this.configService.get<string>(
      'MEDIA_ALLOWED_HOSTS',
      'lh3.googleusercontent.com',
    );
    this.allowedExternalHosts = new Set(
      rawHosts
        .split(',')
        .map((host) => host.trim().toLowerCase())
        .filter(Boolean),
    );
  }

  async presign(user: AuthUser, dto: PresignMediaDto): Promise<PresignMediaResponseDto> {
    if (!isAllowedImageMime(dto.contentType)) {
      throw new BadRequestException(
        'Chỉ hỗ trợ định dạng ảnh image/jpeg, image/png hoặc image/webp (cấm SVG)',
      );
    }

    if (dto.purpose === 'ROADMAP_COVER' && user.role !== 'ADMIN') {
      throw new ForbiddenException('Chỉ quản trị viên mới được phép tải ảnh bìa lộ trình');
    }

    const maxSizeBytes = MEDIA_MAX_SIZE_BY_PURPOSE[dto.purpose];
    if (dto.sizeBytes <= 0 || dto.sizeBytes > maxSizeBytes) {
      const maxMb = Math.round(maxSizeBytes / (1024 * 1024));
      throw new BadRequestException(
        `Dung lượng tệp vượt quá giới hạn tối đa ${maxMb} MB cho loại ${dto.purpose}`,
      );
    }

    const mediaId = randomUUID();
    const ext = MIME_TO_EXTENSION[dto.contentType];
    const objectKey = `${dto.purpose.toLowerCase()}/${user.id}/${mediaId}.${ext}`;

    const presigned = await this.storage.createPresignedPutUrl({
      mediaId,
      objectKey,
      mimeType: dto.contentType,
      sizeBytes: dto.sizeBytes,
    });

    await this.prisma.mediaAsset.create({
      data: {
        id: mediaId,
        ownerUserId: user.id,
        purpose: dto.purpose,
        status: 'PENDING',
        objectKey,
        mimeType: dto.contentType,
        sizeBytes: dto.sizeBytes,
      },
    });

    return {
      mediaId,
      uploadUrl: presigned.uploadUrl,
      method: 'PUT',
      headers: presigned.headers,
      expiresIn: presigned.expiresIn,
    };
  }

  async handleLocalUpload(params: {
    mediaId: string;
    expiresRaw: string | undefined;
    signature: string | undefined;
    bodyBuffer: Buffer;
  }): Promise<LocalUploadResponseDto> {
    if (!this.storage.isLocalUploadEndpointEnabled()) {
      throw new NotFoundException('Endpoint tải lên cục bộ không khả dụng');
    }

    const expiresEpochSec = Number(params.expiresRaw);
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: params.mediaId },
      select: {
        id: true,
        purpose: true,
        status: true,
        objectKey: true,
        mimeType: true,
        sizeBytes: true,
      },
    });
    if (!asset) {
      throw new NotFoundException('Không tìm thấy phiên upload media');
    }
    if (asset.status !== 'PENDING') {
      throw new ConflictException('Phiên upload media này không còn ở trạng thái chờ tải lên');
    }

    const isSignatureValid = this.storage.verifyLocalUploadSignature(
      {
        mediaId: asset.id,
        objectKey: asset.objectKey,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
        expiresEpochSec,
      },
      params.signature ?? '',
    );
    if (!isSignatureValid) {
      throw new ForbiddenException('Liên kết tải lên không hợp lệ hoặc đã hết hạn');
    }

    const maxSizeBytes = MEDIA_MAX_SIZE_BY_PURPOSE[asset.purpose];
    if (params.bodyBuffer.length === 0) {
      throw new BadRequestException('Nội dung tệp tải lên không được để trống');
    }
    if (params.bodyBuffer.length > maxSizeBytes) {
      throw new PayloadTooLargeException('Tệp tải lên vượt quá dung lượng cho phép');
    }

    await this.storage.writeLocalObject(asset.objectKey, params.bodyBuffer);
    return {
      uploaded: true,
      sizeBytes: params.bodyBuffer.length,
    };
  }

  async confirm(user: AuthUser, dto: ConfirmMediaDto): Promise<ConfirmMediaResponseDto> {
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: dto.mediaId },
      select: {
        id: true,
        ownerUserId: true,
        purpose: true,
        status: true,
        objectKey: true,
        publicUrl: true,
        mimeType: true,
        sizeBytes: true,
      },
    });

    if (!asset) {
      throw new NotFoundException('Không tìm thấy tài nguyên media');
    }

    // Strict owner-only confirm rule (API_SPEC.md Section 3.2): even Admin may only confirm their own upload.
    if (asset.ownerUserId !== user.id) {
      throw new ForbiddenException('Bạn không có quyền xác nhận tài nguyên media của người khác');
    }

    if (asset.purpose === 'ROADMAP_COVER' && user.role !== 'ADMIN') {
      throw new ForbiddenException('Chỉ quản trị viên mới có quyền xác nhận ảnh bìa lộ trình');
    }

    if (asset.status === 'DELETED') {
      throw new ConflictException('Tài nguyên media đã bị xóa và không thể xác nhận');
    }

    if (asset.status === 'CONFIRMED' && asset.publicUrl) {
      return {
        mediaId: asset.id,
        url: asset.publicUrl,
        purpose: asset.purpose,
        mimeType: asset.mimeType,
        sizeBytes: asset.sizeBytes,
      };
    }

    // Inspect actual uploaded bytes on storage OUTSIDE DB transaction so network I/O never holds DB locks.
    const inspected = await this.storage.inspectObject(asset.objectKey);
    if (!inspected.exists) {
      throw new UnprocessableEntityException(
        'Tệp ảnh chưa được tải lên storage. Vui lòng upload trước khi xác nhận',
      );
    }

    const maxSizeBytes = MEDIA_MAX_SIZE_BY_PURPOSE[asset.purpose];
    const detectedMime = detectImageMimeFromMagicBytes(inspected.headerBytes);
    const isSizeInvalid = inspected.sizeBytes <= 0 || inspected.sizeBytes > maxSizeBytes;
    const isMimeMismatch = !detectedMime || detectedMime !== asset.mimeType;

    if (isSizeInvalid || isMimeMismatch) {
      await this.storage.deleteObject(asset.objectKey);
      await this.prisma.mediaAsset.updateMany({
        where: { id: asset.id, status: 'PENDING' },
        data: { status: 'DELETED', publicUrl: null },
      });
      throw new UnprocessableEntityException(
        isSizeInvalid
          ? 'Dung lượng tệp thực tế trên storage vượt quá giới hạn cho phép'
          : 'Nội dung tệp không khớp định dạng ảnh hợp lệ (JPEG/PNG/WebP) hoặc giả mạo MIME type',
      );
    }

    const publicUrl = this.storage.buildPublicUrl(asset.id, asset.objectKey);
    const now = new Date();

    const updated = await this.prisma.mediaAsset.updateMany({
      where: { id: asset.id, ownerUserId: user.id, status: 'PENDING' },
      data: {
        status: 'CONFIRMED',
        sizeBytes: inspected.sizeBytes,
        publicUrl,
        confirmedAt: now,
      },
    });

    if (updated.count === 0) {
      const current = await this.prisma.mediaAsset.findUnique({
        where: { id: asset.id },
        select: {
          id: true,
          status: true,
          publicUrl: true,
          purpose: true,
          mimeType: true,
          sizeBytes: true,
        },
      });
      if (current && current.status === 'CONFIRMED' && current.publicUrl) {
        return {
          mediaId: current.id,
          url: current.publicUrl,
          purpose: current.purpose,
          mimeType: current.mimeType,
          sizeBytes: current.sizeBytes,
        };
      }
      throw new ConflictException('Trạng thái media đã thay đổi trong lúc xác nhận');
    }

    return {
      mediaId: asset.id,
      url: publicUrl,
      purpose: asset.purpose,
      mimeType: asset.mimeType,
      sizeBytes: inspected.sizeBytes,
    };
  }

  async readConfirmedLocalFile(mediaId: string): Promise<{ buffer: Buffer; mimeType: string }> {
    if (!this.storage.isLocalUploadEndpointEnabled()) {
      throw new NotFoundException('Endpoint đọc media cục bộ không khả dụng');
    }

    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: {
        status: true,
        objectKey: true,
        mimeType: true,
      },
    });

    if (!asset || asset.status !== 'CONFIRMED') {
      throw new NotFoundException('Không tìm thấy tệp ảnh đã xác nhận');
    }

    const buffer = await this.storage.readLocalObject(asset.objectKey);
    if (!buffer) {
      throw new NotFoundException('Tệp ảnh không còn tồn tại trên bộ nhớ cục bộ');
    }

    return { buffer, mimeType: asset.mimeType };
  }

  async deleteMedia(user: AuthUser, mediaId: string): Promise<void> {
    const asset = await this.prisma.mediaAsset.findUnique({
      where: { id: mediaId },
      select: {
        id: true,
        ownerUserId: true,
        purpose: true,
        status: true,
        objectKey: true,
        publicUrl: true,
      },
    });

    if (!asset) {
      throw new NotFoundException('Không tìm thấy tài nguyên media');
    }

    if (asset.ownerUserId !== user.id && user.role !== 'ADMIN') {
      throw new ForbiddenException('Bạn không có quyền xóa tài nguyên media của người khác');
    }

    if (asset.status === 'DELETED') {
      return;
    }

    if (asset.publicUrl) {
      const [otherUserRef, otherDeckRef, roadmapRef] = await Promise.all([
        this.prisma.user.count({
          where: { avatarUrl: asset.publicUrl, id: { not: asset.ownerUserId } },
        }),
        this.prisma.deck.count({
          where: { coverUrl: asset.publicUrl, ownerUserId: { not: asset.ownerUserId } },
        }),
        this.prisma.learningPath.count({
          where: { coverUrl: asset.publicUrl },
        }),
      ]);

      if (otherUserRef > 0 || otherDeckRef > 0 || (roadmapRef > 0 && user.role !== 'ADMIN')) {
        throw new ConflictException(
          'Không thể xóa tài nguyên media đang được sử dụng bởi tài nguyên khác',
        );
      }
    }

    await this.prisma.$transaction(async (tx) => {
      if (asset.publicUrl) {
        if (asset.purpose === 'AVATAR') {
          await tx.user.updateMany({
            where: { id: asset.ownerUserId, avatarUrl: asset.publicUrl },
            data: { avatarUrl: null },
          });
        } else if (asset.purpose === 'DECK_COVER') {
          await tx.deck.updateMany({
            where: { ownerUserId: asset.ownerUserId, coverUrl: asset.publicUrl },
            data: { coverUrl: null },
          });
        }

        if (user.role === 'ADMIN') {
          await tx.learningPath.updateMany({
            where: { coverUrl: asset.publicUrl },
            data: { coverUrl: null },
          });
        }
      }

      await tx.mediaAsset.update({
        where: { id: asset.id },
        data: { status: 'DELETED', publicUrl: null },
      });
    });

    await this.storage.deleteObject(asset.objectKey);
  }

  /**
   * Validates that an avatar URL supplied to PATCH /users/me is either:
   * 1. A CONFIRMED AVATAR MediaAsset owned by `userId`, OR
   * 2. An HTTPS URL belonging to `MEDIA_ALLOWED_HOSTS` (e.g., Google avatar host) without SVG path.
   */
  async validateAvatarUrlForUser(userId: string, rawUrl: string): Promise<string> {
    return this.validateMediaUrlForPurpose(userId, 'AVATAR', rawUrl);
  }

  /**
   * Validates that a media URL supplied for a given purpose (`AVATAR`, `DECK_COVER`, `ROADMAP_COVER`):
   * - Uses safe HTTPS (or local dev upload endpoint when enabled), rejects credentials and `.svg`
   * - Matches a `CONFIRMED` `MediaAsset` of the exact `purpose` owned by `userId`
   * - For `AVATAR` only, also allows external HTTPS hosts listed in `MEDIA_ALLOWED_HOSTS` (e.g. Google OAuth)
   */
  async validateMediaUrlForPurpose(
    userId: string,
    purpose: MediaPurpose,
    rawUrl: string,
  ): Promise<string> {
    const label =
      purpose === 'AVATAR'
        ? 'ảnh đại diện'
        : purpose === 'DECK_COVER'
          ? 'ảnh bìa bộ từ'
          : 'ảnh bìa lộ trình';

    const trimmed = rawUrl.trim();
    if (!trimmed || trimmed.length > 2048) {
      throw new BadRequestException(`URL ${label} không hợp lệ`);
    }

    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new BadRequestException(`URL ${label} không đúng định dạng URL`);
    }

    if (parsed.username || parsed.password) {
      throw new BadRequestException(`URL ${label} không hợp lệ`);
    }

    if (parsed.pathname.toLowerCase().endsWith('.svg')) {
      throw new UnprocessableEntityException(`Không cho phép sử dụng tệp SVG làm ${label}`);
    }

    const isHttps = parsed.protocol === 'https:';
    const isLocalDevHttp =
      this.storage.isLocalUploadEndpointEnabled() &&
      parsed.protocol === 'http:' &&
      (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1');

    if (!isHttps && !isLocalDevHttp) {
      throw new BadRequestException(`URL ${label} bắt buộc dùng giao thức HTTPS an toàn`);
    }

    const ownedAsset = await this.prisma.mediaAsset.findFirst({
      where: {
        ownerUserId: userId,
        purpose,
        status: 'CONFIRMED',
        publicUrl: trimmed,
      },
      select: { id: true },
    });
    if (ownedAsset) {
      return trimmed;
    }

    if (
      purpose === 'AVATAR' &&
      isHttps &&
      this.allowedExternalHosts.has(parsed.hostname.toLowerCase())
    ) {
      return trimmed;
    }

    throw new UnprocessableEntityException(
      purpose === 'AVATAR'
        ? 'URL ảnh đại diện phải được xác nhận qua POST /media/confirm hoặc thuộc danh sách host HTTPS được phép'
        : `URL ${label} phải là tệp media do bạn tải lên và đã được xác nhận qua POST /media/confirm`,
    );
  }

  /**
   * Inside an account anonymization transaction, marks only UNREFERENCED media assets owned by
   * `userId` as DELETED and returns their storage object keys for post-commit cleanup.
   *
   * Assets still referenced by surviving system/other-owner resources (e.g. a transferred OFFICIAL
   * deck cover, a LearningPath cover, or another user's record) remain CONFIRMED and intact so
   * public/official images never break when an old admin account is anonymized.
   */
  async markUnreferencedUserMediaDeletedInTx(
    tx: Prisma.TransactionClient,
    userId: string,
  ): Promise<string[]> {
    const ownedMedia = await tx.mediaAsset.findMany({
      where: { ownerUserId: userId, status: { not: 'DELETED' } },
      select: { id: true, objectKey: true, publicUrl: true },
    });

    if (ownedMedia.length === 0) {
      return [];
    }

    const urls = ownedMedia
      .map((m) => m.publicUrl)
      .filter((url): url is string => Boolean(url && url.length > 0));

    const protectedUrls = new Set<string>();
    if (urls.length > 0) {
      const roadmapRefs = await tx.learningPath.findMany({
        where: { coverUrl: { in: urls } },
        select: { coverUrl: true },
      });
      for (const ref of roadmapRefs) {
        if (ref.coverUrl) {
          protectedUrls.add(ref.coverUrl);
        }
      }

      const otherDeckRefs = await tx.deck.findMany({
        where: {
          coverUrl: { in: urls },
          ownerUserId: { not: userId },
          archivedAt: null,
        },
        select: { coverUrl: true },
      });
      for (const ref of otherDeckRefs) {
        if (ref.coverUrl) {
          protectedUrls.add(ref.coverUrl);
        }
      }

      const otherUserRefs = await tx.user.findMany({
        where: {
          avatarUrl: { in: urls },
          id: { not: userId },
        },
        select: { avatarUrl: true },
      });
      for (const ref of otherUserRefs) {
        if (ref.avatarUrl) {
          protectedUrls.add(ref.avatarUrl);
        }
      }
    }

    const deletable = ownedMedia.filter(
      (asset) => !asset.publicUrl || !protectedUrls.has(asset.publicUrl),
    );

    if (deletable.length > 0) {
      await tx.mediaAsset.updateMany({
        where: { id: { in: deletable.map((m) => m.id) } },
        data: { status: 'DELETED', publicUrl: null },
      });
    }

    return deletable.map((m) => m.objectKey);
  }

  /**
   * Best-effort cleanup of storage objects owned by a user being anonymized.
   */
  async deleteStoredObjectsBestEffort(objectKeys: string[]): Promise<void> {
    await Promise.all(objectKeys.map((key) => this.storage.deleteObject(key)));
  }
}
