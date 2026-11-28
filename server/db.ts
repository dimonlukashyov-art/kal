import crypto from 'node:crypto';
import Database from 'better-sqlite3';
import {
  ADMIN_L2_PASSWORD,
  ALLOWED_CHAT_ID,
  ANTI_FRAUD_HOLD_SECONDS,
  DB_PATH,
  HOST_RANKS,
  MAX_POINTS_PER_OPERATION,
  MIN_MUTE_SECONDS,
  MOD_RANKS,
  OWNER_USERNAME,
} from './config.js';
import type {
  AccessKeyRecord,
  AccessKeyRole,
  AntiFraudStatus,
  AuditLogEntry,
  MemberUser,
  PunishmentRecord,
  PunishmentSource,
  PunishmentType,
  RpRequestRecord,
  RpRequestStatus,
} from '../src/types.js';

export class AppError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  user_id      INTEGER PRIMARY KEY,
  username     TEXT,
  name         TEXT NOT NULL DEFAULT '',
  points       INTEGER NOT NULL DEFAULT 0 CHECK (points >= 0),
  total_rp     INTEGER NOT NULL DEFAULT 0,
  host_rank    INTEGER NOT NULL DEFAULT 0,
  mutes        INTEGER NOT NULL DEFAULT 0,
  mod_rank     INTEGER NOT NULL DEFAULT 0,
  active_warns INTEGER NOT NULL DEFAULT 0,
  is_admin     INTEGER NOT NULL DEFAULT 0,
  updated_at   INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_users_username ON users (lower(username));

