import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ALLOWED_CHAT_ID,
  ANTI_FRAUD_HOLD_SECONDS,
  AUTO_PROMOTE,
  HOST_RANKS,
  MAX_MUTE_SECONDS,
  MIN_MUTE_SECONDS,
  MOD_RANKS,
  OWNER_USERNAME,
  PORT,
} from './server/config.js';
import { AppError, formatUserLabel, RPDatabase } from './server/db.js';
import {
  attachTelegramUser,
  extractBearerToken,
  requireL1,
  requireL2,
  type AuthedRequest,
} from './server/auth.js';
import { tagNoteText, TelegramBotEngine } from './server/telegramBot.js';
import type { AccessKeyRole, PublicConfig } from './src/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const isProd = process.env.NODE_ENV === 'production';

const db = new RPDatabase();
const bot = new TelegramBotEngine(db);

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '256kb' }));
app.use(attachTelegramUser(db));

function wrap(fn: (req: AuthedRequest, res: Response) => Promise<void> | void) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res)).catch(next);
  };
}

function parsePositiveInt(val: unknown, fieldName: string): number {
  const num = Number(val);
  if (!Number.isInteger(num) || num <= 0) {
    throw new AppError(`Поле «${fieldName}» должно быть положительным целым числом.`, 400);
  }
  return num;
}

// -----------------------------------------------------------------------------
// Config & Authenticated Workspace API (strictly hidden from unauthenticated users)
// -----------------------------------------------------------------------------

app.get(
  '/api/config',
  wrap((req, res) => {
    const token = extractBearerToken(req);
    const session = db.getValidSession(token);
    if (!session) {
      res.json({
        locked: true,
        l2NeedsSetup: db.l2NeedsSetup(),
        l2UsingEnvPassword: db.isL2UsingEnvPassword(),
      });
      return;
    }

    const botStatus = bot.getStatus();
    const payload: PublicConfig = {
      allowedChatId: ALLOWED_CHAT_ID,
      ownerUsername: OWNER_USERNAME,
      autoPromote: AUTO_PROMOTE,
      minMuteSeconds: MIN_MUTE_SECONDS,
      maxMuteSeconds: MAX_MUTE_SECONDS,
      antiFraudHoldSeconds: ANTI_FRAUD_HOLD_SECONDS,
      botConfigured: botStatus.configured,
      botUsername: botStatus.username,
      botPollingActive: botStatus.pollingActive,
      l2NeedsSetup: db.l2NeedsSetup(),
      l2UsingEnvPassword: db.isL2UsingEnvPassword(),
      hostRanks: HOST_RANKS,
      modRanks: MOD_RANKS,
    };
    res.json(payload);
  })
);

app.get(
  '/api/stats',
  requireL1(db),
  wrap((_req, res) => {
    res.json(db.getDashboardStats());
  })
);

app.get(
  '/api/me',
  requireL1(db),
  wrap((req, res) => {
    db.reconcileAntiFraudMutes();
    if (req.tgUser) {
      const user = db.getUser(req.tgUser.id);
      res.json({ verifiedViaTelegram: true, user });
      return;
    }
    const queryUserId = req.query.userId ? Number(req.query.userId) : req.session?.userId ?? null;
    const user = queryUserId && Number.isInteger(queryUserId) ? db.getUser(queryUserId) : null;
    res.json({ verifiedViaTelegram: false, user });
  })
);

app.post(
  '/api/member/register',
  requireL1(db),
  wrap((req, res) => {
    if (req.tgUser) {
      const fullName = [req.tgUser.first_name, req.tgUser.last_name].filter(Boolean).join(' ').trim();
      db.touchUser(req.tgUser.id, req.tgUser.username || null, fullName);
      res.json({ user: db.getUser(req.tgUser.id) });
      return;
    }
    const userId = parsePositiveInt(req.body?.userId, 'Telegram ID');
    const username = typeof req.body?.username === 'string' ? req.body.username.replace(/^@/, '').trim() : null;
    const name = typeof req.body?.name === 'string' ? req.body.name.trim().slice(0, 80) : '';
    db.touchUser(userId, username || null, name);
    res.json({ user: db.getUser(userId) });
  })
);

