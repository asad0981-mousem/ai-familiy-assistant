import "reflect-metadata";
import { NestFactory, Reflector } from "@nestjs/core";
import { ClassSerializerInterceptor, ValidationPipe, VersioningType } from "@nestjs/common";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter";

/**
 * نقطه ورود بک‌اند AI Family Assistant.
 * طبق فصل ۱۵ (Security Architecture) و فصل ۲۰ (Backend Architecture) سند نهایی:
 * - Helmet برای هدرهای امنیتی پایه
 * - ValidationPipe سراسری با whitelist (رد فیلدهای ناشناخته در DTO)
 * - Versioning روی مسیر API: /api/v1/...
 */
async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: ["error", "warn", "log"],
  });

  app.use(helmet());
  app.enableVersioning({ type: VersioningType.URI, defaultVersion: "1" });
  app.setGlobalPrefix("api");

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());

  // تا پیش از این، @Exclude() روی Entity‌ها (مثل User.passwordHash/pinHash و حالا
  // Device.commandSigningPrivateKeyEncrypted) بدون این Interceptor عملاً هیچ اثری نداشت — چون
  // class-transformer فقط وقتی @Exclude را اعمال می‌کند که از طریق ClassSerializerInterceptor
  // فراخوانی شود؛ بدون آن، این فیلدهای محرمانه مستقیماً در پاسخ JSON سریالایز می‌شدند. این یک رفع
  // باگ واقعی است، نه فقط آماده‌سازی برای فیلد جدید.
  app.useGlobalInterceptors(new ClassSerializerInterceptor(app.get(Reflector)));

  app.enableShutdownHooks();

  const port = process.env.PORT ? parseInt(process.env.PORT, 10) : 3000;
  await app.listen(port);
  // eslint-disable-next-line no-console
  console.log(`AI Family Assistant backend listening on port ${port}`);
}

bootstrap();
