import { Controller } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import { RoadmapsService } from './roadmaps.service';

@ApiTags('Roadmaps')
@Controller('roadmaps')
export class RoadmapsController {
  constructor(private readonly roadmapsService: RoadmapsService) {}
}
