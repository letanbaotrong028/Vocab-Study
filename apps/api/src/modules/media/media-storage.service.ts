import { createHmac, timingSafeEqual } from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import {
  ForbiddenException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MediaStorageDriver } from '../../config/env.validation';

export interface PresignedUploadResult {
  uploadUrl: string;
  headers: Record<string, string>;
  expiresIn: number;
}

export interface InspectedStoredObject {
  exists: boolean;
  sizeBytes: number;
  headerBytes: Buffer;
}

export interface LocalUploadSignaturePayload {
  mediaId: string;
  objectKey: string;
  mimeType: string;
  sizeBytes: number;
  expiresEpochSec: number;
}

@Injectable()
export class MediaStorageService {
  private readonly logger = new Logger(MediaStorageService.name);
  private readonly driver: MediaStorageDriver;
  private readonly isProduction: boolean;
  private readonly s3Client: S3Client | null;
  private readonly s3Bucket: string | undefined;
  private readonly localRootDir: string;
  private readonly publicBaseUrl: string;
  private readonly publicApiBaseUrl: string;
  private readonly apiPrefix: string;
  private readonly presignTtlSeconds: number;
  private readonly signingSecret: string;

  constructor(private readonly configService: ConfigService) {
    this.isProduction = this.configService.get<string>('NODE_ENV', 'development') === 'production';
    this.s3Bucket = this.configService.get<string>('S3_BUCKET')?.trim() || undefined;
    const s3AccessKey = this.configService.get<string>('S3_ACCESS_KEY_ID')?.trim() || undefined;
    const s3SecretKey = this.configService.get<string>('S3_SECRET_ACCESS_KEY')?.trim() || undefined;
    const s3Endpoint = this.configService.get<string>('S3_ENDPOINT')?.trim() || undefined;
    const s3Region = this.configService.get<string>('S3_REGION', 'auto').trim() || 'auto';
    const s3ForcePathStyle = this.configService.get<boolean>('S3_FORCE_PATH_STYLE', false);

    const configuredDriver = this.configService.get<MediaStorageDriver>('MEDIA_STORAGE_DRIVER');
    if (configuredDriver) {
      this.driver = configuredDriver;
    } else if (this.s3Bucket && s3AccessKey && s3SecretKey) {
      this.driver = MediaStorageDriver.S3;
    } else if (this.isProduction) {
      this.driver = MediaStorageDriver.S3;
    } else {
      this.driver = MediaStorageDriver.Local;
    }

    if (this.driver === MediaStorageDriver.S3 && this.s3Bucket && s3AccessKey && s3SecretKey) {
      this.s3Client = new S3Client({
        region: s3Region,
        endpoint: s3Endpoint,
        forcePathStyle: s3ForcePathStyle,
        credentials: {
          accessKeyId: s3AccessKey,
          secretAccessKey: s3SecretKey,
        },
      });
    } else {
      this.s3Client = null;
    }

    const configuredLocalDir = this.configService.get<string>('MEDIA_LOCAL_DIR', '.local-media');
    this.localRootDir = path.resolve(process.cwd(), configuredLocalDir);
    this.publicBaseUrl = this.configService
      .get<string>('MEDIA_PUBLIC_BASE_URL', 'https://media.vocabstudy.local')
      .trim()
      .replace(/\/+$/, '');
    this.publicApiBaseUrl = this.configService
      .get<string>('MEDIA_PUBLIC_API_BASE_URL', 'http://localhost:3001')
      .trim()
      .replace(/\/+$/, '');
    this.apiPrefix = this.configService
      .get<string>('API_PREFIX', 'api/v1')
      .trim()
      .replace(/^\/+|\/+$/g, '');
    this.presignTtlSeconds = this.configService.get<number>('MEDIA_PRESIGN_TTL_SECONDS', 300);
    this.signingSecret = this.configService.getOrThrow<string>('OTP_PEPPER');
  }

  isLocalUploadEndpointEnabled(): boolean {
    return !this.isProduction && this.driver === MediaStorageDriver.Local;
  }

