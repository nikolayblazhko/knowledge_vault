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

export const ROLE_MAIL_LABELS: Record<string, string> = {
  admin: 'Администратор',
  editor: 'Редактор',
  viewer: 'Читатель',
  head: 'Руководитель отдела',
  commenter: 'Комментатор',
};

export type InvitationMailScope = {
  kind: 'department' | 'vault';
  name: string;
};

export type InvitationMailInput = {
  to: string;
  workspaceName: string;
  inviterName: string;
  role: string;
  link: string;
  expiresAt: Date;
  scope?: InvitationMailScope;
};

export type MailDelivery =
  | { sent: true }
  | { sent: false; reason: 'not_configured' }
  | { sent: false; reason: 'failed'; error: string };

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatExpiry(date: Date): string {
  return new Intl.DateTimeFormat('ru-RU', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'Europe/Moscow',
  }).format(date);
}

export function invitationMail(input: InvitationMailInput): {
  subject: string;
  text: string;
  html: string;
} {
  const role = ROLE_MAIL_LABELS[input.role] ?? input.role;
  const expires = formatExpiry(input.expiresAt);
  const target = input.scope
    ? input.scope.kind === 'department'
      ? `отдел «${input.scope.name}» организации «${input.workspaceName}»`
      : `репозиторий «${input.scope.name}» организации «${input.workspaceName}»`
    : `организацию «${input.workspaceName}»`;
  const subject = input.scope
    ? `Приглашение в ${input.scope.kind === 'department' ? 'отдел' : 'репозиторий'} «${input.scope.name}» — ${input.workspaceName}`
    : `Приглашение в организацию «${input.workspaceName}»`;

  const text = [
    `${input.inviterName} приглашает вас в ${target} в Vault.`,
    '',
    `Роль: ${role}`,
    `Ссылка: ${input.link}`,
    '',
    `Ссылка действует до ${expires} (МСК) и срабатывает один раз.`,
    'Если вы не ожидали это письмо, просто проигнорируйте его.',
  ].join('\n');

  const html = [
    '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;',
    'font-size:15px;line-height:1.6;color:#1f2933;max-width:520px">',
    `<p><strong>${escapeHtml(input.inviterName)}</strong> приглашает вас в`,
    ` ${escapeHtml(target)} в Vault.</p>`,
    `<p>Роль: <strong>${escapeHtml(role)}</strong></p>`,
    `<p><a href="${escapeHtml(input.link)}"`,
    ' style="display:inline-block;padding:10px 18px;border-radius:8px;',
    'background:#0f766e;color:#ffffff;text-decoration:none">Принять приглашение</a></p>',
    `<p style="color:#52606d;font-size:13px">Ссылка действует до ${escapeHtml(expires)} (МСК)`,
    ' и срабатывает один раз. Если вы не ожидали это письмо, просто проигнорируйте его.</p>',
    '</div>',
  ].join('');

  return { subject, text, html };
}

/** Sends an invitation email. Never throws: the caller keeps the link as a fallback. */
export async function sendInvitationMail(input: InvitationMailInput): Promise<MailDelivery> {
  const { settings } = await readStored();
  if (!settings.host || !settings.fromAddress) {
    return { sent: false, reason: 'not_configured' };
  }

  let transport: ReturnType<typeof nodemailer.createTransport> | null = null;
  try {
    transport = mailTransport(settings);
    const message = invitationMail(input);
    await transport.sendMail({
      from: settings.fromName
        ? { name: settings.fromName, address: settings.fromAddress }
        : settings.fromAddress,
      to: input.to,
      subject: message.subject,
      text: message.text,
      html: message.html,
    });
    return { sent: true };
  } catch (error) {
    return { sent: false, reason: 'failed', error: (error as Error).message };
  } finally {
    transport?.close();
  }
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
