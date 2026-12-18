import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { SrsService } from './srs.service';

@ApiTags('SRS')
@Controller('srs')
export class SrsController {
  constructor(private readonly srsService: SrsService) {}
}
