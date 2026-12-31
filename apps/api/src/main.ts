import 'reflect-metadata';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import express, { type Request, type Response } from 'express';
import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Trust Render / reverse-proxy headers so Secure cookies work behind HTTPS termination
  app.set('trust proxy', 1);

  app.setGlobalPrefix('api/v1');
  app.enableCors({
    origin: process.env.WEB_ORIGIN ?? (process.env.NODE_ENV === 'production' ? true : 'http://localhost:5173'),
    credentials: true,
  });
  app.useBodyParser('json', { limit: '1mb' });
  app.useBodyParser('text', { type: ['text/yaml', 'application/x-yaml', 'text/plain'], limit: '1mb' });
  app.use(cookieParser());

  const swaggerConfig = new DocumentBuilder()
    .setTitle('FormFlow API')
    .setDescription('Multi-tenant government form & workflow platform')
    .setVersion('0.1.0')
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup('api/docs', app, document);

  // Single-origin production serving of built React SPA (apps/web/dist)
  const webDistDir = resolve(__dirname, '../../web/dist');
  const indexHtmlPath = resolve(webDistDir, 'index.html');
  if (process.env.NODE_ENV === 'production' || existsSync(indexHtmlPath)) {
    if (existsSync(indexHtmlPath)) {
      const httpAdapter = app.getHttpAdapter().getInstance() as express.Express;
      httpAdapter.use(express.static(webDistDir));
      httpAdapter.get(/^(?!\/api(?:\/|$)).*/, (_req: Request, res: Response) => {
        res.sendFile(indexHtmlPath);
      });
    }
  }

  if (!process.env.SMTP_HOST) {
    console.warn('[FormFlow] SMTP_HOST not configured — email notifications are disabled.');
  }

  const port = Number(process.env.PORT ?? process.env.API_PORT ?? 3001);
  await app.listen(port, '0.0.0.0');
  console.log(`[FormFlow] Server listening on port ${port}`);
}

void bootstrap();
