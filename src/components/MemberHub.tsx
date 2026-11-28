import { useState } from 'react';
import { Award, RefreshCw, Shield, Trophy, UserPlus } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDateTime } from '../lib/format';
import type { MemberUser, PublicConfig } from '../types';

interface MemberHubProps {
  authToken: string;
  config: PublicConfig | null;
  currentUser: MemberUser | null;
  verifiedViaTelegram: boolean;
  leaderboard: MemberUser[];
  members: MemberUser[];
  onSelectDemoUser: (userId: number) => void;
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, type?: 'ok' | 'err') => void;
}

export function MemberHub({
  authToken,
  config,
  currentUser,
  verifiedViaTelegram,
  leaderboard,
  members,
  onSelectDemoUser,
  onRefresh,
  onNotify,
}: MemberHubProps) {
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [regId, setRegId] = useState('');
  const [regUsername, setRegUsername] = useState('');
  const [regName, setRegName] = useState('');
  const [showProfilePicker, setShowProfilePicker] = useState(false);

  const hostRanks = config?.hostRanks || [];
  const modRanks = config?.modRanks || [];
  const nextHost =
    currentUser && currentUser.hostRank < hostRanks.length ? hostRanks[currentUser.hostRank] : null;
  const nextMod =
    currentUser && currentUser.modRank < modRanks.length ? modRanks[currentUser.modRank] : null;

  async function handleBuyRank() {
    if (!currentUser) return;
    setBusyAction('buy');
    try {
      const res = await apiRequest<{ user: MemberUser; tagNote: string }>('/api/ranks/buy', {
        method: 'POST',
        token: authToken,
        body: { userId: currentUser.userId },
      });
      onNotify(
        `Должность «${res.user.hostTitle}» куплена!${res.tagNote ? ` ${res.tagNote}` : ''}`,
        'ok'
      );
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Не удалось купить должность', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSyncTag() {
    if (!currentUser) return;
    setBusyAction('tag');
    try {
      const res = await apiRequest<{ status: string; note: string }>('/api/tag/sync', {
        method: 'POST',
        token: authToken,
        body: { userId: currentUser.userId },
      });
      onNotify(res.note || 'Запрос на обновление тега выполнен.', res.status === 'ok' ? 'ok' : 'err');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка синхронизации тега', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleRegisterProfile(e: React.FormEvent) {
    e.preventDefault();
    const numericId = Number(regId.trim());
    if (!Number.isInteger(numericId) || numericId <= 0) {
      onNotify('Введи корректный числовой Telegram ID.', 'err');
      return;
    }
    setBusyAction('reg');
    try {
      await apiRequest('/api/member/register', {
        method: 'POST',
        token: authToken,
        body: { userId: numericId, username: regUsername.trim(), name: regName.trim() },
      });
      onSelectDemoUser(numericId);
      setShowProfilePicker(false);
      setRegId('');
      setRegUsername('');
      setRegName('');
      onNotify('Профиль участника подключён.', 'ok');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка подключения профиля', 'err');
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="space-y-8">
      {/* Top Grid: Profile Summary + Next Rank Action */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 bg-[#131A26] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-5">
          {currentUser ? (
            <>
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 min-w-0">
                  <p className="text-xs text-slate-400">
                    {verifiedViaTelegram ? 'Telegram Mini App · Профиль подтверждён' : 'Профиль участника'}
                  </p>
                  <h2 className="text-xl lg:text-2xl font-bold text-white truncate">
                    {currentUser.name || (currentUser.username ? `@${currentUser.username}` : `ID:${currentUser.userId}`)}
                  </h2>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                    {currentUser.username && <span>@{currentUser.username}</span>}
                    {currentUser.username && <span aria-hidden="true">·</span>}
                    <span className="font-mono tabular-nums">ID {currentUser.userId}</span>
                    {currentUser.tagTitle && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-blue-400">Тег: {currentUser.tagTitle}</span>
                      </>
                    )}
                    {currentUser.isMutedNow && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-red-400">
                          В муте до {formatDateTime(currentUser.activeMuteUntil)}
                        </span>
                      </>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {currentUser.tagTitle && (
                    <button
                      type="button"
                      disabled={busyAction === 'tag'}
                      onClick={handleSyncTag}
                      className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-100 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg transition-colors flex items-center gap-2 whitespace-nowrap disabled:opacity-50"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${busyAction === 'tag' ? 'animate-spin' : ''}`} />
                      Обновить тег
                    </button>
                  )}
                  {!verifiedViaTelegram && (
                    <button
                      type="button"
                      onClick={() => setShowProfilePicker((v) => !v)}
                      className="min-h-[44px] px-3 py-2 text-xs font-medium text-slate-300 hover:text-white border border-slate-800 hover:border-slate-700 rounded-lg transition-colors whitespace-nowrap"
                    >
                      Сменить профиль
                    </button>
                  )}
                </div>
              </div>

              {/* Clean 4-column metric strip separated by hairline border */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pt-5 border-t border-slate-800/80">
                <div>
                  <div className="text-xs text-slate-400">Баланс баллов</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-white">
                    {currentUser.points}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Проведено РП</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-white">
                    {currentUser.totalRp}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Подтв. мутов</div>
                  <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-white">
                    {currentUser.mutes}
                  </div>
                </div>
                <div>
                  <div className="text-xs text-slate-400">Активных варнов</div>
                  <div
                    className={`mt-1 text-2xl font-bold font-mono tabular-nums ${
                      currentUser.activeWarns > 0 ? 'text-amber-400' : 'text-slate-200'
                    }`}
                  >
                    {currentUser.activeWarns}
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="space-y-4">
              <div className="space-y-1">
                <h2 className="text-lg font-semibold text-white">Подключите профиль участника</h2>
                <p className="text-sm text-slate-400">
                  Внутри Telegram Mini App ваш профиль определится автоматически. В браузере укажите Telegram ID или выберите существующего участника базы.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowProfilePicker(true)}
                className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap"
              >
                <UserPlus className="w-4 h-4" />
                Выбрать или указать Telegram ID
              </button>
            </div>
          )}
        </div>

        {/* Right Column: Current Ranks & Progress */}
        <div className="lg:col-span-5 bg-[#131A26] border border-slate-800 rounded-xl p-5 flex flex-col justify-between gap-5">
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm font-semibold text-white flex items-center gap-2">
                <Award className="w-4 h-4 text-blue-400" />
                Прогресс должностей
              </span>
              <span className="text-xs text-slate-400">
                {currentUser?.hostTitle || 'Без должности проводящего'}
              </span>
            </div>

            {nextHost ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-300">Следующая: {nextHost.title}</span>
                  <span className="font-mono tabular-nums text-slate-400">
                    {currentUser ? Math.min(currentUser.points, nextHost.cost) : 0} / {nextHost.cost} б.
                  </span>
                </div>
                <div className="h-2 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-blue-600 transition-all duration-200"
                    style={{
                      width: `${
                        currentUser ? Math.min(100, Math.round((currentUser.points / nextHost.cost) * 100)) : 0
                      }%`,
                    }}
                  />
                </div>
              </div>
            ) : (
              <p className="text-xs text-emerald-400">
                Достигнута максимальная должность проводящего.
              </p>
            )}

            <div className="pt-3 border-t border-slate-800/80 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-300 flex items-center gap-1.5">
                  <Shield className="w-3.5 h-3.5 text-slate-400" />
                  Модератор: {currentUser?.modTitle || 'нет'}
                </span>
                {nextMod ? (
                  <span className="font-mono tabular-nums text-slate-400">
                    {currentUser?.mutes || 0} / {nextMod.neededMutes} мутов → {nextMod.title}
                  </span>
                ) : (
                  <span className="text-emerald-400">Максимум</span>
                )}
              </div>
              {nextMod && (
                <div className="h-1.5 bg-slate-800 rounded-full overflow-hidden">
                  <div
                    className="h-full bg-emerald-500 transition-all duration-200"
                    style={{
                      width: `${
                        currentUser ? Math.min(100, Math.round((currentUser.mutes / nextMod.neededMutes) * 100)) : 0
                      }%`,
                    }}
                  />
                </div>
              )}
            </div>
          </div>

          {currentUser && nextHost && (
            <button
              type="button"
              disabled={busyAction === 'buy' || currentUser.points < nextHost.cost}
              onClick={handleBuyRank}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-lg text-sm font-semibold transition-colors whitespace-nowrap disabled:opacity-45 disabled:cursor-not-allowed bg-blue-600 hover:bg-blue-500 text-white"
            >
              {currentUser.points >= nextHost.cost
                ? `Купить «${nextHost.title}» за ${nextHost.cost} баллов`
                : `Нужно ещё ${nextHost.cost - currentUser.points} баллов`}
            </button>
          )}
        </div>
      </section>

      {/* Browser Preview Profile Picker (when opened outside Telegram) */}
      {!verifiedViaTelegram && showProfilePicker && (
        <section className="bg-[#131A26] border border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Выбор профиля (режим браузера)</h3>
            <button
              type="button"
              onClick={() => setShowProfilePicker(false)}
              className="text-xs text-slate-400 hover:text-white"
            >
              Закрыть
            </button>
          </div>

          {members.length > 0 && (
            <div className="space-y-2">
              <p className="text-xs text-slate-400">Существующие участники базы:</p>
              <div className="flex flex-wrap gap-2">
                {members.slice(0, 12).map((m) => (
                  <button
                    key={m.userId}
                    type="button"
                    onClick={() => {
                      onSelectDemoUser(m.userId);
                      setShowProfilePicker(false);
                    }}
                    className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs border transition-colors ${
                      currentUser?.userId === m.userId
                        ? 'bg-blue-600/20 border-blue-500 text-blue-300'
                        : 'bg-slate-900 border-slate-800 text-slate-300 hover:border-slate-700'
                    }`}
                  >
                    {m.username ? `@${m.username}` : m.name || `ID:${m.userId}`}
                    <span className="ml-1.5 font-mono tabular-nums text-slate-500">({m.points}б)</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleRegisterProfile} className="grid grid-cols-1 sm:grid-cols-4 gap-3 pt-3 border-t border-slate-800/80">
            <input
              type="number"
              required
              placeholder="Telegram ID (например 100001)"
              value={regId}
              onChange={(e) => setRegId(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 font-mono"
            />
            <input
              type="text"
              placeholder="@username (необязательно)"
              value={regUsername}
              onChange={(e) => setRegUsername(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <input
              type="text"
              placeholder="Имя участника"
              value={regName}
              onChange={(e) => setRegName(e.target.value)}
              className="min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={busyAction === 'reg'}
              className="min-h-[44px] px-4 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-medium rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              Подключить профиль
            </button>
          </form>
        </section>
      )}

      {/* Store & Leaderboard Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Rank Store */}
        <div className="lg:col-span-5 bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white">Магазин должностей</h3>
            <span className="text-xs text-slate-400">Покупаются по порядку</span>
          </div>
          <div className="divide-y divide-slate-800/70">
            {hostRanks.map((rank) => {
              const owned = currentUser ? currentUser.hostRank >= rank.rank : false;
              const isNext = currentUser ? currentUser.hostRank + 1 === rank.rank : false;
              const canBuy = isNext && currentUser !== null && currentUser.points >= rank.cost;
              return (
                <div key={rank.rank} className="px-5 py-3.5 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-100 truncate">
                      {rank.rank}. {rank.title}
                    </div>
                    <div className="text-xs text-slate-400">
                      Тег: {rank.tag} · <span className="font-mono tabular-nums">{rank.cost} баллов</span>
                    </div>
                  </div>
                  <div className="shrink-0">
                    {owned ? (
                      <span className="text-xs font-medium text-emerald-400">Получено</span>
                    ) : isNext ? (
                      <button
                        type="button"
                        disabled={!canBuy || busyAction === 'buy'}
                        onClick={handleBuyRank}
                        className="min-h-[40px] px-3.5 py-1.5 text-xs font-medium rounded-lg bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap"
                      >
                        Купить
                      </button>
                    ) : (
                      <span className="text-xs text-slate-500">Заблокировано</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="px-5 py-3.5 border-t border-slate-800/80 bg-[#0F1520]">
            <div className="text-xs font-medium text-slate-300 mb-2">
              Должности модераторов (за подтверждённые муты ≥10 мин)
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-slate-400">
              {modRanks.map((m) => (
                <div key={m.rank} className="flex items-center justify-between pr-2">
                  <span>{m.title}</span>
                  <span className="font-mono tabular-nums text-slate-300">{m.neededMutes}</span>
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Leaderboard */}
        <div className="lg:col-span-7 bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-800/80 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-white flex items-center gap-2">
              <Trophy className="w-4 h-4 text-amber-400" />
              Топ проводящих
            </h3>
            <span className="text-xs font-mono tabular-nums text-slate-400">
              {leaderboard.length} уч.
            </span>
          </div>

          {leaderboard.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-400">
              Пока никто не провёл ни одного РП. Подайте первую заявку во вкладке «Заявки на РП» или напишите <span className="font-mono text-slate-200">!засчитать рп</span> в группе.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                    <th className="py-2.5 px-4 font-medium w-10">#</th>
                    <th className="py-2.5 px-4 font-medium">Участник</th>
                    <th className="py-2.5 px-4 font-medium">Должность</th>
                    <th className="py-2.5 px-4 font-medium text-right">РП</th>
                    <th className="py-2.5 px-4 font-medium text-right">Баланс</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800/60 text-sm">
                  {leaderboard.map((u, idx) => (
                    <tr key={u.userId} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-2.5 px-4 font-mono tabular-nums text-xs text-slate-400">
                        {idx + 1}
                      </td>
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-100">
                          {u.username ? `@${u.username}` : u.name || `ID:${u.userId}`}
                        </div>
                        {u.username && u.name && (
                          <div className="text-xs text-slate-500">{u.name}</div>
                        )}
                      </td>
                      <td className="py-2.5 px-4 text-xs text-slate-300">
                        {u.hostTitle || u.modTitle || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-200">
                        {u.totalRp}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-semibold text-white">
                        {u.points}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </div>
  );
}
