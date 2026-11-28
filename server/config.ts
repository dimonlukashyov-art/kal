import dotenv from 'dotenv';

dotenv.config();

export interface HostRankDef {
  rank: number;
  title: string;
  cost: number;
  tag: string;
}

export interface ModRankDef {
  rank: number;
  title: string;
  neededMutes: number;
}

export const HOST_RANKS: HostRankDef[] = [
  { rank: 1, title: 'Младший проводящий', cost: 30, tag: 'Мл.проводящий' },
  { rank: 2, title: 'Проводящий', cost: 60, tag: 'Проводящий' },
  { rank: 3, title: 'Ст.проводящий', cost: 100, tag: 'Ст.проводящий' },
  { rank: 4, title: 'Гл.проводящий', cost: 170, tag: 'Гл.проводящий' },
];

export const MOD_RANKS: ModRankDef[] = [
  { rank: 1, title: 'Мл.модер', neededMutes: 20 },
  { rank: 2, title: 'Модер', neededMutes: 35 },
  { rank: 3, title: 'Ст.модер', neededMutes: 50 },
  { rank: 4, title: 'Гл.модер', neededMutes: 70 },
];

export const MAX_POINTS_PER_OPERATION = 1_000_000;
export const DEFAULT_MUTE_SECONDS = 3600;
export const MIN_MUTE_SECONDS = 300; // 5 минут минимум (антифрод)
export const MAX_MUTE_SECONDS = 365 * 86400; // 365 дней максимум (избегаем вечного мута на >= 366 д. в Telegram)
export const ANTI_FRAUD_HOLD_SECONDS = 600; // 10 минут без досрочного размута для зачёта модератору
export const MAX_TOPIC_NAME = 128;

const rawChatId = Number(process.env.ALLOWED_CHAT_ID || '-1003993067296');
export const ALLOWED_CHAT_ID = Number.isFinite(rawChatId) ? rawChatId : -1003993067296;
export const OWNER_USERNAME = (process.env.OWNER_USERNAME || 'leonidkonev').replace(/^@/, '').toLowerCase();
export const TELEGRAM_BOT_TOKEN = (process.env.TELEGRAM_BOT_TOKEN || process.env.BOT_TOKEN || '').trim();
export const ADMIN_L2_PASSWORD = (process.env.ADMIN_L2_PASSWORD || '').trim();
export const AUTO_PROMOTE = !['0', 'false', 'no', 'off', ''].includes(
  (process.env.AUTO_PROMOTE ?? '1').trim().toLowerCase()
);
export const DB_PATH = (process.env.DB_PATH || 'bot.db').trim();
export const APP_URL = (process.env.APP_URL || '').trim();
export const PORT = Number(process.env.PORT || 3000);
