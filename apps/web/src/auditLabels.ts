export type AuditTone = 'ok' | 'warn' | 'err' | 'muted';

export const AUDIT_ACTION_LABELS: Record<string, string> = {
  'user.register': 'Регистрация',
  'user.login': 'Вход',
  'user.login_failed': 'Неудачный вход',
  'user.logout': 'Выход',
  'user.password_change': 'Смена пароля',
  'user.avatar.update': 'Обновление аватара',
  'user.avatar.delete': 'Удаление аватара',
  'workspace.create': 'Создание организации',
  'workspace.delete': 'Удаление организации',
  'workspace.invite.create': 'Приглашение в организацию',
  'workspace.invite.accept': 'Принятие приглашения',
  'workspace.invite.revoke': 'Отзыв приглашения',
  'workspace.invite.resend': 'Повторная отправка приглашения',
  'workspace.member.role': 'Смена роли участника',
  'workspace.member.remove': 'Удаление участника',
  'vault.create': 'Создание хранилища',
  'vault.sync': 'Синхронизация хранилища',
  'vault.access.update': 'Изменение доступа к хранилищу',
  'vault.remote_disconnect': 'Отключение удалённого репозитория',
  'note.folder_copy': 'Копирование папки',
  'department.create': 'Создание отдела',
  'department.update': 'Изменение отдела',
  'department.delete': 'Удаление отдела',
  'department.member.add': 'Добавление в отдел',
  'department.member.role': 'Смена роли в отделе',
  'department.member.remove': 'Удаление из отдела',
  'system.backup.create': 'Создание резервной копии',
  'system.backup.delete': 'Удаление резервной копии',
  'system.backup.schedule': 'Изменение расписания копий',
  'system.backup.scheduled': 'Резервная копия по расписанию',
  'system.backup.schedule_failed': 'Сбой резервной копии по расписанию',
  'system.mail.update': 'Настройка почты',
  'system.mail.test': 'Тестовое письмо',
  'system.settings.update': 'Изменение настроек системы',
  'system.sessions.revoke': 'Отзыв сессий',
  'system.user.create': 'Создание пользователя',
  'system.user.role': 'Права администратора',
  'system.workspace.delete': 'Удаление организации администратором',
};

export const AUDIT_ACTION_GROUPS: Array<{ value: string; label: string }> = [
  { value: '', label: 'Все события' },
  { value: 'user', label: 'Пользователи' },
  { value: 'workspace', label: 'Организации' },
  { value: 'vault', label: 'Хранилища' },
  { value: 'department', label: 'Отделы' },
  { value: 'note', label: 'Страницы' },
  { value: 'system', label: 'Система' },
];

export function auditLabel(action: string): string {
  return AUDIT_ACTION_LABELS[action] ?? action;
}

export function auditTone(action: string): AuditTone {
  if (action === 'user.login_failed') return 'err';
  if (/failed$/.test(action)) return 'err';
  if (action === 'system.backup.scheduled') return 'ok';
  if (/\.(delete|remove|role|revoke)$/.test(action)) return 'warn';
  if (/\.(create|register|login|accept)$/.test(action)) return 'ok';
  return 'muted';
}
