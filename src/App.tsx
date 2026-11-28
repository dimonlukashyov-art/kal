import { useCallback, useEffect, useState } from 'react';
import { Layout, type NavTab } from './components/Layout';
import { AuthGate } from './components/AuthGate';
import { MemberHub } from './components/MemberHub';
import { RpRequestsView } from './components/RpRequestsView';
import { PunishmentsView } from './components/PunishmentsView';
import { AdminL1View } from './components/AdminL1View';
import { AdminL2View } from './components/AdminL2View';
import { apiRequest, getTelegramWebAppUser } from './lib/api';
import type {
  L1Session,
  L2Session,
  MemberUser,
  PublicConfig,
  PunishmentRecord,
  RpRequestRecord,
} from './types';

interface StatsPayload {
  totalMembers: number;
  activeMutes: number;
  pendingAntiFraudMutes: number;
  rejectedAntiFraudMutes: number;
  totalWarnsActive: number;
  pendingRpRequests: number;
  activeKeys: number;
  irisEventsCount: number;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<NavTab>('l1');
  const [config, setConfig] = useState<PublicConfig | null>(null);
  const [l2NeedsSetup, setL2NeedsSetup] = useState(false);
  const [stats, setStats] = useState<StatsPayload | null>(null);
  const [verifiedViaTelegram, setVerifiedViaTelegram] = useState(() => Boolean(getTelegramWebAppUser()));
  const [selectedUserId, setSelectedUserId] = useState<number | null>(() => {
    const tg = getTelegramWebAppUser();
    return tg ? tg.id : null;
  });
  const [currentUser, setCurrentUser] = useState<MemberUser | null>(null);
  const [leaderboard, setLeaderboard] = useState<MemberUser[]>([]);
  const [members, setMembers] = useState<MemberUser[]>([]);
  const [punishments, setPunishments] = useState<PunishmentRecord[]>([]);
  const [rpRequests, setRpRequests] = useState<RpRequestRecord[]>([]);
  const [loading, setLoading] = useState(true);

