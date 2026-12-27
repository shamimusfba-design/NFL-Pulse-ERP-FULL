import { Module } from '@nestjs/common';
import { APP_INTERCEPTOR } from '@nestjs/core';
import { ConfigModule } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { AuthController, AuthService, JwtAuthGuard } from './auth';
import { HealthController } from './health';
import { MastersController } from './masters';
import { OrdersController } from './orders';
import { PrismaService } from './prisma.service';
import { FlowInterceptor } from './tasks/flow.interceptor';
import { TasksController } from './tasks/tasks.controller';
import { DomainController } from './domain/domain.controller';
import { OrderImportController } from './order-import/order-import.controller';
import { OrderImportService } from './order-import/order-import.service';
import { PdfTextService } from './order-import/pdf-text.service';
import { UploadsController } from './uploads';
import { CadController } from './cad';
import { TechnicalController } from './technical/technical.controller';
import { PlanningController } from './planning';
import { DemoController } from './demo';
import { ImportsController } from './imports';
import { DocumentsController } from './documents';
import { ProductionLotsController } from './production-lots';
import { MaintenanceController } from './maintenance/maintenance.controller';
import { IeBulletinController } from './ie/bulletin.controller';
import { IeExcelController } from './ie/excel.controller';
import { IeFloorController } from './ie/floor.controller';
import { IeRegistersController } from './ie/registers.controller';
import { SmvBankController } from './ie/smv-bank.controller';
import { IePlanController } from './ie/plan.controller';
import { IeCmController } from './ie/cm.controller';
import { BulkMerchController } from './merch/bulk-merch.controller';
import { TrackingController } from './merch/tracking.controller';
import { MerchDashboardController } from './merch/dashboard.controller';
import { SampleTrackingController } from './merch/sample-tracking.controller';
import { JobFileController, SampleStyleController } from './merch/sample-style.controller';
import { QuotaController } from './quota/quota.controller';
import { SampleMerchController } from './merch/sample-merch.controller';
import { CostController } from './merch/cost.controller';
import { YarnController } from './yarn-knit/yarn.controller';
import { KnittingController } from './yarn-knit/knitting.controller';
import { KnitQualityController } from './yarn-knit/knit-quality.controller';
import { YarnKnitDeskController } from './yarn-knit/desk.controller';
import { DyeingDeskController } from './dyeing/desk.controller';
import { PlanningApprovalsController } from './planning-approvals/planning-approvals.controller';
import { DyeingController } from './dyeing/dyeing.controller';
import { ReuseController } from './reuse/reuse.controller';
import { StoresController } from './stores/stores.controller';
import { OutsideController } from './production/outside.controller';
import { PackingController } from './production/packing.controller';
import { SewingController } from './production/sewing.controller';
import { ProductionController } from './production/production.controller';
import { QualityController } from './production/quality.controller';
import { FactoryFilesController } from './factory-files/factory-files.controller';
import { NflLiveController } from './nfl-live/live.controller';
import { QualityCenterController } from './production/quality-center.controller';
import { PlanningRecordsController } from './planning-records/planning-records.controller';
import { PlanningBoardController } from './planning-records/board.controller';
import { CuttingController } from './cutting/cutting.controller';
import { ManagementController } from './management/management.controller';
import { JobHistoryController } from './management/job-history.controller';
import { ReportsController } from './management/reports.controller';
import { ExecutionController } from './management/execution.controller';
import { SampleScheduleController } from './samples/schedule.controller';
import { HrController } from './hr/hr.controller';
import { MastersSetupController } from './masters-setup';
import { AccountsController } from './accounts/accounts.controller';
import { SettingsController } from './settings/settings.controller';
import { ListsController } from './settings/lists.controller';
import { BuyerController } from './buyer/buyer.controller';
import { TrimsController } from './trims/trims.controller';
import { WorkOrdersController } from './work-orders/work-orders.controller';

@Module({
  imports: [ConfigModule.forRoot({ isGlobal: true }), JwtModule.register({})],
  controllers: [HealthController, WorkOrdersController, FactoryFilesController, NflLiveController, JobHistoryController, AuthController, MastersSetupController, ListsController, MastersController, OrdersController, OrderImportController, TasksController, DomainController, UploadsController, CadController, TechnicalController, PlanningController, DemoController, IeBulletinController, ImportsController, DocumentsController, ProductionLotsController, MaintenanceController, IeFloorController, IeExcelController, SmvBankController, IePlanController, IeCmController, IeRegistersController, BulkMerchController, TrackingController, MerchDashboardController, SampleTrackingController, SampleMerchController, QuotaController, SampleStyleController, JobFileController, CostController, YarnController, KnittingController, KnitQualityController, YarnKnitDeskController, DyeingDeskController, PlanningApprovalsController, DyeingController, ReuseController, StoresController, OutsideController, SewingController, PackingController, ProductionController, QualityController, QualityCenterController, PlanningRecordsController, PlanningBoardController, ReportsController, ExecutionController, ManagementController, SampleScheduleController, HrController, SettingsController, AccountsController, CuttingController, TrimsController, BuyerController],
  providers: [PrismaService, AuthService, JwtAuthGuard, OrderImportService, PdfTextService, { provide: APP_INTERCEPTOR, useClass: FlowInterceptor }],
})
export class AppModule {}
