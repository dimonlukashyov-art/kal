import {
  ALLOWED_CHAT_ID,
  ANTI_FRAUD_HOLD_SECONDS,
  APP_URL,
  AUTO_PROMOTE,
  DEFAULT_MUTE_SECONDS,
  HOST_RANKS,
  MAX_MUTE_SECONDS,
  MAX_TOPIC_NAME,
  MIN_MUTE_SECONDS,
  MOD_RANKS,
  OWNER_USERNAME,
  TELEGRAM_BOT_TOKEN,
} from './config.js';
import { AppError, formatUserLabel, nowSec, RPDatabase } from './db.js';
import type { MemberUser } from '../src/types.js';

interface TgUser {
  id: number;
  is_bot?: boolean;
  first_name?: string;
  last_name?: string;
  username?: string;
}

interface TgChat {
  id: number;
  type: 'private' | 'group' | 'supergroup' | 'channel';
  title?: string;
  username?: string;
}

interface TgMessageEntity {
  type: string;
  offset: number;
  length: number;
  user?: TgUser;
}

interface TgMessage {
  message_id: number;
  message_thread_id?: number;
  is_topic_message?: boolean;
  from?: TgUser;
  chat: TgChat;
  text?: string;
  entities?: TgMessageEntity[];
  reply_to_message?: TgMessage & { forum_topic_created?: unknown };
  forum_topic_created?: unknown;
}

interface TgChatMember {
  status: 'creator' | 'administrator' | 'member' | 'restricted' | 'left' | 'kicked';
  user: TgUser;
  can_be_edited?: boolean;
  can_promote_members?: boolean;
  can_restrict_members?: boolean;
  can_manage_topics?: boolean;
  can_send_messages?: boolean;
  until_date?: number;
}

interface TgChatMemberUpdated {
  chat: TgChat;
  from: TgUser;
  date: number;
  old_chat_member: TgChatMember;
  new_chat_member: TgChatMember;
}

interface TgUpdate {
  update_id: number;
  message?: TgMessage;
  my_chat_member?: TgChatMemberUpdated;
  chat_member?: TgChatMemberUpdated;
}

function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function tgFullName(u?: TgUser): string {
  if (!u) return '';
  return [u.first_name, u.last_name].filter(Boolean).join(' ').trim();
}

export function formatDurationRu(seconds: number): string {
  if (seconds % 86400 === 0) return `${seconds / 86400} д.`;
  if (seconds % 3600 === 0) return `${seconds / 3600} ч.`;
  if (seconds % 60 === 0) return `${seconds / 60} мин.`;
  return `${seconds} сек.`;
}

const USERNAME_RE = /(?<![A-Za-z0-9_])@([A-Za-z0-9_]{3,32})/;

const UNIT_SECONDS: Record<string, number> = {
  с: 1,
  сек: 1,
  s: 1,
  м: 60,
  мин: 60,
  m: 60,
  ч: 3600,
  час: 3600,
  h: 3600,
  д: 86400,
  дн: 86400,
  дней: 86400,
  d: 86400,
  н: 604800,
  нед: 604800,
  w: 604800,
};

const DURATION_RE = /(?:^|\s)(-?\d{1,6})\s*(с|сек|s|м|мин|m|ч|час|h|д|дн|дней|d|н|нед|w)?(?=\s|$)/i;

const COMMAND_PATTERNS: Array<{ name: string; re: RegExp }> = [
  { name: 'give', re: /^!(?:передать|выдать)\s+балл(?:ы|ов|а)?(?:\s+([\s\S]*))?$/i },
  { name: 'rp', re: /^!засчитать\s+рп(?:\s+([\s\S]*))?$/i },
  { name: 'take', re: /^!(?:забрать|списать)\s+балл(?:ы|ов|а)?(?:\s+([\s\S]*))?$/i },
  { name: 'buy', re: /^!купить\s+должность\s*$/i },
  { name: 'unadmin', re: /^!снять\s+админа?(?:\s+([\s\S]*))?$/i },
  { name: 'admins', re: /^!админы\s*$/i },
  { name: 'admin', re: /^!админ(?:\s+([\s\S]*))?$/i },
  { name: 'unwarn', re: /^!снять\s+варн(?:\s+([\s\S]*))?$/i },
  { name: 'warns', re: /^!варны(?:\s+([\s\S]*))?$/i },
  { name: 'warn', re: /^!варн(?:\s+([\s\S]*))?$/i },
  { name: 'history', re: /^!история(?:\s+([\s\S]*))?$/i },
  { name: 'unmute', re: /^!(?:размут|снять\s*мут)(?:\s+([\s\S]*))?$/i },
  { name: 'mute', re: /^!мут(?:\s+([\s\S]*))?$/i },
  { name: 'topic_close', re: /^!закрыть\s+тему\s*$/i },
  { name: 'topic_open', re: /^!открыть\s+тему\s*$/i },
  { name: 'topic_new', re: /^!тема(?:\s+([\s\S]*))?$/i },
  { name: 'tag', re: /^!т[еэ]г(?:\s+([\s\S]*))?$/i },
  { name: 'balance', re: /^!баллы(?:\s+([\s\S]*))?$/i },
  { name: 'top', re: /^!топ\s*$/i },
  { name: 'ranks', re: /^!должности\s*$/i },
  { name: 'help', re: /^(?:!(?:помощь|help|старт|start)|\/start(?:@\w+)?)\s*$/i },
];

const TAG_NOTES: Record<string, string> = {
  bot_not_admin: 'Тег пока не выдан: бот не админ группы. Когда выдашь права, напиши !тег.',
  no_promote_right: 'Тег не выдан: у бота нет права «Назначение администраторов».',
  not_editable: 'Тег не выдан: это админ, чей титул бот изменить не может.',
  chat_owner: 'Создателю чата титул изменить нельзя.',
  not_admin: 'Тег не выдан: автоматическая выдача админ-прав отключена (AUTO_PROMOTE=0).',
  bot_disabled: 'Бот не подключён (не задан TELEGRAM_BOT_TOKEN).',
};

