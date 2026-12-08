import nodemailer from 'nodemailer';
import { z } from 'zod';
import { decryptSecret, encryptSecret } from './crypto.js';
import { HttpError } from './http.js';
import { readSystemSetting, writeSystemSetting } from './systemSettings.js';

const MAIL_SETTINGS_KEY = 'mail.smtp';

export const mailSettingsSchema = z.object({
  host: z.string().trim().min(1, 'Укажите SMTP-сервер').max(255),
  port: z.number().int().min(1).max(65_535),
  secure: z.boolean(),
  username: z.string().trim().max(255),
  fromName: z.string().trim().max(120),
  fromAddress: z.string().trim().email('Укажите корректный адрес отправителя').max(254),
});

export const mailSettingsPatchSchema = mailSettingsSchema.extend({
  password: z.string().max(500).optional(),
});

export type MailSettings = z.infer<typeof mailSettingsSchema>;
export type MailSettingsPatch = z.infer<typeof mailSettingsPatchSchema>;

export type MailSettingsView = MailSettings & {
  hasPassword: boolean;
  updatedAt: string | null;
};

type StoredMailSettings = MailSettings & {
  passwordEncrypted?: string | null;
};

export const DEFAULT_MAIL_SETTINGS: MailSettings = {
  host: '',
  port: 587,
  secure: false,
  username: '',
  fromName: 'Vault',
  fromAddress: '',
};

function normalizeStored(value: unknown): StoredMailSettings {
  const source = (value ?? {}) as Partial<StoredMailSettings>;
  const parsed = mailSettingsSchema.safeParse({
    host: source.host ?? DEFAULT_MAIL_SETTINGS.host,
    port: source.port ?? DEFAULT_MAIL_SETTINGS.port,
    secure: source.secure ?? DEFAULT_MAIL_SETTINGS.secure,
    username: source.username ?? DEFAULT_MAIL_SETTINGS.username,
    fromName: source.fromName ?? DEFAULT_MAIL_SETTINGS.fromName,
    fromAddress: source.fromAddress ?? DEFAULT_MAIL_SETTINGS.fromAddress,
  });
  return {
    ...(parsed.success ? parsed.data : DEFAULT_MAIL_SETTINGS),
    passwordEncrypted:
      typeof source.passwordEncrypted === 'string' ? source.passwordEncrypted : null,
  };
}

async function readStored(): Promise<{
  settings: StoredMailSettings;
  updatedAt: string | null;
}> {
  const row = await readSystemSetting(MAIL_SETTINGS_KEY);
  return {
    settings: normalizeStored(row?.value),
    updatedAt: row?.updatedAt ?? null,
  };
}

function toView(settings: StoredMailSettings, updatedAt: string | null): MailSettingsView {
  const { passwordEncrypted, ...publicSettings } = settings;
  return {
    ...publicSettings,
    hasPassword: Boolean(passwordEncrypted),
    updatedAt,
  };
}

export async function getMailSettings(): Promise<MailSettingsView> {
  const { settings, updatedAt } = await readStored();
  return toView(settings, updatedAt);
}

export async function saveMailSettings(
  patch: MailSettingsPatch,
  updatedBy: string,
): Promise<MailSettingsView> {
  const { settings } = await readStored();
  const next: StoredMailSettings = {
    host: patch.host,
    port: patch.port,
    secure: patch.secure,
    username: patch.username,
    fromName: patch.fromName,
    fromAddress: patch.fromAddress,
    passwordEncrypted: settings.passwordEncrypted ?? null,
  };

  if (patch.password !== undefined && patch.password !== '') {
    next.passwordEncrypted = encryptSecret(patch.password);
  }

  const saved = await writeSystemSetting(MAIL_SETTINGS_KEY, next, updatedBy);
  return toView(next, saved.updatedAt);
}

function mailTransport(settings: StoredMailSettings) {
  const password = decryptSecret(settings.passwordEncrypted ?? null);
  if (settings.username && !password) {
    throw new HttpError(
      400,
      'Укажите пароль SMTP или очистите имя пользователя',
      'mail_password_required',
    );
  }

  return nodemailer.createTransport({
    host: settings.host,
    port: settings.port,
    secure: settings.secure,
    requireTLS: !settings.secure,
    auth: settings.username ? { user: settings.username, pass: password ?? '' } : undefined,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
    tls: { minVersion: 'TLSv1.2' },
  });
}

export async function sendTestMail(to: string): Promise<void> {
  const { settings } = await readStored();
  if (!settings.host || !settings.fromAddress) {
    throw new HttpError(400, 'Сначала сохраните настройки почты', 'mail_not_configured');
  }

  const transport = mailTransport(settings);
  try {
    await transport.sendMail({
      from: settings.fromName
        ? { name: settings.fromName, address: settings.fromAddress }
        : settings.fromAddress,
      to,
      subject: 'Проверка почты Vault',
      text: [
        'Это тестовое письмо из Vault.',
        'Если вы его получили, SMTP-настройки работают.',
        '',
        `Сервер: ${settings.host}:${settings.port}`,
        `Отправитель: ${settings.fromAddress}`,
      ].join('\n'),
    });
  } catch (error) {
    throw new HttpError(
      502,
      `Не удалось отправить письмо: ${(error as Error).message}`,
      'mail_send_failed',
    );
  } finally {
    transport.close();
  }
}
