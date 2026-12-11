import { Global, Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ActivitiesController } from './activities/activities.controller';
import { ActivitiesService } from './activities/activities.service';
import { ManageActivitiesController } from './activities/manage-activities.controller';
import { TeamsController } from './activities/teams.controller';
import { SalesController } from './activities/sales.controller';
import { SalesService } from './activities/sales.service';
import { AgentsController } from './agents/agents.controller';
import { AuditController } from './audit/audit.controller';
import { AuditInterceptor } from './audit/audit.interceptor';
import { AuditService } from './audit/audit.service';
import { AuthModule } from './auth/auth.module';
import { EmployeesController } from './employees/employees.controller';
import { EmployeesService } from './employees/employees.service';
import { DebordementController } from './debordement/debordement.controller';
import { DebordementService } from './debordement/debordement.service';
import { DebordementSheetsReader } from './debordement/debordement-sheets';
import { B2bController } from './b2b/b2b.controller';
import { B2bService } from './b2b/b2b.service';
import { B2bSheetsReader } from './b2b/b2b-sheets';
import { AppConfig } from './config/app-config';
import { LbhBoxModule } from './lbh-box/lbh-box.module';
import { IngestController } from './ingest/ingest.controller';
import { IngestService } from './ingest/ingest.service';
import { RobotWatchdogService } from './ingest/robot-watchdog.service';
import { PublishSchedulerService } from './point-prod/publish-scheduler.service';
import { MailModule } from './mail/mail.service';
import { NotificationRecipientsController } from './mail/notification-recipients.controller';
import { PointProdController, PublicPointProdController } from './point-prod/point-prod.controller';
import { PointProdService } from './point-prod/point-prod.service';
import { PrismaModule } from './prisma/prisma.service';
import { AccessController } from './users/access.controller';
import { UsersController } from './users/users.controller';

@Global()
@Module({ providers: [AppConfig, AuditService], exports: [AppConfig, AuditService] })
class ConfigModule {}

@Module({
  imports: [ConfigModule, PrismaModule, MailModule, AuthModule, LbhBoxModule],
  controllers: [ActivitiesController, PointProdController, AgentsController, IngestController, UsersController, EmployeesController, NotificationRecipientsController, TeamsController, AccessController, ManageActivitiesController, PublicPointProdController, SalesController, DebordementController, AuditController, B2bController],
  providers: [ActivitiesService, PointProdService, IngestService, RobotWatchdogService, PublishSchedulerService, EmployeesService, DebordementService, DebordementSheetsReader, B2bService, B2bSheetsReader, SalesService,
    // Every change by a signed-in user is journaled (see audit/audit.interceptor.ts).
    { provide: APP_INTERCEPTOR, useClass: AuditInterceptor }],
})
export class AppModule {}
