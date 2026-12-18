import { ApiProperty } from '@nestjs/swagger';

export class HealthResponseDto {
  @ApiProperty({ example: 'ok', description: 'Trạng thái tổng thể của API' })
  status!: 'ok';

  @ApiProperty({ example: 'vocabstudy-api' })
  service!: string;

  @ApiProperty({
    enum: ['up', 'down'],
    example: 'up',
    description: 'Trạng thái kết nối PostgreSQL',
  })
  database!: 'up' | 'down';

  @ApiProperty({ example: '2026-12-18T05:30:00.000Z' })
  timestamp!: string;
}
