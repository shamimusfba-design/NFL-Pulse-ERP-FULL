import { Body, CanActivate, Controller, ExecutionContext, ForbiddenException, Get, Injectable, Post, Req, SetMetadata, UnauthorizedException, UseGuards } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { IsEmail, IsString, MinLength } from 'class-validator';
import * as bcrypt from 'bcryptjs';
import { createHash, randomUUID } from 'crypto';
import { PrismaService } from './prisma.service';

export class LoginDto {
  @IsEmail() email!: string;
  @IsString() @MinLength(8) password!: string;
}

export class ForgotDto { @IsEmail() email!: string; }

export class RefreshDto {
  @IsString() refreshToken!: string;
}

const hash = (token: string) => createHash('sha256').update(token).digest('hex');

@Injectable()
export class AuthService {
  constructor(private prisma: PrismaService, private jwt: JwtService) {}

  async login(dto: LoginDto) {
    const user = await this.prisma.user.findUnique({
      where: { email: dto.email.toLowerCase() },
      include: { roles: { include: { role: true } } },
    });
    if (!user || !user.active || !(await bcrypt.compare(dto.password, user.passwordHash))) {
      throw new UnauthorizedException('Invalid email or password');
    }
    return this.issue(user);
  }

  /** Swaps a valid refresh token for a new pair. Each refresh token works once. */
  async refresh(token: string) {
    let sub: string;
    try {
      sub = (await this.jwt.verifyAsync(token, { secret: process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret' })).sub;
    } catch {
      throw new UnauthorizedException('Session expired. Please sign in again.');
    }
    const used = await this.prisma.refreshToken.updateMany({ where: { tokenHash: hash(token), revokedAt: null, expiresAt: { gt: new Date() } }, data: { revokedAt: new Date() } });
    const user = await this.prisma.user.findUnique({ where: { id: sub }, include: { roles: { include: { role: true } } } });
    if (used.count !== 1 || !user?.active) throw new UnauthorizedException('Session expired. Please sign in again.');
    return this.issue(user);
  }

  async logout(token: string) {
    await this.prisma.refreshToken.updateMany({ where: { tokenHash: hash(token), revokedAt: null }, data: { revokedAt: new Date() } });
    return { ok: true };
  }

  /** Puts "reset the password" on the administrator's task list. The answer never tells whether the account exists. */
  async forgot(email: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    if (user?.active) {
      const open = await this.prisma.task.findFirst({ where: { module: 'ACCOUNTS', entityId: user.id, status: { in: ['PENDING', 'IN_PROGRESS'] } } });
      if (!open) await this.prisma.task.create({ data: { title: `Reset password: ${user.name}`, module: 'ACCOUNTS', entityType: 'USER', entityId: user.id, ownerRoleCode: 'ADMIN' } });
    }
    return { sent: true };
  }

  private async issue(user: { id: string; email: string; name: string; roles: Array<{ role: { code: string } }> }) {
    const roles = user.roles.map((x) => x.role.code);
    const accessToken = await this.jwt.signAsync({ sub: user.id, email: user.email, name: user.name, roles }, {
      secret: process.env.JWT_ACCESS_SECRET || 'dev-access-secret',
      expiresIn: (process.env.JWT_ACCESS_TTL || '15m') as any,
    });
    const refreshToken = await this.jwt.signAsync({ sub: user.id, type: 'refresh', jti: randomUUID() }, {
      secret: process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret',
      expiresIn: (process.env.JWT_REFRESH_TTL || '7d') as any,
    });
    const decoded = this.jwt.decode(refreshToken) as { exp?: number } | null;
    await this.prisma.refreshToken.create({
      data: {
        tokenHash: hash(refreshToken),
        userId: user.id,
        expiresAt: decoded?.exp ? new Date(decoded.exp * 1000) : new Date(Date.now() + 7 * 86400000),
      },
    });
    return { accessToken, refreshToken, user: { id: user.id, email: user.email, name: user.name, roles } };
  }
}

export const BUYER_ROLE = 'BUYER';
const BUYER_ALLOWED = 'nfl:buyer-allowed';
/** Opens a controller or a route to buyer logins. Without it a buyer is refused, so a new route is closed to buyers by itself. */
export const BuyerAllowed = () => SetMetadata(BUYER_ALLOWED, true);

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private jwt: JwtService, private prisma: PrismaService) {}
  async canActivate(context: ExecutionContext) {
    const req = context.switchToHttp().getRequest();
    const raw = req.headers.authorization as string | undefined;
    const token = raw?.startsWith('Bearer ') ? raw.slice(7) : undefined;
    if (!token) throw new UnauthorizedException('Missing bearer token');
    try {
      const payload = await this.jwt.verifyAsync(token, { secret: process.env.JWT_ACCESS_SECRET || 'dev-access-secret' });
      const user = await this.prisma.user.findUnique({
        where: { id: payload.sub },
        include: { roles: { include: { role: true } } },
      });
      if (!user?.active) throw new Error('inactive');
      req.user = { id: user.id, email: user.email, name: user.name, roles: user.roles.map((x) => x.role.code) };
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
    const open = [context.getHandler(), context.getClass()].some((t) => Reflect.getMetadata(BUYER_ALLOWED, t));
    if (req.user.roles.includes(BUYER_ROLE) && !open) throw new ForbiddenException('A buyer login can only read its own orders');
    return true;
  }
}

@Controller('auth')
export class AuthController {
  constructor(private auth: AuthService) {}
  @Post('login') login(@Body() dto: LoginDto) { return this.auth.login(dto); }
  @Post('refresh') refresh(@Body() dto: RefreshDto) { return this.auth.refresh(dto.refreshToken); }
  @Post('forgot') forgot(@Body() dto: ForgotDto) { return this.auth.forgot(dto.email); }
  @Post('logout') logout(@Body() dto: RefreshDto) { return this.auth.logout(dto.refreshToken); }
  @Get('me') @UseGuards(JwtAuthGuard) @BuyerAllowed() me(@Req() req: any) { return { user: req.user }; }
}
