import type { AccessKeyRole, AntiFraudStatus, PunishmentSource, PunishmentType, RpRequestStatus } from '../types';

export function formatDateTime(tsSec: number | null | undefined): string {
  if (!tsSec) return '—';
  const d = new Date(tsSec * 1000);
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDuration(seconds: number | null | undefined): string {
  if (!seconds || seconds <= 0) return 'Бессрочно';
  if (seconds % 86400 === 0) return `${seconds / 86400} д.`;
  if (seconds % 3600 === 0) return `${seconds / 3600} ч.`;
  if (seconds % 60 === 0) return `${seconds / 60} мин.`;
  return `${seconds} сек.`;
}

export function formatCountdown(targetTsSec: number, nowMs: number): string {
  const diff = Math.max(0, Math.ceil(targetTsSec - nowMs / 1000));
  if (diff === 0) return '00:00';
  const mins = Math.floor(diff / 60);
  const secs = diff % 60;
  if (mins >= 60) {
    const hrs = Math.floor(mins / 60);
    const remMin = mins % 60;
    return `${hrs}ч ${String(remMin).padStart(2, '0')}м`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function roleLabel(role: AccessKeyRole | 'master'): string {
  switch (role) {
    case 'moderator':
      return 'Модератор';
    case 'rp_admin':
      return 'РП-админ';
    case 'universal':
      return 'Универсал (Модер + РП)';
    case 'master':
      return 'Владелец (Уровень 2)';
  }
}

export function punishmentTypeLabel(type: PunishmentType): string {
  switch (type) {
    case 'mute':
      return 'Мут';
    case 'warn':
      return 'Варн';
    case 'ban':
      return 'Бан';
    case 'unmute':
      return 'Размут';
    case 'unwarn':
      return 'Снятие варна';
  }
}

export function punishmentSourceLabel(source: PunishmentSource): string {
  switch (source) {
    case 'iris_tg':
      return 'Iris / Telegram';
    case 'bot':
      return 'Команда бота';
    case 'miniapp':
      return 'Mini App';
  }
}

export function antiFraudLabel(status: AntiFraudStatus): { text: string; tone: string } {
  switch (status) {
    case 'pending_10m':
      return { text: 'Проверка 10 мин', tone: 'text-amber-400' };
    case 'verified':
      return { text: 'Засчитан модеру', tone: 'text-emerald-400' };
    case 'rejected_early_unmute':
      return { text: 'Снят <10м (не засчитан)', tone: 'text-red-400' };
    case 'na':
      return { text: 'Внешнее / без зачёта', tone: 'text-slate-400' };
  }
}

export function rpStatusLabel(status: RpRequestStatus): { text: string; tone: string } {
  switch (status) {
    case 'pending':
      return { text: 'На проверке', tone: 'text-amber-400' };
    case 'approved':
      return { text: 'Одобрено', tone: 'text-emerald-400' };
    case 'rejected':
      return { text: 'Отклонено', tone: 'text-red-400' };
  }
}

export function auditActionLabel(action: string): string {
  const map: Record<string, string> = {
    key_generate: 'Создан ключ L1',
    key_revoke: 'Отозван ключ L1',
    key_bound: 'Привязка ключа L1',
    key_hijack_blocked: 'Блокировка чужого ключа',
    l2_login: 'Вход L2',
    l2_login_failed: 'Ошибка входа L2',
    l2_password_claimed: 'Настроен пароль L2',
    mute_issue: 'Выдан мут',
    mute_revoke: 'Снят мут',
    warn_issue: 'Выдан варн',
    warn_revoke: 'Снят варн',
    iris_mute_detected: 'Мут из Iris / TG',
    iris_unmute_detected: 'Размут из Iris / TG',
    iris_ban_detected: 'Бан из Iris / TG',
    mod_rank_promoted: 'Автоповышение модера',
    rp_request_submit: 'Заявка на РП',
    rp_request_approve: 'Одобрение РП',
    rp_request_reject: 'Отклонение РП',
    rp_credit: 'Зачёт РП',
    points_give: 'Выдача баллов',
    points_take: 'Списание баллов',
    buy_rank: 'Покупка должности',
    rank_manual_set: 'Смена ранга (L2)',
    retag_all: 'Синхронизация тегов',
    topic_create: 'Создана тема',
    member_add: 'Добавлен участник',
    admin_on: 'Назначен админ бота',
    admin_off: 'Снят админ бота',
  };
  return map[action] || action;
}

export function isSafeHttpUrl(url: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}
