import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { OptionalJwtAuthGuard } from '../../common/guards/optional-jwt-auth.guard';
import type { AuthUser } from '../../common/interfaces/auth-user.interface';
import { validateIdempotencyKeyHeader } from '../../common/utils/idempotency.util';
import { DecksService } from './decks.service';
import {
  AddDeckItemsDto,
  CloneDeckDto,
  CreateDeckDto,
  CreateDeckReportDto,
  ReorderDeckItemsDto,
  UpdateDeckDto,
} from './dto/deck-mutation.dto';
import {
  ListBookmarksQueryDto,
  ListMyDecksQueryDto,
  ListPublicDecksQueryDto,
} from './dto/deck-query.dto';
import {
  AddDeckItemsResponseDto,
  BookmarkDeckResponseDto,
  BookmarkedDeckListResponseDto,
  CloneDeckResponseDto,
  CreateDeckReportResponseDto,
  DeckDetailActiveResponseDto,
  DeckDetailDeprecatedResponseDto,
  type DeckDetailResponseDto,
  DeckSummaryDto,
  MyDeckListResponseDto,
  PublicDeckListResponseDto,
  PublishDeckResponseDto,
  ReorderDeckItemsResponseDto,
  RepublishDeckResponseDto,
} from './dto/deck-response.dto';

@ApiTags('Decks')
@ApiExtraModels(DeckDetailActiveResponseDto, DeckDetailDeprecatedResponseDto)
@UseGuards(ThrottlerGuard)
@Controller('decks')
export class DecksController {
  constructor(private readonly decksService: DecksService) {}

  // Static routes MUST be declared before `:deckId` to prevent route shadowing.

