import { Column, Entity, Index, JoinColumn, ManyToOne } from "typeorm";
import { Exclude } from "class-transformer";
import { BaseEntity } from "../../../common/entities/base.entity";
import { Family } from "../../family/entities/family.entity";
import { User } from "../../users/entities/user.entity";

export enum DevicePlatform {
  ANDROID = "android",
}

export enum DeviceManagementMode {
  STANDARD = "standard",
  DEVICE_OWNER = "device_owner",
}

export enum DeviceStatus {
  PENDING_ENROLLMENT = "pending_enrollment",
  ACTIVE = "active",
  OFFLINE = "offline",
  REVOKED = "revoked",
}

/**
 * دستگاه کودک که Device Agent روی آن نصب است — طبق فصل ۸/۹/۱۱ Blueprint نهایی.
 * managementMode تصمیم معماری حیاتی را حمل می‌کند: Standard Mode (نصب جانبی، بدون Device Owner)
 * در برابر Device Owner Mode (DevicePolicyManager کامل، محدود به محدودیت Allowlist اندروید ۱۶ —
 * External Constraint مستندشده در فاز ۴ و تکرار در فصل ۱۱ Blueprint نهایی).
 */
@Entity({ name: "devices" })
@Index(["familyId", "childId"])
export class Device extends BaseEntity {
  @Column({ name: "family_id" })
  familyId!: string;

  @ManyToOne(() => Family, { onDelete: "CASCADE" })
  @JoinColumn({ name: "family_id" })
  family!: Family;

  @Column({ name: "child_id" })
  childId!: string;

  @ManyToOne(() => User, { onDelete: "CASCADE" })
  @JoinColumn({ name: "child_id" })
  child!: User;

  @Column({ name: "platform", type: "enum", enum: DevicePlatform, default: DevicePlatform.ANDROID })
  platform!: DevicePlatform;

  @Column({
    name: "management_mode",
    type: "enum",
    enum: DeviceManagementMode,
    default: DeviceManagementMode.STANDARD,
  })
  managementMode!: DeviceManagementMode;

  @Column({ name: "status", type: "enum", enum: DeviceStatus, default: DeviceStatus.PENDING_ENROLLMENT })
  status!: DeviceStatus;

  @Column({ name: "model", type: "varchar", length: 120, nullable: true })
  model?: string | null;

  @Column({ name: "os_version", type: "varchar", length: 40, nullable: true })
  osVersion?: string | null;

  @Column({ name: "agent_version", type: "varchar", length: 40, nullable: true })
  agentVersion?: string | null;

  /**
   * ستون رزروشده برای آینده — جهت متفاوت از command_signing_public_key_hex زیر: اگر روزی خود
   * دستگاه کلید Ed25519 مستقلی برای امضای گزارش‌های Device→Server تولید کند (نه دستورات
   * Server→Device، که جهتی است که command_signing_public_key_hex/_private_key_encrypted پوشش
   * می‌دهند). توضیح صادقانه: این ستون فعلاً توسط هیچ سرویسی خوانده/نوشته نمی‌شود — فقط از dto
   * هنگام enroll پر می‌شود، بدون مصرف واقعی در جایی دیگر.
   */
  @Column({ name: "device_public_key", type: "text", nullable: true })
  devicePublicKey?: string | null;

  /** سری که با هر enrollment جدید افزایش می‌یابد — برای باطل‌کردن توکن‌های enrollment قدیمی. */
  @Column({ name: "enrollment_secret_hash", type: "varchar", length: 255, nullable: true })
  enrollmentSecretHash?: string | null;

  @Column({ name: "last_seen_at", type: "timestamptz", nullable: true })
  lastSeenAt?: Date | null;

  /**
   * توکن ثبت‌نام FCM دستگاه — فقط خود Device Agent (بعد از خواندن واقعی از Firebase SDK) آن را با
   * PATCH /devices/fcm-token گزارش می‌دهد. استفاده: ابلاغ فوری «همین الان Poll کن» به دستگاه به‌جای
   * انتظار تا ۱۵ دقیقه بعدی CommandPollWorker — صرفاً بهینه‌سازی تاخیر، نه جایگزین Outbox Pull
   * Pattern (قابلیت اطمینان همچنان از همان Pull می‌آید، نه از رسیدن تضمینی Push).
   */
  @Column({ name: "fcm_token", type: "varchar", length: 255, nullable: true })
  fcmToken?: string | null;

  /**
   * کلید عمومی Ed25519 **اختصاصی همین دستگاه** (نه سراسری) — در زمان Enrollment توسط
   * CommandSignerService.generateKeyPair() تولید می‌شود. غیرمحرمانه؛ Device Agent آن را از
   * GET /devices/me می‌خواند و برای تایید محلی امضای دستورات استفاده می‌کند (جایگزین کلید عمومی
   * سراسری قبلی که در Build-Time باخته می‌شد). چرخش کلید یک دستگاه مشکوک/لو‌رفته، بدون نیاز به
   * Build/توزیع مجدد APK برای بقیه دستگاه‌ها، همینجا ممکن است.
   */
  @Column({ name: "command_signing_public_key_hex", type: "varchar", length: 64, nullable: true })
  commandSigningPublicKeyHex?: string | null;

  /**
   * کلید خصوصی Ed25519 اختصاصی همین دستگاه — محرمانه، با AES-256-GCM (FieldEncryptionService)
   * رمزنگاری‌شده در همین ستون ذخیره می‌شود و هرگز به Device Agent داده نمی‌شود؛ فقط
   * DevicesService برای امضای دستورات همین دستگاه آن را رمزگشایی می‌کند. @Exclude تضمین می‌کند
   * حتی اگر یک‌جا به‌اشتباه کل Entity را در پاسخ API برگردانیم، این فیلد (رمزنگاری‌شده) هرگز
   * سریالایز نشود.
   */
  @Exclude()
  @Column({ name: "command_signing_private_key_encrypted", type: "text", nullable: true })
  commandSigningPrivateKeyEncrypted?: string | null;
}
