import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { tap } from 'rxjs';
import { entriesChanged } from './flow';

/** Every save of any department may give work to the next one. */
@Injectable()
export class FlowInterceptor implements NestInterceptor {
  intercept(context: ExecutionContext, next: CallHandler) {
    return context.switchToHttp().getRequest()?.method === 'GET' ? next.handle() : next.handle().pipe(tap({ complete: entriesChanged }));
  }
}