export function tagNoteText(status: string): string {
  if (status === 'ok' || status === 'no_title' || status === 'not_member') return '';
  if (status.startsWith('error:')) return `Тег не выдан: ${escapeHtml(status.slice(6))}`;
  return TAG_NOTES[status] || '';
}

export class TelegramBotEngine {
  private db: RPDatabase;
  private token: string;
  private running = false;
  private pollOffset = 0;
  private botId: number | null = null;
  private botUsername: string | null = null;
  private recentBotActions = new Map<string, number>();
  private antiFraudTimer: ReturnType<typeof setInterval> | null = null;

  constructor(db: RPDatabase, token = TELEGRAM_BOT_TOKEN) {
    this.db = db;
    this.token = token.trim();
  }

  getStatus(): { configured: boolean; username: string | null; pollingActive: boolean } {
    return {
      configured: this.token.length > 0,
      username: this.botUsername,
      pollingActive: this.running && this.botId !== null,
    };
  }

  private markBotAction(kind: string, targetId: number): void {
    const key = `${kind}:${targetId}`;
    this.recentBotActions.set(key, Date.now());
  }

  private wasRecentBotAction(kind: string, targetId: number): boolean {
    const key = `${kind}:${targetId}`;
    const ts = this.recentBotActions.get(key);
    if (!ts) return false;
    if (Date.now() - ts < 15_000) {
      this.recentBotActions.delete(key);
      return true;
    }
    this.recentBotActions.delete(key);
    return false;
  }

