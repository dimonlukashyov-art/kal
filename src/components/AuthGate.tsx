import { useState } from 'react';
import { KeyRound, Lock, ShieldCheck, ArrowLeft } from 'lucide-react';
import { apiRequest } from '../lib/api';
import type { L1Session, L2Session } from '../types';

interface AuthGateProps {
  l2NeedsSetup: boolean;
  verifiedViaTelegram: boolean;
  telegramUserId: number | null;
  onL1Login: (session: L1Session) => void;
  onL2Login: (session: L2Session) => void;
  onNotify: (msg: string, type?: 'ok' | 'err') => void;
}

export function AuthGate({
  l2NeedsSetup,
  verifiedViaTelegram,
  telegramUserId,
  onL1Login,
  onL2Login,
  onNotify,
}: AuthGateProps) {
  const [mode, setMode] = useState<'l1' | 'l2'>('l1');
  const [keyInput, setKeyInput] = useState('');
  const [accountIdInput, setAccountIdInput] = useState(telegramUserId ? String(telegramUserId) : '');
  const [accountNameInput, setAccountNameInput] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [busy, setBusy] = useState(false);

  async function handleL1Submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const body: Record<string, unknown> = { key: keyInput.trim() };
      if (!verifiedViaTelegram) {
        const uid = Number(accountIdInput.trim());
        if (!Number.isInteger(uid) || uid <= 0) {
          throw new Error('Укажите числовой Telegram ID для привязки ключа.');
        }
        body.userId = uid;
        body.name = accountNameInput.trim();
      }
      const res = await apiRequest<{ session: L1Session }>('/api/auth/l1/login', {
        method: 'POST',
        body,
      });
      setKeyInput('');
      onL1Login(res.session);
      onNotify('Доступ открыт. Ключ привязан к аккаунту.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Неверный или отозванный ключ доступа.', 'err');
    } finally {
      setBusy(false);
    }
  }

  async function handleL2Submit(e: React.FormEvent) {
    e.preventDefault();
    if (l2NeedsSetup && password !== confirmPassword) {
      onNotify('Пароли не совпадают.', 'err');
      return;
    }
    setBusy(true);
    try {
      const endpoint = l2NeedsSetup ? '/api/auth/l2/setup' : '/api/auth/l2/login';
      const res = await apiRequest<{ session: L2Session }>(endpoint, {
        method: 'POST',
        body: { password },
      });
      setPassword('');
      setConfirmPassword('');
      onL2Login(res.session);
      onNotify(l2NeedsSetup ? 'Мастер-пароль 2-го уровня сохранён. Вход выполнен.' : 'Вход во 2-й уровень выполнен.', 'ok');
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Неверный пароль.', 'err');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-[#131A26] border border-slate-800 rounded-2xl p-6 sm:p-7 space-y-6 relative">
        {mode === 'l1' ? (
          <>
            <div className="space-y-2">
              <div className="w-11 h-11 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400">
                <KeyRound className="w-5 h-5" />
              </div>
              <h1 className="text-xl font-bold text-white tracking-tight">Закрытый доступ</h1>
              <p className="text-sm text-slate-400">
                Введите ключ доступа 1-го уровня. При первом входе ключ привязывается к одному Telegram-аккаунту.
              </p>
            </div>

            <form onSubmit={handleL1Submit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="gate-key" className="text-xs font-medium text-slate-300">
                  Ключ доступа
                </label>
                <input
                  id="gate-key"
                  type="text"
                  required
                  autoComplete="off"
                  placeholder="RPG-XXXXXX-XXXXXX-XXXXXX-XXXXXX"
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>

              {!verifiedViaTelegram && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-slate-800/80">
                  <div className="space-y-1.5">
                    <label htmlFor="gate-uid" className="text-xs font-medium text-slate-300">
                      Telegram ID
                    </label>
                    <input
                      id="gate-uid"
                      type="number"
                      required
                      placeholder="Ваш Telegram ID"
                      value={accountIdInput}
                      onChange={(e) => setAccountIdInput(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm font-mono text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label htmlFor="gate-name" className="text-xs font-medium text-slate-300">
                      Имя (необязательно)
                    </label>
                    <input
                      id="gate-name"
                      type="text"
                      placeholder="Никнейм"
                      value={accountNameInput}
                      onChange={(e) => setAccountNameInput(e.target.value)}
                      className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                {busy ? 'Проверка ключа...' : 'Войти'}
              </button>
            </form>

            {/* Discreet L2 trigger for owner bootstrap without advertising Level 2 to regular users */}
            <div className="flex items-center justify-between pt-2 border-t border-slate-800/60">
              <span className="text-xs text-slate-600">Авторизация по одноразовому ключу</span>
              <button
                type="button"
                onClick={() => setMode('l2')}
                aria-label="Вход по мастер-паролю"
                title="Уровень 2"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-600 hover:text-slate-300 rounded-lg transition-colors"
              >
                <Lock className="w-4 h-4" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="space-y-2">
              <button
                type="button"
                onClick={() => setMode('l1')}
                className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Назад ко входу по ключу
              </button>
              <div className="flex items-center gap-2.5 pt-1">
                <ShieldCheck className="w-5 h-5 text-blue-400" />
                <h1 className="text-lg font-bold text-white">
                  {l2NeedsSetup ? 'Настройка 2-го уровня' : 'Уровень 2'}
                </h1>
              </div>
              <p className="text-xs text-slate-400">
                {l2NeedsSetup
                  ? 'Задайте мастер-пароль для генерации ключей 1-го уровня (если ADMIN_L2_PASSWORD не указан в Secrets).'
                  : 'Введите мастер-пароль для управления ключами доступа и системой.'}
              </p>
            </div>

            <form onSubmit={handleL2Submit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="gate-l2-pass" className="text-xs font-medium text-slate-300">
                  Мастер-пароль
                </label>
                <input
                  id="gate-l2-pass"
                  type="password"
                  required
                  minLength={l2NeedsSetup ? 6 : 1}
                  autoComplete="current-password"
                  placeholder="Введите пароль"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                />
              </div>

              {l2NeedsSetup && (
                <div className="space-y-1.5">
                  <label htmlFor="gate-l2-pass2" className="text-xs font-medium text-slate-300">
                    Повторите пароль
                  </label>
                  <input
                    id="gate-l2-pass2"
                    type="password"
                    required
                    minLength={6}
                    placeholder="Повторите мастер-пароль"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                  />
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] px-4 py-2.5 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-lg transition-colors disabled:opacity-50"
              >
                {busy ? 'Проверка...' : l2NeedsSetup ? 'Сохранить пароль и войти' : 'Войти во 2-й уровень'}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