  buildPublicUrl(mediaId: string, objectKey: string): string {
    if (this.driver === MediaStorageDriver.Local && !this.isProduction) {
      return `${this.publicApiBaseUrl}/${this.apiPrefix}/media/local-files/${mediaId}`;
    }
    const cleanKey = objectKey.replace(/^\/+/, '');
    return `${this.publicBaseUrl}/${cleanKey}`;
  }

  async createPresignedPutUrl(params: {
    mediaId: string;
    objectKey: string;
    mimeType: string;
    sizeBytes: number;
  }): Promise<PresignedUploadResult> {
    if (this.driver === MediaStorageDriver.S3) {
      const client = this.requireS3Client();
      const command = new PutObjectCommand({
        Bucket: this.s3Bucket!,
        Key: params.objectKey,
        ContentType: params.mimeType,
        ContentLength: params.sizeBytes,
      });

      const uploadUrl = await getSignedUrl(client, command, {
        expiresIn: this.presignTtlSeconds,
      });

      return {
        uploadUrl,
        headers: {
          'Content-Type': params.mimeType,
        },
        expiresIn: this.presignTtlSeconds,
      };
    }

    if (this.isProduction) {
      throw new ServiceUnavailableException(
        'Dịch vụ lưu trữ media (S3/R2) chưa được cấu hình trên máy chủ production',
      );
    }

    const expiresEpochSec = Math.floor(Date.now() / 1000) + this.presignTtlSeconds;
    const signature = this.signLocalUpload({
      mediaId: params.mediaId,
      objectKey: params.objectKey,
      mimeType: params.mimeType,
      sizeBytes: params.sizeBytes,
      expiresEpochSec,
    });

    const uploadUrl = `${this.publicApiBaseUrl}/${this.apiPrefix}/media/local-upload/${params.mediaId}?expires=${expiresEpochSec}&sig=${signature}`;
    return {
      uploadUrl,
      headers: {
        'Content-Type': params.mimeType,
      },
      expiresIn: this.presignTtlSeconds,
    };
  }

  verifyLocalUploadSignature(payload: LocalUploadSignaturePayload, signatureHex: string): boolean {
    if (!signatureHex || !/^[0-9a-f]{64}$/i.test(signatureHex)) {
      return false;
    }
    const nowSec = Math.floor(Date.now() / 1000);
    if (!Number.isFinite(payload.expiresEpochSec) || payload.expiresEpochSec < nowSec) {
      return false;
    }

    const expectedHex = this.signLocalUpload(payload);
    const actualBuf = Buffer.from(signatureHex, 'hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (actualBuf.length !== expectedBuf.length) {
      return false;
    }
    return timingSafeEqual(actualBuf, expectedBuf);
  }

  async writeLocalObject(objectKey: string, data: Buffer): Promise<void> {
    if (!this.isLocalUploadEndpointEnabled()) {
      throw new ForbiddenException('Local media storage is disabled');
    }

    const filePath = this.resolveSafeLocalPath(objectKey);
    await fs.mkdir(path.dirname(filePath), { recursive: true });
    await fs.writeFile(filePath, data);
  }