  async callApi<T>(method: string, payload: Record<string, unknown> = {}): Promise<T> {
    if (!this.token) {
      throw new AppError('TELEGRAM_BOT_TOKEN не задан в переменных окружения.', 503);
    }
    const res = await fetch(`https://api.telegram.org/bot${this.token}/${method}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const data = (await res.json()) as { ok: boolean; result?: T; description?: string; error_code?: number };
    if (!data.ok) {
      throw new Error(data.description || `Telegram API error (${data.error_code || res.status})`);
    }
    return data.result as T;
  }

  async start(): Promise<void> {
    // Запускаем фоновую проверку антифрода (каждые 30 секунд) независимо от статуса бота
    this.antiFraudTimer = setInterval(() => {
      void this.runAntiFraudSweep();
    }, 30_000);

    if (!this.token) {
      console.log('[RP Bot] TELEGRAM_BOT_TOKEN не задан — бот в режиме ожидания, веб-приложение и API работают.');
      return;
    }

    try {
      const me = await this.callApi<TgUser>('getMe');
      this.botId = me.id;
      this.botUsername = me.username || null;
      this.running = true;
      console.log(`[RP Bot] Подключён как @${this.botUsername} (группа ${ALLOWED_CHAT_ID})`);
      void this.pollLoop();
    } catch (err) {
      console.error('[RP Bot] Не удалось подключиться к Telegram Bot API (проверьте токен):', err instanceof Error ? err.message : err);
    }
  }

  stop(): void {
    this.running = false;
    if (this.antiFraudTimer) {
      clearInterval(this.antiFraudTimer);
      this.antiFraudTimer = null;
    }
  }

  private async runAntiFraudSweep(): Promise<void> {
    try {
      const promotions = this.db.reconcileAntiFraudMutes();
      for (const item of promotions) {
        if (item.promotedTitle && this.running) {
          const tagStatus = await this.applyTag(ALLOWED_CHAT_ID, item.moderator);
          const note = tagNoteText(tagStatus);
          const msg =
            `<b>${escapeHtml(formatUserLabel(item.moderator))}</b> получает должность модератора ` +
            `<b>${escapeHtml(item.promotedTitle)}</b> (${item.moderator.mutes} подтверждённых мутов)!` +
            (note ? `\n${note}` : '');
          await this.sendMessage(ALLOWED_CHAT_ID, msg).catch(() => {});
        }
      }
    } catch (err) {
      console.error('[AntiFraud] Sweep error:', err);
    }
  }

  private async pollLoop(): Promise<void> {
    // Сбрасываем старые апдейты при старте
    try {
      const initial = await this.callApi<TgUpdate[]>('getUpdates', {
        offset: -1,
        limit: 1,
        timeout: 0,
        allowed_updates: ['message', 'my_chat_member', 'chat_member'],
      });
      if (initial.length > 0) {
        this.pollOffset = initial[initial.length - 1].update_id + 1;
      }
    } catch {
      // ignore
    }

    while (this.running) {
      try {
        const updates = await this.callApi<TgUpdate[]>('getUpdates', {
          offset: this.pollOffset,
          timeout: 25,
          allowed_updates: ['message', 'my_chat_member', 'chat_member'],
        });
        for (const update of updates) {
          this.pollOffset = update.update_id + 1;
          await this.handleUpdate(update);
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg.includes('Unauthorized') || msg.includes('Conflict')) {
          console.error('[RP Bot] Критическая ошибка polling:', msg);
          this.running = false;
          break;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
    }
  }

  // ----- Public Telegram Actions (used by both Bot commands & Express API) -----

  async sendMessage(chatId: number, htmlText: string, extra: Record<string, unknown> = {}): Promise<void> {
    if (!this.token) return;
    await this.callApi('sendMessage', {
      chat_id: chatId,
      text: htmlText,
      parse_mode: 'HTML',
      disable_web_page_preview: true,
      ...extra,
    });
  }

  async replyMessage(message: TgMessage, htmlText: string, extra: Record<string, unknown> = {}): Promise<void> {
    try {
      await this.sendMessage(message.chat.id, htmlText, {
        reply_to_message_id: message.message_id,
        ...(message.is_topic_message && message.message_thread_id
          ? { message_thread_id: message.message_thread_id }
          : {}),
        ...extra,
      });
    } catch (err) {
      console.warn('[RP Bot] replyMessage failed:', err instanceof Error ? err.message : err);
    }
  }

  /**
   * Исправлено: проверяет КОНКРЕТНОЕ право администратора Telegram (can_restrict_members / can_manage_topics),
   * а не просто статус ADMINISTRATOR — поэтому покупка должности (тега) НЕ даёт прав модератора!
   */
  async hasChatModerationRight(chatId: number, userId: number, right: 'restrict' | 'topics'): Promise<boolean> {
    if (!this.token) return false;
    try {
      const member = await this.callApi<TgChatMember>('getChatMember', { chat_id: chatId, user_id: userId });
      if (member.status === 'creator') return true;
      if (member.status !== 'administrator') return false;
      return right === 'restrict' ? Boolean(member.can_restrict_members) : Boolean(member.can_manage_topics);
    } catch {
      return false;
    }
  }

  async isRealChatModeratorOrOwner(chatId: number, userId: number): Promise<boolean> {
    if (!this.token) return false;
    try {
      const member = await this.callApi<TgChatMember>('getChatMember', { chat_id: chatId, user_id: userId });
      if (member.status === 'creator') return true;
      if (member.status !== 'administrator') return false;
      // Реальный админ чата, а не участник с декоративным тегом (у которого только can_invite_users)
      return Boolean(member.can_restrict_members || member.can_promote_members || member.can_manage_topics);
    } catch {
      return false;
    }
  }

  async applyTag(chatId: number, user: MemberUser): Promise<string> {
    const title = user.tagTitle;
    if (!title) return 'no_title';
    if (!this.token || !this.botId) return 'bot_disabled';

    try {
      const me = await this.callApi<TgChatMember>('getChatMember', { chat_id: chatId, user_id: this.botId });
      if (me.status !== 'administrator') return 'bot_not_admin';

      const member = await this.callApi<TgChatMember>('getChatMember', { chat_id: chatId, user_id: user.userId });
      if (member.status === 'creator') return 'chat_owner';
      if (member.status === 'left' || member.status === 'kicked') return 'not_member';

      if (member.status === 'administrator') {
        if (!member.can_be_edited) return 'not_editable';
      } else {
        if (!AUTO_PROMOTE) return 'not_admin';
        if (!me.can_promote_members) return 'no_promote_right';
        // Минимальное безопасное право только для установки титула
        await this.callApi('promoteChatMember', {
          chat_id: chatId,
          user_id: user.userId,
          can_invite_users: true,
        });
      }

      await this.callApi('setChatAdministratorCustomTitle', {
        chat_id: chatId,
        user_id: user.userId,
        custom_title: title,
      });
      return 'ok';
    } catch (err) {
      return `error:${err instanceof Error ? err.message : String(err)}`;
    }
  }

  async retagChat(chatId: number): Promise<{ given: number; total: number }> {
    const ranked = this.db.getRankedUsers();
    let given = 0;
    for (const user of ranked) {
      const status = await this.applyTag(chatId, user);
      if (status === 'ok') given += 1;
      if (status === 'bot_not_admin' || status === 'no_promote_right' || status === 'bot_disabled') {
        break;
      }
      await new Promise((r) => setTimeout(r, 450));
    }
    return { given, total: ranked.length };
  }

  /**
   * Выдаёт мут в Telegram группе. Если у цели есть только декоративный тег (can_be_edited && !can_restrict_members),
   * бот аккуратно снимает декоративную админку перед мутом, чтобы покупной тег не давал иммунитет к муту!
   */
  async restrictInTelegram(chatId: number, targetId: number, durationSec: number): Promise<{ telegramApplied: boolean; note?: string }> {
    if (!this.token) {
      return { telegramApplied: false, note: 'TELEGRAM_BOT_TOKEN не задан — мут записан в базу Mini App.' };
    }
    const clampedSec = Math.max(MIN_MUTE_SECONDS, Math.min(durationSec, MAX_MUTE_SECONDS));
    const untilDate = nowSec() + clampedSec;

    try {
      const member = await this.callApi<TgChatMember>('getChatMember', { chat_id: chatId, user_id: targetId });
      if (member.status === 'creator') {
        throw new AppError('Нельзя замутить создателя чата.', 403);
      }
      if (member.status === 'administrator') {
        if (member.can_restrict_members || member.can_promote_members || !member.can_be_edited) {
          throw new AppError('Нельзя замутить реального администратора чата.', 403);
        }
        // Снимаем декоративный тег, чтобы покупная должность не давала иммунитет от мута
        await this.callApi('promoteChatMember', {
          chat_id: chatId,
          user_id: targetId,
          can_manage_chat: false,
          can_invite_users: false,
          can_delete_messages: false,
          can_restrict_members: false,
          can_promote_members: false,
          can_change_info: false,
          can_pin_messages: false,
          can_manage_topics: false,
        });
      }

      this.markBotAction('mute', targetId);
      await this.callApi('restrictChatMember', {
        chat_id: chatId,
        user_id: targetId,
        permissions: {
          can_send_messages: false,
          can_send_audios: false,
          can_send_documents: false,
          can_send_photos: false,
          can_send_videos: false,
          can_send_video_notes: false,
          can_send_voice_notes: false,
          can_send_polls: false,
          can_send_other_messages: false,
          can_add_web_page_previews: false,
        },
        until_date: untilDate,
      });
      return { telegramApplied: true };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        `Не удалось выдать мут в Telegram: ${err instanceof Error ? err.message : String(err)}. Проверь право бота «Блокировка пользователей».`,
        400
      );
    }
  }

  async unrestrictInTelegram(chatId: number, targetId: number): Promise<{ telegramApplied: boolean; note?: string }> {
    if (!this.token) {
      return { telegramApplied: false, note: 'TELEGRAM_BOT_TOKEN не задан — размут выполнен в базе.' };
    }
    try {
      const chat = await this.callApi<{ permissions?: Record<string, boolean> }>('getChat', { chat_id: chatId });
      const permissions = chat.permissions || {
        can_send_messages: true,
        can_send_audios: true,
        can_send_documents: true,
        can_send_photos: true,
        can_send_videos: true,
        can_send_video_notes: true,
        can_send_voice_notes: true,
        can_send_polls: true,
        can_send_other_messages: true,
        can_add_web_page_previews: true,
      };
      this.markBotAction('unmute', targetId);
      await this.callApi('restrictChatMember', {
        chat_id: chatId,
        user_id: targetId,
        permissions,
      });
      return { telegramApplied: true };
    } catch (err) {
      throw new AppError(`Не удалось снять мут в Telegram: ${err instanceof Error ? err.message : String(err)}`, 400);
    }
  }

  async createTopicInTelegram(chatId: number, name: string): Promise<{ threadId: number; name: string; link: string }> {
    const clean = name.replace(/\s+/g, ' ').trim().slice(0, MAX_TOPIC_NAME);
    if (!clean) throw new AppError('Укажи название темы.', 400);
    if (!this.token) throw new AppError('TELEGRAM_BOT_TOKEN не задан — нельзя создать тему в Telegram.', 503);

    try {
      const topic = await this.callApi<{ message_thread_id: number; name: string }>('createForumTopic', {
        chat_id: chatId,
        name: clean,
      });
      const idStr = String(chatId);
      const link = idStr.startsWith('-100') ? `https://t.me/c/${idStr.slice(4)}/${topic.message_thread_id}` : '';
      return { threadId: topic.message_thread_id, name: clean, link };
    } catch (err) {
      throw new AppError(
        `Не удалось создать тему: ${err instanceof Error ? err.message : String(err)}. Нужна супергруппа с темами и право «Управление темами».`,
        400
      );
    }
  }

