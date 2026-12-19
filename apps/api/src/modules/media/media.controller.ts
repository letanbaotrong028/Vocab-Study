import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  PayloadTooLargeException,
  Post,
  Put,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiConsumes,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiQuery,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { ConfirmMediaDto } from './dto/confirm-media.dto';
import {
  ConfirmMediaResponseDto,
  LocalUploadResponseDto,
  PresignMediaResponseDto,
} from './dto/media-response.dto';
import { PresignMediaDto } from './dto/presign-media.dto';
import { MediaService } from './media.service';

const MAX_LOCAL_UPLOAD_STREAM_BYTES = 5 * 1024 * 1024;

@ApiTags('Media')
@UseGuards(ThrottlerGuard)
@Controller('media')
export class MediaController {
  constructor(private readonly mediaService: MediaService) {}

  @Post('presign')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Cấp URL tải ảnh presigned (chỉ JPEG/PNG/WebP, cấm SVG; AVATAR <= 2MB, Cover <= 5MB)',
  })
  @ApiCreatedResponse({ type: PresignMediaResponseDto })
  @ApiBadRequestResponse({ description: 'Định dạng MIME không hợp lệ hoặc vượt quá dung lượng' })
  @ApiForbiddenResponse({ description: 'Không đủ quyền (ROADMAP_COVER chỉ dành cho ADMIN)' })
  presign(
    @CurrentUser() user: AuthUser,
    @Body() dto: PresignMediaDto,
  ): Promise<PresignMediaResponseDto> {
    return this.mediaService.presign(user, dto);
  }

  @Put('local-upload/:mediaId')
  @HttpCode(HttpStatus.OK)
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      '[Chỉ môi trường Dev/Test] Tải binary ảnh trực tiếp theo URL đã ký từ POST /media/presign',
  })
  @ApiConsumes('image/jpeg', 'image/png', 'image/webp', 'application/octet-stream')
  @ApiBody({
    schema: { type: 'string', format: 'binary' },
    description: 'Dữ liệu nhị phân ảnh JPEG/PNG/WebP',
  })
  @ApiQuery({ name: 'expires', required: true, type: String })
  @ApiQuery({ name: 'sig', required: true, type: String })
  @ApiOkResponse({ type: LocalUploadResponseDto })
  @ApiForbiddenResponse({ description: 'Chữ ký URL sai hoặc đã hết hạn' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy media hoặc endpoint bị tắt ở production' })
  async localUpload(
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Query('expires') expiresRaw: string | undefined,
    @Query('sig') signature: string | undefined,
    @Req() req: Request,
  ): Promise<LocalUploadResponseDto> {
    const bodyBuffer = await this.readRawRequestBuffer(req, MAX_LOCAL_UPLOAD_STREAM_BYTES);
    return this.mediaService.handleLocalUpload({
      mediaId,
      expiresRaw,
      signature,
      bodyBuffer,
    });
  }

  @Get('local-files/:mediaId')
  @ApiOperation({
    summary:
      '[Chỉ môi trường Dev/Test] Đọc tệp ảnh đã xác nhận trực tiếp để hiển thị trên trình duyệt',
  })
  @ApiOkResponse({ description: 'Trả nội dung nhị phân ảnh với Content-Type tương ứng' })
  @ApiNotFoundResponse({
    description: 'Không tìm thấy ảnh đã xác nhận hoặc endpoint bị tắt ở production',
  })
  async getLocalFile(
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
    @Res() res: Response,
  ): Promise<void> {
    const { buffer, mimeType } = await this.mediaService.readConfirmedLocalFile(mediaId);
    res.setHeader('Content-Type', mimeType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    res.status(HttpStatus.OK).send(buffer);
  }

  @Post('confirm')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Xác nhận ảnh đã tải lên (kiểm tra tồn tại, dung lượng thực và magic bytes chống giả MIME/SVG)',
  })
  @ApiOkResponse({ type: ConfirmMediaResponseDto })
  @ApiForbiddenResponse({ description: 'Không phải chủ sở hữu tài nguyên media' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy mediaId' })
  @ApiConflictResponse({ description: 'Tài nguyên media đã bị xóa' })
  @ApiUnprocessableEntityResponse({
    description: 'Ảnh chưa upload, vượt dung lượng hoặc sai magic bytes (tự động xóa file giả)',
  })
  confirm(
    @CurrentUser() user: AuthUser,
    @Body() dto: ConfirmMediaDto,
  ): Promise<ConfirmMediaResponseDto> {
    return this.mediaService.confirm(user, dto);
  }

  @Delete(':mediaId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Xóa tài nguyên media trên Object Storage và gỡ liên kết của chủ sở hữu',
  })
  @ApiNoContentResponse({ description: 'Đã xóa media thành công' })
  @ApiForbiddenResponse({ description: 'Không có quyền xóa media của người khác' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy mediaId' })
  @ApiConflictResponse({ description: 'Media đang được tham chiếu bởi tài nguyên khác' })
  deleteMedia(
    @CurrentUser() user: AuthUser,
    @Param('mediaId', new ParseUUIDPipe()) mediaId: string,
  ): Promise<void> {
    return this.mediaService.deleteMedia(user, mediaId);
  }

  private async readRawRequestBuffer(req: Request, maxBytes: number): Promise<Buffer> {
    if (Buffer.isBuffer(req.body)) {
      if (req.body.length > maxBytes) {
        throw new PayloadTooLargeException('Tệp tải lên vượt quá dung lượng cho phép');
      }
      return req.body;
    }

    if (req.readableEnded) {
      let fallback: Buffer;
      if (typeof req.body === 'string') {
        fallback = Buffer.from(req.body, 'utf8');
      } else if (
        req.body &&
        typeof req.body === 'object' &&
        Object.keys(req.body as object).length > 0
      ) {
        fallback = Buffer.from(JSON.stringify(req.body), 'utf8');
      } else {
        fallback = Buffer.alloc(0);
      }
      if (fallback.length > maxBytes) {
        throw new PayloadTooLargeException('Tệp tải lên vượt quá dung lượng cho phép');
      }
      return fallback;
    }

    return new Promise<Buffer>((resolve, reject) => {
      const chunks: Buffer[] = [];
      let total = 0;
      let rejected = false;

      req.on('data', (chunk: Buffer | string) => {
        if (rejected) {
          return;
        }
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buf.length;
        if (total > maxBytes) {
          rejected = true;
          reject(new PayloadTooLargeException('Tệp tải lên vượt quá dung lượng cho phép'));
          return;
        }
        chunks.push(buf);
      });

      req.on('end', () => {
        if (!rejected) {
          resolve(Buffer.concat(chunks));
        }
      });

      req.on('error', (err) => {
        if (!rejected) {
          rejected = true;
          reject(err);
        }
      });
    });
  }
}
