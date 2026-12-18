import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { VocabularyService } from './vocabulary.service';

@ApiTags('Vocabulary')
@Controller('vocabulary')
export class VocabularyController {
  constructor(private readonly vocabularyService: VocabularyService) {}
}
