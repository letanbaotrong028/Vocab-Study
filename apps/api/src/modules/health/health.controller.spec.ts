import { Test, TestingModule } from '@nestjs/testing';
import { PrismaService } from '../../prisma/prisma.service';
import { HealthController } from './health.controller';

describe('HealthController (Unit)', () => {
  let controller: HealthController;
  let prismaMock: { checkConnection: jest.Mock };

  beforeEach(async () => {
    prismaMock = {
      checkConnection: jest.fn(),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [HealthController],
      providers: [
        {
          provide: PrismaService,
          useValue: prismaMock,
        },
      ],
    }).compile();

    controller = module.get<HealthController>(HealthController);
  });

  it('returns status ok and database up when PostgreSQL responds', async () => {
    prismaMock.checkConnection.mockResolvedValueOnce('up');

    const result = await controller.check();

    expect(result.status).toBe('ok');
    expect(result.service).toBe('vocabstudy-api');
    expect(result.database).toBe('up');
    expect(Date.parse(result.timestamp)).not.toBeNaN();
    expect(prismaMock.checkConnection).toHaveBeenCalledTimes(1);
  });

  it('returns database down gracefully when PostgreSQL is unavailable', async () => {
    prismaMock.checkConnection.mockResolvedValueOnce('down');

    const result = await controller.check();

    expect(result.status).toBe('ok');
    expect(result.database).toBe('down');
  });
});
