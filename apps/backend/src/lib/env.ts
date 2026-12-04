/**
 * Backend environment variables. Required ones throw when read and missing; optional
 * ones fall back to the defaults below.
 */

const requiredEnvVars = [
  'NEXT_PUBLIC_SUPABASE_URL',
  'NEXT_PUBLIC_SUPABASE_ANON_KEY',
  'SUPABASE_SERVICE_ROLE_KEY',
  'DATABASE_URL',
] as const;

const optionalEnvVars = {
  NEXT_PUBLIC_APP_URL: 'http://localhost:3000',
  NODE_ENV: 'development',
  DOMAIN: '',
  NEXT_PUBLIC_ALLOWED_ORIGINS: 'http://localhost:3000,http://localhost:3002',
  VAPID_PUBLIC_KEY: '',
  VAPID_PRIVATE_KEY: '',
  VAPID_SUBJECT: 'mailto:hola@rutamigo.com',
  FILES_STORAGE_PATH: '',
  IMAGES_STORAGE_PATH: '',
  SMTP_HOST: '',
  SMTP_PORT: '587',
  SMTP_USER: '',
  SMTP_PASS: '',
  EMAIL_FROM: 'noreply@rutamigo.com',
  EMAIL_FROM_NAME: 'Rutamigo',
  DEEPL_API_KEY: '',
  GOOGLE_TRANSLATE_API_KEY: '',
  DEMO_IMPORT_ENABLED: '',
  DEMO_USER_PASSWORD: '',
} as const;

type RequiredEnvVar = (typeof requiredEnvVars)[number];
type OptionalEnvVar = keyof typeof optionalEnvVars;

export function getMissingEnvVars(): string[] {
  return requiredEnvVars.filter((name) => !process.env[name]);
}

export function getRequiredEnv(key: RequiredEnvVar): string {
  const value = process.env[key];
  if (!value) throw new Error(`Missing required environment variable: ${key}`);
  return value;
}

export function getOptionalEnv(key: OptionalEnvVar): string {
  return process.env[key] || optionalEnvVars[key];
}

export const env = {
  get appUrl(): string {
    return getOptionalEnv('NEXT_PUBLIC_APP_URL').replace(/\/$/, '');
  },
  get domain(): string {
    return getOptionalEnv('DOMAIN');
  },
  get isProduction(): boolean {
    return getOptionalEnv('NODE_ENV') === 'production';
  },
  get allowedOrigins(): string[] {
    return getOptionalEnv('NEXT_PUBLIC_ALLOWED_ORIGINS')
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);
  },
  get vapidPublicKey(): string {
    return getOptionalEnv('VAPID_PUBLIC_KEY');
  },
  get vapidPrivateKey(): string {
    return getOptionalEnv('VAPID_PRIVATE_KEY');
  },
  get vapidSubject(): string {
    return getOptionalEnv('VAPID_SUBJECT');
  },
  get isWebPushConfigured(): boolean {
    return Boolean(this.vapidPublicKey && this.vapidPrivateKey);
  },
  /** Where uploaded files (GPX tracks) are written; empty = <cwd>/public/files. Served as /uploads/files/. */
  get filesStoragePath(): string {
    return getOptionalEnv('FILES_STORAGE_PATH');
  },
  /** Where uploaded photos are written; empty = <cwd>/public/images. Served as /uploads/images/. */
  get imagesStoragePath(): string {
    return getOptionalEnv('IMAGES_STORAGE_PATH');
  },
  get smtpHost(): string {
    return getOptionalEnv('SMTP_HOST');
  },
  get smtpPort(): number {
    return Number(getOptionalEnv('SMTP_PORT')) || 587;
  },
  get smtpUser(): string {
    return getOptionalEnv('SMTP_USER');
  },
  get smtpPass(): string {
    return getOptionalEnv('SMTP_PASS');
  },
  get emailFrom(): string {
    return getOptionalEnv('EMAIL_FROM');
  },
  get emailFromName(): string {
    return getOptionalEnv('EMAIL_FROM_NAME');
  },
  get isEmailConfigured(): boolean {
    return Boolean(this.smtpHost);
  },
  /** DeepL API key (free keys end in `:fx`). Article translation, first choice. */
  get deeplApiKey(): string {
    return getOptionalEnv('DEEPL_API_KEY');
  },
  /** Google Cloud Translation v2 key. Article translation fallback. */
  get googleTranslateApiKey(): string {
    return getOptionalEnv('GOOGLE_TRANSLATE_API_KEY');
  },
  /**
   * `true` only in PRE / local: allows the admin users import (creates real Supabase accounts
   * with @yopmail.com addresses). Off in PRO. docs/features/FEATURE_DEMO_IMPORT.md.
   */
  get demoImportEnabled(): boolean {
    return getOptionalEnv('DEMO_IMPORT_ENABLED') === 'true';
  },
  /** Password of every imported demo account (never in the JSON). */
  get demoUserPassword(): string {
    return getOptionalEnv('DEMO_USER_PASSWORD');
  },
};

export default env;
