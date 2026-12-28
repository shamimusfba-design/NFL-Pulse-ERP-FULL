import { Controller, ForbiddenException, Post, UploadedFile, UseGuards, UseInterceptors, Body, Req } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { JwtAuthGuard } from '../auth';
import { MERCH_ROLES } from '../merch/merch.rules';
import { OrderImportService } from './order-import.service';

@Controller('orders/import')
@UseGuards(JwtAuthGuard)
export class OrderImportController {
  constructor(private readonly imports: OrderImportService) {}

  /** Reads the buyer's file. Nothing is saved: the order entry form shows it, and the user saves it there. */
  @Post('preview')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  preview(@UploadedFile() file: any, @Body('buyerCode') buyerCode: string | undefined, @Req() req: any) {
    const roles: string[] = req.user.roles || [];
    if (!roles.some((role) => ['ADMIN', 'MERCH_BULK', 'MERCH_BOTH', 'MERCH_HEAD'].includes(role))) throw new ForbiddenException('PO Import is not allowed for this user');
    return this.imports.preview(file, buyerCode);
  }

  /** The buyer's sample order (SO) for the sample work order. Nothing is saved: the form is filled from it. */
  @Post('sample-order')
  @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 25 * 1024 * 1024 } }))
  sampleOrder(@UploadedFile() file: any, @Req() req: any) {
    if (!['ADMIN', ...MERCH_ROLES].some((role) => (req.user.roles || []).includes(role))) throw new ForbiddenException('SO import is not allowed for this user');
    return this.imports.sampleOrders(file);
  }
}
