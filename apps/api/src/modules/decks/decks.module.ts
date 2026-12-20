import { Module } from '@nestjs/common';
import { MediaModule } from '../media/media.module';
import { DeckFoldersController } from './deck-folders.controller';
import { DeckFoldersService } from './deck-folders.service';
import { DecksController } from './decks.controller';
import { DecksService } from './decks.service';

@Module({
  imports: [MediaModule],
  controllers: [DeckFoldersController, DecksController],
  providers: [DeckFoldersService, DecksService],
  exports: [DeckFoldersService, DecksService],
})
export class DecksModule {}