  // ----- Update Dispatching -----

  private async handleUpdate(update: TgUpdate): Promise<void> {
    try {
      if (update.my_chat_member) {
        await this.onMyChatMember(update.my_chat_member);
      }
      if (update.chat_member) {
        await this.onChatMember(update.chat_member);
      }
      if (update.message) {
        await this.onMessage(update.message);
      }
    } catch (err) {
      console.error('[RP Bot] Error handling update:', err);
    }
  }

  /**
   * Исправлено: запускает retagChat и когда бот стал админом, и когда уже будучи админом
   * получил право can_promote_members. Строго для ALLOWED_CHAT_ID.
   */
  private async onMyChatMember(event: TgChatMemberUpdated): Promise<void> {
    if (event.chat.id !== ALLOWED_CHAT_ID) return;
    const oldM = event.old_chat_member;
    const newM = event.new_chat_member;
    const gainedAdmin = newM.status === 'administrator' && oldM.status !== 'administrator';
    const gainedPromote =
      newM.status === 'administrator' &&
      Boolean(newM.can_promote_members) &&
      !Boolean(oldM.can_promote_members);

    if (gainedAdmin || gainedPromote) {
      const result = await this.retagChat(event.chat.id);
      if (result.given > 0) {
        await this.sendMessage(
          event.chat.id,
          `Права получены. Выдано тегов участникам с должностями: <b>${result.given}</b>.`
        ).catch(() => {});
      }
    }
  }

  /**
   * Перехват реальных событий от Iris Chat Manager и ручных действий админов через chat_member!
   */
  private async onChatMember(event: TgChatMemberUpdated): Promise<void> {
    if (event.chat.id !== ALLOWED_CHAT_ID) return;
    const target = event.new_chat_member.user;
    if (!target || target.is_bot) return;

    this.db.touchUser(target.id, target.username || null, tgFullName(target));
    const actor = event.from;
    const actorLabel = actor
      ? actor.is_bot
        ? `${tgFullName(actor) || actor.username || 'Бот'} (Iris/Bot)`
        : formatUserLabel({ userId: actor.id, username: actor.username, name: tgFullName(actor) })
      : 'Telegram / Iris';

    const oldM = event.old_chat_member;
    const newM = event.new_chat_member;

    const wasMuted = oldM.status === 'restricted' && oldM.can_send_messages === false;
    const isNowMuted = newM.status === 'restricted' && newM.can_send_messages === false;

    // 1. Внешний мут (Iris Chat Manager или ручной мут админом)
    if (isNowMuted && !wasMuted) {
      if (this.wasRecentBotAction('mute', target.id)) return;
      const until = newM.until_date && newM.until_date > nowSec() ? newM.until_date : 0;
      const durationSec = until > 0 ? Math.max(60, until - nowSec()) : 0;
      this.db.registerMute({
        chatId: event.chat.id,
        targetId: target.id,
        moderatorId: actor && !actor.is_bot ? actor.id : null,
        moderatorLabel: actorLabel,
        actorRole: 'iris_tg',
        durationSec,
        reason: `Зафиксировано через Telegram (${actorLabel})`,
        source: 'iris_tg',
      });
      return;
    }

    // 2. Внешний размут (Iris или админ снял ограничение вручную) -> синхронизируем и запускаем антифрод!
    if (wasMuted && !isNowMuted && newM.status !== 'kicked' && newM.status !== 'left') {
      if (this.wasRecentBotAction('unmute', target.id)) return;
      this.db.revokeActiveMute({
        chatId: event.chat.id,
        targetId: target.id,
        actorId: actor && !actor.is_bot ? actor.id : null,
        actorLabel,
        actorRole: 'iris_tg',
        source: 'iris_tg',
      });
      return;
    }

    // 3. Внешний бан (Iris или админ)
    if (newM.status === 'kicked' && oldM.status !== 'kicked') {
      this.db.recordExternalBan({
        chatId: event.chat.id,
        targetId: target.id,
        actorId: actor && !actor.is_bot ? actor.id : null,
        actorLabel,
        reason: `Бан зафиксирован через Telegram (${actorLabel})`,
      });
    }
  }

