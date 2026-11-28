import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { TELEGRAM_BOT_TOKEN } from './config.js';
import type { RPDatabase, SessionRecord } from './db.js';
import type { AccessKeyRole } from '../src/types.js';

export interface TelegramWebAppUser {
  id: number;
  username?: string;
  first_name?: string;
  last_name?: string;
}

export interface AuthedRequest extends Request {
  session?: SessionRecord;
  tgUser?: TelegramWebAppUser | null;
}

/**
 * Верифицирует Telegram Mini App initData с помощью HMAC-SHA256 по документации Telegram.
 */
export function verifyTelegramInitData(initData: string): TelegramWebAppUser | null {
  if (!initData || !TELEGRAM_BOT_TOKEN) return null;
  try {
    const params = new URLSearchParams(initData);
    const hash = params.get('hash');
    if (!hash) return null;

    const pairs: string[] = [];
    params.forEach((value, key) => {
      if (key !== 'hash') {
        pairs.push(`${key}=${value}`);
      }
    });
    pairs.sort();
    const dataCheckString = pairs.join('\n');

    const secretKey = crypto.createHmac('sha256', 'WebAppData').update(TELEGRAM_BOT_TOKEN).digest();
    const computed = crypto.createHmac('sha256', secretKey).update(dataCheckString).digest('hex');

    const computedBuf = Buffer.from(computed, 'hex');
    const hashBuf = Buffer.from(hash, 'hex');
    if (computedBuf.length !== hashBuf.length || !crypto.timingSafeEqual(computedBuf, hashBuf)) {
      return null;
    }

    const authDate = Number(params.get('auth_date') || '0');
    const now = Math.floor(Date.now() / 1000);
    if (!authDate || now - authDate > 86400) {
      return null;
    }

    const userJson = params.get('user');
    if (!userJson) return null;
    const parsed = JSON.parse(userJson) as TelegramWebAppUser;
    if (!parsed || typeof parsed.id !== 'number') return null;
    return parsed;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Bearer ')) return '';
  return header.slice(7).trim();
}

export function attachTelegramUser(db: RPDatabase) {
  return (req: AuthedRequest, _res: Response, next: NextFunction): void => {
    const initData = String(req.headers['x-telegram-init-data'] || '');
    const tgUser = verifyTelegramInitData(initData);
    if (tgUser) {
      const fullName = [tgUser.first_name, tgUser.last_name].filter(Boolean).join(' ').trim();
      db.touchUser(tgUser.id, tgUser.username || null, fullName);
      req.tgUser = tgUser;
    } else {
      req.tgUser = null;
    }
    next();
  };
}

export function requireL1(db: RPDatabase, allowedRoles?: AccessKeyRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    const session = db.getValidSession(token);
    if (!session) {
      res.status(401).json({ error: 'Сессия недействительна или ключ отозван. Войдите снова.' });
      return;
    }
    if (session.level === 2) {
      req.session = session;
      next();
      return;
    }
    if (
      allowedRoles &&
      allowedRoles.length > 0 &&
      session.role !== 'universal' &&
      !allowedRoles.includes(session.role as AccessKeyRole)
    ) {
      res.status(403).json({ error: 'У вашего ключа нет прав для этого раздела.' });
      return;
    }
    req.session = session;
    next();
  };
}

export function requireL2(db: RPDatabase) {
  return (req: AuthedRequest, res: Response, next: NextFunction): void => {
    const token = extractBearerToken(req);
    const session = db.getValidSession(token);
    if (!session || session.level !== 2) {
      res.status(403).json({ error: 'Требуется авторизация 2-го уровня админки.' });
      return;
    }
    req.session = session;
    next();
  };
}
