import { z } from 'zod';
import { query } from './db.js';
import { env } from './env.js';
import { HttpError } from './http.js';
import { writeSystemSetting } from './systemSettings.js';

export const ORGANIZATION_CREATION = ['everyone', 'system_admins'] as const;
export type OrganizationCreation = (typeof ORGANIZATION_CREATION)[number];

export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 64;
export const SESSION_TTL_MIN_DAYS = 1;
export const SESSION_TTL_MAX_DAYS = 365;

const KEYS = {
  allowedDomains: 'registration.allowedDomains',
  organizationCreation: 'organization.creation',
  passwordMinLength: 'security.passwordMinLength',
  sessionTtlDays: 'security.sessionTtlDays',
} as const;

const DOMAIN_RE =
  /^[a-z0-9\u00a1-\uffff]([a-z0-9\u00a1-\uffff-]*[a-z0-9\u00a1-\uffff])?(\.[a-z0-9\u00a1-\uffff]([a-z0-9\u00a1-\uffff-]*[a-z0-9\u00a1-\uffff])?)+$/u;

export type InstanceSettings = {
  registration: { allowedDomains: string[] };
  organizationCreation: OrganizationCreation;
  security: { passwordMinLength: number; sessionTtlDays: number };
};

export const instanceSettingsPatchSchema = z
  .object({
    registration: z
      .object({
        allowedDomains: z.array(z.string()).max(100, 'Слишком много доменов').optional(),
      })
      .strict()
      .optional(),
    organizationCreation: z.enum(ORGANIZATION_CREATION).optional(),
    security: z
      .object({
        passwordMinLength: z
          .number()
          .int()
          .min(PASSWORD_MIN_LENGTH)
          .max(PASSWORD_MAX_LENGTH)
          .optional(),
        sessionTtlDays: z
          .number()
          .int()
          .min(SESSION_TTL_MIN_DAYS)
          .max(SESSION_TTL_MAX_DAYS)
          .optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export type InstanceSettingsPatch = z.infer<typeof instanceSettingsPatchSchema>;

function defaultSessionTtlDays(): number {
  const value = Math.trunc(env.sessionTtlDays);
  if (!Number.isFinite(value)) return 30;
  return Math.min(SESSION_TTL_MAX_DAYS, Math.max(SESSION_TTL_MIN_DAYS, value));
}

export const DEFAULT_INSTANCE_SETTINGS: InstanceSettings = {
  registration: { allowedDomains: [] },
  organizationCreation: 'everyone',
  security: {
    passwordMinLength: PASSWORD_MIN_LENGTH,
    sessionTtlDays: defaultSessionTtlDays(),
  },
};

export function normalizeDomain(value: string): string {
  const domain = value.trim().toLowerCase().replace(/^@+/, '');
  if (
    !domain ||
    domain.length > 253 ||
    !DOMAIN_RE.test(domain)
  ) {
    throw new HttpError(400, `Некорректный домен: ${value.trim() || 'пусто'}`, 'invalid_domain');
  }
  return domain;
}

export function normalizeDomains(values: string[]): string[] {
  const unique: string[] = [];
  for (const value of values) {
    const domain = normalizeDomain(value);
    if (!unique.includes(domain)) unique.push(domain);
  }
  return unique;
}

function storedDomains(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  const domains: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string') continue;
    try {
      const domain = normalizeDomain(item);
      if (!domains.includes(domain)) domains.push(domain);
    } catch {
      // Ignore values that no longer satisfy the domain format.
    }
  }
  return domains;
}

function storedOrganizationCreation(value: unknown): OrganizationCreation {
  return value === 'system_admins' ? 'system_admins' : 'everyone';
}

function storedInteger(value: unknown, min: number, max: number, fallback: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

export async function loadInstanceSettings(): Promise<InstanceSettings> {
  const result = await query<{ key: string; value: unknown }>(
    `select key, value from system_settings where key = any($1::text[])`,
    [Object.values(KEYS)],
  );
  const values = new Map(result.rows.map((row) => [row.key, row.value]));

  return {
    registration: {
      allowedDomains: storedDomains(values.get(KEYS.allowedDomains)),
    },
    organizationCreation: storedOrganizationCreation(values.get(KEYS.organizationCreation)),
    security: {
      passwordMinLength: storedInteger(
        values.get(KEYS.passwordMinLength),
        PASSWORD_MIN_LENGTH,
        PASSWORD_MAX_LENGTH,
        DEFAULT_INSTANCE_SETTINGS.security.passwordMinLength,
      ),
      sessionTtlDays: storedInteger(
        values.get(KEYS.sessionTtlDays),
        SESSION_TTL_MIN_DAYS,
        SESSION_TTL_MAX_DAYS,
        DEFAULT_INSTANCE_SETTINGS.security.sessionTtlDays,
      ),
    },
  };
}

export async function saveInstanceSettings(
  patch: InstanceSettingsPatch,
  updatedBy: string,
): Promise<InstanceSettings> {
  const writes: Promise<unknown>[] = [];

  if (patch.registration?.allowedDomains !== undefined) {
    const allowedDomains = normalizeDomains(patch.registration.allowedDomains);
    writes.push(writeSystemSetting(KEYS.allowedDomains, allowedDomains, updatedBy));
  }
  if (patch.organizationCreation !== undefined) {
    writes.push(
      writeSystemSetting(KEYS.organizationCreation, patch.organizationCreation, updatedBy),
    );
  }
  if (patch.security?.passwordMinLength !== undefined) {
    writes.push(
      writeSystemSetting(KEYS.passwordMinLength, patch.security.passwordMinLength, updatedBy),
    );
  }
  if (patch.security?.sessionTtlDays !== undefined) {
    writes.push(
      writeSystemSetting(KEYS.sessionTtlDays, patch.security.sessionTtlDays, updatedBy),
    );
  }

  await Promise.all(writes);
  return loadInstanceSettings();
}

export function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1).toLowerCase();
}

export function assertRegistrationDomain(email: string, settings: InstanceSettings): void {
  const allowedDomains = settings.registration.allowedDomains;
  if (allowedDomains.length === 0) return;
  if (!allowedDomains.includes(emailDomain(email))) {
    throw new HttpError(
      403,
      'Регистрация с этим доменом почты закрыта. Обратитесь к администратору Vault.',
      'registration_domain_closed',
    );
  }
}

export function registrationDomainHint(settings: InstanceSettings): string | null {
  const domains = settings.registration.allowedDomains;
  if (domains.length === 0) return null;
  if (domains.length === 1) return domains[0];
  return `${domains[0]} и ещё ${domains.length - 1}`;
}

export function assertPasswordLength(
  password: string,
  settings: InstanceSettings,
  message = `Пароль должен быть не короче ${settings.security.passwordMinLength} символов`,
): void {
  if (password.length < settings.security.passwordMinLength) {
    throw new HttpError(400, message, 'password_too_short');
  }
}

export function publicInstanceInfo(settings: InstanceSettings) {
  return {
    registration: {
      enabled: true,
      domainHint: registrationDomainHint(settings),
    },
    passwordMinLength: settings.security.passwordMinLength,
  };
}

export async function sessionTtlDays(): Promise<number> {
  try {
    const settings = await loadInstanceSettings();
    return settings.security.sessionTtlDays;
  } catch {
    return defaultSessionTtlDays();
  }
}