  private stripMentionsFromRest(message: TgMessage, rest: string): string {
    let cleaned = rest.replace(USERNAME_RE, ' ');
    if (message.text && message.entities) {
      const restStart = message.text.length - rest.length;
      const spans: Array<{ start: number; end: number }> = [];
      for (const ent of message.entities) {
        if (ent.type === 'text_mention' && ent.offset >= restStart) {
          spans.push({ start: ent.offset - restStart, end: ent.offset - restStart + ent.length });
        }
      }
      // Вырезаем справа налево, чтобы не сбить индексы
      spans.sort((a, b) => b.start - a.start);
      for (const s of spans) {
        cleaned = `${cleaned.slice(0, Math.max(0, s.start))} ${cleaned.slice(Math.max(0, s.end))}`;
      }
    }
    return cleaned.trim();
  }

  private extractAmountStrict(cleaned: string): number | null {
    const m = cleaned.match(/(?:^|\s)(-?\d{1,9})(?=\s|$)/);
    if (!m) return null;
    return Number(m[1]);
  }

  private parseMuteArgs(cleaned: string): { durationSec: number; reason: string } {
    const m = cleaned.match(DURATION_RE);
    let durationSec = DEFAULT_MUTE_SECONDS;
    let reason = cleaned;

    if (m) {
      const rawNum = Number(m[1]);
      const unit = (m[2] || 'м').toLowerCase();
      if (rawNum <= 0) {
        throw new AppError('Длительность мута должна быть положительным числом (минимум 5 минут).', 400);
      }
      const mult = UNIT_SECONDS[unit] ?? 60;
      durationSec = rawNum * mult;
      if (durationSec < MIN_MUTE_SECONDS) {
        throw new AppError(`Минимальный срок мута — ${Math.ceil(MIN_MUTE_SECONDS / 60)} минут (антифрод).`, 400);
      }
      durationSec = Math.min(durationSec, MAX_MUTE_SECONDS);
      reason = (cleaned.slice(0, m.index ?? 0) + ' ' + cleaned.slice((m.index ?? 0) + m[0].length))
        .replace(/\s+/g, ' ')
        .trim();
    }

    if (!reason || reason.length < 3) {
      throw new AppError('Укажи обязательную причину мута: !мут @юзер 30м флуд', 400);
    }
    return { durationSec, reason };
  }

  /**
   * Исправлено: игнорирует служебное reply_to_message (forum_topic_created) внутри тем супергруппы!
   */
  private resolveTarget(message: TgMessage, rest: string): MemberUser | null {
    for (const ent of message.entities || []) {
      if (ent.type === 'text_mention' && ent.user && !ent.user.is_bot) {
        this.db.touchUser(ent.user.id, ent.user.username || null, tgFullName(ent.user));
        return this.db.getUser(ent.user.id);
      }
    }

    const userMatch = rest.match(USERNAME_RE);
    if (userMatch) {
      const found = this.db.findByUsername(userMatch[1]);
      if (!found) {
        throw new AppError(
          `Я не знаю пользователя @${userMatch[1]}. Пусть он напишет сообщение в чат, либо ответь командой на его сообщение.`
        );
      }
      return found;
    }

    const replied = message.reply_to_message;
    const isTopicRoot =
      Boolean(replied?.forum_topic_created) ||
      (Boolean(message.is_topic_message) &&
        Boolean(message.message_thread_id) &&
        replied?.message_id === message.message_thread_id);

    if (replied && !isTopicRoot && replied.from && !replied.from.is_bot) {
      this.db.touchUser(replied.from.id, replied.from.username || null, tgFullName(replied.from));
      return this.db.getUser(replied.from.id);
    }

    return null;
  }

  private async onMessage(message: TgMessage): Promise<void> {
    const sender = message.from;
    if (!sender || sender.is_bot) return;

    const isAllowedGroup = message.chat.id === ALLOWED_CHAT_ID;
    const isPrivate = message.chat.type === 'private';

    // Жёсткая привязка к группе -1003993067296 (игнорируем посторонние чаты!)
    if (!isAllowedGroup && !isPrivate) {
      return;
    }

    // Запоминаем участников (кэшировано в памяти, без лишних записей на каждое сообщение)
    this.db.touchUser(sender.id, sender.username || null, tgFullName(sender));
    if (
      message.reply_to_message?.from &&
      !message.reply_to_message.from.is_bot &&
      !message.reply_to_message.forum_topic_created
    ) {
      const r = message.reply_to_message.from;
      this.db.touchUser(r.id, r.username || null, tgFullName(r));
    }

    if (!message.text) return;
    const text = message.text.trim();

    const actor = this.db.getUser(sender.id)!;
    const isOwner = this.db.isOwner(sender.id, sender.username || null);
    const boundKey = this.db.getActiveKeyForUser(sender.id);

    // В личных сообщениях бот сначала требует ключ 1-го уровня (обычным пользователям ничего не раскрывается)
    if (isPrivate && !isOwner && !boundKey) {
      const keyMatch = text.match(/^RPG-[A-F0-9]{6}-[A-F0-9]{6}-[A-F0-9]{6}-[A-F0-9]{6}$/i);
      if (keyMatch) {
        try {
          const auth = this.db.authenticateWithL1Key(text, {
            userId: sender.id,
            username: sender.username || null,
            name: tgFullName(sender),
          });
          const openBtn = APP_URL
            ? {
                reply_markup: {
                  inline_keyboard: [[{ text: 'Открыть панель (Mini App)', web_app: { url: APP_URL } }]],
                },
              }
            : {};
          await this.replyMessage(
            message,
            `Ключ принят и привязан к твоему аккаунту (ID <code>${sender.id}</code>).\nРоль: <b>${escapeHtml(auth.key.role)}</b>.`,
            openBtn
          );
        } catch (err) {
          await this.replyMessage(
            message,
            escapeHtml(err instanceof Error ? err.message : 'Неверный или отозванный ключ доступа.')
          );
        }
        return;
      }

      const openBtn = APP_URL
        ? {
            reply_markup: {
              inline_keyboard: [[{ text: 'Ввести ключ в Mini App', web_app: { url: APP_URL } }]],
            },
          }
        : {};
      await this.replyMessage(
        message,
        'Доступ ограничен. Отправь ключ доступа 1-го уровня сюда или введи его в Mini App.',
        openBtn
      );
      return;
    }

    let matchedName: string | null = null;
    let rest = '';

    for (const item of COMMAND_PATTERNS) {
      const m = text.match(item.re);
      if (m) {
        matchedName = item.name;
        rest = (m[1] || '').trim();
        break;
      }
    }
    if (!matchedName) return;

    try {
      await this.executeCommand(matchedName, message, actor, rest, isOwner, isAllowedGroup, Boolean(boundKey));
    } catch (err) {
      if (err instanceof AppError) {
        await this.replyMessage(message, escapeHtml(err.message));
      } else {
        console.error('[RP Bot] Command error:', err);
        await this.replyMessage(message, 'Произошла ошибка при выполнении команды. Попробуй ещё раз.');
      }
    }
  }

