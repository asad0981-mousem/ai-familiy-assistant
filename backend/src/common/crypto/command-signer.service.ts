import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import {
  createPrivateKey,
  createPublicKey,
  randomBytes,
  sign as edSign,
  verify as edVerify,
  KeyObject,
} from "crypto";

/**
 * امضای دستورات Device Agent — طبق فصل ۱۶ (Security Architecture).
 * پیاده‌سازی فعلی: Ed25519 (امضای غیرمتقارن واقعی)، نه دیگر HMAC-SHA256 با کلید مشترک.
 *
 * چرا این ارتقا لازم بود (آیتم باز قبلی که این فایل خودش مستند کرده بود): با HMAC، همان کلیدی که
 * سرور برای امضا استفاده می‌کرد باید روی Device Agent هم برای تایید موجود باشد — یعنی هر Device
 * Agent (یا هرکس که APK را Decompile کند) به کلید امضا هم دسترسی داشت و عملاً می‌توانست دستور
 * جعل کند (نبود Non-repudiation). با Ed25519: سرور فقط کلید خصوصی را نگه می‌دارد، و Device Agent
 * فقط کلید عمومی متناظر را دارد (Device Agent کتابخانه net.i2p.crypto:eddsa را برای تایید استفاده
 * می‌کند — جزئیات در device-agent/app/.../security/CommandSigner.kt) — استخراج APK دیگر امکان
 * جعل دستور نمی‌دهد.
 *
 * ارتقای دوم (آیتم باز بعدی که این فایل حل می‌کند): این سرویس دیگر فقط یک جفت کلید سراسری
 * (COMMAND_SIGNING_PRIVATE_KEY_HEX) ندارد؛ `generateKeyPair()` به‌ازای هر دستگاه در زمان
 * Enrollment یک جفت کلید تازه و مستقل تولید می‌کند (DevicesService آن را نگه می‌دارد)، و
 * `sign`/`verify` یک پارامتر اختیاری privateKeyHex/publicKeyHex می‌پذیرند تا با همان کلید
 * اختصاصی دستگاه (نه کلید سراسری پیکربندی‌شده) کار کنند. کلید سراسری پیکربندی‌شده همچنان به‌عنوان
 * Fallback برای سازگاری با کد/تست قدیمی نگه داشته شده، اما مسیر اصلی امضای دستورات واقعی
 * (DevicesService.enqueueSignedCommand) همیشه کلید اختصاصی دستگاه را صریحاً پاس می‌دهد.
 *
 * کلید خصوصی (چه سراسری چه اختصاصی) به‌صورت Seed خام ۳۲ بایتی (۶۴ کاراکتر Hex) نگه‌داری می‌شود،
 * سپس با پیشوند ثابت PKCS8 (طبق RFC 8410، OID 1.3.101.112) به یک KeyObject واقعی Ed25519 تبدیل
 * می‌شود — بدون وابستگی به بسته npm خارجی، چون Node.js از نسخه ۱۲ به بعد Ed25519 را در ماژول
 * crypto خودش پشتیبانی می‌کند.
 *
 * Canonical JSON به‌صورت بازگشتی روی تمام سطوح کلیدها را مرتب می‌کند، نه فقط سطح اول — چون ترتیب
 * کلیدهای داخل payload تودرتو وقتی از ستون jsonb پایگاه‌داده دوباره خوانده می‌شود (نه مستقیم از شیء
 * زمان امضا) تضمینی برای حفظ ترتیب اصلی ندارد.
 */
const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

@Injectable()
export class CommandSignerService {
  private readonly privateKey: KeyObject;
  private readonly publicKey: KeyObject;

  constructor(config: ConfigService) {
    const seedHex = config.get<string>("commandSigning.privateKeyHex") as string;
    this.privateKey = privateKeyFromSeedHex(seedHex);
    this.publicKey = createPublicKey(this.privateKey);
  }

  sign(payload: Record<string, unknown>, privateKeyHexOverride?: string): string {
    const canonical = canonicalize(payload);
    const key = privateKeyHexOverride ? privateKeyFromSeedHex(privateKeyHexOverride) : this.privateKey;
    return edSign(null, Buffer.from(canonical, "utf8"), key).toString("hex");
  }

