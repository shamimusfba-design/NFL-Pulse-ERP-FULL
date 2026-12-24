// The few parts of NestJS that apps/api uses, small enough to run inside a browser. The API's own code is not changed:
// build.mjs points its '@nestjs/*' imports here. A decorator or exception missing here fails the build, not the demo.
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate, type ValidationError } from 'class-validator';
import { sha256 } from './node-shims';

type Ctor<T = any> = new (...args: any[]) => T;
type Source = 'req' | 'res' | 'body' | 'param' | 'query' | 'file';
interface Arg { index: number; source: Source; key?: string }
const ROUTE = Symbol('route'), ARGS = Symbol('args'), PREFIX = Symbol('prefix'), GUARDS = Symbol('guards'), MODULE = Symbol('module'), UPLOAD = Symbol('upload');

// ---------- decorators ----------
export const Injectable = () => () => {};
export const Controller = (prefix = '') => (target: Ctor) => Reflect.defineMetadata(PREFIX, prefix, target);
export const Module = (meta: { controllers: Ctor[] }) => (target: Ctor) => Reflect.defineMetadata(MODULE, meta, target);
const route = (method: string) => (path = '') => (target: any, key: string) => Reflect.defineMetadata(ROUTE, { method, path }, target, key);
export const Get = route('GET'), Post = route('POST'), Put = route('PUT'), Patch = route('PATCH'), Delete = route('DELETE');
const arg = (source: Source) => (key?: string) => (target: any, method: string, index: number) => {
  const list: Arg[] = Reflect.getOwnMetadata(ARGS, target, method) || [];
  Reflect.defineMetadata(ARGS, [...list, { index, source, key }], target, method);
};
export const Req = arg('req'), Res = arg('res'), Body = arg('body'), Param = arg('param'), Query = arg('query'), UploadedFile = arg('file');
export const UseGuards = (...guards: Ctor[]) => (target: any, key?: string) => key ? Reflect.defineMetadata(GUARDS, guards, target, key) : Reflect.defineMetadata(GUARDS, guards, target);
/** Like NestJS: on a method the mark sits on the function itself, where a guard finds it with getHandler(). */
export const SetMetadata = (key: string, value: unknown) => (target: any, _name?: string, method?: PropertyDescriptor) => Reflect.defineMetadata(key, value, method ? method.value : target);
export const FileInterceptor = (field: string, options?: { limits?: { fileSize?: number } }) => ({ field, limit: options?.limits?.fileSize });
export const UseInterceptors = (upload: unknown) => (target: any, key: string) => Reflect.defineMetadata(UPLOAD, upload, target, key);

// ---------- exceptions ----------
export class HttpException extends Error {
  body: any;
  constructor(public status: number, error: string, message?: any) {
    super(typeof message === 'string' ? message : message?.message || error);
    this.body = message && typeof message === 'object' && !Array.isArray(message) ? message : { message: message ?? error, ...(message === undefined ? {} : { error }), statusCode: status };
  }
}
const exception = (status: number, error: string) => class extends HttpException { constructor(message?: any) { super(status, error, message); } };
export const BadRequestException = exception(400, 'Bad Request'), UnauthorizedException = exception(401, 'Unauthorized'), ForbiddenException = exception(403, 'Forbidden');
export const NotFoundException = exception(404, 'Not Found'), ConflictException = exception(409, 'Conflict');

export class Logger { log() {} warn(...a: unknown[]) { console.warn(...a); } error(...a: unknown[]) { console.error(...a); } }
export class ConfigModule { static forRoot() { return ConfigModule; } }
export class JwtModule { static register() { return JwtModule; } }

/** Sign-in tokens of the demo. They only have to look the same to the API: everything stays in this browser. */
export class JwtService {
  async signAsync(payload: object, options: { secret: string; expiresIn: string }) {
    const [, n, unit] = /^(\d+)([smhd])$/.exec(options.expiresIn)!;
    const exp = Math.floor(Date.now() / 1000) + Number(n) * { s: 1, m: 60, h: 3600, d: 86400 }[unit as 's' | 'm' | 'h' | 'd'];
    const body = btoa(unescape(encodeURIComponent(JSON.stringify({ ...payload, exp }))));
    return `demo.${body}.${sha256(options.secret + body)}`;
  }
  decode(token: string) { try { return JSON.parse(decodeURIComponent(escape(atob(token.split('.')[1])))); } catch { return null; } }
  async verifyAsync(token: string, options: { secret: string }) {
    const [, body, mark] = token.split('.');
    const payload = this.decode(token);
    if (!payload || mark !== sha256(options.secret + body) || payload.exp * 1000 < Date.now()) throw new Error('invalid token');
    return payload;
  }
}

// ---------- requests ----------
const failures = (errors: ValidationError[], parent = ''): string[] => errors.flatMap((e) => [
  ...Object.values(e.constraints || {}).map((m) => (parent ? `${parent}.${m}` : m)),
  ...failures(e.children || [], parent ? `${parent}.${e.property}` : e.property),
]);
/** ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }), as in apps/api/src/main.ts. */
async function pipe(value: any, type: any, source: Source) {
  if (source === 'query' || source === 'param') {
    if (type === Number) return +value;
    if (type === Boolean) return value === undefined ? undefined : value === true || value === 'true';
  }
  if ([String, Number, Boolean, Array, Object, undefined].includes(type)) return value;
  const dto = plainToInstance(type, value ?? {});
  const messages = failures(await validate(dto as object, { whitelist: true, forbidNonWhitelisted: true }));
  if (messages.length) throw new BadRequestException(messages);
  return dto;
}