  async readLocalObject(objectKey: string): Promise<Buffer | null> {
    if (!this.isLocalUploadEndpointEnabled()) {
      return null;
    }

    const filePath = this.resolveSafeLocalPath(objectKey);
    try {
      return await fs.readFile(filePath);
    } catch (error) {
      if (this.isFsNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async inspectObject(objectKey: string): Promise<InspectedStoredObject> {
    if (this.driver === MediaStorageDriver.S3) {
      const client = this.requireS3Client();
      try {
        const head = await client.send(
          new HeadObjectCommand({
            Bucket: this.s3Bucket!,
            Key: objectKey,
          }),
        );
        const sizeBytes = Number(head.ContentLength ?? 0);
        if (sizeBytes <= 0) {
          return { exists: true, sizeBytes: 0, headerBytes: Buffer.alloc(0) };
        }

        const getRes = await client.send(
          new GetObjectCommand({
            Bucket: this.s3Bucket!,
            Key: objectKey,
            Range: 'bytes=0-15',
          }),
        );

        const bodyBytes = getRes.Body ? await getRes.Body.transformToByteArray() : new Uint8Array();
        return {
          exists: true,
          sizeBytes,
          headerBytes: Buffer.from(bodyBytes),
        };
      } catch (error) {
        if (this.isS3NotFoundError(error)) {
          return { exists: false, sizeBytes: 0, headerBytes: Buffer.alloc(0) };
        }
        this.logger.error(
          `S3 inspectObject failed for key=${objectKey}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
        throw new ServiceUnavailableException('Không thể kiểm tra tệp trên Object Storage lúc này');
      }
    }

    if (this.isProduction) {
      throw new ServiceUnavailableException(
        'Dịch vụ lưu trữ media (S3/R2) chưa được cấu hình trên máy chủ production',
      );
    }

    const filePath = this.resolveSafeLocalPath(objectKey);
    try {
      const stat = await fs.stat(filePath);
      const handle = await fs.open(filePath, 'r');
      try {
        const header = Buffer.alloc(Math.min(16, stat.size));
        if (header.length > 0) {
          await handle.read(header, 0, header.length, 0);
        }
        return {
          exists: true,
          sizeBytes: stat.size,
          headerBytes: header,
        };
      } finally {
        await handle.close();
      }
    } catch (error) {
      if (this.isFsNotFoundError(error)) {
        return { exists: false, sizeBytes: 0, headerBytes: Buffer.alloc(0) };
      }
      throw error;
    }
  }

  async deleteObject(objectKey: string): Promise<void> {
    if (this.driver === MediaStorageDriver.S3) {
      if (!this.s3Client || !this.s3Bucket) {
        return;
      }
      try {
        await this.s3Client.send(
          new DeleteObjectCommand({
            Bucket: this.s3Bucket,
            Key: objectKey,
          }),
        );
      } catch (error) {
        if (!this.isS3NotFoundError(error)) {
          this.logger.warn(
            `S3 deleteObject warning for key=${objectKey}: ${
              error instanceof Error ? error.message : String(error)
            }`,
          );
        }
      }
      return;
    }

    if (this.isProduction) {
      return;
    }

    const filePath = this.resolveSafeLocalPath(objectKey);
    try {
      await fs.unlink(filePath);
    } catch (error) {
      if (!this.isFsNotFoundError(error)) {
        this.logger.warn(
          `Local deleteObject warning for key=${objectKey}: ${
            error instanceof Error ? error.message : String(error)
          }`,
        );
      }
    }
  }

  private signLocalUpload(payload: LocalUploadSignaturePayload): string {
    const raw = `local-media-upload|${payload.mediaId}|${payload.objectKey}|${payload.mimeType}|${payload.sizeBytes}|${payload.expiresEpochSec}`;
    return createHmac('sha256', this.signingSecret).update(raw).digest('hex');
  }

  private resolveSafeLocalPath(objectKey: string): string {
    const normalized = objectKey.replace(/^\/+/, '');
    const resolved = path.resolve(this.localRootDir, normalized);
    const prefix = this.localRootDir.endsWith(path.sep)
      ? this.localRootDir
      : `${this.localRootDir}${path.sep}`;
    if (!resolved.startsWith(prefix)) {
      throw new ForbiddenException('Invalid storage object key');
    }
    return resolved;
  }

  private requireS3Client(): S3Client {
    if (!this.s3Client || !this.s3Bucket) {
      throw new ServiceUnavailableException(
        'Dịch vụ lưu trữ media (S3/R2) chưa được cấu hình đầy đủ trên máy chủ',
      );
    }
    return this.s3Client;
  }

  private isS3NotFoundError(error: unknown): boolean {
    if (!error || typeof error !== 'object') {
      return false;
    }
    const err = error as { name?: string; $metadata?: { httpStatusCode?: number } };
    return (
      err.name === 'NotFound' || err.name === 'NoSuchKey' || err.$metadata?.httpStatusCode === 404
    );
  }

  private isFsNotFoundError(error: unknown): boolean {
    return (
      typeof error === 'object' &&
      error !== null &&
      'code' in error &&
      (error as { code?: string }).code === 'ENOENT'
    );
  }
}
