import 'reflect-metadata';
import { ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { ErrorFilter } from './errors.filter';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  // A whole Trims Store workbook is one save (about 1.5 MB); the default limit is 100 KB.
  app.useBodyParser('json', { limit: '20mb' });
  app.setGlobalPrefix('api');
  app.enableCors({
    origin: (origin, cb) => {
      if (!origin) return cb(null, true);
      const allowed = new Set([
        process.env.WEB_ORIGIN || 'http://localhost:3000',
        'http://localhost:3000',
        'http://127.0.0.1:3000',
      ]);
      if (allowed.has(origin)) return cb(null, true);
      cb(new Error(`CORS blocked origin: ${origin}`), false);
    },
    credentials: true,
  });
  app.useGlobalFilters(new ErrorFilter());
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, transform: true, forbidNonWhitelisted: true }));
  const port = Number(process.env.API_PORT || 4000);
  // The local server sets API_HOST=127.0.0.1: other PCs reach the API only through the web app.
  if (process.env.API_HOST) await app.listen(port, process.env.API_HOST);
  else await app.listen(port);
}
bootstrap();
