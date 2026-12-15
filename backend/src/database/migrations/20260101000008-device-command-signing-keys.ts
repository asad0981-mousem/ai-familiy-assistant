import { MigrationInterface, QueryRunner } from "typeorm";

/**
 * Migration — افزودن کلید امضای Ed25519 اختصاصی به‌ازای هر دستگاه (نه سراسری).
 *
 * آیتم باز قبلی که این Migration حل می‌کند: تا پیش از این، CommandSignerService یک جفت کلید
 * Ed25519 سراسری داشت (کلید عمومی‌اش در Build-Time به همه نسخه‌های Device Agent داده می‌شد) —
 * یعنی اگر کلید خصوصی سرور لو می‌رفت، تنها راه چرخش، Build و توزیع مجدد APK به همه دستگاه‌ها بود.
 *
 * از این Migration به بعد: هر دستگاه در زمان Enrollment یک جفت کلید Ed25519 مختص خودش از سرور
 * دریافت می‌کند (command_signing_public_key_hex، غیرمحرمانه، به دستگاه داده می‌شود؛
 * command_signing_private_key_encrypted، محرمانه و با AES-256-GCM رمزنگاری‌شده در ستون،
 * هرگز به دستگاه داده نمی‌شود) — اگر کلید یک دستگاه خاص لو برود یا نیاز به چرخش داشته باشد،
 * فقط همان دستگاه (نه کل ناوگان) نیاز به چرخش کلید دارد.
 */
export class DeviceCommandSigningKeys20260101000008 implements MigrationInterface {
  name = "DeviceCommandSigningKeys20260101000008";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TABLE "devices" ADD COLUMN "command_signing_public_key_hex" varchar(64)`,
    );
    await queryRunner.query(
      `ALTER TABLE "devices" ADD COLUMN "command_signing_private_key_encrypted" text`,
    );

    await queryRunner.query(
      `INSERT INTO "migrations" ("timestamp", "name") VALUES (20260101000008, 'DeviceCommandSigningKeys20260101000008')`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "devices" DROP COLUMN "command_signing_private_key_encrypted"`);
    await queryRunner.query(`ALTER TABLE "devices" DROP COLUMN "command_signing_public_key_hex"`);
  }
}
