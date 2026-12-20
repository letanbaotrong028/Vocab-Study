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
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { ThrottlerGuard } from '@nestjs/throttler';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { JwtAuthGuard } from '../../common/guards/jwt-auth.guard';
import { DeckFoldersService } from './deck-folders.service';
import {
  CreateDeckFolderDto,
  DeckFolderNodeDto,
  DeckFolderTreeResponseDto,
  UpdateDeckFolderDto,
} from './dto/deck-folder.dto';

@ApiTags('Decks')
@ApiBearerAuth('bearer')
@UseGuards(ThrottlerGuard, JwtAuthGuard)
@Controller('deck-folders')
export class DeckFoldersController {
  constructor(private readonly deckFoldersService: DeckFoldersService) {}

  @Get()
  @ApiOperation({ summary: 'Lấy cây thư mục bộ từ cá nhân của người dùng (tối đa 5 cấp)' })
  @ApiOkResponse({ type: DeckFolderTreeResponseDto })
  @ApiUnauthorizedResponse({ description: 'Chưa đăng nhập hoặc phiên đã bị thu hồi' })
  listTree(@CurrentUser('id') userId: string): Promise<DeckFolderTreeResponseDto> {
    return this.deckFoldersService.listTree(userId);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Tạo thư mục bộ từ mới (chặn vượt quá 5 cấp bằng HTTP 422)' })
  @ApiCreatedResponse({ type: DeckFolderNodeDto })
  @ApiBadRequestResponse({ description: 'Dữ liệu đầu vào không hợp lệ' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy thư mục cha' })
  @ApiUnprocessableEntityResponse({ description: 'Độ sâu thư mục vượt quá 5 cấp' })
  create(
    @CurrentUser('id') userId: string,
    @Body() dto: CreateDeckFolderDto,
  ): Promise<DeckFolderNodeDto> {
    return this.deckFoldersService.create(userId, dto);
  }

  @Patch(':folderId')
  @ApiOperation({
    summary: 'Đổi tên, sắp xếp hoặc di chuyển thư mục (chặn vòng lặp và vượt quá 5 cấp)',
  })
  @ApiOkResponse({ type: DeckFolderNodeDto })
  @ApiBadRequestResponse({ description: 'Dữ liệu đầu vào không hợp lệ' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy thư mục hoặc thư mục cha' })
  @ApiUnprocessableEntityResponse({ description: 'Phát hiện vòng lặp hoặc vượt quá 5 cấp' })
  update(
    @CurrentUser('id') userId: string,
    @Param('folderId', new ParseUUIDPipe()) folderId: string,
    @Body() dto: UpdateDeckFolderDto,
  ): Promise<DeckFolderNodeDto> {
    return this.deckFoldersService.update(userId, folderId, dto);
  }

  @Delete(':folderId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({
    summary: 'Xóa thư mục không chứa thư mục con (các bộ từ bên trong tự chuyển về folderId=null)',
  })
  @ApiNoContentResponse({ description: 'Đã xóa thư mục thành công' })
  @ApiNotFoundResponse({ description: 'Không tìm thấy thư mục' })
  @ApiUnprocessableEntityResponse({ description: 'Thư mục vẫn còn chứa thư mục con' })
  remove(
    @CurrentUser('id') userId: string,
    @Param('folderId', new ParseUUIDPipe()) folderId: string,
  ): Promise<void> {
    return this.deckFoldersService.remove(userId, folderId);
  }
}