  private async executeCommand(
    cmd: string,
    message: TgMessage,
    actor: MemberUser,
    rest: string,
    isOwner: boolean,
    isAllowedGroup: boolean,
    hasL1Key = false
  ): Promise<void> {
    const cleaned = this.stripMentionsFromRest(message, rest);

    if (cmd === 'help') {
      let helpText =
        '<b>Команды</b>\n' +
        '!баллы [@юзер] — баланс и должности\n' +
        '!топ — рейтинг проводящих\n' +
        '!должности — цены и требования\n' +
        '!купить должность — купить следующую должность\n' +
        '!тег — получить тег по должности';

      if (isOwner || actor.isAdmin || hasL1Key) {
        helpText +=
          '\n\n<b>Модерация и РП</b>\n' +
          '!засчитать рп @юзер — +1 балл за РП\n' +
          '!мут @юзер [от 5м] причина — мут (антифрод 10 мин)\n' +
          '!размут @юзер — снять мут\n' +
          '!варн @юзер причина / !снять варн @юзер / !варны / !история\n' +
          '!тема Название / !закрыть тему / !открыть тему';
      }

      if (isOwner) {
        helpText +=
          '\n\n<b>Владелец</b>\n' +
          '!передать балл @юзер [число] / !забрать балл @юзер число\n' +
          '!админ @юзер / !снять админа @юзер / !админы';
      }

      const replyMarkup =
        APP_URL && message.chat.type === 'private' && (isOwner || hasL1Key)
          ? {
              reply_markup: {
                inline_keyboard: [[{ text: 'Открыть Mini App', web_app: { url: APP_URL } }]],
              },
            }
          : {};
      await this.replyMessage(message, helpText, replyMarkup);
      return;
    }

    if (cmd === 'ranks') {
      const lines = ['<b>Должности проводящих</b> (покупаются по порядку):'];
      HOST_RANKS.forEach((r) => lines.push(`${r.rank}. ${escapeHtml(r.title)} — ${r.cost} баллов`));
      lines.push('\n<b>Должности модераторов</b> (за подтверждённые муты ≥10 мин):');
      MOD_RANKS.forEach((r) => lines.push(`${r.rank}. ${escapeHtml(r.title)} — ${r.neededMutes} мутов`));
      await this.replyMessage(message, lines.join('\n'));
      return;
    }

    if (cmd === 'balance') {
      this.db.reconcileAntiFraudMutes();
      const target = this.resolveTarget(message, rest) || this.db.getUser(actor.userId)!;
      const next = target.hostRank < HOST_RANKS.length ? HOST_RANKS[target.hostRank] : null;
      const text =
        `<b>${escapeHtml(formatUserLabel(target))}</b>\n` +
        `Баланс: <b>${target.points}</b> баллов\n` +
        `Проведено РП: ${target.totalRp}\n` +
        `Проводящий: ${escapeHtml(target.hostTitle || '—')}\n` +
        `Модератор: ${escapeHtml(target.modTitle || '—')} (подтв. мутов: ${target.mutes})\n` +
        `Активных варнов: ${target.activeWarns}` +
        (next ? `\nСледующая должность: ${escapeHtml(next.title)} (${next.cost} баллов)` : '');
      await this.replyMessage(message, text);
      return;
    }

    if (cmd === 'top') {
      const users = this.db.getTopUsers(10);
      if (!users.length) {
        await this.replyMessage(message, 'Пока никто не провёл ни одного РП.');
        return;
      }
      const lines = ['<b>Топ проводящих</b>'];
      users.forEach((u, idx) => {
        lines.push(`${idx + 1}. ${escapeHtml(formatUserLabel(u))} — РП: ${u.totalRp}, баланс: ${u.points}`);
      });
      await this.replyMessage(message, lines.join('\n'));
      return;
    }

    if (cmd === 'admins') {
      const ownerId = this.db.getOwnerId();
      const ownerUser = ownerId ? this.db.getUser(ownerId) : null;
      const ownerLine = `Владелец: ${escapeHtml(ownerUser ? formatUserLabel(ownerUser) : `@${OWNER_USERNAME}`)}`;
      const admins = this.db.getBotAdmins();
      if (!admins.length) {
        await this.replyMessage(message, `${ownerLine}\nАдминов бота пока нет.`);
        return;
      }
      await this.replyMessage(
        message,
        `${ownerLine}\nАдмины: ${admins.map((a) => escapeHtml(formatUserLabel(a))).join(', ')}`
      );
      return;
    }

    if (cmd === 'buy') {
      const updated = this.db.buyNextHostRank(actor.userId);
      let out = `${escapeHtml(formatUserLabel(updated))} теперь <b>${escapeHtml(updated.hostTitle || '')}</b>!\nОстаток баллов: ${updated.points}`;
      if (isAllowedGroup) {
        const note = tagNoteText(await this.applyTag(ALLOWED_CHAT_ID, updated));
        if (note) out += `\n${note}`;
      }
      await this.replyMessage(message, out);
      return;
    }

    if (cmd === 'tag') {
      if (!isAllowedGroup) throw new AppError('Тег можно выдать только в привязанной группе.');
      const target = this.resolveTarget(message, rest) || actor;
      if (target.userId !== actor.userId && !isOwner && !actor.isAdmin) {
        throw new AppError('Чужие теги обновлять может только владелец или админ бота.');
      }
      if (!target.tagTitle) {
        throw new AppError('У этого пользователя пока нет должности — тег выдавать не за что.');
      }
      const status = await this.applyTag(ALLOWED_CHAT_ID, target);
      if (status === 'ok') {
        await this.replyMessage(message, `${escapeHtml(formatUserLabel(target))}: тег «${escapeHtml(target.tagTitle)}» выдан.`);
      } else {
        await this.replyMessage(message, tagNoteText(status) || 'Тег выдать не получилось.');
      }
      return;
    }

    if (cmd === 'give') {
      if (!isOwner) throw new AppError('У тебя нет прав. Баллы может выдавать только владелец.');
      const target = this.resolveTarget(message, rest) || actor;
      const parsed = this.extractAmountStrict(cleaned);
      const amount = parsed === null ? 1 : parsed;
      const updated = this.db.addPoints(actor.userId, formatUserLabel(actor), 'owner', target.userId, amount, false);
      await this.replyMessage(
        message,
        `${escapeHtml(formatUserLabel(updated))}: +${amount} баллов. Баланс: <b>${updated.points}</b>`
      );
      return;
    }

    if (cmd === 'rp') {
      if (!isOwner && !actor.isAdmin) throw new AppError('У тебя нет прав засчитывать РП.');
      const target = this.resolveTarget(message, rest);
      if (!target) throw new AppError('Укажи пользователя: @юзернейм или ответь на его сообщение.');
      if (!isOwner && target.userId === actor.userId) {
        throw new AppError('Нельзя засчитывать РП самому себе.');
      }
      const parsed = this.extractAmountStrict(cleaned);
      const amount = isOwner ? (parsed === null ? 1 : parsed) : 1;
      const updated = this.db.addPoints(actor.userId, formatUserLabel(actor), isOwner ? 'owner' : 'admin', target.userId, amount, true);
      await this.replyMessage(
        message,
        `${escapeHtml(formatUserLabel(updated))}: РП засчитано (+${amount}). Баланс: <b>${updated.points}</b>, всего РП: ${updated.totalRp}`
      );
      return;
    }

    if (cmd === 'take') {
      if (!isOwner) throw new AppError('У тебя нет прав. Забирать баллы может только владелец.');
      const target = this.resolveTarget(message, rest);
      if (!target) throw new AppError('Укажи пользователя: @юзернейм или ответь на его сообщение.');
      const amount = this.extractAmountStrict(cleaned);
      if (amount === null) throw new AppError('Укажи количество: !забрать балл @юзер 5');
      const updated = this.db.removePoints(actor.userId, formatUserLabel(actor), 'owner', target.userId, amount);
      await this.replyMessage(
        message,
        `${escapeHtml(formatUserLabel(updated))}: -${amount} баллов. Баланс: <b>${updated.points}</b>`
      );
      return;
    }

    if (cmd === 'admin' || cmd === 'unadmin') {
      if (!isOwner) throw new AppError('Права админа бота меняет только владелец.');
      const target = this.resolveTarget(message, rest);
      if (!target) throw new AppError('Укажи пользователя: @юзернейм или ответь на его сообщение.');
      const value = cmd === 'admin';
      const updated = this.db.setBotAdmin(actor.userId, formatUserLabel(actor), 'owner', target.userId, value);
      await this.replyMessage(
        message,
        value
          ? `${escapeHtml(formatUserLabel(updated))} теперь админ бота.`
          : `${escapeHtml(formatUserLabel(updated))} больше не админ бота.`
      );
      return;
    }

    if (cmd === 'warns' || cmd === 'history') {
      const target = this.resolveTarget(message, rest) || actor;
      const items = this.db.listPunishments({
        targetId: target.userId,
        type: cmd === 'warns' ? 'warn' : 'all',
        limit: 8,
      });
      if (!items.length) {
        await this.replyMessage(message, `У ${escapeHtml(formatUserLabel(target))} записей нет.`);
        return;
      }
      const lines = [
        `<b>${cmd === 'warns' ? 'Варны' : 'История наказаний'} ${escapeHtml(formatUserLabel(target))}</b> (акт. варнов: ${target.activeWarns}):`,
      ];
      for (const p of items) {
        const src = p.source === 'iris_tg' ? ' [Iris/TG]' : '';
        const st = p.revokedAt ? ' (снято)' : '';
        lines.push(`• ${p.type.toUpperCase()}${src}${st}: ${escapeHtml(p.reason || 'без причины')}`);
      }
      await this.replyMessage(message, lines.join('\n'));
      return;
    }

    // Команды модерации и тем работают строго в привязанной группе
    if (!isAllowedGroup) {
      throw new AppError('Эта команда работает только в привязанной группе сообщества.');
    }

    if (cmd === 'mute') {
      const canMod = isOwner || actor.isAdmin || (await this.hasChatModerationRight(ALLOWED_CHAT_ID, actor.userId, 'restrict'));
      if (!canMod) throw new AppError('У тебя нет прав выдавать муты.');
      const target = this.resolveTarget(message, rest);
      if (!target) throw new AppError('Укажи пользователя: !мут @юзер 30м причина');
      if (target.userId === actor.userId) throw new AppError('Себя мутить нельзя.');
      if (target.userId === this.botId) throw new AppError('Меня мутить нельзя.');
      if (this.db.isOwner(target.userId, target.username) || target.isAdmin) {
        throw new AppError('Нельзя замутить владельца или админа бота.');
      }
      if (await this.isRealChatModeratorOrOwner(ALLOWED_CHAT_ID, target.userId)) {
        throw new AppError('Нельзя замутить администратора чата.');
      }
      if (this.db.getActiveMute(ALLOWED_CHAT_ID, target.userId)) {
        throw new AppError(`${formatUserLabel(target)} уже в муте.`);
      }

      const { durationSec, reason } = this.parseMuteArgs(cleaned);
      await this.restrictInTelegram(ALLOWED_CHAT_ID, target.userId, durationSec);
      this.db.registerMute({
        chatId: ALLOWED_CHAT_ID,
        targetId: target.userId,
        moderatorId: actor.userId,
        moderatorLabel: formatUserLabel(actor),
        actorRole: isOwner ? 'owner' : 'moderator',
        durationSec,
        reason,
        source: 'bot',
      });

      await this.replyMessage(
        message,
        `${escapeHtml(formatUserLabel(target))} в муте на <b>${formatDurationRu(durationSec)}</b>.\n` +
          `Причина: ${escapeHtml(reason)}\n` +
          `Модератор: ${escapeHtml(formatUserLabel(actor))} (зачтётся в статистику через ${Math.round(ANTI_FRAUD_HOLD_SECONDS / 60)} мин, если не снять раньше).`
      );
      return;
    }

    if (cmd === 'unmute') {
      const canMod = isOwner || actor.isAdmin || (await this.hasChatModerationRight(ALLOWED_CHAT_ID, actor.userId, 'restrict'));
      if (!canMod) throw new AppError('У тебя нет прав снимать муты.');
      const target = this.resolveTarget(message, rest);
      if (!target) throw new AppError('Укажи пользователя: !размут @юзер');

      await this.unrestrictInTelegram(ALLOWED_CHAT_ID, target.userId);
      const res = this.db.revokeActiveMute({
        chatId: ALLOWED_CHAT_ID,
        targetId: target.userId,
        actorId: actor.userId,
        actorLabel: formatUserLabel(actor),
        actorRole: isOwner ? 'owner' : 'moderator',
        source: 'bot',
      });
      await this.replyMessage(
        message,
        `${escapeHtml(formatUserLabel(target))} размучен.` +
          (res.rejectedByAntiFraud ? '\nМут снят быстрее 10 минут — не засчитан в статистику модератора.' : '')
      );
      return;
    }

    if (cmd === 'warn') {
      const canMod = isOwner || actor.isAdmin || (await this.hasChatModerationRight(ALLOWED_CHAT_ID, actor.userId, 'restrict'));
      if (!canMod) throw new AppError('У тебя нет прав выдавать варны.');
      const target = this.resolveTarget(message, rest);
      if (!target) throw new AppError('Укажи пользователя: !варн @юзер причина');
      if (target.userId === actor.userId) throw new AppError('Себе варн выдать нельзя.');
      if (this.db.isOwner(target.userId, target.username) || target.isAdmin) {
        throw new AppError('Нельзя выдать варн владельцу или админу бота.');
      }

      const { activeWarns } = this.db.registerWarn({
        chatId: ALLOWED_CHAT_ID,
        targetId: target.userId,
        moderatorId: actor.userId,
        moderatorLabel: formatUserLabel(actor),
        actorRole: isOwner ? 'owner' : 'moderator',
        reason: cleaned,
        source: 'bot',
      });
      await this.replyMessage(
        message,
        `${escapeHtml(formatUserLabel(target))} получил варн (#${activeWarns}).\nПричина: ${escapeHtml(cleaned)}`
      );
      return;
    }

    if (cmd === 'unwarn') {
      const canMod = isOwner || actor.isAdmin || (await this.hasChatModerationRight(ALLOWED_CHAT_ID, actor.userId, 'restrict'));
      if (!canMod) throw new AppError('У тебя нет прав снимать варны.');
      const target = this.resolveTarget(message, rest);
      if (!target) throw new AppError('Укажи пользователя: !снять варн @юзер');
      const { activeWarns } = this.db.revokeLatestWarn({
        chatId: ALLOWED_CHAT_ID,
        targetId: target.userId,
        actorId: actor.userId,
        actorLabel: formatUserLabel(actor),
        actorRole: isOwner ? 'owner' : 'moderator',
      });
      await this.replyMessage(
        message,
        `Снят 1 варн у ${escapeHtml(formatUserLabel(target))}. Активных варнов: ${activeWarns}.`
      );
      return;
    }

    if (cmd === 'topic_new') {
      const canTopics = isOwner || actor.isAdmin || (await this.hasChatModerationRight(ALLOWED_CHAT_ID, actor.userId, 'topics'));
      if (!canTopics) throw new AppError('У тебя нет прав создавать темы.');
      const created = await this.createTopicInTelegram(ALLOWED_CHAT_ID, rest);
      const linkHtml = created.link ? `\n<a href="${escapeHtml(created.link)}">Открыть тему</a>` : '';
      await this.replyMessage(message, `Тема «${escapeHtml(created.name)}» создана.${linkHtml}`);
      return;
    }

    if (cmd === 'topic_close' || cmd === 'topic_open') {
      const canTopics = isOwner || actor.isAdmin || (await this.hasChatModerationRight(ALLOWED_CHAT_ID, actor.userId, 'topics'));
      if (!canTopics) throw new AppError('У тебя нет прав управлять темами.');
      if (!message.is_topic_message || !message.message_thread_id) {
        throw new AppError('Напиши команду внутри той темы, которой хочешь управлять.');
      }
      await this.callApi(cmd === 'topic_close' ? 'closeForumTopic' : 'reopenForumTopic', {
        chat_id: ALLOWED_CHAT_ID,
        message_thread_id: message.message_thread_id,
      });
      await this.replyMessage(message, cmd === 'topic_close' ? 'Тема закрыта.' : 'Тема открыта.');
    }
  }
}