app.get(
  '/api/members',
  requireL1(db),
  wrap((req, res) => {
    db.reconcileAntiFraudMutes();
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    res.json({ members: db.listUsers(query, limit) });
  })
);

app.get(
  '/api/leaderboard',
  requireL1(db),
  wrap((req, res) => {
    db.reconcileAntiFraudMutes();
    const limit = req.query.limit ? Number(req.query.limit) : 30;
    res.json({ users: db.getTopUsers(limit) });
  })
);

app.post(
  '/api/ranks/buy',
  requireL1(db),
  wrap(async (req, res) => {
    const userId = req.tgUser ? req.tgUser.id : parsePositiveInt(req.body?.userId, 'Telegram ID');
    const updated = db.buyNextHostRank(userId);
    const tagStatus = await bot.applyTag(ALLOWED_CHAT_ID, updated);
    res.json({
      user: updated,
      tagStatus,
      tagNote: tagNoteText(tagStatus),
    });
  })
);

app.post(
  '/api/tag/sync',
  requireL1(db),
  wrap(async (req, res) => {
    const userId = req.tgUser ? req.tgUser.id : parsePositiveInt(req.body?.userId, 'Telegram ID');
    const user = db.getUser(userId);
    if (!user) throw new AppError('Пользователь не найден в базе.', 404);
    if (!user.tagTitle) throw new AppError('У пользователя пока нет должности для выдачи тега.', 400);
    const status = await bot.applyTag(ALLOWED_CHAT_ID, user);
    res.json({ status, note: tagNoteText(status) || (status === 'ok' ? `Тег «${user.tagTitle}» синхронизирован.` : '') });
  })
);

app.get(
  '/api/punishments',
  requireL1(db),
  wrap((req, res) => {
    const type = typeof req.query.type === 'string' ? req.query.type : 'all';
    const source = typeof req.query.source === 'string' ? req.query.source : 'all';
    const targetId = req.query.targetId ? Number(req.query.targetId) : undefined;
    const activeOnly = req.query.activeOnly === '1' || req.query.activeOnly === 'true';
    const query = typeof req.query.q === 'string' ? req.query.q : undefined;
    const limit = req.query.limit ? Number(req.query.limit) : 100;
    res.json({
      punishments: db.listPunishments({ type, source, targetId, activeOnly, query, limit }),
    });
  })
);

app.get(
  '/api/rp-requests',
  requireL1(db),
  wrap((req, res) => {
    const status = typeof req.query.status === 'string' ? req.query.status : 'all';
    const userId = req.query.userId ? Number(req.query.userId) : undefined;
    res.json({ requests: db.listRpRequests({ status, userId }) });
  })
);

app.post(
  '/api/rp-requests',
  requireL1(db),
  wrap((req, res) => {
    const userId = req.tgUser ? req.tgUser.id : parsePositiveInt(req.body?.userId, 'Telegram ID');
    const title = String(req.body?.title || '');
    const description = String(req.body?.description || '');
    const proofLink = String(req.body?.proofLink || '');
    const created = db.createRpRequest(userId, title, description, proofLink);
    res.status(201).json({ request: created });
  })
);

// -----------------------------------------------------------------------------
// Authentication (Level 1 Key Auth & Level 2 Master Password Auth)
// -----------------------------------------------------------------------------

app.post(
  '/api/auth/l1/login',
  wrap((req, res) => {
    const rawKey = String(req.body?.key || '');
    const account = req.tgUser
      ? {
          userId: req.tgUser.id,
          username: req.tgUser.username || null,
          name: [req.tgUser.first_name, req.tgUser.last_name].filter(Boolean).join(' ').trim(),
        }
      : {
          userId: parsePositiveInt(req.body?.userId, 'Telegram ID'),
          username: typeof req.body?.username === 'string' ? req.body.username : null,
          name: typeof req.body?.name === 'string' ? req.body.name : '',
        };

    const result = db.authenticateWithL1Key(rawKey, account);
    res.json({
      session: {
        token: result.token,
        level: 1,
        keyId: result.key.id,
        role: result.key.role,
        userId: account.userId,
        userLabel: result.userLabel,
        keyLabel: result.key.label,
      },
    });
  })
);

