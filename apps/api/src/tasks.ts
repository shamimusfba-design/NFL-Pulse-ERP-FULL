import { BadRequestException, Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Req, UseGuards } from '@nestjs/common';
import { IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { JwtAuthGuard } from './auth';
import { actorOf, audit } from './merch/merch.common';
import { PrismaService } from './prisma.service';

class TaskUpdateDto {
  @IsIn(['PENDING', 'IN_PROGRESS', 'BLOCKED', 'COMPLETED']) status!: 'PENDING' | 'IN_PROGRESS' | 'BLOCKED' | 'COMPLETED';
  @IsOptional() @IsString() @MaxLength(300) blockedReason?: string;
}

@Controller('tasks')
@UseGuards(JwtAuthGuard)
export class TasksController {
  constructor(private prisma: PrismaService) {}

  @Get('my')
  my(@Req() req: any) {
    const roles: string[] = req.user.roles || [];
    const base: any = { status: { in: ['PENDING', 'IN_PROGRESS', 'BLOCKED'] } };
    if (roles.includes('ADMIN')) {
      // Administrator can test and supervise the complete task engine.
    } else if (roles.includes('MANAGEMENT')) {
      base.priority = { in: ['HIGH', 'CRITICAL'] };
    } else {
      base.OR = [{ ownerUserId: req.user.id }, { ownerRoleCode: { in: roles } }];
    }
    return this.prisma.task.findMany({
      where: base,
      include: { order: { include: { buyer: true, factory: true } } },
      orderBy: [{ priority: 'desc' }, { dueAt: 'asc' }, { createdAt: 'asc' }],
      take: 500,
    });
  }

  /** Changes a task's status. Only its owner, a user with the owner role, or an administrator may do it. */
  @Patch(':id')
  async update(@Param('id') id: string, @Body() dto: TaskUpdateDto, @Req() req: any) {
    const a = actorOf(req);
    const task = await this.prisma.task.findUnique({ where: { id } });
    if (!task) throw new NotFoundException('Task not found');
    if (!a.roles.includes('ADMIN') && task.ownerUserId !== a.id && !(task.ownerRoleCode && a.roles.includes(task.ownerRoleCode))) throw new ForbiddenException('This task belongs to another user or department');
    if (['COMPLETED', 'CANCELLED'].includes(task.status)) throw new BadRequestException('This task is already closed');
    if (dto.status === 'BLOCKED' && !dto.blockedReason?.trim()) throw new BadRequestException('Write the reason');
    return this.prisma.$transaction(async (tx) => {
      const after = await tx.task.update({ where: { id }, data: { status: dto.status, blockedReason: dto.status === 'BLOCKED' ? dto.blockedReason!.trim() : null, completedAt: dto.status === 'COMPLETED' ? new Date() : null } });
      await audit(tx, a, 'TASK_STATUS_CHANGED', task.entityType, task.entityId, { taskId: id, status: task.status }, { taskId: id, status: after.status });
      return after;
    });
  }
}