interface Route { method: string; pattern: RegExp; keys: string[]; type: Ctor; name: string; guards: Ctor[]; args: Arg[]; types: any[]; upload?: { field: string; limit?: number } }
class Reply {
  headersSent = false; code = 200; headers = new Headers(); body: BodyInit | null = null;
  constructor(private read: (file: string) => Uint8Array | undefined) {}
  setHeader(k: string, v: string) { this.headers.set(k, v); }
  status(code: number) { this.code = code; return this; }
  json(value: unknown) { this.headers.set('content-type', 'application/json'); this.body = JSON.stringify(value); this.headersSent = true; }
  sendFile(file: string, done?: (e?: unknown) => void) {
    const data = this.read(file);
    if (!data) { if (done) return done(new Error('no file')); this.code = 404; return this.json({ message: 'Not Found', statusCode: 404 }); }
    const type = { pdf: 'application/pdf', png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp' }[file.split('.').pop()!.toLowerCase()];
    this.headers.set('content-type', type || 'application/octet-stream');
    this.body = data as BodyInit; this.headersSent = true;
  }
  download(file: string, name: string, done?: (e?: unknown) => void) {
    this.headers.set('content-disposition', `attachment; filename*=UTF-8''${encodeURIComponent(name)}`);
    this.sendFile(file, done);
  }
}

/** Turns the API's module into a function from Request to Response. */
export function createApp(module: Ctor, read: (file: string) => Uint8Array | undefined) {
  const made = new Map<Ctor, any>();
  const make = (type: Ctor): any => {
    if (!made.has(type)) made.set(type, new type(...(Reflect.getMetadata('design:paramtypes', type) || []).map(make)));
    return made.get(type);
  };
  const routes: Route[] = [];
  for (const type of (Reflect.getMetadata(MODULE, module) as { controllers: Ctor[] }).controllers) {
    for (const name of Object.getOwnPropertyNames(type.prototype)) {
      const found = Reflect.getMetadata(ROUTE, type.prototype, name);
      if (!found) continue;
      const keys: string[] = [];
      const path = `/${[Reflect.getMetadata(PREFIX, type), found.path].map((p: string) => p.replace(/^\/|\/$/g, '')).filter(Boolean).join('/')}`;
      const pattern = new RegExp(`^${path.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; })}/?$`);
      routes.push({
        method: found.method, pattern, keys, type, name,
        guards: [...(Reflect.getMetadata(GUARDS, type) || []), ...(Reflect.getMetadata(GUARDS, type.prototype, name) || [])],
        args: Reflect.getMetadata(ARGS, type.prototype, name) || [],
        types: Reflect.getMetadata('design:paramtypes', type.prototype, name) || [],
        upload: Reflect.getMetadata(UPLOAD, type.prototype, name),
      });
    }
  }
  const json = (status: number, value: unknown) => new Response(value === undefined || value === null ? '' : JSON.stringify(value), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });

  return async function handle(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api/, '') || '/';
    try {
      const hit = routes.find((r) => r.method === request.method && r.pattern.test(path));
      if (!hit) throw new NotFoundException(`Cannot ${request.method} ${url.pathname}`);
      const params = Object.fromEntries(hit.pattern.exec(path)!.slice(1).map((v, i) => [hit.keys[i], decodeURIComponent(v)]));
      const req: any = { method: request.method, url: url.pathname + url.search, headers: Object.fromEntries(request.headers), params, query: Object.fromEntries(url.searchParams), body: {} };
      const context = { switchToHttp: () => ({ getRequest: () => req }), getHandler: () => hit.type.prototype[hit.name], getClass: () => hit.type };
      for (const guard of hit.guards) if (!(await make(guard).canActivate(context))) throw new ForbiddenException('Forbidden resource');
      if (request.method !== 'GET') {
        if ((req.headers['content-type'] || '').startsWith('multipart/form-data')) {
          for (const [k, v] of await request.formData()) {
            if (typeof v === 'string') req.body[k] = v;
            else if (k === hit.upload?.field) {
              if (hit.upload.limit && v.size > hit.upload.limit) throw new HttpException(413, 'Payload Too Large', 'File too large');
              // multer hands over the file name as latin1 bytes, and the API turns it back
              req.file = { buffer: Buffer.from(await v.arrayBuffer()), originalname: Buffer.from(v.name, 'utf8').toString('latin1'), mimetype: v.type, size: v.size };
            }
          }
        } else {
          const text = await request.text();
          if (text) try { req.body = JSON.parse(text); } catch { throw new BadRequestException('The request is not valid JSON'); }
        }
      }
      const reply = new Reply(read);
      const values: any[] = [];
      for (const a of hit.args) {
        if (a.source === 'req') values[a.index] = req;
        else if (a.source === 'res') values[a.index] = reply;
        else if (a.source === 'file') values[a.index] = req.file;
        else {
          const all = a.source === 'body' ? req.body : a.source === 'param' ? req.params : req.query;
          values[a.index] = await pipe(a.key ? all?.[a.key] : all, a.key && a.source === 'body' ? undefined : hit.types[a.index], a.source);
        }
      }
      const result = await make(hit.type)[hit.name](...values);
      if (hit.args.some((a) => a.source === 'res')) return new Response(reply.body, { status: reply.code, headers: reply.headers });
      return json(request.method === 'POST' ? 201 : 200, result);
    } catch (e) {
      if (e instanceof HttpException) return json(e.status, e.body);
      console.error('[demo server]', request.method, path, e);
      return json(500, { statusCode: 500, message: 'Internal server error' });
    }
  };
}
