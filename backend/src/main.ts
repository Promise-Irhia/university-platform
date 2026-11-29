import 'reflect-metadata';
import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import helmet from 'helmet';
import { AppModule } from './app.module';

(BigInt.prototype as any).toJSON = function () { return this.toString(); };

async function bootstrap() {
  const required = ['DATABASE_URL', 'DIRECT_URL', 'JWT_ACCESS_SECRET', 'INSTITUTION_CODE'];
  const missing = required.filter((k) => !process.env[k]);
  if (missing.length) {
    console.error(`Missing required settings in backend/.env: ${missing.join(', ')}`);
    process.exit(1);
  }
  const app = await NestFactory.create(AppModule);
  // Behind a hosting proxy such as Render, trust its forwarded address and protocol, so download links are https and IP addresses in the audit log are real.
  // Set TRUST_PROXY=1 on the host. Leave it unset on your own PC.
  if (process.env.TRUST_PROXY) (app as any).set('trust proxy', Number(process.env.TRUST_PROXY) || process.env.TRUST_PROXY);
  // Development request log: method, path (no query string, no file tokens), status and time.
  const http = new Logger('HTTP');
  app.use((req: any, res: any, next: any) => {
    if (process.env.NODE_ENV === 'production') return next();
    const t = Date.now();
    const path = req.originalUrl.split('?')[0].replace(/^\/files\/.*/, '/files/<token>');
    res.on('finish', () => http.log(`${req.method} ${path} -> ${res.statusCode} (${Date.now() - t} ms)`));
    res.on('close', () => { if (!res.writableFinished) http.warn(`${req.method} ${path} -> connection closed before a response (${Date.now() - t} ms)`); });
    next();
  });
  app.use(helmet());
  app.enableCors();
  app.useGlobalPipes(new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }));
  const port = Number(process.env.PORT) || 3000;
  await app.listen(port, '0.0.0.0');
  console.log(`API running on http://localhost:${port}  (health: /health)`);
}
bootstrap();