  verify(payload: Record<string, unknown>, signature: string, publicKeyHexOverride?: string): boolean {
    try {
      const sigBuf = Buffer.from(signature, "hex");
      if (sigBuf.length !== 64) return false; // طول دقیق امضای Ed25519 — رد سریع ورودی جعلی/کوتاه
      const canonical = canonicalize(payload);
      const key = publicKeyHexOverride ? publicKeyFromHex(publicKeyHexOverride) : this.publicKey;
      return edVerify(null, Buffer.from(canonical, "utf8"), key, sigBuf);
    } catch {
      return false; // امضای بدشکل/نامعتبر — بدون پرتاب خطا به فراخوان
    }
  }

  /**
   * کلید عمومی Hex (۳۲ بایت خام) کلید سراسری پیکربندی‌شده — صرفاً برای سازگاری با کد/تست قدیمی
   * نگه داشته شده؛ مسیر اصلی دیگر از این کلید برای دستگاه‌های واقعی استفاده نمی‌کند، هر دستگاه
   * کلید عمومی اختصاصی خودش را دارد (device.commandSigningPublicKeyHex).
   */
  get publicKeyHex(): string {
    return publicKeyToHex(this.publicKey);
  }

  /**
   * تولید یک جفت کلید Ed25519 تازه و کاملاً مستقل — در زمان Enrollment هر دستگاه یک‌بار صدا زده
   * می‌شود. publicKeyHex غیرمحرمانه است (مستقیماً به Device Agent داده می‌شود)؛ privateKeyHex
   * محرمانه است و باید پیش از ذخیره در دیتابیس با FieldEncryptionService رمزنگاری شود — این متد
   * خودش رمزنگاری نمی‌کند، فقط تولید می‌کند.
   */
  generateKeyPair(): { publicKeyHex: string; privateKeyHex: string } {
    const seed = randomBytes(32);
    const privateKeyHex = seed.toString("hex");
    const privateKey = privateKeyFromSeedHex(privateKeyHex);
    const publicKeyHex = publicKeyToHex(createPublicKey(privateKey));
    return { publicKeyHex, privateKeyHex };
  }
}

function publicKeyToHex(publicKey: KeyObject): string {
  const jwk = publicKey.export({ format: "jwk" }) as { x: string };
  return Buffer.from(jwk.x, "base64url").toString("hex");
}

function publicKeyFromHex(publicKeyHex: string): KeyObject {
  if (!/^[0-9a-fA-F]{64}$/.test(publicKeyHex)) {
    throw new Error("کلید عمومی باید دقیقاً ۶۴ کاراکتر Hex (۳۲ بایت خام Ed25519) باشد");
  }
  // DER پیشوند ثابت SPKI برای Ed25519 (RFC 8410، OID 1.3.101.112) + ۳۲ بایت کلید عمومی خام.
  const SPKI_ED25519_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
  const der = Buffer.concat([SPKI_ED25519_PREFIX, Buffer.from(publicKeyHex, "hex")]);
  return createPublicKey({ key: der, format: "der", type: "spki" });
}

function privateKeyFromSeedHex(seedHex: string): KeyObject {
  if (!/^[0-9a-fA-F]{64}$/.test(seedHex)) {
    throw new Error(
      "کلید خصوصی (Seed) باید دقیقاً ۶۴ کاراکتر Hex (۳۲ بایت Seed خام Ed25519) باشد — چه کلید " +
        "سراسری پیکربندی‌شده (COMMAND_SIGNING_PRIVATE_KEY_HEX) چه کلید اختصاصی یک دستگاه",
    );
  }
  const der = Buffer.concat([PKCS8_ED25519_PREFIX, Buffer.from(seedHex, "hex")]);
  return createPrivateKey({ key: der, format: "der", type: "pkcs8" });
}

/**
 * سریالایز Canonical بازگشتی: در هر سطح، کلیدهای شیء به‌صورت الفبایی مرتب می‌شوند؛ آرایه‌ها
 * ترتیب عنصرهای خود را حفظ می‌کنند (معنادار است) اما هر عنصر هم به‌صورت بازگشتی canonical می‌شود.
 * این دقیقاً همان الگوریتمی است که باید در Device Agent (Kotlin) برای تایید محلی امضا پیاده‌سازی شود.
 */
export function canonicalize(value: unknown): string {
  if (value === null || value === undefined) {
    return "null";
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item)).join(",")}]`;
  }
  if (typeof value === "object") {
    const keys = Object.keys(value as Record<string, unknown>).sort();
    const entries = keys.map(
      (key) => `${JSON.stringify(key)}:${canonicalize((value as Record<string, unknown>)[key])}`,
    );
    return `{${entries.join(",")}}`;
  }
  return JSON.stringify(value);
}
