import { ArgumentsHost, Catch, ExceptionFilter, Logger } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { errorBody } from './errors';

@Catch()
export class ErrorFilter implements ExceptionFilter {
  private log = new Logger('Error');

  catch(e: any, host: ArgumentsHost) {
    const http = host.switchToHttp(), res = http.getResponse(), req = http.getRequest(), reference = randomBytes(3).toString('hex').toUpperCase();
    const { body, unexpected } = errorBody(e, reference);
    if (unexpected) this.log.error(`${reference} ${req.method} ${String(req.url).split('?')[0]} ${e?.code || ''} ${e?.message || e}`, e?.stack);
    if (res.headersSent) res.end();
    else res.status(body.statusCode).json(body);
  }
}
