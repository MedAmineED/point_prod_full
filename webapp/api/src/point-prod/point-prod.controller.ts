import { Body, Controller, Delete, Get, Param, ParseIntPipe, Post, Put, Query } from '@nestjs/common';
import { IsNumber, IsObject, IsOptional } from 'class-validator';
import { CurrentUser, Public, SessionUser } from '../auth/auth.decorators';
import { PointProdService } from './point-prod.service';

class KpiDto {
  /** The KPI as a ratio (0.2761 = 27,61 %); null means "no data". */
  @IsOptional() @IsNumber() value: number | null;
}

class CorrectionDto {
  /** Column key to its new value; null gives the column back to the sources. */
  @IsObject() values: Record<string, unknown>;
}

// No account needed: the site itself is only reachable from the company's allowed IPs.
@Public()
@Controller('public/point-prod')
export class PublicPointProdController {
  constructor(private readonly pointProd: PointProdService) {}

  @Get(':slug')
  view(@Param('slug') slug: string) {
    return this.pointProd.publicView(slug);
  }
}

@Controller('activities/:slug/point-prod')
export class PointProdController {
  constructor(private readonly pointProd: PointProdService) {}

  @Get()
  view(@Param('slug') slug: string, @Query('date') date: string | undefined, @CurrentUser() user: SessionUser, @Query('mode') mode?: string) {
    return this.pointProd.view(slug, date || this.pointProd.today(), user, mode);
  }

  @Get('history')
  history(
    @Param('slug') slug: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @CurrentUser() user: SessionUser,
    @Query('mode') mode?: string,
  ) {
    const range = this.pointProd.defaultRange();
    return this.pointProd.history(slug, from || range.from, to || range.to, user, mode);
  }

  @Post(':date/publish')
  publish(@Param('slug') slug: string, @Param('date') date: string, @CurrentUser() user: SessionUser) {
    return this.pointProd.publish(slug, date, user);
  }

  @Put(':date/corrections/:agentId')
  correct(
    @Param('slug') slug: string,
    @Param('date') date: string,
    @Param('agentId', ParseIntPipe) agentId: number,
    @Body() body: CorrectionDto,
    @CurrentUser() user: SessionUser,
  ) {
    return this.pointProd.correct(slug, date, agentId, body.values, user);
  }

  @Put(':date/kpis/:key')
  setKpi(@Param('slug') slug: string, @Param('date') date: string, @Param('key') key: string, @Body() body: KpiDto, @CurrentUser() user: SessionUser) {
    return this.pointProd.setKpi(slug, date, key, body.value ?? null, user);
  }

  @Delete(':date/kpis/:key')
  clearKpi(@Param('slug') slug: string, @Param('date') date: string, @Param('key') key: string, @CurrentUser() user: SessionUser) {
    return this.pointProd.setKpi(slug, date, key, undefined, user);
  }
}