app.post(
  '/api/auth/l2/setup',
  wrap((req, res) => {
    const password = String(req.body?.password || '');
    db.setupL2Password(password);
    const { token } = db.createL2Session();
    res.status(201).json({
      session: {
        token,
        level: 2,
        role: 'master',
        userLabel: `@${OWNER_USERNAME} (L2)`,
      },
    });
  })
);

app.post(
  '/api/auth/l2/login',
  wrap((req, res) => {
    if (db.l2NeedsSetup()) {
      throw new AppError('Сначала установите мастер-пароль 2-го уровня.', 409);
    }
    const password = String(req.body?.password || '');
    if (!db.verifyL2Password(password)) {
      db.addAudit(null, 'Неизвестный', 'unauthorized', 'l2_login_failed', null, '', 'Неверный пароль 2-го уровня');
      throw new AppError('Неверный пароль 2-го уровня.', 401);
    }
    const { token } = db.createL2Session();
    res.json({
      session: {
        token,
        level: 2,
        role: 'master',
        userLabel: `@${OWNER_USERNAME} (L2)`,
      },
    });
  })
);

app.post(
  '/api/auth/logout',
  wrap((req, res) => {
    const token = extractBearerToken(req);
    if (token) db.revokeSession(token);
    res.json({ ok: true });
  })
);

app.get(
  '/api/auth/session',
  wrap((req, res) => {
    const token = extractBearerToken(req);
    const session = db.getValidSession(token);
    if (!session) {
      res.status(401).json({ valid: false });
      return;
    }
    res.json({
      valid: true,
      level: session.level,
      role: session.role,
      userId: session.userId,
      userLabel: session.userLabel,
      keyId: session.keyId,
      keyLabel: session.keyLabel || '',
    });
  })
);

// -----------------------------------------------------------------------------
// Level 1 Admin API (Role-Gated: Moderator & RP-Admin)
// -----------------------------------------------------------------------------

app.post(
  '/api/admin/l1/mute',
  requireL1(db, ['moderator']),
  wrap(async (req, res) => {
    const session = req.session!;
    const targetId = parsePositiveInt(req.body?.targetId, 'ID участника');
    const durationMin = Number(req.body?.durationMinutes);
    const reason = String(req.body?.reason || '').trim();

    if (!Number.isFinite(durationMin) || durationMin < Math.ceil(MIN_MUTE_SECONDS / 60)) {
      throw new AppError(`Минимальный срок мута — ${Math.ceil(MIN_MUTE_SECONDS / 60)} минут.`, 400);
    }
    const durationSec = Math.min(Math.round(durationMin * 60), MAX_MUTE_SECONDS);
    if (reason.length < 3) {
      throw new AppError('Укажи причину мута (минимум 3 символа).', 400);
    }
    if (session.userId && targetId === session.userId) {
      throw new AppError('Нельзя замутить самого себя.', 400);
    }
    const target = db.getUser(targetId);
    if (target && (target.isOwner || target.isAdmin)) {
      throw new AppError('Нельзя замутить владельца или админа бота.', 403);
    }
    if (db.getActiveMute(ALLOWED_CHAT_ID, targetId)) {
      throw new AppError('Этот участник уже находится в муте.', 409);
    }

    const tgResult = await bot.restrictInTelegram(ALLOWED_CHAT_ID, targetId, durationSec);
    const record = db.registerMute({
      chatId: ALLOWED_CHAT_ID,
      targetId,
      moderatorId: session.userId,
      moderatorLabel: session.userLabel,
      actorRole: session.role,
      durationSec,
      reason,
      source: 'miniapp',
    });

    res.status(201).json({
      punishment: record,
      telegramApplied: tgResult.telegramApplied,
      note: tgResult.note || '',
    });
  })
);