CREATE TABLE IF NOT EXISTS punishments (
  id                INTEGER PRIMARY KEY AUTOINCREMENT,
  chat_id           INTEGER NOT NULL,
  target_id         INTEGER NOT NULL,
  moderator_id      INTEGER,
  moderator_label   TEXT NOT NULL DEFAULT '',
  type              TEXT NOT NULL,
  source            TEXT NOT NULL,
  reason            TEXT NOT NULL DEFAULT '',
  duration_sec      INTEGER,
  created_at        INTEGER NOT NULL,
  until_ts          INTEGER,
  revoked_at        INTEGER,
  revoked_by        INTEGER,
  anti_fraud_status TEXT NOT NULL DEFAULT 'na'
);
CREATE INDEX IF NOT EXISTS idx_punishments_target ON punishments (chat_id, target_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_punishments_antifraud ON punishments (type, anti_fraud_status, revoked_at);

CREATE TABLE IF NOT EXISTS rp_requests (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id         INTEGER NOT NULL,
  title           TEXT NOT NULL,
  description     TEXT NOT NULL,
  proof_link      TEXT NOT NULL DEFAULT '',
  status          TEXT NOT NULL DEFAULT 'pending',
  reviewer_id     INTEGER,
  reviewer_label  TEXT NOT NULL DEFAULT '',
  review_comment  TEXT NOT NULL DEFAULT '',
  points_awarded  INTEGER NOT NULL DEFAULT 0,
  created_at      INTEGER NOT NULL,
  reviewed_at     INTEGER
);
CREATE INDEX IF NOT EXISTS idx_rp_requests_status ON rp_requests (status, created_at DESC);

CREATE TABLE IF NOT EXISTS access_keys (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  key_prefix     TEXT NOT NULL,
  key_hash       TEXT NOT NULL UNIQUE,
  role           TEXT NOT NULL,
  label          TEXT NOT NULL DEFAULT '',
  bound_user_id  INTEGER,
  bound_username TEXT,
  bound_name     TEXT,
  is_revoked     INTEGER NOT NULL DEFAULT 0,
  created_at     INTEGER NOT NULL,
  revoked_at     INTEGER,
  last_used_at   INTEGER
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY,
  level      INTEGER NOT NULL,
  key_id     INTEGER,
  user_id    INTEGER,
  user_label TEXT NOT NULL DEFAULT '',
  role       TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  revoked    INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS audit_log (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  ts           INTEGER NOT NULL,
  actor_id     INTEGER,
  actor_label  TEXT NOT NULL DEFAULT '',
  actor_role   TEXT NOT NULL DEFAULT '',
  action       TEXT NOT NULL,
  target_id    INTEGER,
  target_label TEXT NOT NULL DEFAULT '',
  details      TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS idx_audit_ts ON audit_log (ts DESC);

CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export function nowSec(): number {
  return Math.floor(Date.now() / 1000);
}

export function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function hostTitleOf(rank: number): string | null {
  return rank > 0 && rank <= HOST_RANKS.length ? HOST_RANKS[rank - 1].title : null;
}

export function modTitleOf(rank: number): string | null {
  return rank > 0 && rank <= MOD_RANKS.length ? MOD_RANKS[rank - 1].title : null;
}

export function tagTitleOf(hostRank: number, modRank: number): string | null {
  if (hostRank > 0 && hostRank <= HOST_RANKS.length) {
    return HOST_RANKS[hostRank - 1].tag.slice(0, 16);
  }
  if (modRank > 0 && modRank <= MOD_RANKS.length) {
    return MOD_RANKS[modRank - 1].title.slice(0, 16);
  }
  return null;
}

export function formatUserLabel(user: { userId?: number; user_id?: number; username?: string | null; name?: string }): string {
  if (user.username) return `@${user.username}`;
  if (user.name && user.name.trim()) return user.name.trim();
  const id = user.userId ?? user.user_id;
  return id ? `ID:${id}` : 'Система';
}

export interface SessionRecord {
  tokenHash: string;
  level: 1 | 2;
  keyId: number | null;
  userId: number | null;
  userLabel: string;
  role: AccessKeyRole | 'master';
  expiresAt: number;
  keyLabel?: string;
}

export class RPDatabase {
  private conn: Database.Database;
  private touchCache = new Map<number, { username: string | null; name: string }>();

  constructor(dbPath = DB_PATH) {
    this.conn = new Database(dbPath);
    this.conn.pragma('journal_mode = WAL');
    this.conn.pragma('busy_timeout = 10000');
    this.conn.pragma('foreign_keys = ON');
    this.conn.exec(SCHEMA);
  }

  close(): void {
    this.conn.close();
  }

  // ----- Meta & Owner -----

  getMeta(key: string): string | null {
    const row = this.conn.prepare('SELECT value FROM meta WHERE key = ?').get(key) as { value: string } | undefined;
    return row ? row.value : null;
  }

  setMeta(key: string, value: string): void {
    this.conn
      .prepare('INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
      .run(key, value);
  }

  getOwnerId(): number | null {
    const raw = this.getMeta('owner_id');
    return raw ? Number(raw) : null;
  }

  isOwner(userId: number, username?: string | null): boolean {
    const bound = this.getMeta('owner_id');
    if (bound !== null) {
      return Number(bound) === userId;
    }
    if (username && username.replace(/^@/, '').toLowerCase() === OWNER_USERNAME) {
      this.setMeta('owner_id', String(userId));
      return true;
    }
    return false;
  }

  // ----- Level 2 Master Password -----

  isL2UsingEnvPassword(): boolean {
    return ADMIN_L2_PASSWORD.length > 0;
  }

  hasL2ClaimedPassword(): boolean {
    return this.getMeta('l2_password_hash') !== null;
  }

  l2NeedsSetup(): boolean {
    return !this.isL2UsingEnvPassword() && !this.hasL2ClaimedPassword();
  }

  setupL2Password(password: string): void {
    if (this.isL2UsingEnvPassword()) {
      throw new AppError('Мастер-пароль уже задан через переменную окружения ADMIN_L2_PASSWORD.', 409);
    }
    if (this.hasL2ClaimedPassword()) {
      throw new AppError('Мастер-пароль 2-го уровня уже установлен.', 409);
    }
    if (!password || password.length < 6 || password.length > 128) {
      throw new AppError('Пароль должен содержать от 6 до 128 символов.', 400);
    }
    const salt = crypto.randomBytes(16).toString('hex');
    const derived = crypto.scryptSync(password, salt, 64).toString('hex');
    const tx = this.conn.transaction(() => {
      if (this.hasL2ClaimedPassword()) {
        throw new AppError('Мастер-пароль 2-го уровня уже установлен.', 409);
      }
      this.setMeta('l2_password_hash', `${salt}:${derived}`);
      this.addAudit(null, 'Владелец', 'master', 'l2_password_claimed', null, '', 'Выполнена первичная настройка пароля 2-го уровня');
    });
    tx();
  }

  verifyL2Password(password: string): boolean {
    if (!password) return false;
    if (this.isL2UsingEnvPassword()) {
      const expected = crypto.createHash('sha256').update(ADMIN_L2_PASSWORD).digest();
      const actual = crypto.createHash('sha256').update(password).digest();
      return crypto.timingSafeEqual(expected, actual);
    }
    const stored = this.getMeta('l2_password_hash');
    if (!stored) return false;
    const [salt, expectedHex] = stored.split(':');
    if (!salt || !expectedHex) return false;
    const derived = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  }

  // ----- Audit Log -----

  addAudit(
    actorId: number | null,
    actorLabel: string,
    actorRole: string,
    action: string,
    targetId: number | null,
    targetLabel: string,
    details: string
  ): void {
    this.conn
      .prepare(
        `INSERT INTO audit_log (ts, actor_id, actor_label, actor_role, action, target_id, target_label, details)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .run(nowSec(), actorId, actorLabel, actorRole, action, targetId, targetLabel, details);
  }

  listAudit(limit = 100, actionFilter?: string, query?: string): AuditLogEntry[] {
    const safeLimit = Math.max(1, Math.min(limit, 300));
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (actionFilter && actionFilter !== 'all') {
      conditions.push('action = ?');
      params.push(actionFilter);
    }
    if (query && query.trim()) {
      const q = `%${query.trim().toLowerCase()}%`;
      conditions.push(
        `(lower(actor_label) LIKE ? OR lower(target_label) LIKE ? OR lower(details) LIKE ? OR CAST(actor_id AS TEXT) LIKE ? OR CAST(target_id AS TEXT) LIKE ?)`
      );
      params.push(q, q, q, q, q);
    }

    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.conn
      .prepare(`SELECT * FROM audit_log ${where} ORDER BY id DESC LIMIT ?`)
      .all(...params, safeLimit) as Array<Record<string, unknown>>;

    return rows.map((r) => ({
      id: Number(r.id),
      ts: Number(r.ts),
      actorId: r.actor_id !== null ? Number(r.actor_id) : null,
      actorLabel: String(r.actor_label || ''),
      actorRole: String(r.actor_role || ''),
      action: String(r.action),
      targetId: r.target_id !== null ? Number(r.target_id) : null,
      targetLabel: String(r.target_label || ''),
      details: String(r.details || ''),
    }));
  }

  // ----- Users -----

  private rowToUser(row: Record<string, unknown>, ownerId: number | null): MemberUser {
    const userId = Number(row.user_id);
    const hostRank = Number(row.host_rank);
    const modRank = Number(row.mod_rank);
    const activeMute = this.getActiveMute(ALLOWED_CHAT_ID, userId);

    return {
      userId,
      username: row.username ? String(row.username) : null,
      name: String(row.name || ''),
      points: Number(row.points),
      totalRp: Number(row.total_rp),
      hostRank,
      hostTitle: hostTitleOf(hostRank),
      mutes: Number(row.mutes),
      modRank,
      modTitle: modTitleOf(modRank),
      tagTitle: tagTitleOf(hostRank, modRank),
      activeWarns: Number(row.active_warns || 0),
      isAdmin: Boolean(row.is_admin),
      isOwner: ownerId !== null ? ownerId === userId : Boolean(row.username && String(row.username).toLowerCase() === OWNER_USERNAME),
      isMutedNow: activeMute !== null,
      activeMuteUntil: activeMute ? activeMute.untilTs : null,
      updatedAt: Number(row.updated_at || 0),
    };
  }

  ensureUser(userId: number): void {
    this.conn
      .prepare('INSERT OR IGNORE INTO users (user_id, name, updated_at) VALUES (?, ?, ?)')
      .run(userId, '', nowSec());
  }

  touchUser(userId: number, username: string | null | undefined, name: string | undefined): void {
    const cleanUsername = username ? username.replace(/^@/, '').trim().toLowerCase() : null;
    const cleanName = (name || '').trim();
    const cached = this.touchCache.get(userId);
    if (cached && cached.username === cleanUsername && cached.name === cleanName) {
      return;
    }

    const tx = this.conn.transaction(() => {
      if (cleanUsername) {
        this.conn
          .prepare('UPDATE users SET username = NULL WHERE lower(username) = ? AND user_id <> ?')
          .run(cleanUsername, userId);
      }
      this.conn
        .prepare(
          `INSERT INTO users (user_id, username, name, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET
             username = COALESCE(excluded.username, users.username),
             name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE users.name END,
             updated_at = excluded.updated_at`
        )
        .run(userId, cleanUsername, cleanName, nowSec());
    });
    tx();
    this.touchCache.set(userId, { username: cleanUsername, name: cleanName });
    if (cleanUsername === OWNER_USERNAME) {
      this.isOwner(userId, cleanUsername);
    }
  }

  getUser(userId: number): MemberUser | null {
    const row = this.conn.prepare('SELECT * FROM users WHERE user_id = ?').get(userId) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return this.rowToUser(row, this.getOwnerId());
  }

  findByUsername(username: string): MemberUser | null {
    const clean = username.replace(/^@/, '').trim().toLowerCase();
    if (!clean) return null;
    const row = this.conn.prepare('SELECT * FROM users WHERE lower(username) = ?').get(clean) as
      | Record<string, unknown>
      | undefined;
    if (!row) return null;
    return this.rowToUser(row, this.getOwnerId());
  }

  listUsers(query?: string, limit = 100): MemberUser[] {
    const safeLimit = Math.max(1, Math.min(limit, 300));
    const ownerId = this.getOwnerId();
    let rows: Array<Record<string, unknown>>;
    if (query && query.trim()) {
      const q = `%${query.trim().toLowerCase()}%`;
      rows = this.conn
        .prepare(
          `SELECT * FROM users
           WHERE lower(COALESCE(username, '')) LIKE ? OR lower(name) LIKE ? OR CAST(user_id AS TEXT) LIKE ?
           ORDER BY total_rp DESC, points DESC, updated_at DESC LIMIT ?`
        )
        .all(q, q, q, safeLimit) as Array<Record<string, unknown>>;
    } else {
      rows = this.conn
        .prepare('SELECT * FROM users ORDER BY total_rp DESC, points DESC, mutes DESC, updated_at DESC LIMIT ?')
        .all(safeLimit) as Array<Record<string, unknown>>;
    }
    return rows.map((r) => this.rowToUser(r, ownerId));
  }

  getTopUsers(limit = 20): MemberUser[] {
    const ownerId = this.getOwnerId();
    const rows = this.conn
      .prepare(
        `SELECT * FROM users
         WHERE total_rp > 0 OR points > 0 OR host_rank > 0 OR mutes > 0
         ORDER BY total_rp DESC, points DESC, user_id ASC LIMIT ?`
      )
      .all(Math.max(1, Math.min(limit, 100))) as Array<Record<string, unknown>>;
    return rows.map((r) => this.rowToUser(r, ownerId));
  }

  getBotAdmins(): MemberUser[] {
    const ownerId = this.getOwnerId();
    const rows = this.conn.prepare('SELECT * FROM users WHERE is_admin = 1 ORDER BY user_id ASC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => this.rowToUser(r, ownerId));
  }

  getRankedUsers(): MemberUser[] {
    const ownerId = this.getOwnerId();
    const rows = this.conn.prepare('SELECT * FROM users WHERE host_rank > 0 OR mod_rank > 0').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => this.rowToUser(r, ownerId));
  }

  // ----- Points & Ranks -----

  private checkAmount(amount: number): void {
    if (!Number.isInteger(amount) || amount < 1 || amount > MAX_POINTS_PER_OPERATION) {
      throw new AppError(`Количество баллов должно быть целым числом от 1 до ${MAX_POINTS_PER_OPERATION}.`, 400);
    }
  }

  addPoints(
    actorId: number | null,
    actorLabel: string,
    actorRole: string,
    targetId: number,
    amount: number,
    countAsRp = false,
    note = ''
  ): MemberUser {
    this.checkAmount(amount);
    const tx = this.conn.transaction(() => {
      this.ensureUser(targetId);
      if (countAsRp) {
        this.conn
          .prepare('UPDATE users SET points = points + ?, total_rp = total_rp + ?, updated_at = ? WHERE user_id = ?')
          .run(amount, amount, nowSec(), targetId);
      } else {
        this.conn
          .prepare('UPDATE users SET points = points + ?, updated_at = ? WHERE user_id = ?')
          .run(amount, nowSec(), targetId);
      }
      const updated = this.getUser(targetId)!;
      this.addAudit(
        actorId,
        actorLabel,
        actorRole,
        countAsRp ? 'rp_credit' : 'points_give',
        targetId,
        formatUserLabel(updated),
        `+${amount} баллов${countAsRp ? ' (за РП)' : ''}${note ? ` — ${note}` : ''}`
      );
      return updated;
    });
    return tx();
  }

  removePoints(
    actorId: number | null,
    actorLabel: string,
    actorRole: string,
    targetId: number,
    amount: number,
    note = ''
  ): MemberUser {
    this.checkAmount(amount);
    const tx = this.conn.transaction(() => {
      this.ensureUser(targetId);
      const current = this.getUser(targetId)!;
      if (current.points < amount) {
        throw new AppError(`У пользователя только ${current.points} баллов.`, 400);
      }
      this.conn
        .prepare('UPDATE users SET points = points - ?, updated_at = ? WHERE user_id = ?')
        .run(amount, nowSec(), targetId);
      const updated = this.getUser(targetId)!;
      this.addAudit(
        actorId,
        actorLabel,
        actorRole,
        'points_take',
        targetId,
        formatUserLabel(updated),
        `-${amount} баллов${note ? ` — ${note}` : ''}`
      );
      return updated;
    });
    return tx();
  }

  buyNextHostRank(userId: number): MemberUser {
    const tx = this.conn.transaction(() => {
      const user = this.getUser(userId);
      if (!user) {
        throw new AppError('Тебя ещё нет в базе. Напиши сообщение в группе или войди через Mini App.', 404);
      }
      if (user.hostRank >= HOST_RANKS.length) {
        throw new AppError('У тебя уже максимальная должность проводящего.', 400);
      }
      const next = HOST_RANKS[user.hostRank];
      if (user.points < next.cost) {
        throw new AppError(
          `Для «${next.title}» нужно ${next.cost} баллов, у тебя ${user.points}. Не хватает ${next.cost - user.points}.`,
          400
        );
      }
      this.conn
        .prepare('UPDATE users SET points = points - ?, host_rank = host_rank + 1, updated_at = ? WHERE user_id = ?')
        .run(next.cost, nowSec(), userId);
      const updated = this.getUser(userId)!;
      this.addAudit(
        userId,
        formatUserLabel(updated),
        'member',
        'buy_rank',
        userId,
        formatUserLabel(updated),
        `Куплена должность «${next.title}» за ${next.cost} баллов`
      );
      return updated;
    });
    return tx();
  }

  setRanksManually(
    actorId: number | null,
    actorLabel: string,
    actorRole: string,
    targetId: number,
    hostRank?: number,
    modRank?: number
  ): MemberUser {
    const tx = this.conn.transaction(() => {
      this.ensureUser(targetId);
      const current = this.getUser(targetId)!;
      const newHost = hostRank !== undefined ? Math.max(0, Math.min(HOST_RANKS.length, Math.trunc(hostRank))) : current.hostRank;
      const newMod = modRank !== undefined ? Math.max(0, Math.min(MOD_RANKS.length, Math.trunc(modRank))) : current.modRank;
      this.conn
        .prepare('UPDATE users SET host_rank = ?, mod_rank = ?, updated_at = ? WHERE user_id = ?')
        .run(newHost, newMod, nowSec(), targetId);
      const updated = this.getUser(targetId)!;
      this.addAudit(
        actorId,
        actorLabel,
        actorRole,
        'rank_manual_set',
        targetId,
        formatUserLabel(updated),
        `Проводящий: ${updated.hostTitle || 'нет'}, Модератор: ${updated.modTitle || 'нет'}`
      );
      return updated;
    });
    return tx();
  }

  setBotAdmin(actorId: number | null, actorLabel: string, actorRole: string, targetId: number, value: boolean): MemberUser {
    const tx = this.conn.transaction(() => {
      this.ensureUser(targetId);
      this.conn
        .prepare('UPDATE users SET is_admin = ?, updated_at = ? WHERE user_id = ?')
        .run(value ? 1 : 0, nowSec(), targetId);
      const updated = this.getUser(targetId)!;
      this.addAudit(
        actorId,
        actorLabel,
        actorRole,
        value ? 'admin_on' : 'admin_off',
        targetId,
        formatUserLabel(updated),
        value ? 'Выданы права админа бота' : 'Сняты права админа бота'
      );
      return updated;
    });
    return tx();
  }

  // ----- Punishments (Mutes, Warns, Bans & Iris Chat Manager Sync) -----

  private rowToPunishment(row: Record<string, unknown>): PunishmentRecord {
    const now = nowSec();
    const type = String(row.type) as PunishmentType;
    const revokedAt = row.revoked_at !== null ? Number(row.revoked_at) : null;
    const untilTs = row.until_ts !== null ? Number(row.until_ts) : null;
    const targetId = Number(row.target_id);
    const targetUser = this.conn.prepare('SELECT user_id, username, name FROM users WHERE user_id = ?').get(targetId) as
      | { user_id: number; username: string | null; name: string }
      | undefined;

    const isActive =
      type === 'mute'
        ? revokedAt === null && (untilTs === null || untilTs === 0 || untilTs > now)
        : type === 'warn'
        ? revokedAt === null
        : false;

    return {
      id: Number(row.id),
      chatId: Number(row.chat_id),
      targetId,
      targetLabel: targetUser ? formatUserLabel(targetUser) : `ID:${targetId}`,
      moderatorId: row.moderator_id !== null ? Number(row.moderator_id) : null,
      moderatorLabel: String(row.moderator_label || 'Система'),
      type,
      source: String(row.source) as PunishmentSource,
      reason: String(row.reason || ''),
      durationSec: row.duration_sec !== null ? Number(row.duration_sec) : null,
      createdAt: Number(row.created_at),
      untilTs,
      revokedAt,
      revokedBy: row.revoked_by !== null ? Number(row.revoked_by) : null,
      antiFraudStatus: String(row.anti_fraud_status || 'na') as AntiFraudStatus,
      isActive,
    };
  }

  getActiveMute(chatId: number, targetId: number): PunishmentRecord | null {
    const now = nowSec();
    const row = this.conn
      .prepare(
        `SELECT * FROM punishments
         WHERE chat_id = ? AND target_id = ? AND type = 'mute' AND revoked_at IS NULL
           AND (until_ts IS NULL OR until_ts = 0 OR until_ts > ?)
         ORDER BY id DESC LIMIT 1`
      )
      .get(chatId, targetId, now) as Record<string, unknown> | undefined;
    return row ? this.rowToPunishment(row) : null;
  }

  /**
   * Регистрирует мут от бота/Mini App.
   * Антифрод: мут стартует в статусе 'pending_10m' и засчитывается в прогресс звания модератора
   * только если не был снят досрочно быстрее 10 минут (ANTI_FRAUD_HOLD_SECONDS).
   */
  registerMute(params: {
    chatId: number;
    targetId: number;
    moderatorId: number | null;
    moderatorLabel: string;
    actorRole: string;
    durationSec: number;
    reason: string;
    source: PunishmentSource;
  }): PunishmentRecord {
    const reason = params.reason.trim();
    if (params.source !== 'iris_tg') {
      if (!reason || reason.length < 3) {
        throw new AppError('Укажи причину мута (минимум 3 символа).', 400);
      }
      if (params.durationSec < MIN_MUTE_SECONDS) {
        throw new AppError(`Минимальный срок мута — ${Math.ceil(MIN_MUTE_SECONDS / 60)} минут.`, 400);
      }
    }

    const now = nowSec();
    const untilTs = params.durationSec > 0 ? now + params.durationSec : 0;
    const antiFraudStatus: AntiFraudStatus =
      params.source === 'iris_tg' || params.moderatorId === null ? 'na' : 'pending_10m';

    const tx = this.conn.transaction(() => {
      this.ensureUser(params.targetId);
      if (params.moderatorId !== null) {
        this.ensureUser(params.moderatorId);
      }
      const res = this.conn
        .prepare(
          `INSERT INTO punishments
            (chat_id, target_id, moderator_id, moderator_label, type, source, reason, duration_sec, created_at, until_ts, anti_fraud_status)
           VALUES (?, ?, ?, ?, 'mute', ?, ?, ?, ?, ?, ?)`
        )
        .run(
          params.chatId,
          params.targetId,
          params.moderatorId,
          params.moderatorLabel,
          params.source,
          reason || 'Ограничение в Telegram / Iris',
          params.durationSec || null,
          now,
          untilTs,
          antiFraudStatus
        );

      const target = this.getUser(params.targetId)!;
      this.addAudit(
        params.moderatorId,
        params.moderatorLabel,
        params.actorRole,
        params.source === 'iris_tg' ? 'iris_mute_detected' : 'mute_issue',
        params.targetId,
        formatUserLabel(target),
        `${params.durationSec ? `${Math.round(params.durationSec / 60)} мин` : 'бессрочно'} · Причина: ${reason || 'Iris / Telegram'}`
      );

      const row = this.conn.prepare('SELECT * FROM punishments WHERE id = ?').get(res.lastInsertRowid) as Record<
        string,
        unknown
      >;
      return this.rowToPunishment(row);
    });

    return tx();
  }

  /**
   * Снимает активный мут. Если с момента выдачи прошло меньше 10 минут — помечает мут как
   * 'rejected_early_unmute', поэтому он НЕ засчитывается в прогресс звания модератора.
   */
  revokeActiveMute(params: {
    chatId: number;
    targetId: number;
    actorId: number | null;
    actorLabel: string;
    actorRole: string;
    source: PunishmentSource;
  }): { revokedCount: number; rejectedByAntiFraud: boolean } {
    const now = nowSec();
    const tx = this.conn.transaction(() => {
      const rows = this.conn
        .prepare(
          `SELECT * FROM punishments
           WHERE chat_id = ? AND target_id = ? AND type = 'mute' AND revoked_at IS NULL
             AND (until_ts IS NULL OR until_ts = 0 OR until_ts > ?)`
        )
        .all(params.chatId, params.targetId, now) as Array<Record<string, unknown>>;

      let rejectedByAntiFraud = false;
      for (const row of rows) {
        const createdAt = Number(row.created_at);
        const prevStatus = String(row.anti_fraud_status) as AntiFraudStatus;
        let nextStatus = prevStatus;
        if (prevStatus === 'pending_10m' && now - createdAt < ANTI_FRAUD_HOLD_SECONDS) {
          nextStatus = 'rejected_early_unmute';
          rejectedByAntiFraud = true;
        }
        this.conn
          .prepare('UPDATE punishments SET revoked_at = ?, revoked_by = ?, anti_fraud_status = ? WHERE id = ?')
          .run(now, params.actorId, nextStatus, row.id);
      }

      const target = this.getUser(params.targetId);
      const targetLabel = target ? formatUserLabel(target) : `ID:${params.targetId}`;
      this.addAudit(
        params.actorId,
        params.actorLabel,
        params.actorRole,
        params.source === 'iris_tg' ? 'iris_unmute_detected' : 'mute_revoke',
        params.targetId,
        targetLabel,
        rejectedByAntiFraud
          ? 'Мут снят быстрее 10 минут — не засчитан модератору (антифрод)'
          : 'Мут снят'
      );

      return { revokedCount: rows.length, rejectedByAntiFraud };
    });

    return tx();
  }

  /**
   * Засчитывает все муты со статусом 'pending_10m', которые продержались >= 10 минут без досрочного снятия.
   * Возвращает список модераторов, получивших повышение звания (чтобы выдать им тег в Telegram).
   */
  reconcileAntiFraudMutes(currentSec = nowSec()): Array<{ moderator: MemberUser; promotedTitle: string | null }> {
    const threshold = currentSec - ANTI_FRAUD_HOLD_SECONDS;
    const promotions: Array<{ moderator: MemberUser; promotedTitle: string | null }> = [];

    const tx = this.conn.transaction(() => {
      const pending = this.conn
        .prepare(
          `SELECT * FROM punishments
           WHERE type = 'mute' AND anti_fraud_status = 'pending_10m'
             AND revoked_at IS NULL AND created_at <= ?`
        )
        .all(threshold) as Array<Record<string, unknown>>;

      for (const row of pending) {
        this.conn.prepare("UPDATE punishments SET anti_fraud_status = 'verified' WHERE id = ?").run(row.id);
        const modId = row.moderator_id !== null ? Number(row.moderator_id) : null;
        if (modId === null) continue;

        this.ensureUser(modId);
        this.conn.prepare('UPDATE users SET mutes = mutes + 1, updated_at = ? WHERE user_id = ?').run(currentSec, modId);
        const mod = this.getUser(modId)!;

        let newRank = mod.modRank;
        for (const def of MOD_RANKS) {
          if (mod.mutes >= def.neededMutes && def.rank > newRank) {
            newRank = def.rank;
          }
        }

        let promotedTitle: string | null = null;
        if (newRank > mod.modRank) {
          this.conn.prepare('UPDATE users SET mod_rank = ?, updated_at = ? WHERE user_id = ?').run(newRank, currentSec, modId);
          promotedTitle = modTitleOf(newRank);
          this.addAudit(
            modId,
            formatUserLabel(mod),
            'system',
            'mod_rank_promoted',
            modId,
            formatUserLabel(mod),
            `Автоповышение до «${promotedTitle}» (${mod.mutes} подтверждённых мутов)`
          );
        }

        const updatedMod = this.getUser(modId)!;
        promotions.push({ moderator: updatedMod, promotedTitle });
      }
    });

    tx();
    return promotions;
  }

  registerWarn(params: {
    chatId: number;
    targetId: number;
    moderatorId: number | null;
    moderatorLabel: string;
    actorRole: string;
    reason: string;
    source: PunishmentSource;
  }): { record: PunishmentRecord; activeWarns: number } {
    const reason = params.reason.trim();
    if (!reason || reason.length < 3) {
      throw new AppError('Укажи причину предупреждения (минимум 3 символа).', 400);
    }

    const now = nowSec();
    const tx = this.conn.transaction(() => {
      this.ensureUser(params.targetId);
      const res = this.conn
        .prepare(
          `INSERT INTO punishments
            (chat_id, target_id, moderator_id, moderator_label, type, source, reason, created_at, anti_fraud_status)
           VALUES (?, ?, ?, ?, 'warn', ?, ?, ?, 'na')`
        )
        .run(params.chatId, params.targetId, params.moderatorId, params.moderatorLabel, params.source, reason, now);

      this.conn
        .prepare('UPDATE users SET active_warns = active_warns + 1, updated_at = ? WHERE user_id = ?')
        .run(now, params.targetId);

      const target = this.getUser(params.targetId)!;
      this.addAudit(
        params.moderatorId,
        params.moderatorLabel,
        params.actorRole,
        'warn_issue',
        params.targetId,
        formatUserLabel(target),
        `Варн #${target.activeWarns} · Причина: ${reason}`
      );

      const row = this.conn.prepare('SELECT * FROM punishments WHERE id = ?').get(res.lastInsertRowid) as Record<
        string,
        unknown
      >;
      return { record: this.rowToPunishment(row), activeWarns: target.activeWarns };
    });

    return tx();
  }

  revokeLatestWarn(params: {
    chatId: number;
    targetId: number;
    actorId: number | null;
    actorLabel: string;
    actorRole: string;
  }): { activeWarns: number } {
    const now = nowSec();
    const tx = this.conn.transaction(() => {
      const latest = this.conn
        .prepare(
          `SELECT id FROM punishments
           WHERE chat_id = ? AND target_id = ? AND type = 'warn' AND revoked_at IS NULL
           ORDER BY id DESC LIMIT 1`
        )
        .get(params.chatId, params.targetId) as { id: number } | undefined;

      if (!latest) {
        throw new AppError('У пользователя нет активных варнов.', 400);
      }

      this.conn
        .prepare('UPDATE punishments SET revoked_at = ?, revoked_by = ? WHERE id = ?')
        .run(now, params.actorId, latest.id);
      this.conn
        .prepare('UPDATE users SET active_warns = MAX(0, active_warns - 1), updated_at = ? WHERE user_id = ?')
        .run(now, params.targetId);

      const target = this.getUser(params.targetId)!;
      this.addAudit(
        params.actorId,
        params.actorLabel,
        params.actorRole,
        'warn_revoke',
        params.targetId,
        formatUserLabel(target),
        `Снят 1 варн (осталось: ${target.activeWarns})`
      );
      return { activeWarns: target.activeWarns };
    });
    return tx();
  }

  recordExternalBan(params: {
    chatId: number;
    targetId: number;
    actorId: number | null;
    actorLabel: string;
    reason?: string;
  }): PunishmentRecord {
    const now = nowSec();
    const tx = this.conn.transaction(() => {
      this.ensureUser(params.targetId);
      const res = this.conn
        .prepare(
          `INSERT INTO punishments
            (chat_id, target_id, moderator_id, moderator_label, type, source, reason, created_at, anti_fraud_status)
           VALUES (?, ?, ?, ?, 'ban', 'iris_tg', ?, ?, 'na')`
        )
        .run(
          params.chatId,
          params.targetId,
          params.actorId,
          params.actorLabel,
          params.reason || 'Блокировка в группе (Iris / Telegram)',
          now
        );
      const target = this.getUser(params.targetId)!;
      this.addAudit(
        params.actorId,
        params.actorLabel,
        'iris_tg',
        'iris_ban_detected',
        params.targetId,
        formatUserLabel(target),
        params.reason || 'Блокировка в группе через Iris / Telegram'
      );
      const row = this.conn.prepare('SELECT * FROM punishments WHERE id = ?').get(res.lastInsertRowid) as Record<
        string,
        unknown
      >;
      return this.rowToPunishment(row);
    });
    return tx();
  }

  listPunishments(opts: {
    type?: string;
    source?: string;
    targetId?: number;
    activeOnly?: boolean;
    query?: string;
    limit?: number;
  } = {}): PunishmentRecord[] {
    this.reconcileAntiFraudMutes();
    const safeLimit = Math.max(1, Math.min(opts.limit || 100, 300));
    const conditions: string[] = ['p.chat_id = ?'];
    const params: unknown[] = [ALLOWED_CHAT_ID];

    if (opts.type && opts.type !== 'all') {
      conditions.push('p.type = ?');
      params.push(opts.type);
    }
    if (opts.source && opts.source !== 'all') {
      conditions.push('p.source = ?');
      params.push(opts.source);
    }
    if (opts.targetId) {
      conditions.push('p.target_id = ?');
      params.push(opts.targetId);
    }
    if (opts.activeOnly) {
      conditions.push('p.revoked_at IS NULL AND (p.until_ts IS NULL OR p.until_ts = 0 OR p.until_ts > ?)');
      params.push(nowSec());
    }
    if (opts.query && opts.query.trim()) {
      const q = `%${opts.query.trim().toLowerCase()}%`;
      conditions.push(
        `(lower(p.reason) LIKE ? OR lower(p.moderator_label) LIKE ? OR lower(COALESCE(u.username, '')) LIKE ? OR lower(COALESCE(u.name, '')) LIKE ? OR CAST(p.target_id AS TEXT) LIKE ?)`
      );
      params.push(q, q, q, q, q);
    }

    const rows = this.conn
      .prepare(
        `SELECT p.* FROM punishments p
         LEFT JOIN users u ON u.user_id = p.target_id
         WHERE ${conditions.join(' AND ')}
         ORDER BY p.id DESC LIMIT ?`
      )
      .all(...params, safeLimit) as Array<Record<string, unknown>>;

    return rows.map((r) => this.rowToPunishment(r));
  }

  // ----- RP Requests -----

  private rowToRpRequest(row: Record<string, unknown>): RpRequestRecord {
    const userId = Number(row.user_id);
    const user = this.conn.prepare('SELECT user_id, username, name FROM users WHERE user_id = ?').get(userId) as
      | { user_id: number; username: string | null; name: string }
      | undefined;

    return {
      id: Number(row.id),
      userId,
      userLabel: user ? formatUserLabel(user) : `ID:${userId}`,
      title: String(row.title),
      description: String(row.description),
      proofLink: String(row.proof_link || ''),
      status: String(row.status) as RpRequestStatus,
      reviewerId: row.reviewer_id !== null ? Number(row.reviewer_id) : null,
      reviewerLabel: String(row.reviewer_label || ''),
      reviewComment: String(row.review_comment || ''),
      pointsAwarded: Number(row.points_awarded || 0),
      createdAt: Number(row.created_at),
      reviewedAt: row.reviewed_at !== null ? Number(row.reviewed_at) : null,
    };
  }

  createRpRequest(userId: number, title: string, description: string, proofLink = ''): RpRequestRecord {
    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const cleanLink = proofLink.trim();
    if (cleanTitle.length < 3 || cleanTitle.length > 120) {
      throw new AppError('Название РП должно быть от 3 до 120 символов.', 400);
    }
    if (cleanDesc.length < 5 || cleanDesc.length > 1000) {
      throw new AppError('Описание РП должно быть от 5 до 1000 символов.', 400);
    }
    if (cleanLink) {
      let parsed: URL;
      try {
        parsed = new URL(cleanLink);
      } catch {
        throw new AppError('Ссылка на доказательство должна быть корректным http/https URL.', 400);
      }
      if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
        throw new AppError('Разрешены только ссылки http:// или https://.', 400);
      }
    }

    const tx = this.conn.transaction(() => {
      this.ensureUser(userId);
      const user = this.getUser(userId)!;
      const res = this.conn
        .prepare(
          `INSERT INTO rp_requests (user_id, title, description, proof_link, status, created_at)
           VALUES (?, ?, ?, ?, 'pending', ?)`
        )
        .run(userId, cleanTitle, cleanDesc, cleanLink, nowSec());
      this.addAudit(
        userId,
        formatUserLabel(user),
        'member',
        'rp_request_submit',
        userId,
        formatUserLabel(user),
        `Заявка #${res.lastInsertRowid}: ${cleanTitle}`
      );
      const row = this.conn.prepare('SELECT * FROM rp_requests WHERE id = ?').get(res.lastInsertRowid) as Record<
        string,
        unknown
      >;
      return this.rowToRpRequest(row);
    });
    return tx();
  }

  listRpRequests(opts: { status?: string; userId?: number; limit?: number } = {}): RpRequestRecord[] {
    const safeLimit = Math.max(1, Math.min(opts.limit || 100, 300));
    const conditions: string[] = [];
    const params: unknown[] = [];

    if (opts.status && opts.status !== 'all') {
      conditions.push('status = ?');
      params.push(opts.status);
    }
    if (opts.userId) {
      conditions.push('user_id = ?');
      params.push(opts.userId);
    }
    const where = conditions.length ? `WHERE ${conditions.join(' AND ')}` : '';
    const rows = this.conn
      .prepare(`SELECT * FROM rp_requests ${where} ORDER BY CASE WHEN status = 'pending' THEN 0 ELSE 1 END, id DESC LIMIT ?`)
      .all(...params, safeLimit) as Array<Record<string, unknown>>;

    return rows.map((r) => this.rowToRpRequest(r));
  }

  reviewRpRequest(params: {
    requestId: number;
    decision: 'approved' | 'rejected';
    reviewerId: number | null;
    reviewerLabel: string;
    reviewerRole: string;
    points?: number;
    comment?: string;
  }): RpRequestRecord {
    const points = params.decision === 'approved' ? Math.max(1, Math.min(params.points || 1, 100)) : 0;
    const comment = (params.comment || '').trim().slice(0, 300);

    const tx = this.conn.transaction(() => {
      const row = this.conn.prepare('SELECT * FROM rp_requests WHERE id = ?').get(params.requestId) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        throw new AppError('Заявка на РП не найдена.', 404);
      }
      if (row.status !== 'pending') {
        throw new AppError('Эта заявка уже обработана.', 409);
      }
      const targetId = Number(row.user_id);
      if (params.reviewerRole !== 'master' && params.reviewerId !== null && params.reviewerId === targetId) {
        throw new AppError('Нельзя одобрять собственную заявку на РП.', 403);
      }

      const now = nowSec();
      this.conn
        .prepare(
          `UPDATE rp_requests
           SET status = ?, reviewer_id = ?, reviewer_label = ?, review_comment = ?, points_awarded = ?, reviewed_at = ?
           WHERE id = ?`
        )
        .run(params.decision, params.reviewerId, params.reviewerLabel, comment, points, now, params.requestId);

      this.ensureUser(targetId);
      if (params.decision === 'approved') {
        this.conn
          .prepare('UPDATE users SET points = points + ?, total_rp = total_rp + ?, updated_at = ? WHERE user_id = ?')
          .run(points, points, now, targetId);
      }

      const target = this.getUser(targetId)!;
      this.addAudit(
        params.reviewerId,
        params.reviewerLabel,
        params.reviewerRole,
        params.decision === 'approved' ? 'rp_request_approve' : 'rp_request_reject',
        targetId,
        formatUserLabel(target),
        `Заявка #${params.requestId} («${row.title}»): ${params.decision === 'approved' ? `+${points} балл` : 'отклонена'}${comment ? ` · ${comment}` : ''}`
      );

      const updated = this.conn.prepare('SELECT * FROM rp_requests WHERE id = ?').get(params.requestId) as Record<
        string,
        unknown
      >;
      return this.rowToRpRequest(updated);
    });

    return tx();
  }

  // ----- Level 1 Access Keys (1 Key = 1 Account) -----

  private rowToKey(row: Record<string, unknown>): AccessKeyRecord {
    return {
      id: Number(row.id),
      keyPrefix: String(row.key_prefix),
      role: String(row.role) as AccessKeyRole,
      label: String(row.label || ''),
      boundUserId: row.bound_user_id !== null ? Number(row.bound_user_id) : null,
      boundUsername: row.bound_username ? String(row.bound_username) : null,
      boundName: row.bound_name ? String(row.bound_name) : null,
      isRevoked: Boolean(row.is_revoked),
      createdAt: Number(row.created_at),
      revokedAt: row.revoked_at !== null ? Number(row.revoked_at) : null,
      lastUsedAt: row.last_used_at !== null ? Number(row.last_used_at) : null,
    };
  }

  generateAccessKey(role: AccessKeyRole, label: string, actorLabel = 'Владелец (L2)'): { rawKey: string; record: AccessKeyRecord } {
    if (!['moderator', 'rp_admin', 'universal'].includes(role)) {
      throw new AppError('Недопустимая роль ключа.', 400);
    }
    const cleanLabel = label.trim().slice(0, 80);
    const bytes = crypto.randomBytes(12).toString('hex').toUpperCase();
    const rawKey = `RPG-${bytes.slice(0, 6)}-${bytes.slice(6, 12)}-${bytes.slice(12, 18)}-${bytes.slice(18, 24)}`;
    const keyHash = sha256Hex(rawKey);
    const keyPrefix = `${rawKey.slice(0, 10)}••••${rawKey.slice(-4)}`;

    const tx = this.conn.transaction(() => {
      const res = this.conn
        .prepare(
          `INSERT INTO access_keys (key_prefix, key_hash, role, label, created_at)
           VALUES (?, ?, ?, ?, ?)`
        )
        .run(keyPrefix, keyHash, role, cleanLabel, nowSec());
      this.addAudit(
        null,
        actorLabel,
        'master',
        'key_generate',
        null,
        cleanLabel || keyPrefix,
        `Создан ключ ${keyPrefix} с ролью ${role}`
      );
      const row = this.conn.prepare('SELECT * FROM access_keys WHERE id = ?').get(res.lastInsertRowid) as Record<
        string,
        unknown
      >;
      return { rawKey, record: this.rowToKey(row) };
    });

    return tx();
  }

  listAccessKeys(): AccessKeyRecord[] {
    const rows = this.conn.prepare('SELECT * FROM access_keys ORDER BY is_revoked ASC, id DESC').all() as Array<
      Record<string, unknown>
    >;
    return rows.map((r) => this.rowToKey(r));
  }

  getActiveKeyForUser(userId: number): AccessKeyRecord | null {
    const row = this.conn
      .prepare('SELECT * FROM access_keys WHERE bound_user_id = ? AND is_revoked = 0 ORDER BY id DESC LIMIT 1')
      .get(userId) as Record<string, unknown> | undefined;
    return row ? this.rowToKey(row) : null;
  }

  revokeAccessKey(keyId: number, actorLabel = 'Владелец (L2)'): AccessKeyRecord {
    const tx = this.conn.transaction(() => {
      const row = this.conn.prepare('SELECT * FROM access_keys WHERE id = ?').get(keyId) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        throw new AppError('Ключ доступа не найден.', 404);
      }
      const now = nowSec();
      this.conn.prepare('UPDATE access_keys SET is_revoked = 1, revoked_at = ? WHERE id = ?').run(now, keyId);
      // Мгновенно аннулируем все активные сессии этого ключа
      this.conn.prepare('UPDATE sessions SET revoked = 1 WHERE key_id = ?').run(keyId);

      this.addAudit(
        null,
        actorLabel,
        'master',
        'key_revoke',
        row.bound_user_id !== null ? Number(row.bound_user_id) : null,
        String(row.label || row.key_prefix),
        `Отозван ключ ${row.key_prefix} (активные сессии завершены)`
      );
      const updated = this.conn.prepare('SELECT * FROM access_keys WHERE id = ?').get(keyId) as Record<string, unknown>;
      return this.rowToKey(updated);
    });
    return tx();
  }

  authenticateWithL1Key(
    rawKey: string,
    account: { userId: number; username?: string | null; name?: string }
  ): { token: string; key: AccessKeyRecord; userLabel: string } {
    const cleanKey = rawKey.trim().toUpperCase();
    if (!cleanKey) {
      throw new AppError('Введи ключ доступа.', 400);
    }
    if (!Number.isInteger(account.userId) || account.userId <= 0) {
      throw new AppError('Требуется корректный числовой Telegram ID для привязки ключа (1 ключ = 1 аккаунт).', 400);
    }

    const keyHash = sha256Hex(cleanKey);
    const tx = this.conn.transaction(() => {
      const row = this.conn.prepare('SELECT * FROM access_keys WHERE key_hash = ?').get(keyHash) as
        | Record<string, unknown>
        | undefined;
      if (!row) {
        throw new AppError('Неверный ключ доступа.', 401);
      }
      if (Number(row.is_revoked) === 1) {
        throw new AppError('Этот ключ отозван и заблокирован администратором 2-го уровня.', 403);
      }

      const boundId = row.bound_user_id !== null ? Number(row.bound_user_id) : null;
      if (boundId !== null && boundId !== account.userId) {
        this.addAudit(
          account.userId,
          formatUserLabel(account),
          'unauthorized',
          'key_hijack_blocked',
          boundId,
          String(row.key_prefix),
          `Заблокирована попытка входа по чужому ключу ${row.key_prefix} (привязан к ID:${boundId})`
        );
        throw new AppError(
          `Этот ключ уже привязан к другому аккаунту (ID:${boundId}). Правило «1 ключ = 1 аккаунт».`,
          403
        );
      }

      const now = nowSec();
      this.touchUser(account.userId, account.username ?? null, account.name || '');
      const user = this.getUser(account.userId)!;
      const userLabel = formatUserLabel(user);

      if (boundId === null) {
        this.conn
          .prepare(
            `UPDATE access_keys
             SET bound_user_id = ?, bound_username = ?, bound_name = ?, last_used_at = ?
             WHERE id = ?`
          )
          .run(account.userId, user.username, user.name, now, row.id);
        this.addAudit(
          account.userId,
          userLabel,
          String(row.role),
          'key_bound',
          account.userId,
          String(row.key_prefix),
          `Ключ ${row.key_prefix} (${row.role}) впервые привязан к аккаунту ${userLabel}`
        );
      } else {
        this.conn
          .prepare('UPDATE access_keys SET last_used_at = ?, bound_username = COALESCE(?, bound_username) WHERE id = ?')
          .run(now, user.username, row.id);
      }

      const token = crypto.randomBytes(32).toString('base64url');
      const tokenHash = sha256Hex(token);
      const expiresAt = now + 7 * 86400;
      this.conn
        .prepare(
          `INSERT INTO sessions (token_hash, level, key_id, user_id, user_label, role, created_at, expires_at, revoked)
           VALUES (?, 1, ?, ?, ?, ?, ?, ?, 0)`
        )
        .run(tokenHash, row.id, account.userId, userLabel, row.role, now, expiresAt);

      const updatedRow = this.conn.prepare('SELECT * FROM access_keys WHERE id = ?').get(row.id) as Record<
        string,
        unknown
      >;
      return { token, key: this.rowToKey(updatedRow), userLabel };
    });

    return tx();
  }

  createL2Session(): { token: string; expiresAt: number } {
    const now = nowSec();
    const token = crypto.randomBytes(32).toString('base64url');
    const tokenHash = sha256Hex(token);
    const expiresAt = now + 24 * 3600;
    this.conn
      .prepare(
        `INSERT INTO sessions (token_hash, level, key_id, user_id, user_label, role, created_at, expires_at, revoked)
         VALUES (?, 2, NULL, ?, ?, 'master', ?, ?, 0)`
      )
      .run(tokenHash, this.getOwnerId(), `@${OWNER_USERNAME} (L2)`, now, expiresAt);
    this.addAudit(this.getOwnerId(), `@${OWNER_USERNAME}`, 'master', 'l2_login', null, '', 'Вход в панель 2-го уровня');
    return { token, expiresAt };
  }

  getValidSession(rawToken: string): SessionRecord | null {
    if (!rawToken) return null;
    const tokenHash = sha256Hex(rawToken);
    const now = nowSec();
    const row = this.conn
      .prepare(
        `SELECT s.*, k.is_revoked AS key_revoked, k.label AS key_label
         FROM sessions s
         LEFT JOIN access_keys k ON k.id = s.key_id
         WHERE s.token_hash = ? AND s.revoked = 0 AND s.expires_at > ?`
      )
      .get(tokenHash, now) as Record<string, unknown> | undefined;

    if (!row) return null;
    if (Number(row.level) === 1 && Number(row.key_revoked) === 1) {
      return null;
    }

    return {
      tokenHash,
      level: Number(row.level) as 1 | 2,
      keyId: row.key_id !== null ? Number(row.key_id) : null,
      userId: row.user_id !== null ? Number(row.user_id) : null,
      userLabel: String(row.user_label || ''),
      role: String(row.role) as AccessKeyRole | 'master',
      expiresAt: Number(row.expires_at),
      keyLabel: row.key_label ? String(row.key_label) : undefined,
    };
  }

  revokeSession(rawToken: string): void {
    if (!rawToken) return;
    this.conn.prepare('UPDATE sessions SET revoked = 1 WHERE token_hash = ?').run(sha256Hex(rawToken));
  }

  getDashboardStats(): {
    totalMembers: number;
    activeMutes: number;
    pendingAntiFraudMutes: number;
    rejectedAntiFraudMutes: number;
    totalWarnsActive: number;
    pendingRpRequests: number;
    activeKeys: number;
    irisEventsCount: number;
  } {
    this.reconcileAntiFraudMutes();
    const now = nowSec();
    const totalMembers = Number((this.conn.prepare('SELECT COUNT(*) AS c FROM users').get() as { c: number }).c);
    const activeMutes = Number(
      (
        this.conn
          .prepare(
            `SELECT COUNT(*) AS c FROM punishments
             WHERE chat_id = ? AND type = 'mute' AND revoked_at IS NULL
               AND (until_ts IS NULL OR until_ts = 0 OR until_ts > ?)`
          )
          .get(ALLOWED_CHAT_ID, now) as { c: number }
      ).c
    );
    const pendingAntiFraudMutes = Number(
      (
        this.conn
          .prepare(
            `SELECT COUNT(*) AS c FROM punishments
             WHERE type = 'mute' AND anti_fraud_status = 'pending_10m' AND revoked_at IS NULL`
          )
          .get() as { c: number }
      ).c
    );
    const rejectedAntiFraudMutes = Number(
      (
        this.conn
          .prepare(`SELECT COUNT(*) AS c FROM punishments WHERE type = 'mute' AND anti_fraud_status = 'rejected_early_unmute'`)
          .get() as { c: number }
      ).c
    );
    const totalWarnsActive = Number(
      (
        this.conn
          .prepare(`SELECT COUNT(*) AS c FROM punishments WHERE chat_id = ? AND type = 'warn' AND revoked_at IS NULL`)
          .get(ALLOWED_CHAT_ID) as { c: number }
      ).c
    );
    const pendingRpRequests = Number(
      (this.conn.prepare(`SELECT COUNT(*) AS c FROM rp_requests WHERE status = 'pending'`).get() as { c: number }).c
    );
    const activeKeys = Number(
      (this.conn.prepare(`SELECT COUNT(*) AS c FROM access_keys WHERE is_revoked = 0`).get() as { c: number }).c
    );
    const irisEventsCount = Number(
      (this.conn.prepare(`SELECT COUNT(*) AS c FROM punishments WHERE source = 'iris_tg'`).get() as { c: number }).c
    );

    return {
      totalMembers,
      activeMutes,
      pendingAntiFraudMutes,
      rejectedAntiFraudMutes,
      totalWarnsActive,
      pendingRpRequests,
      activeKeys,
      irisEventsCount,
    };
  }
}
