import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  Copy,
  KeyRound,
  LogOut,
  RefreshCw,
  Search,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import { auditActionLabel, formatDateTime, roleLabel } from '../lib/format';
import type {
  AccessKeyRecord,
  AccessKeyRole,
  AuditLogEntry,
  L2Session,
  MemberUser,
  PublicConfig,
} from '../types';

interface AdminL2ViewProps {
  config: PublicConfig | null;
  session: L2Session | null;
  members: MemberUser[];
  onLogin: (session: L2Session) => void;
  onLogout: () => Promise<void>;
  onRefreshGlobal: () => Promise<void>;
  onNotify: (msg: string, type?: 'ok' | 'err') => void;
}

export function AdminL2View({
  config,
  session,
  members,
  onLogin,
  onLogout,
  onRefreshGlobal,
  onNotify,
}: AdminL2ViewProps) {
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [authBusy, setAuthBusy] = useState(false);

  const [tab, setTab] = useState<'keys' | 'members' | 'audit' | 'settings'>('keys');
  const [keys, setKeys] = useState<AccessKeyRecord[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditLogEntry[]>([]);
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFilter, setAuditFilter] = useState('all');
  const [loadingL2, setLoadingL2] = useState(false);

  // Key generator
  const [newKeyRole, setNewKeyRole] = useState<AccessKeyRole>('moderator');
  const [newKeyLabel, setNewKeyLabel] = useState('');
  const [generatedRawKey, setGeneratedRawKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);

  // Member & Points manager
  const [pointsTargetId, setPointsTargetId] = useState('');
  const [pointsMode, setPointsMode] = useState<'give' | 'rp' | 'take'>('give');
  const [pointsAmount, setPointsAmount] = useState('10');
  const [pointsNote, setPointsNote] = useState('');

  const [rankTargetId, setRankTargetId] = useState('');
  const [rankHost, setRankHost] = useState('0');
  const [rankMod, setRankMod] = useState('0');

  const [newMemberId, setNewMemberId] = useState('');
  const [newMemberUser, setNewMemberUser] = useState('');
  const [newMemberName, setNewMemberName] = useState('');

  const loadL2Data = useCallback(async () => {
    if (!session) return;
    setLoadingL2(true);
    try {
      const [keysRes, auditRes] = await Promise.all([
        apiRequest<{ keys: AccessKeyRecord[] }>('/api/admin/l2/keys', { token: session.token }),
        apiRequest<{ entries: AuditLogEntry[] }>(
          `/api/admin/l2/audit?limit=150&action=${encodeURIComponent(auditFilter)}&q=${encodeURIComponent(auditSearch)}`,
          { token: session.token }
        ),
      ]);
      setKeys(keysRes.keys);
      setAuditEntries(auditRes.entries);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка загрузки данных L2', 'err');
    } finally {
      setLoadingL2(false);
    }
  }, [session, auditFilter, auditSearch, onNotify]);

  useEffect(() => {
    void loadL2Data();
  }, [loadL2Data]);

  async function handleAuthSubmit(e: React.FormEvent) {
    e.preventDefault();
    const isSetup = Boolean(config?.l2NeedsSetup);
    if (isSetup && password !== confirmPassword) {
      onNotify('Пароли не совпадают.', 'err');
      return;
    }
    setAuthBusy(true);
    try {
      const endpoint = isSetup ? '/api/auth/l2/setup' : '/api/auth/l2/login';
      const res = await apiRequest<{ session: L2Session }>(endpoint, {
        method: 'POST',
        body: { password },
      });
      setPassword('');
      setConfirmPassword('');
      onLogin(res.session);
      onNotify(
        isSetup
          ? 'Мастер-пароль 2-го уровня сохранён (хеш scrypt). Вход выполнен.'
          : 'Вход в панель 2-го уровня выполнен.',
        'ok'
      );
      await onRefreshGlobal();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка авторизации 2-го уровня', 'err');
    } finally {
      setAuthBusy(false);
    }
  }

  if (!session) {
    const needsSetup = Boolean(config?.l2NeedsSetup);
    return (
      <div className="max-w-lg mx-auto bg-[#131A26] border border-slate-800 rounded-xl p-6 space-y-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-blue-400">
            <ShieldCheck className="w-5 h-5" />
            <h2 className="text-lg font-semibold text-white">
              {needsSetup ? 'Первичная настройка 2-го уровня' : 'Админка 2-го уровня (Мастер)'}
            </h2>
          </div>
          <p className="text-sm text-slate-400">
            {needsSetup
              ? 'Переменная ADMIN_L2_PASSWORD ещё не задана в Secrets. Задайте мастер-пароль для 2-го уровня админки (будет защищён хешем scrypt на сервере; переменная окружения всегда имеет приоритет).'
              : 'Генерация и отзыв ключей 1-го уровня, управление баллами, должностями и полный журнал аудита.'}
          </p>
        </div>

        <form onSubmit={handleAuthSubmit} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-300">
              {needsSetup ? 'Придумайте мастер-пароль (минимум 6 символов)' : 'Мастер-пароль 2-го уровня'}
            </label>
            <input
              type="password"
              required
              minLength={needsSetup ? 6 : 1}
              autoComplete="current-password"
              placeholder="Введите пароль"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
            />
          </div>

          {needsSetup && (
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Повторите пароль</label>
              <input
                type="password"
                required
                minLength={6}
                placeholder="Повторите мастер-пароль"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
          )}

          <button
            type="submit"
            disabled={authBusy}
            className="w-full min-h-[44px] px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
          >
            {authBusy ? 'Проверка...' : needsSetup ? 'Сохранить пароль и войти' : 'Войти во 2-й уровень'}
          </button>
        </form>
      </div>
    );
  }

  async function handleGenerateKey(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction('gen-key');
    try {
      const res = await apiRequest<{ rawKey: string; record: AccessKeyRecord }>('/api/admin/l2/keys', {
        method: 'POST',
        token: session!.token,
        body: { role: newKeyRole, label: newKeyLabel.trim() },
      });
      setGeneratedRawKey(res.rawKey);
      setCopiedKey(false);
      setNewKeyLabel('');
      onNotify('Новый ключ 1-го уровня создан. Сохраните и передайте его сотруднику.', 'ok');
      await loadL2Data();
      await onRefreshGlobal();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка создания ключа', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRevokeKey(id: number) {
    setBusyAction(`rev-${id}`);
    try {
      await apiRequest(`/api/admin/l2/keys/${id}/revoke`, {
        method: 'POST',
        token: session!.token,
      });
      onNotify('Ключ отозван. Активная сессия сотрудника мгновенно завершена.', 'ok');
      await loadL2Data();
      await onRefreshGlobal();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка отзыва ключа', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleCopyKey() {
    if (!generatedRawKey) return;
    try {
      await navigator.clipboard.writeText(generatedRawKey);
      setCopiedKey(true);
      onNotify('Ключ скопирован в буфер обмена.', 'ok');
    } catch {
      onNotify('Не удалось скопировать — выделите ключ вручную.', 'err');
    }
  }

  async function handlePointsSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction('points');
    try {
      const res = await apiRequest<{ user: MemberUser }>('/api/admin/l2/points', {
        method: 'POST',
        token: session!.token,
        body: {
          targetId: Number(pointsTargetId),
          mode: pointsMode,
          amount: Number(pointsAmount),
          note: pointsNote.trim(),
        },
      });
      setPointsNote('');
      onNotify(`Баланс игрока ID ${res.user.userId} обновлён: ${res.user.points} б.`, 'ok');
      await Promise.all([loadL2Data(), onRefreshGlobal()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка изменения баллов', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRankSubmit(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction('ranks');
    try {
      const res = await apiRequest<{ user: MemberUser; tagNote: string }>('/api/admin/l2/ranks', {
        method: 'POST',
        token: session!.token,
        body: {
          targetId: Number(rankTargetId),
          hostRank: Number(rankHost),
          modRank: Number(rankMod),
        },
      });
      onNotify(
        `Должности ID ${res.user.userId} обновлены.${res.tagNote ? ` ${res.tagNote}` : ''}`,
        'ok'
      );
      await Promise.all([loadL2Data(), onRefreshGlobal()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка смены должности', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleAddMember(e: React.FormEvent) {
    e.preventDefault();
    setBusyAction('add-member');
    try {
      const res = await apiRequest<{ user: MemberUser }>('/api/admin/l2/members', {
        method: 'POST',
        token: session!.token,
        body: {
          userId: Number(newMemberId),
          username: newMemberUser.trim(),
          name: newMemberName.trim(),
        },
      });
      setNewMemberId('');
      setNewMemberUser('');
      setNewMemberName('');
      onNotify(`Участник ID ${res.user.userId} добавлен в базу.`, 'ok');
      await Promise.all([loadL2Data(), onRefreshGlobal()]);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка добавления участника', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRetagAll() {
    setBusyAction('retag');
    try {
      const res = await apiRequest<{ given: number; total: number }>('/api/admin/l2/retag', {
        method: 'POST',
        token: session!.token,
      });
      onNotify(`Синхронизация тегов завершена: выдано ${res.given} из ${res.total}.`, 'ok');
      await loadL2Data();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка массовой выдачи тегов', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-6">
      {/* L2 Header & Sub-navigation */}
      <section className="bg-[#131A26] border border-slate-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center p-1 bg-[#0B0F17] border border-slate-800 rounded-lg">
          {(
            [
              ['keys', 'Ключи L1'],
              ['members', 'Участники и баллы'],
              ['audit', 'Журнал аудита'],
              ['settings', 'Группа и бот'],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                tab === id ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-100'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <button
          type="button"
          onClick={() => void onLogout()}
          className="min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-300 hover:text-white border border-slate-800 hover:border-slate-700 rounded-lg inline-flex items-center gap-1.5 whitespace-nowrap"
        >
          <LogOut className="w-3.5 h-3.5" />
          Выйти из L2
        </button>
      </section>

      {/* TAB 1: KEY GENERATOR & REGISTRY */}
      {tab === 'keys' && (
        <div className="space-y-6">
          <form
            onSubmit={handleGenerateKey}
            className="bg-[#131A26] border border-slate-800 rounded-xl p-5 space-y-4"
          >
            <div>
              <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                <KeyRound className="w-4 h-4 text-blue-400" />
                Создать ключ 1-го уровня (1 ключ = 1 аккаунт)
              </h3>
              <p className="text-xs text-slate-400 mt-1">
                При первом входе ключ автоматически привяжется к Telegram ID сотрудника и не сможет быть использован на другом аккаунте.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
              <div className="sm:col-span-4 space-y-1">
                <label className="text-xs text-slate-400">Роль ключа</label>
                <select
                  value={newKeyRole}
                  onChange={(e) => setNewKeyRole(e.target.value as AccessKeyRole)}
                  className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="moderator">Модератор (муты, варны, темы)</option>
                  <option value="rp_admin">РП-админ (заявки и зачёт РП)</option>
                  <option value="universal">Универсал (Модератор + РП-админ)</option>
                </select>
              </div>
              <div className="sm:col-span-5 space-y-1">
                <label className="text-xs text-slate-400">Заметка (кому выдан)</label>
                <input
                  type="text"
                  maxLength={80}
                  placeholder="Например: @mod_ivan (ночная смена)"
                  value={newKeyLabel}
                  onChange={(e) => setNewKeyLabel(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>
              <div className="sm:col-span-3 flex items-end">
                <button
                  type="submit"
                  disabled={busyAction === 'gen-key'}
                  className="w-full min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                >
                  Сгенерировать ключ
                </button>
              </div>
            </div>

            {generatedRawKey && (
              <div className="p-4 bg-[#0B0F17] border border-blue-500/40 rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="text-xs text-blue-400 font-medium">
                    Ключ показан один раз — скопируйте и передайте сотруднику:
                  </div>
                  <div className="font-mono text-sm sm:text-base text-white break-all select-all">
                    {generatedRawKey}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleCopyKey()}
                  className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-xs font-medium rounded-lg inline-flex items-center gap-2 whitespace-nowrap shrink-0"
                >
                  {copiedKey ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
                  {copiedKey ? 'Скопировано' : 'Скопировать'}
                </button>
              </div>
            )}
          </form>

          <section className="bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">Реестр ключей доступа</h3>
              <span className="text-xs font-mono tabular-nums text-slate-400">
                Всего: {keys.length}
              </span>
            </div>

            {keys.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                Ключи 1-го уровня ещё не выпускались. Сгенерируйте первый ключ выше.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                      <th className="py-3 px-4 font-medium">Ключ / Заметка</th>
                      <th className="py-3 px-4 font-medium">Роль</th>
                      <th className="py-3 px-4 font-medium">Привязка (1 ключ = 1 акк)</th>
                      <th className="py-3 px-4 font-medium">Статус</th>
                      <th className="py-3 px-4 font-medium text-right">Действие</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-sm">
                    {keys.map((k) => (
                      <tr key={k.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-mono text-xs text-slate-200">{k.keyPrefix}</div>
                          <div className="text-xs text-slate-400">{k.label || `Ключ #${k.id}`}</div>
                        </td>
                        <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap">
                          {roleLabel(k.role)}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {k.boundUserId ? (
                            <div>
                              <div className="text-xs text-slate-100">
                                {k.boundUsername ? `@${k.boundUsername}` : k.boundName || `ID:${k.boundUserId}`}
                              </div>
                              <div className="text-xs font-mono tabular-nums text-slate-500">
                                ID {k.boundUserId} · вход {formatDateTime(k.lastUsedAt)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-xs text-amber-400">Не активирован (свободен)</span>
                          )}
                        </td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          {k.isRevoked ? (
                            <span className="text-xs font-medium text-red-400">Отозван</span>
                          ) : (
                            <span className="text-xs font-medium text-emerald-400">Активен</span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {!k.isRevoked ? (
                            <button
                              type="button"
                              disabled={busyAction === `rev-${k.id}`}
                              onClick={() => void handleRevokeKey(k.id)}
                              className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-red-300 hover:text-white bg-red-950/50 hover:bg-red-700 border border-red-900/70 rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-50"
                            >
                              <Ban className="w-3.5 h-3.5" />
                              Отозвать
                            </button>
                          ) : (
                            <span className="text-xs font-mono tabular-nums text-slate-500">
                              {formatDateTime(k.revokedAt)}
                            </span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 2: MEMBERS, POINTS & RANKS */}
      {tab === 'members' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Points Manager */}
            <form
              onSubmit={handlePointsSubmit}
              className="bg-[#131A26] border border-slate-800 rounded-xl p-5 space-y-4"
            >
              <h3 className="text-sm font-semibold text-white">Управление баллами и РП</h3>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <input
                  list="l2-members-list"
                  type="number"
                  required
                  placeholder="Telegram ID"
                  value={pointsTargetId}
                  onChange={(e) => setPointsTargetId(e.target.value)}
                  className="min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
                <select
                  value={pointsMode}
                  onChange={(e) => setPointsMode(e.target.value as 'give' | 'rp' | 'take')}
                  className="min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
                >
                  <option value="give">Выдать баллы (+)</option>
                  <option value="rp">Засчитать РП (+РП)</option>
                  <option value="take">Списать баллы (-)</option>
                </select>
                <input
                  type="number"
                  required
                  min={1}
                  max={1000000}
                  value={pointsAmount}
                  onChange={(e) => setPointsAmount(e.target.value)}
                  className="min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <input
                type="text"
                placeholder="Причина / заметка для журнала аудита"
                value={pointsNote}
                onChange={(e) => setPointsNote(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
              <button
                type="submit"
                disabled={busyAction === 'points'}
                className="w-full min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                Применить операцию
              </button>
            </form>

            {/* Manual Rank Editor */}
            <form
              onSubmit={handleRankSubmit}
              className="bg-[#131A26] border border-slate-800 rounded-xl p-5 space-y-4"
            >
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-white">Ручное изменение должностей</h3>
                <button
                  type="button"
                  disabled={busyAction === 'retag'}
                  onClick={() => void handleRetagAll()}
                  className="text-xs text-blue-400 hover:text-blue-300 inline-flex items-center gap-1 whitespace-nowrap"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'retag' ? 'animate-spin' : ''}`} />
                  Перевыдать все теги
                </button>
              </div>
              <input
                list="l2-members-list"
                type="number"
                required
                placeholder="Telegram ID участника"
                value={rankTargetId}
                onChange={(e) => setRankTargetId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
              <div className="grid grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Проводящий</label>
                  <select
                    value={rankHost}
                    onChange={(e) => setRankHost(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="0">Нет должности</option>
                    {(config?.hostRanks || []).map((r) => (
                      <option key={r.rank} value={r.rank}>
                        {r.rank}. {r.title}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="space-y-1">
                  <label className="text-xs text-slate-400">Модератор</label>
                  <select
                    value={rankMod}
                    onChange={(e) => setRankMod(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
                  >
                    <option value="0">Нет должности</option>
                    {(config?.modRanks || []).map((r) => (
                      <option key={r.rank} value={r.rank}>
                        {r.rank}. {r.title}
                      </option>
                    ))}
                  </select>
                </div>
              </div>
              <button
                type="submit"
                disabled={busyAction === 'ranks'}
                className="w-full min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-sm font-medium rounded-lg transition-colors disabled:opacity-50"
              >
                Сохранить должности и обновить тег
              </button>
            </form>
          </div>

          <datalist id="l2-members-list">
            {members.map((m) => (
              <option key={m.userId} value={m.userId}>
                {m.username ? `@${m.username}` : m.name || `ID:${m.userId}`}
              </option>
            ))}
          </datalist>

          {/* Add Member Manually */}
          <form
            onSubmit={handleAddMember}
            className="bg-[#131A26] border border-slate-800 rounded-xl p-5 flex flex-col sm:flex-row gap-3 items-stretch sm:items-end"
          >
            <div className="flex-1 space-y-1">
              <label className="text-xs text-slate-400">Добавить участника по Telegram ID</label>
              <input
                type="number"
                required
                placeholder="Telegram ID"
                value={newMemberId}
                onChange={(e) => setNewMemberId(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex-1 space-y-1">
              <label className="text-xs text-slate-400">@username</label>
              <input
                type="text"
                placeholder="username без @"
                value={newMemberUser}
                onChange={(e) => setNewMemberUser(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
            <div className="flex-1 space-y-1">
              <label className="text-xs text-slate-400">Имя</label>
              <input
                type="text"
                placeholder="Отображаемое имя"
                value={newMemberName}
                onChange={(e) => setNewMemberName(e.target.value)}
                className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
              />
            </div>
            <button
              type="submit"
              disabled={busyAction === 'add-member'}
              className="min-h-[44px] px-4 py-2 bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white text-sm font-medium rounded-lg inline-flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <UserPlus className="w-4 h-4" />
              Добавить
            </button>
          </form>

          {/* Members Table */}
          <section className="bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-white">База участников группы</h3>
              <span className="text-xs font-mono tabular-nums text-slate-400">{members.length}</span>
            </div>
            {members.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">
                База пока пуста. Участники добавляются автоматически при сообщениях в группе или вручную выше.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                      <th className="py-2.5 px-4 font-medium">Участник</th>
                      <th className="py-2.5 px-4 font-medium">Должности</th>
                      <th className="py-2.5 px-4 font-medium text-right">Баллы</th>
                      <th className="py-2.5 px-4 font-medium text-right">РП</th>
                      <th className="py-2.5 px-4 font-medium text-right">Муты</th>
                      <th className="py-2.5 px-4 font-medium text-right">Варны</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-sm">
                    {members.map((m) => (
                      <tr key={m.userId} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <div className="font-medium text-slate-100">
                            {m.username ? `@${m.username}` : m.name || `ID:${m.userId}`}
                          </div>
                          <div className="text-xs font-mono tabular-nums text-slate-500">ID {m.userId}</div>
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                          {m.hostTitle || '—'} · {m.modTitle || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-white">
                          {m.points}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                          {m.totalRp}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-300">
                          {m.mutes}
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono tabular-nums text-amber-400">
                          {m.activeWarns}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: FULL AUDIT LOG */}
      {tab === 'audit' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row gap-3 justify-between">
            <select
              value={auditFilter}
              onChange={(e) => setAuditFilter(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-[#131A26] border border-slate-800 rounded-lg text-sm text-white focus:outline-none focus:border-blue-500"
            >
              <option value="all">Все события аудита</option>
              <option value="key_generate">Создание ключей L1</option>
              <option value="key_bound">Привязка ключей L1</option>
              <option value="key_revoke">Отзыв ключей L1</option>
              <option value="key_hijack_blocked">Попытки чужого входа</option>
              <option value="mute_issue">Выдача мутов</option>
              <option value="mute_revoke">Снятие мутов</option>
              <option value="iris_mute_detected">События Iris (муты)</option>
              <option value="warn_issue">Выдача варнов</option>
              <option value="rp_request_approve">Одобрение РП</option>
              <option value="points_give">Выдача баллов</option>
              <option value="points_take">Списание баллов</option>
            </select>

            <div className="relative flex-1 sm:max-w-xs">
              <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Поиск по актору, цели, деталям..."
                className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[#131A26] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          <section className="bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
            {loadingL2 ? (
              <div className="p-8 text-center text-sm text-slate-400">Загрузка журнала аудита...</div>
            ) : auditEntries.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-400">Записей аудита пока нет.</div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                      <th className="py-3 px-4 font-medium">Время</th>
                      <th className="py-3 px-4 font-medium">Событие</th>
                      <th className="py-3 px-4 font-medium">Кто выполнил</th>
                      <th className="py-3 px-4 font-medium">Цель</th>
                      <th className="py-3 px-4 font-medium">Подробности</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-800/60 text-sm">
                    {auditEntries.map((entry) => (
                      <tr key={entry.id} className="hover:bg-slate-800/30 transition-colors">
                        <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                          {formatDateTime(entry.ts)}
                        </td>
                        <td className="py-2.5 px-4 text-xs font-medium text-slate-100 whitespace-nowrap">
                          {auditActionLabel(entry.action)}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                          {entry.actorLabel || 'Система'}
                          {entry.actorRole ? <span className="text-slate-500"> · {entry.actorRole}</span> : null}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-300 whitespace-nowrap">
                          {entry.targetLabel || '—'}
                        </td>
                        <td className="py-2.5 px-4 text-xs text-slate-400 max-w-md truncate" title={entry.details}>
                          {entry.details || '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 4: GROUP & BOT SETTINGS */}
      {tab === 'settings' && (
        <section className="bg-[#131A26] border border-slate-800 rounded-xl p-6 space-y-6">
          <div className="space-y-1">
            <h3 className="text-base font-semibold text-white">Привязка к Telegram-группе и защита</h3>
            <p className="text-sm text-slate-400">
              Бот и Mini App жёстко привязаны к одной супергруппе, чтобы исключить накрутку мутов через сторонние чаты.
            </p>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm border-t border-slate-800/80 pt-5">
            <div className="space-y-3">
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">ID привязанной группы</span>
                <span className="font-mono tabular-nums text-white">{config?.allowedChatId}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Владелец по умолчанию</span>
                <span className="font-mono text-white">@{config?.ownerUsername}</span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Статус бота Telegram</span>
                <span className={config?.botPollingActive ? 'text-emerald-400' : 'text-amber-400'}>
                  {config?.botPollingActive
                    ? `Подключён (@${config.botUsername})`
                    : 'Не задан TELEGRAM_BOT_TOKEN'}
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Источник пароля L2</span>
                <span className="text-slate-200">
                  {config?.l2UsingEnvPassword ? 'Секрет ADMIN_L2_PASSWORD' : 'Локальный scrypt-хеш в БД'}
                </span>
              </div>
            </div>

            <div className="space-y-3 md:border-l md:border-slate-800/80 md:pl-6">
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Мин. срок мута</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round((config?.minMuteSeconds ?? 300) / 60)} мин
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Макс. срок мута</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round((config?.maxMuteSeconds ?? 365 * 86400) / 86400)} дн.
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Антифрод удержание мута</span>
                <span className="font-mono tabular-nums text-white">
                  {Math.round((config?.antiFraudHoldSeconds ?? 600) / 60)} мин без размута
                </span>
              </div>
              <div className="flex justify-between gap-4">
                <span className="text-slate-400">Перехват Iris Chat Manager</span>
                <span className="text-emerald-400">Активен (chat_member)</span>
              </div>
            </div>
          </div>

          <div className="border-t border-slate-800/80 pt-5 space-y-2 text-xs text-slate-400 leading-relaxed">
            <p className="font-medium text-slate-200">Чеклист настройки в Telegram и Secrets:</p>
            <p>1. Добавьте секреты <span className="font-mono text-slate-200">TELEGRAM_BOT_TOKEN</span> и <span className="font-mono text-slate-200">ADMIN_L2_PASSWORD</span> в панели Secrets (засвеченный ранее токен перевыпустите через @BotFather → /revoke).</p>
            <p>2. В группе <span className="font-mono text-slate-200">{config?.allowedChatId}</span> выдайте боту права администратора: Блокировка пользователей, Управление темами, Назначение администраторов, Приглашение пользователей.</p>
            <p>3. Чтобы открывать эту панель как Telegram Mini App, укажите публичный URL приложения в @BotFather (Menu Button / Web App).</p>
          </div>
        </section>
      )}
    </div>
  );
}
