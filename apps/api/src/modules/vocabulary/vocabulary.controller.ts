import {
  BadRequestException,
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
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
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
  ApiPayloadTooLargeResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { CSV_MAX_FILE_BYTES } from './csv.util';
import { CreateVocabularyEntryDto } from './dto/create-vocabulary.dto';
import {
  SaveVocabularyDto,
  UpdateVocabularyEntryDto,
  UpdateVocabularySenseDto,
} from './dto/update-vocabulary.dto';
import {
  ExportCsvQueryDto,
  ImportCsvBodyDto,
  ListVocabularyQueryDto,
  LookupVocabularyQueryDto,
} from './dto/vocabulary-query.dto';
import {
  CreateVocabularyResponseDto,
  ImportCsvResponseDto,
  LookupVocabularyResponseDto,
  SavedVocabularyResponseDto,
  VocabularyEntryDetailResponseDto,
  VocabularyListResponseDto,
  VocabularySenseResponseDto,
} from './dto/vocabulary-response.dto';
import { VocabularyService } from './vocabulary.service';

@ApiTags('Vocabulary')
@UseGuards(ThrottlerGuard)
@Controller('vocabulary')
export class VocabularyController {
  constructor(private readonly vocabularyService: VocabularyService) {}

  @Get()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Danh sách từ vựng (scope=saved|mine|global), lọc theo search (pg_trgm), partOfSpeech, srsState',
  })
  @ApiOkResponse({ type: VocabularyListResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  listVocabulary(
    @CurrentUser('id') userId: string,
    @Query() query: ListVocabularyQueryDto,
  ): Promise<VocabularyListResponseDto> {
    return this.vocabularyService.listVocabulary(userId, query);
  }

  @Get('lookup')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Tra nhanh kho từ GLOBAL (và từ PRIVATE cá nhân nếu có Bearer token) trước khi tạo từ mới',
  })
  @ApiOkResponse({ type: LookupVocabularyResponseDto })
  @ApiBadRequestResponse({ description: 'Thiếu tham số q' })
  lookup(
    @CurrentUser() user: AuthUser | undefined,
    @Query() query: LookupVocabularyQueryDto,
  ): Promise<LookupVocabularyResponseDto> {
    return this.vocabularyService.lookup(user, query);
  }

  @Get('entries/:entryId')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Chi tiết mục từ gồm toàn bộ senses, examples, IPA, audio (chỉ xem GLOBAL, PUBLIC active hoặc PRIVATE chính chủ)',
  })
  @ApiOkResponse({ type: VocabularyEntryDetailResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy mục từ hoặc không có quyền xem' })
  getEntryDetail(
    @CurrentUser() user: AuthUser | undefined,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
  ): Promise<VocabularyEntryDetailResponseDto> {
    return this.vocabularyService.getEntryDetail(user, entryId);
  }

  @Post('entries')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Tạo hoặc tái sử dụng mục từ PRIVATE kèm nghĩa + ví dụ, lưu vào user_vocabulary và tùy chọn gắn vào deck nguồn',
  })
  @ApiCreatedResponse({ type: CreateVocabularyResponseDto })
  @ApiBadRequestResponse({ description: 'Thiếu nghĩa hoặc dữ liệu không hợp lệ' })
  @ApiForbiddenResponse({ description: 'deckId không phải bộ nguồn PRIVATE của bạn' })
  createEntry(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateVocabularyEntryDto,
  ): Promise<CreateVocabularyResponseDto> {
    return this.vocabularyService.createEntry(userId, dto);
  }

  @Patch('entries/:entryId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Cập nhật metadata mục từ PRIVATE của chính chủ (chặn 403 với GLOBAL / PUBLIC snapshot)',
  })
  @ApiOkResponse({ type: VocabularyEntryDetailResponseDto })
  @ApiForbiddenResponse({
    description: 'Không phải chủ sở hữu hoặc từ thuộc GLOBAL/PUBLIC bất biến',
  })
  @ApiNotFoundResponse({ description: 'Không tìm thấy mục từ' })
  @ApiConflictResponse({ description: 'Trùng từ khóa với một mục từ PRIVATE khác của bạn' })
  updateEntry(
    @CurrentUser('id') userId: string,
    @Param('entryId', new ParseUUIDPipe()) entryId: string,
    @Body() dto: UpdateVocabularyEntryDto,
  ): Promise<VocabularyEntryDetailResponseDto> {
    return this.vocabularyService.updateEntry(userId, entryId, dto);
  }

  @Patch('senses/:senseId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Cập nhật nghĩa/ví dụ thuộc mục từ PRIVATE (khóa decks FOR UPDATE, tăng contentVersion + 1; chặn 403 với PUBLIC/GLOBAL)',
  })
  @ApiOkResponse({ type: VocabularySenseResponseDto })
  @ApiForbiddenResponse({
    description: 'Không phải chủ sở hữu hoặc nghĩa thuộc GLOBAL/PUBLIC bất biến',
  })
  @ApiNotFoundResponse({ description: 'Không tìm thấy nghĩa từ' })
  updateSense(
    @CurrentUser('id') userId: string,
    @Param('senseId', new ParseUUIDPipe()) senseId: string,
    @Body() dto: UpdateVocabularySenseDto,
  ): Promise<VocabularySenseResponseDto> {
    return this.vocabularyService.updateSense(userId, senseId, dto);
  }

  @Delete('senses/:senseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Lưu trữ mềm (soft-archive) nghĩa từ PRIVATE, không hard-delete để bảo toàn lịch sử học tập & SRS',
  })
  @ApiNoContentResponse({ description: 'Đã soft-archive nghĩa từ thành công' })
  @ApiForbiddenResponse({
    description: 'Không phải chủ sở hữu hoặc nghĩa thuộc GLOBAL/PUBLIC bất biến',
  })
  @ApiNotFoundResponse({ description: 'Không tìm thấy nghĩa từ' })
  archiveSense(
    @CurrentUser('id') userId: string,
    @Param('senseId', new ParseUUIDPipe()) senseId: string,
  ): Promise<void> {
    return this.vocabularyService.archiveSense(userId, senseId);
  }

  @Put('saved/:senseId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({ summary: 'Lưu nghĩa từ vào kho cá nhân (user_vocabulary) hoặc cập nhật ghi chú' })
  @ApiOkResponse({ type: SavedVocabularyResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy nghĩa từ hoặc không có quyền truy cập' })
  saveVocabulary(
    @CurrentUser('id') userId: string,
    @Param('senseId', new ParseUUIDPipe()) senseId: string,
    @Body() dto: SaveVocabularyDto,
  ): Promise<SavedVocabularyResponseDto> {
    return this.vocabularyService.saveVocabulary(userId, senseId, dto);
  }

  @Delete('saved/:senseId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Bỏ lưu nghĩa từ khỏi kho cá nhân (user_vocabulary), giữ nguyên toàn bộ lịch sử SRS',
  })
  @ApiNoContentResponse({ description: 'Đã bỏ lưu thành công' })
  unsaveVocabulary(
    @CurrentUser('id') userId: string,
    @Param('senseId', new ParseUUIDPipe()) senseId: string,
  ): Promise<void> {
    return this.vocabularyService.unsaveVocabulary(userId, senseId);
  }

  @Post('import-csv')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: CSV_MAX_FILE_BYTES,
        files: 1,
      },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiBody({
    schema: {
      type: 'object',
      required: ['file'],
      properties: {
        file: {
          type: 'string',
          format: 'binary',
          description:
            'Tệp CSV UTF-8 (<= 2MB, <= 1000 dòng). Cột: term,ipa,partOfSpeech,meaningVi,definitionEn,exampleEn,exampleVi,personalNote',
        },
        deckId: {
          type: 'string',
          format: 'uuid',
          description: 'Tùy chọn: gắn các từ import vào bộ từ nguồn PRIVATE của bạn',
        },
      },
    },
  })
  @ApiOperation({
    summary:
      'Import từ vựng từ tệp CSV UTF-8 (tối đa 2MB, tối đa 1.000 dòng, tự bỏ BOM, báo lỗi từng dòng)',
  })
  @ApiOkResponse({ type: ImportCsvResponseDto })
  @ApiBadRequestResponse({
    description: 'Tệp CSV không hợp lệ, thiếu cột term hoặc quá 1.000 dòng',
  })
  @ApiPayloadTooLargeResponse({ description: 'Tệp CSV vượt quá 2 MB' })
  @ApiForbiddenResponse({ description: 'deckId không phải bộ nguồn PRIVATE của bạn' })
  importCsv(
    @CurrentUser('id') userId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body() body: ImportCsvBodyDto,
  ): Promise<ImportCsvResponseDto> {
    if (!file || !file.buffer) {
      throw new BadRequestException('Vui lòng tải lên tệp CSV ở trường "file"');
    }
    return this.vocabularyService.importCsv(userId, file.buffer, body.deckId);
  }

  @Get('export-csv')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Xuất kho từ cá nhân (hoặc 1 bộ từ cụ thể theo deckId) ra tệp CSV UTF-8',
  })
  @ApiOkResponse({ description: 'Tệp CSV UTF-8 (có BOM, đã chống CSV formula injection)' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy deckId hoặc không có quyền truy cập' })
  async exportCsv(
    @CurrentUser('id') userId: string,
    @Query() query: ExportCsvQueryDto,
    @Res() res: Response,
  ): Promise<void> {
    const csvContent = await this.vocabularyService.exportCsv(userId, query);
    const filename = query.deckId
      ? `vocabstudy-deck-${query.deckId}.csv`
      : 'vocabstudy-vocabulary.csv';

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.status(HttpStatus.OK).send(csvContent);
  }
}
