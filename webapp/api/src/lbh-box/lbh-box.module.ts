import { Module } from '@nestjs/common';
import { ReplayGuard } from './lbh-box-kit';
import { LbhBoxConfig } from './lbh-box.config';
import { LbhBoxProvisioningController, LbhBoxSsoController } from './lbh-box.controller';
import { LbhBoxSignatureGuard } from './lbh-box.guard';
import { LbhBoxService } from './lbh-box.service';

// LBH-BOX integration contract v1 (see LBH-BOX.md). One ReplayGuard for the process: it remembers
// the request nonces and the ticket ids already used.
@Module({
  controllers: [LbhBoxProvisioningController, LbhBoxSsoController],
  providers: [LbhBoxConfig, LbhBoxService, LbhBoxSignatureGuard, { provide: ReplayGuard, useValue: new ReplayGuard() }],
})
export class LbhBoxModule {}
