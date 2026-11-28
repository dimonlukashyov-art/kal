import { useEffect, useState } from 'react';
import { Check, KeyRound, LogOut, MessageSquarePlus, ShieldAlert, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  antiFraudLabel,
  formatCountdown,
  formatDateTime,
  formatDuration,
  isSafeHttpUrl,
  roleLabel,
} from '../lib/format';
import type {
  L1Session,
  L2Session,
  MemberUser,
  PublicConfig,
  PunishmentRecord,
  RpRequestRecord,
} from '../types';

interface AdminL1ViewProps {
  config: PublicConfig | null;
  session: L1Session | null;
  l2Session: L2Session | null;
  verifiedViaTelegram: boolean;
  telegramUserId: number | null;
  members: MemberUser[];
  punishments: PunishmentRecord[];
  rpRequests: RpRequestRecord[];
  onLogin: (session: L1Session) => void;
  onLogout: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, type?: 'ok' | 'err') => void;
}

export function AdminL1View({
  config,
  session,
  l2Session,
  verifiedViaTelegram,
  telegramUserId,
  members,
  punishments,
  rpRequests,
  onLogin,
  onLogout,
  onRefresh,
  onNotify,
}: AdminL1ViewProps) {
  const effectiveSession: L1Session | null =
    session ||
    (l2Session
      ? {
          token: l2Session.token,
          level: 1,
          keyId: 0,
          role: 'universal',
          userId: telegramUserId || 0,
          userLabel: l2Session.userLabel,
          keyLabel: 'Доступ 2-го уровня',
        }
      : null);

  // Login state
  const [keyInput, setKeyInput] = useState('');
  const [accountIdInput, setAccountIdInput] = useState(telegramUserId ? String(telegramUserId) : '');
  const [accountNameInput, setAccountNameInput] = useState('');
  const [loggingIn, setLoggingIn] = useState(false);

  // Operational state
  const [subTab, setSubTab] = useState<'mod' | 'rp'>('mod');
  const [busy, setBusy] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Mute form
  const [muteTargetId, setMuteTargetId] = useState('');
  const [muteMinutes, setMuteMinutes] = useState('30');
  const [muteReason, setMuteReason] = useState('');

  // Warn form
  const [warnTargetId, setWarnTargetId] = useState('');
  const [warnReason, setWarnReason] = useState('');

  // Topic form
  const [topicName, setTopicName] = useState('');

  // Direct RP credit form
  const [rpTargetId, setRpTargetId] = useState('');
  const [rpNote, setRpNote] = useState('');

  // Reject comment map
  const [reviewComments, setReviewComments] = useState<Record<number, string>>({});

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (effectiveSession) {
      if (effectiveSession.role === 'rp_admin') setSubTab('rp');
      else setSubTab('mod');
    }
  }, [effectiveSession?.role]);

  async function handleL1Login(e: React.FormEvent) {
    e.preventDefault();
    setLoggingIn(true);
    try {
      const body: Record<string, unknown> = { key: keyInput.trim() };
      if (!verifiedViaTelegram) {
        const uid = Number(accountIdInput.trim());
        if (!Number.isInteger(uid) || uid <= 0) {
          throw new Error('Укажите числовой Telegram ID для привязки ключа (1 ключ = 1 аккаунт).');
        }
        body.userId = uid;
        body.name = accountNameInput.trim();
      }
      const res = await apiRequest<{ session: L1Session }>('/api/auth/l1/login', {
        method: 'POST',
        body,
      });
      setKeyInput('');
      onLogin(res.session);
      onNotify(`Вход выполнен (${roleLabel(res.session.role)}). Ключ привязан к аккаунту ID ${res.session.userId}.`, 'ok');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка входа по ключу', 'err');
    } finally {
      setLoggingIn(false);
    }
  }

  if (!effectiveSession) {
    return (
      <div className="max-w-lg mx-auto bg-[#131A26] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-blue-400">
            <KeyRound className="w-5 h-5" />
            <h2 className="text-lg font-semibold text-white">Вход в админку 1-го уровня</h2>
          </div>
          <p className="text-sm text-slate-400">
            Доступ осуществляется по однопользовательскому ключу, выданному администратором 2-го уровня. При первом входе ключ навсегда привязывается к вашему Telegram ID.
          </p>
        </div>

        <form onSubmit={handleL1Login} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">Специальный ключ доступа</label>
            <input
              type="text"
              required
              autoComplete="off"
              placeholder="RPG-XXXXXX-XXXXXX-XXXXXX-XXXXXX"
              value={keyInput}
              onChange={(e) => setKeyInput(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
            />
          </div>

          {!verifiedViaTelegram && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Ваш Telegram ID (для привязки)</label>
                <input
                  type="number"
                  required
                  placeholder="Например 555001"
                  value={accountIdInput}
                  onChange={(e) => setAccountIdInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Имя / ник (необязательно)</label>
                <input
                  type="text"
                  placeholder="Модератор Алексей"
                  value={accountNameInput}
                  onChange={(e) => setAccountNameInput(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>
            </div>
          )}

          <button
            type="submit"
            disabled={loggingIn}
            className="w-full min-h-[44px] px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
          >
            {loggingIn ? 'Проверка ключа...' : 'Войти по ключу'}
          </button>
        </form>
      </div>
    );
  }

  const canMod = effectiveSession.role === 'moderator' || effectiveSession.role === 'universal';
  const canRp = effectiveSession.role === 'rp_admin' || effectiveSession.role === 'universal';
  const activeMutes = punishments.filter((p) => p.type === 'mute' && p.isActive);
  const pendingRp = rpRequests.filter((r) => r.status === 'pending');
  const antiFraudHold = config?.antiFraudHoldSeconds ?? 600;
  const minMinutes = Math.ceil((config?.minMuteSeconds ?? 300) / 60);

  async function handleIssueMute(e: React.FormEvent) {
    e.preventDefault();
    setBusy('mute');
    try {
      const res = await apiRequest<{ note: string }>('/api/admin/l1/mute', {
        method: 'POST',
        token: effectiveSession!.token,
        body: {
          targetId: Number(muteTargetId),
          durationMinutes: Number(muteMinutes),
          reason: muteReason.trim(),
        },
      });
      setMuteTargetId('');
      setMuteReason('');
      onNotify(`Мут выдан. Зачтётся через 10 мин без досрочного снятия.${res.note ? ` ${res.note}` : ''}`, 'ok');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка выдачи мута', 'err');
    } finally {
      setBusy(null);
    }
  }

  async function handleUnmute(targetId: number) {
    setBusy(`unmute-${targetId}`);
    try {
      const res = await apiRequest<{ rejectedByAntiFraud: boolean; note: string }>('/api/admin/l1/unmute', {
        method: 'POST',
        token: effectiveSession!.token,
        body: { targetId },
      });
      onNotify(
        res.rejectedByAntiFraud
          ? 'Мут снят быстрее 10 минут — не засчитан в статистику модератора (антифрод).'
          : 'Мут снят.',
        'ok'
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка снятия мута', 'err');
    } finally {
      setBusy(null);
    }
  }

  async function handleIssueWarn(e: React.FormEvent) {
    e.preventDefault();
    setBusy('warn');
    try {
      const res = await apiRequest<{ activeWarns: number }>('/api/admin/l1/warn', {
        method: 'POST',
        token: effectiveSession!.token,
        body: {
          targetId: Number(warnTargetId),
          reason: warnReason.trim(),
        },
      });
      setWarnTargetId('');
      setWarnReason('');
      onNotify(`Варн выдан (активных варнов у игрока: ${res.activeWarns}).`, 'ok');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка выдачи варна', 'err');
    } finally {
      setBusy(null);
    }
  }

  async function handleCreateTopic(e: React.FormEvent) {
    e.preventDefault();
    setBusy('topic');
    try {
      const res = await apiRequest<{ topic: { name: string } }>('/api/admin/l1/topics', {
        method: 'POST',
        token: effectiveSession!.token,
        body: { name: topicName.trim() },
      });
      setTopicName('');
      onNotify(`Тема «${res.topic.name}» создана в группе.`, 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Не удалось создать тему', 'err');
    } finally {
      setBusy(null);
    }
  }

  async function handleReviewRp(requestId: number, decision: 'approved' | 'rejected') {
    setBusy(`rp-${requestId}`);
    try {
      await apiRequest(`/api/admin/l1/rp-requests/${requestId}/review`, {
        method: 'POST',
        token: effectiveSession!.token,
        body: { decision, comment: reviewComments[requestId] || '' },
      });
      onNotify(decision === 'approved' ? 'Заявка одобрена (+1 балл за РП).' : 'Заявка отклонена.', 'ok');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка обработки заявки', 'err');
    } finally {
      setBusy(null);
    }
  }

  async function handleDirectRpCredit(e: React.FormEvent) {
    e.preventDefault();
    setBusy('rp-credit');
    try {
      const res = await apiRequest<{ user: MemberUser }>('/api/admin/l1/rp-credit', {
        method: 'POST',
        token: effectiveSession!.token,
        body: { targetId: Number(rpTargetId), note: rpNote.trim() },
      });
      setRpTargetId('');
      setRpNote('');
      onNotify(`РП засчитано игроку ID ${res.user.userId} (+1 балл, баланс ${res.user.points}).`, 'ok');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка зачёта РП', 'err');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* Session Header */}
      <section className="bg-[#131A26] border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-0.5">
          <div className="text-sm font-semibold text-white">
            {effectiveSession.userLabel} · {roleLabel(effectiveSession.role)}
          </div>
          <div className="text-xs text-slate-400">
            {session ? (
              <>
                Ключ #{session.keyId}
                {session.keyLabel ? ` (${session.keyLabel})` : ''} · Привязан к{' '}
                <span className="font-mono tabular-nums">ID {session.userId}</span>
              </>
            ) : (
              'Режим владельца (Уровень 2)'
            )}
          </div>
        </div>

        <div className="flex items-center gap-3">
          {canMod && canRp && (
            <div className="inline-flex items-center p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
              <button
                type="button"
                onClick={() => setSubTab('mod')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  subTab === 'mod' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Модерация ({activeMutes.length})
              </button>
              <button
                type="button"
                onClick={() => setSubTab('rp')}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  subTab === 'rp' ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                Заявки на РП ({pendingRp.length})
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={() => void onLogout()}
            className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white border border-slate-800 hover:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
          >
            <LogOut className="w-3.5 h-3.5" />
            Выйти
          </button>
        </div>
      </section>

      {/* Moderation Console */}
      {canMod && subTab === 'mod' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Issue Mute Form */}
            <form
              onSubmit={handleIssueMute}
              className="bg-[#131A26] border border-slate-800 rounded-xl p-5 space-y-4"
            >
              <div>
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <ShieldAlert className="w-4 h-4 text-orange-400" />
                  Выдать мут (с антифродом)
                </h3>
                <p className="text-xs text-slate-400 mt-1">
                  Минимум {minMinutes} мин · Обязательная причина · Зачёт модеру только если мут не снят быстрее 10 мин.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2 space-y-1">
                  <label className="text-xs text-slate-400">Участник (ID или из списка)</label>
                  <input
                    list="l1-members-list"
                    type="number"
                    required
                    placeholder="Telegram ID участника"
                    value={muteTargetId}
                    onChange={(e) => setMuteTargetId(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Срок (мин ≥{minMinutes})</label>
                  <input
                    type="number"
                    required
                    min={minMinutes}
                    max={365 * 1440}
                    value={muteMinutes}
                    onChange={(e) => setMuteMinutes(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div className="space-y-1">
                <label className="text-xs text-slate-400">Причина мута (обязательно)</label>
                <input
                  type="text"
                  required
                  minLength={3}
                  placeholder="Например: Флуд и оффтоп в РП-теме"
                  value={muteReason}
                  onChange={(e) => setMuteReason(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={busy === 'mute'}
                className="w-full min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                {busy === 'mute' ? 'Выдача...' : 'Выдать мут в группе'}
              </button>
            </form>

            {/* Issue Warn + Create Topic */}
            <div className="space-y-6">
              <form
                onSubmit={handleIssueWarn}
                className="bg-[#131A26] border border-slate-800 rounded-xl p-5 space-y-4"
              >
                <h3 className="text-sm font-semibold text-white">Выдать предупреждение (варн)</h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input
                    list="l1-members-list"
                    type="number"
                    required
                    placeholder="Telegram ID участника"
                    value={warnTargetId}
                    onChange={(e) => setWarnTargetId(e.target.value)}
                    className="min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                  />
                  <input
                    type="text"
                    required
                    minLength={3}
                    placeholder="Причина варна"
                    value={warnReason}
                    onChange={(e) => setWarnReason(e.target.value)}
                    className="min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                  />
                </div>
                <button
                  type="submit"
                  disabled={busy === 'warn'}
                  className="w-full min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
                >
                  Выдать варн
                </button>
              </form>

              <form
                onSubmit={handleCreateTopic}
                className="bg-[#131A26] border border-slate-800 rounded-xl p-5 space-y-3"
              >
                <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                  <MessageSquarePlus className="w-4 h-4 text-slate-400" />
                  Создать тему (топик) в супергруппе
                </h3>
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    maxLength={128}
                    placeholder="Название новой РП-темы"
                    value={topicName}
                    onChange={(e) => setTopicName(e.target.value)}
                    className="flex-1 min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                  />
                  <button
                    type="submit"
                    disabled={busy === 'topic'}
                    className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                  >
                    Создать
                  </button>
                </div>
              </form>
            </div>
          </div>

          <datalist id="l1-members-list">
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.username ? `@${m.username}` : m.name || `ID:${m.userId}`}
              </option>
            ))}
          </datalist>

          {/* Active Mutes List */}
          <section className="bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Активные муты</h3>
              <span className="text-xs font-mono tabular-nums text-slate-400">{activeMutes.length}</span>
            </div>

            {activeMutes.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Сейчас нет активных мутов в группе.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {activeMutes.map((m) => {
                  const af = antiFraudLabel(m.antiFraudStatus);
                  const verifyAt = m.createdAt + antiFraudHold;
                  const underTenMin = m.antiFraudStatus === 'pending_10m' && nowMs / 1000 < verifyAt;
                  return (
                    <div
                      key={m.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
                    >
                      <div className="space-y-1 min-w-0">
                        <div className="text-sm font-medium text-white">
                          {m.targetLabel}{' '}
                          <span className="font-mono tabular-nums text-xs text-slate-500">ID {m.targetId}</span>
                        </div>
                        <div className="text-xs text-slate-300">{m.reason}</div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                          <span className="font-mono tabular-nums">Срок: {formatDuration(m.durationSec)}</span>
                          <span aria-hidden="true">·</span>
                          <span className={af.tone}>
                            {af.text}
                            {underTenMin ? ` (${formatCountdown(verifyAt, nowMs)})` : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>Выдал: {m.moderatorLabel}</span>
                        </div>
                      </div>

                      <button
                        type="button"
                        disabled={busy === `unmute-${m.targetId}`}
                        onClick={() => void handleUnmute(m.targetId)}
                        className="min-h-[44px] px-4 py-2 text-xs font-medium rounded-lg border border-slate-700 bg-slate-800 hover:bg-slate-700 text-slate-100 transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                      >
                        {underTenMin ? 'Снять мут (не засчитается)' : 'Снять мут'}
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* RP-Admin Console */}
      {canRp && subTab === 'rp' && (
        <div className="space-y-6">
          <form
            onSubmit={handleDirectRpCredit}
            className="bg-[#131A26] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
          >
            <div className="flex-1 space-y-1">
              <label className="text-xs text-slate-400">Быстрый зачёт +1 РП участнику (Telegram ID)</label>
              <input
                list="l1-members-list"
                type="number"
                required
                placeholder="Telegram ID игрока"
                value={rpTargetId}
                onChange={(e) => setRpTargetId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex-1 space-y-1">
              <label className="text-xs text-slate-400">Комментарий (необязательно)</label>
              <input
                type="text"
                placeholder="Название проведённого РП"
                value={rpNote}
                onChange={(e) => setRpNote(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={busy === 'rp-credit'}
              className="min-h-[44px] px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              Засчитать +1 РП
            </button>
          </form>

          <section className="bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Очередь заявок на РП</h3>
              <span className="text-xs font-mono tabular-nums text-amber-400">
                Ожидают: {pendingRp.length}
              </span>
            </div>

            {pendingRp.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Нет заявок, ожидающих проверки.
              </div>
            ) : (
              <div className="divide-y divide-slate-800/70">
                {pendingRp.map((req) => (
                  <div key={req.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="text-base font-semibold text-white">{req.title}</div>
                        <div className="text-xs text-slate-400">
                          {req.userLabel} · <span className="font-mono tabular-nums">ID {req.userId}</span> ·{' '}
                          <span className="font-mono tabular-nums">{formatDateTime(req.createdAt)}</span>
                        </div>
                      </div>
                      {req.proofLink && isSafeHttpUrl(req.proofLink) && (
                        <a
                          href={req.proofLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-xs text-blue-400 hover:text-blue-300"
                        >
                          Открыть отчёт
                        </a>
                      )}
                    </div>

                    <p className="text-sm text-slate-300 whitespace-pre-wrap">{req.description}</p>

                    <div className="flex flex-col sm:flex-row gap-2 pt-1">
                      <input
                        type="text"
                        placeholder="Комментарий проверяющего (необязательно)"
                        value={reviewComments[req.id] || ''}
                        onChange={(e) =>
                          setReviewComments((prev) => ({ ...prev, [req.id]: e.target.value }))
                        }
                        className="flex-1 min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                      />
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busy === `rp-${req.id}`}
                          onClick={() => void handleReviewRp(req.id, 'approved')}
                          className="min-h-[44px] px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                        >
                          <Check className="w-4 h-4" />
                          Одобрить (+1)
                        </button>
                        <button
                          type="button"
                          disabled={busy === `rp-${req.id}`}
                          onClick={() => void handleReviewRp(req.id, 'rejected')}
                          className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-red-900/60 border border-slate-700 text-slate-200 text-xs font-medium rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap disabled:opacity-50"
                        >
                          <X className="w-4 h-4" />
                          Отклонить
                        </button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