app.post(
  '/api/admin/l1/unmute',
  requireL1(db, ['moderator']),
  wrap(async (req, res) => {
    const session = req.session!;
    const targetId = parsePositiveInt(req.body?.targetId, 'ID участника');
    const tgResult = await bot.unrestrictInTelegram(ALLOWED_CHAT_ID, targetId);
    const revoked = db.revokeActiveMute({
      chatId: ALLOWED_CHAT_ID,
      targetId,
      actorId: session.userId,
      actorLabel: session.userLabel,
      actorRole: session.role,
      source: 'miniapp',
    });
    res.json({
      ...revoked,
      telegramApplied: tgResult.telegramApplied,
      note: tgResult.note || '',
    });
  })
);

app.post(
  '/api/admin/l1/warn',
  requireL1(db, ['moderator']),
  wrap((req, res) => {
    const session = req.session!;
    const targetId = parsePositiveInt(req.body?.targetId, 'ID участника');
    const reason = String(req.body?.reason || '').trim();
    if (session.userId && targetId === session.userId) {
      throw new AppError('Нельзя выдать варн самому себе.', 400);
    }
    const target = db.getUser(targetId);
    if (target && (target.isOwner || target.isAdmin)) {
      throw new AppError('Нельзя выдать варн владельцу или админу бота.', 403);
    }
    const result = db.registerWarn({
      chatId: ALLOWED_CHAT_ID,
      targetId,
      moderatorId: session.userId,
      moderatorLabel: session.userLabel,
      actorRole: session.role,
      reason,
      source: 'miniapp',
    });
    res.status(201).json(result);
  })
);

app.post(
  '/api/admin/l1/unwarn',
  requireL1(db, ['moderator']),
  wrap((req, res) => {
    const session = req.session!;
    const targetId = parsePositiveInt(req.body?.targetId, 'ID участника');
    const result = db.revokeLatestWarn({
      chatId: ALLOWED_CHAT_ID,
      targetId,
      actorId: session.userId,
      actorLabel: session.userLabel,
      actorRole: session.role,
    });
    res.json(result);
  })
);

app.post(
  '/api/admin/l1/topics',
  requireL1(db, ['moderator']),
  wrap(async (req, res) => {
    const session = req.session!;
    const name = String(req.body?.name || '');
    const created = await bot.createTopicInTelegram(ALLOWED_CHAT_ID, name);
    db.addAudit(
      session.userId,
      session.userLabel,
      session.role,
      'topic_create',
      null,
      created.name,
      `Создана тема #${created.threadId}`
    );
    res.status(201).json({ topic: created });
  })
);

app.post(
  '/api/admin/l1/rp-requests/:id/review',
  requireL1(db, ['rp_admin']),
  wrap((req, res) => {
    const session = req.session!;
    const requestId = parsePositiveInt(req.params.id, 'ID заявки');
    const decision = req.body?.decision === 'rejected' ? 'rejected' : 'approved';
    const points = session.level === 2 ? Number(req.body?.points || 1) : 1;
    const comment = String(req.body?.comment || '');

    const updated = db.reviewRpRequest({
      requestId,
      decision,
      reviewerId: session.userId,
      reviewerLabel: session.userLabel,
      reviewerRole: session.role,
      points,
      comment,
    });
    res.json({ request: updated });
  })
);

app.post(
  '/api/admin/l1/rp-credit',
  requireL1(db, ['rp_admin']),
  wrap((req, res) => {
    const session = req.session!;
    const targetId = parsePositiveInt(req.body?.targetId, 'ID участника');
    if (session.level !== 2 && session.userId === targetId) {
      throw new AppError('Нельзя начислять РП самому себе.', 403);
    }
    const amount = session.level === 2 ? parsePositiveInt(req.body?.amount ?? 1, 'Количество') : 1;
    const note = String(req.body?.note || '').trim().slice(0, 200);
    const user = db.addPoints(session.userId, session.userLabel, session.role, targetId, amount, true, note);
    res.json({ user });
  })
);

// -----------------------------------------------------------------------------
// Level 2 Master Admin API (Key Generator, Member Control, Full Audit Log)
// -----------------------------------------------------------------------------

app.get(
  '/api/admin/l2/keys',
  requireL2(db),
  wrap((_req, res) => {
    res.json({ keys: db.listAccessKeys() });
  })
);