  // Сессионные Bearer-токены хранятся строго в памяти React (никогда в localStorage)
  const [l1Session, setL1Session] = useState<L1Session | null>(null);
  const [l2Session, setL2Session] = useState<L2Session | null>(null);

  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null);

  const authToken = l2Session?.token || l1Session?.token || null;

  const notify = useCallback((msg: string, type: 'ok' | 'err' = 'ok') => {
    setToast({ msg, type });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(t);
  }, [toast]);

  // Инициализация Telegram Mini App SDK при открытии внутри Telegram
  useEffect(() => {
    const webApp = window.Telegram?.WebApp;
    if (webApp) {
      webApp.ready?.();
      webApp.expand?.();
      webApp.setHeaderColor?.('#0B0F17');
      webApp.setBackgroundColor?.('#0B0F17');
    }
  }, []);

  // Проверяем только минимальный статус шлюза, пока нет авторизации L1/L2
  const refreshGate = useCallback(async () => {
    try {
      const gate = await apiRequest<{ locked?: boolean; l2NeedsSetup?: boolean }>('/api/config');
      setL2NeedsSetup(Boolean(gate.l2NeedsSetup));
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshAll = useCallback(async () => {
    if (!authToken) {
      await refreshGate();
      return;
    }
    try {
      const mePath = selectedUserId ? `/api/me?userId=${selectedUserId}` : '/api/me';
      const [cfgRes, statsRes, meRes, lbRes, memRes, punRes, rpRes] = await Promise.all([
        apiRequest<PublicConfig>('/api/config', { token: authToken }),
        apiRequest<StatsPayload>('/api/stats', { token: authToken }),
        apiRequest<{ verifiedViaTelegram: boolean; user: MemberUser | null }>(mePath, { token: authToken }),
        apiRequest<{ users: MemberUser[] }>('/api/leaderboard?limit=30', { token: authToken }),
        apiRequest<{ members: MemberUser[] }>('/api/members?limit=200', { token: authToken }),
        apiRequest<{ punishments: PunishmentRecord[] }>('/api/punishments?limit=150', { token: authToken }),
        apiRequest<{ requests: RpRequestRecord[] }>('/api/rp-requests?limit=150', { token: authToken }),
      ]);

      setConfig(cfgRes);
      setL2NeedsSetup(Boolean(cfgRes.l2NeedsSetup));
      setStats(statsRes);
      setVerifiedViaTelegram(meRes.verifiedViaTelegram);
      setCurrentUser(meRes.user);
      if (meRes.verifiedViaTelegram && meRes.user && selectedUserId !== meRes.user.userId) {
        setSelectedUserId(meRes.user.userId);
      }
      setLeaderboard(lbRes.users);
      setMembers(memRes.members);
      setPunishments(punRes.punishments);
      setRpRequests(rpRes.requests);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Не удалось загрузить данные.';
      // Если ключ отозвали на сервере — сразу сбрасываем сессию и возвращаем на экран ключа
      if (msg.includes('отозван') || msg.includes('недействительна') || msg.includes('401')) {
        setL1Session(null);
        setL2Session(null);
      }
      notify(msg, 'err');
    } finally {
      setLoading(false);
    }
  }, [authToken, selectedUserId, notify, refreshGate]);

  useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  useEffect(() => {
    if (!authToken) return;
    const interval = setInterval(() => {
      void refreshAll();
    }, 20_000);
    return () => clearInterval(interval);
  }, [authToken, refreshAll]);

  async function handleL1Logout() {
    if (l1Session) {
      await apiRequest('/api/auth/logout', { method: 'POST', token: l1Session.token }).catch(() => {});
    }
    setL1Session(null);
    if (!l2Session) {
      setConfig(null);
      setStats(null);
      setMembers([]);
      setPunishments([]);
      setRpRequests([]);
      setLeaderboard([]);
    }
    notify('Вы вышли из админки 1-го уровня.', 'ok');
  }

  async function handleL2Logout() {
    if (l2Session) {
      await apiRequest('/api/auth/logout', { method: 'POST', token: l2Session.token }).catch(() => {});
    }
    setL2Session(null);
    if (l1Session) {
      setActiveTab('l1');
    } else {
      setConfig(null);
      setStats(null);
      setMembers([]);
      setPunishments([]);
      setRpRequests([]);
      setLeaderboard([]);
    }
    notify('Вы вышли из админки 2-го уровня.', 'ok');
  }

  // Пока нет авторизации 1-го (или 2-го) уровня — обычным пользователям показывается ТОЛЬКО шлюз ввода ключа
  if (!authToken) {
    return (
      <>
        {toast && (
          <div
            role="status"
            className={`fixed top-4 right-4 left-4 sm:left-auto sm:w-96 z-50 px-4 py-3 rounded-lg border text-sm shadow-lg ${
              toast.type === 'err'
                ? 'bg-[#1D1216] border-red-900 text-red-200'
                : 'bg-[#111D18] border-emerald-900 text-emerald-200'
            }`}
          >
            {toast.msg}
          </div>
        )}
        <AuthGate
          l2NeedsSetup={l2NeedsSetup}
          verifiedViaTelegram={verifiedViaTelegram}
          telegramUserId={selectedUserId}
          onL1Login={(s) => {
            setL1Session(s);
            setSelectedUserId(s.userId);
            setActiveTab('l1');
          }}
          onL2Login={(s) => {
            setL2Session(s);
            setActiveTab('l2');
          }}
          onNotify={notify}
        />
      </>
    );
  }

  return (
    <Layout
      activeTab={activeTab}
      onSelectTab={setActiveTab}
      config={config}
      l1Session={l1Session}
      l2Session={l2Session}
      pendingRpCount={stats?.pendingRpRequests ?? 0}
      activeMutesCount={stats?.activeMutes ?? 0}
    >
      {/* Inline Toast Feedback */}
      {toast && (
        <div
          role="status"
          className={`fixed top-16 right-4 left-4 sm:left-auto sm:w-96 z-50 px-4 py-3 rounded-lg border text-sm shadow-lg transition-opacity ${
            toast.type === 'err'
              ? 'bg-[#1D1216] border-red-900 text-red-200'
              : 'bg-[#111D18] border-emerald-900 text-emerald-200'
          }`}
        >
          {toast.msg}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          <div className="h-44 rounded-xl bg-[#131A26] border border-slate-800" />
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="h-64 rounded-xl bg-[#131A26] border border-slate-800" />
            <div className="h-64 rounded-xl bg-[#131A26] border border-slate-800" />
          </div>
        </div>
      ) : (
        <>
          {activeTab === 'hub' && (
            <MemberHub
              authToken={authToken}
              config={config}
              currentUser={currentUser}
              verifiedViaTelegram={verifiedViaTelegram}
              leaderboard={leaderboard}
              members={members}
              onSelectDemoUser={(uid) => setSelectedUserId(uid)}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'rp' && (
            <RpRequestsView
              authToken={authToken}
              currentUser={currentUser}
              requests={rpRequests}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'punishments' && (
            <PunishmentsView config={config} punishments={punishments} stats={stats} />
          )}

          {activeTab === 'l1' && (
            <AdminL1View
              config={config}
              session={l1Session}
              l2Session={l2Session}
              verifiedViaTelegram={verifiedViaTelegram}
              telegramUserId={selectedUserId}
              members={members}
              punishments={punishments}
              rpRequests={rpRequests}
              onLogin={(s) => setL1Session(s)}
              onLogout={handleL1Logout}
              onRefresh={refreshAll}
              onNotify={notify}
            />
          )}

          {activeTab === 'l2' && (
            <AdminL2View
              config={config}
              session={l2Session}
              members={members}
              onLogin={(s) => setL2Session(s)}
              onLogout={handleL2Logout}
              onRefreshGlobal={refreshAll}
              onNotify={notify}
            />
          )}
        </>
      )}
    </Layout>
  );
}