  @Get('mine')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Danh sách bộ từ nguồn cá nhân (isPublicationSnapshot=false), kèm tiến độ học và activePublicDeckId',
  })
  @ApiOkResponse({ type: MyDeckListResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  listMyDecks(
    @CurrentUser('id') userId: string,
    @Query() query: ListMyDecksQueryDto,
  ): Promise<MyDeckListResponseDto> {
    return this.decksService.listMyDecks(userId, query);
  }

  @Get('bookmarks')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Danh sách bộ từ công khai đã lưu (trả isDeprecated và latestPublicDeckId nếu bản cũ đã ngừng xuất bản)',
  })
  @ApiOkResponse({ type: BookmarkedDeckListResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  listBookmarks(
    @CurrentUser('id') userId: string,
    @Query() query: ListBookmarksQueryDto,
  ): Promise<BookmarkedDeckListResponseDto> {
    return this.decksService.listBookmarks(userId, query);
  }

  @Get('public')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('bearer')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @ApiOperation({
    summary:
      'Khám phá bộ từ công khai (chỉ trả PUBLIC + ACTIVE + chưa archive + chủ sở hữu ACTIVE)',
  })
  @ApiOkResponse({ type: PublicDeckListResponseDto })
  listPublicDecks(
    @CurrentUser() user: AuthUser | undefined,
    @Query() query: ListPublicDecksQueryDto,
  ): Promise<PublicDeckListResponseDto> {
    return this.decksService.listPublicDecks(user, query);
  }

  @Get(':deckId')
  @UseGuards(OptionalJwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Chi tiết bộ từ kèm danh sách từ (trả status=DEPRECATED và latestPublicDeckId nếu là snapshot đã ngừng xuất bản)',
  })
  @ApiOkResponse({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(DeckDetailActiveResponseDto) },
        { $ref: getSchemaPath(DeckDetailDeprecatedResponseDto) },
      ],
    },
  })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ hoặc không có quyền truy cập' })
  getDeckDetail(
    @CurrentUser() user: AuthUser | undefined,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
  ): Promise<DeckDetailResponseDto> {
    return this.decksService.getDeckDetail(user, deckId);
  }

  @Post()
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Tạo bộ từ nguồn cá nhân mới (kind=USER, visibility=PRIVATE)' })
  @ApiCreatedResponse({ type: DeckSummaryDto })
  @ApiBadRequestResponse({ description: 'Dữ liệu đầu vào không hợp lệ' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy thư mục' })
  @ApiUnprocessableEntityResponse({ description: 'coverUrl chưa được xác nhận qua /media/confirm' })
  createDeck(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateDeckDto,
  ): Promise<DeckSummaryDto> {
    return this.decksService.createDeck(userId, dto);
  }

  @Patch(':deckId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Cập nhật thông tin bộ từ nguồn PRIVATE (chặn 403 nếu là snapshot PUBLIC hoặc OFFICIAL)',
  })
  @ApiOkResponse({ type: DeckSummaryDto })
  @ApiBadRequestResponse({ description: 'Dữ liệu đầu vào không hợp lệ' })
  @ApiForbiddenResponse({
    description: 'Không được sửa trực tiếp snapshot PUBLIC hoặc bộ từ người khác',
  })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ hoặc thư mục' })
  updateDeck(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Body() dto: UpdateDeckDto,
  ): Promise<DeckSummaryDto> {
    return this.decksService.updateDeck(userId, deckId, dto);
  }

  @Delete(':deckId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Lưu trữ (soft-archive) bộ từ của chính chủ (không hard-delete lịch sử)',
  })
  @ApiNoContentResponse({ description: 'Đã lưu trữ bộ từ thành công' })
  @ApiForbiddenResponse({ description: 'Không có quyền xóa bộ từ này' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ' })
  deleteDeck(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
  ): Promise<void> {
    return this.decksService.deleteDeck(userId, deckId);
  }

  @Post(':deckId/items')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary:
      'Thêm danh sách sense vào bộ nguồn PRIVATE qua vocabstudy_add_sense_to_user_deck (tự deep-copy từ PUBLIC của người khác, chia sẻ trực tiếp GLOBAL)',
  })
  @ApiOkResponse({ type: AddDeckItemsResponseDto })
  @ApiBadRequestResponse({ description: 'Danh sách senseIds không hợp lệ' })
  @ApiForbiddenResponse({ description: 'Chỉ được thêm từ vào bộ nguồn PRIVATE của chính chủ' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ hoặc nghĩa từ vựng hợp lệ' })
  addItems(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Body() dto: AddDeckItemsDto,
  ): Promise<AddDeckItemsResponseDto> {
    return this.decksService.addItems(userId, deckId, dto);
  }

  @Patch(':deckId/items/reorder')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Sắp xếp lại toàn bộ thứ tự mục từ (1..N) trong bộ nguồn PRIVATE trong 1 transaction',
  })
  @ApiOkResponse({ type: ReorderDeckItemsResponseDto })
  @ApiBadRequestResponse({
    description: 'orderedItemIds trùng lặp hoặc không khớp đầy đủ mục từ hiện có',
  })
  @ApiForbiddenResponse({ description: 'Chỉ được sắp xếp bộ nguồn PRIVATE của chính chủ' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ' })
  reorderItems(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Body() dto: ReorderDeckItemsDto,
  ): Promise<ReorderDeckItemsResponseDto> {
    return this.decksService.reorderItems(userId, deckId, dto);
  }

  @Delete(':deckId/items/:itemId')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Gỡ một mục từ khỏi bộ nguồn PRIVATE (không xóa lịch sử SRS)' })
  @ApiNoContentResponse({ description: 'Đã gỡ mục từ khỏi bộ từ' })
  @ApiForbiddenResponse({ description: 'Chỉ được gỡ mục từ khỏi bộ nguồn PRIVATE của chính chủ' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ hoặc mục từ' })
  removeItem(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Param('itemId', new ParseUUIDPipe()) itemId: string,
  ): Promise<void> {
    return this.decksService.removeItem(userId, deckId, itemId);
  }

  @Post(':deckId/publish')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary:
      'Xuất bản bản sao công khai lần đầu từ bộ nguồn PRIVATE (vocabstudy_publish_deck_copy — idempotent nếu đã có bản active)',
  })
  @ApiCreatedResponse({
    type: PublishDeckResponseDto,
    description: 'Đã tạo bản sao công khai mới (201)',
  })
  @ApiOkResponse({
    type: PublishDeckResponseDto,
    description: 'Đã tồn tại bản sao công khai đang hoạt động (200)',
  })
  @ApiForbiddenResponse({ description: 'Chỉ được xuất bản từ bộ nguồn PRIVATE của chính chủ' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ' })
  @ApiUnprocessableEntityResponse({
    description: 'Bộ từ rỗng, vượt 2000 từ hoặc chứa từ đã lưu trữ',
  })
  async publishDeck(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Res({ passthrough: true }) res: Response,
  ): Promise<PublishDeckResponseDto> {
    const result = await this.decksService.publishDeck(userId, deckId);
    res.status(result.statusCode);
    return result.body;
  }

  @Post(':deckId/republish')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Khóa idempotency bắt buộc (1-100 ký tự, regex ^[A-Za-z0-9._:-]{1,100}$)',
  })
  @ApiOperation({
    summary:
      'Xuất bản phiên bản mới từ bộ nguồn PRIVATE (vocabstudy_republish_deck_copy + idempotency_records requestHash)',
  })
  @ApiCreatedResponse({
    type: RepublishDeckResponseDto,
    description: 'Đã archive bản cũ và xuất bản phiên bản mới (201)',
  })
  @ApiOkResponse({
    type: RepublishDeckResponseDto,
    description: 'Retry cùng Idempotency-Key & cùng requestHash trả lại kết quả cũ (200)',
  })
  @ApiBadRequestResponse({ description: 'Thiếu hoặc sai định dạng header Idempotency-Key' })
  @ApiConflictResponse({ description: 'Tái sử dụng Idempotency-Key cho bộ từ/payload khác (409)' })
  @ApiForbiddenResponse({ description: 'Chỉ được republish bộ nguồn PRIVATE của chính chủ' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ' })
  @ApiUnprocessableEntityResponse({
    description: 'Bộ từ rỗng, vượt 2000 từ hoặc chứa từ đã lưu trữ',
  })
  async republishDeck(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Headers('idempotency-key') rawIdempotencyKey: string | string[] | undefined,
    @Res({ passthrough: true }) res: Response,
  ): Promise<RepublishDeckResponseDto> {
    const idempotencyKey = validateIdempotencyKeyHeader(rawIdempotencyKey);
    const result = await this.decksService.republishDeck(userId, deckId, idempotencyKey);
    res.status(result.statusCode);
    return result.body;
  }

  @Post(':deckId/clone')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiHeader({
    name: 'Idempotency-Key',
    required: true,
    description: 'Khóa idempotency bắt buộc (1-100 ký tự, regex ^[A-Za-z0-9._:-]{1,100}$)',
  })
  @ApiOperation({
    summary:
      'Deep-copy trọn bộ từ sang bộ PRIVATE mới trong 1 transaction duy nhất kèm chống trùng bằng idempotency_records',
  })
  @ApiCreatedResponse({
    type: CloneDeckResponseDto,
    description: 'Đã sao chép bộ từ mới thành công (201)',
  })
  @ApiOkResponse({
    type: CloneDeckResponseDto,
    description: 'Retry cùng Idempotency-Key & cùng payload trả lại đúng clonedDeckId cũ (200)',
  })
  @ApiBadRequestResponse({ description: 'Thiếu/sai Idempotency-Key hoặc body không hợp lệ' })
  @ApiConflictResponse({ description: 'Tái sử dụng Idempotency-Key với payload khác (409)' })
  @ApiForbiddenResponse({
    description: 'Bộ từ nguồn hoặc nguồn gốc của nó đang bị quản trị viên tạm ẩn/gỡ bỏ',
  })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ nguồn hoặc thư mục đích' })
  async cloneDeck(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Headers('idempotency-key') rawIdempotencyKey: string | string[] | undefined,
    @Body() dto: CloneDeckDto = {},
    @Res({ passthrough: true }) res: Response,
  ): Promise<CloneDeckResponseDto> {
    const idempotencyKey = validateIdempotencyKeyHeader(rawIdempotencyKey);
    const result = await this.decksService.cloneDeck(userId, deckId, idempotencyKey, dto);
    res.status(result.statusCode);
    return result.body;
  }

  @Post(':deckId/bookmark')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Lưu (bookmark) bộ từ công khai đang hoạt động' })
  @ApiOkResponse({ type: BookmarkDeckResponseDto })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ công khai hợp lệ' })
  bookmarkDeck(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
  ): Promise<BookmarkDeckResponseDto> {
    return this.decksService.bookmarkDeck(userId, deckId);
  }

  @Delete(':deckId/bookmark')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Bỏ lưu bộ từ khỏi danh sách bookmark (luôn thành công kể cả bản đã ngừng xuất bản)',
  })
  @ApiNoContentResponse({ description: 'Đã bỏ lưu bộ từ' })
  unbookmarkDeck(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
  ): Promise<void> {
    return this.decksService.unbookmarkDeck(userId, deckId);
  }

  @Post(':deckId/reports')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Báo cáo bộ từ công khai vi phạm cho quản trị viên xử lý' })
  @ApiCreatedResponse({ type: CreateDeckReportResponseDto })
  @ApiBadRequestResponse({ description: 'Lý do không hợp lệ hoặc tự báo cáo bộ từ của chính mình' })
  @ApiConflictResponse({ description: 'Đã gửi báo cáo đang chờ xử lý cho bộ từ này' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy bộ từ công khai' })
  reportDeck(
    @CurrentUser('id') userId: string,
    @Param('deckId', new ParseUUIDPipe()) deckId: string,
    @Body() dto: CreateDeckReportDto,
  ): Promise<CreateDeckReportResponseDto> {
    return this.decksService.reportDeck(userId, deckId, dto);
  }
}
