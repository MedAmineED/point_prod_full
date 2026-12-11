import { Body, Controller, HttpCode, Param, ParseIntPipe, Post, UseGuards } from '@nestjs/common';
import { Public } from '../auth/auth.decorators';
import { RobotKeyGuard } from '../auth/auth.guards';
import { FailRunDto, IngestDto, StartRunDto } from './ingest.dto';
import { IngestService } from './ingest.service';

// Robot-only endpoints, authenticated with the x-robot-key header instead of a user session.
@Public()
@UseGuards(RobotKeyGuard)
@Controller('ingest')
export class IngestController {
  constructor(private readonly ingest: IngestService) {}

  @Post('runs')
  start(@Body() body: StartRunDto) {
    return this.ingest.startRun(body);
  }

  @Post('runs/:id/fail')
  @HttpCode(200)
  fail(@Param('id', ParseIntPipe) id: number, @Body() body: FailRunDto) {
    return this.ingest.failRun(id, body);
  }

  @Post()
  @HttpCode(200)
  receive(@Body() body: IngestDto) {
    return this.ingest.ingest(body);
  }
}
