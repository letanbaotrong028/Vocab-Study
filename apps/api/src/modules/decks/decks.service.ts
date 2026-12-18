import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class DecksService {
  constructor(private readonly prisma: PrismaService) {}
}