app.post(
  '/api/admin/l2/keys',
  requireL2(db),
  wrap((req, res) => {
    const role = String(req.body?.role || 'moderator') as AccessKeyRole;
    const label = String(req.body?.label || '');
    const result = db.generateAccessKey(role, label, req.session!.userLabel);
    res.status(201).json(result);
  })
);

app.post(
  '/api/admin/l2/keys/:id/revoke',
  requireL2(db),
  wrap((req, res) => {
    const keyId = parsePositiveInt(req.params.id, 'ID ключа');
    const record = db.revokeAccessKey(keyId, req.session!.userLabel);
    res.json({ key: record });
  })
);

app.post(
  '/api/admin/l2/members',
  requireL2(db),
  wrap((req, res) => {
    const userId = parsePositiveInt(req.body?.userId, 'Telegram ID');
    const username = typeof req.body?.username === 'string' ? req.body.username : null;
    const name = typeof req.body?.name === 'string' ? req.body.name : '';
    db.touchUser(userId, username, name);
    const user = db.getUser(userId)!;
    db.addAudit(req.session!.userId, req.session!.userLabel, 'master', 'member_add', userId, formatUserLabel(user), 'Добавлен вручную через L2');
    res.status(201).json({ user });
  })
);

app.post(
  '/api/admin/l2/points',
  requireL2(db),
  wrap((req, res) => {
    const targetId = parsePositiveInt(req.body?.targetId, 'ID участника');
    const mode = String(req.body?.mode || 'give');
    const amount = parsePositiveInt(req.body?.amount, 'Количество баллов');
    const note = String(req.body?.note || '').trim().slice(0, 200);
    const session = req.session!;

    const user =
      mode === 'take'
        ? db.removePoints(session.userId, session.userLabel, 'master', targetId, amount, note)
        : db.addPoints(session.userId, session.userLabel, 'master', targetId, amount, mode === 'rp', note);
    res.json({ user });
  })
);

app.post(
  '/api/admin/l2/ranks',
  requireL2(db),
  wrap(async (req, res) => {
    const targetId = parsePositiveInt(req.body?.targetId, 'ID участника');
    const hostRank = req.body?.hostRank !== undefined ? Number(req.body.hostRank) : undefined;
    const modRank = req.body?.modRank !== undefined ? Number(req.body.modRank) : undefined;
    const user = db.setRanksManually(req.session!.userId, req.session!.userLabel, 'master', targetId, hostRank, modRank);
    const tagStatus = user.tagTitle ? await bot.applyTag(ALLOWED_CHAT_ID, user) : 'no_title';
    res.json({ user, tagStatus, tagNote: tagNoteText(tagStatus) });
  })
);

app.post(
  '/api/admin/l2/retag',
  requireL2(db),
  wrap(async (req, res) => {
    const result = await bot.retagChat(ALLOWED_CHAT_ID);
    db.addAudit(
      req.session!.userId,
      req.session!.userLabel,
      'master',
      'retag_all',
      null,
      `Группа ${ALLOWED_CHAT_ID}`,
      `Выдано тегов: ${result.given} из ${result.total}`
    );
    res.json(result);
  })
);

app.get(
  '/api/admin/l2/audit',
  requireL2(db),
  wrap((req, res) => {
    const limit = req.query.limit ? Number(req.query.limit) : 150;
    const action = typeof req.query.action === 'string' ? req.query.action : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json({ entries: db.listAudit(limit, action, q) });
  })
);

// Error handler for /api/*
app.use('/api', (err: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: err.message });
    return;
  }
  console.error('[API Error]', err);
  res.status(500).json({ error: 'Внутренняя ошибка сервера.' });
});

// -----------------------------------------------------------------------------
// Frontend Serving (Vite Dev Middleware or Static Production Build)
// -----------------------------------------------------------------------------

async function bootstrap(): Promise<void> {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`[Server] RP Guard запущен на http://0.0.0.0:${PORT}`);
    void bot.start();
  });

  const shutdown = () => {
    bot.stop();
    db.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

void bootstrap();
