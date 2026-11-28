import type { ReactNode } from 'react';
import {
  FileCheck2,
  KeyRound,
  ShieldAlert,
  ShieldCheck,
  UserCircle2,
} from 'lucide-react';
import type { L1Session, L2Session, PublicConfig } from '../types';

export type NavTab = 'hub' | 'rp' | 'punishments' | 'l1' | 'l2';

interface LayoutProps {
  activeTab: NavTab;
  onSelectTab: (tab: NavTab) => void;
  config: PublicConfig | null;
  l1Session: L1Session | null;
  l2Session: L2Session | null;
  pendingRpCount: number;
  activeMutesCount: number;
  children: ReactNode;
}

const NAV_ITEMS: Array<{
  id: NavTab;
  label: string;
  shortLabel: string;
  icon: typeof UserCircle2;
}> = [
  { id: 'hub', label: 'Профиль и ранги', shortLabel: 'Профиль', icon: UserCircle2 },
  { id: 'rp', label: 'Заявки на РП', shortLabel: 'РП', icon: FileCheck2 },
  { id: 'punishments', label: 'Наказания и Iris', shortLabel: 'Iris', icon: ShieldAlert },
  { id: 'l1', label: 'Админка 1 ур.', shortLabel: 'Ключ L1', icon: KeyRound },
  { id: 'l2', label: 'Админка 2 ур.', shortLabel: 'Мастер L2', icon: ShieldCheck },
];

export function Layout({
  activeTab,
  onSelectTab,
  config,
  l1Session,
  l2Session,
  pendingRpCount,
  activeMutesCount,
  children,
}: LayoutProps) {
  const currentNav = NAV_ITEMS.find((i) => i.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-[#0B0F17] text-slate-100 flex flex-col lg:flex-row">
      {/* Desktop Sidebar (256px) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-64 lg:fixed lg:inset-y-0 bg-[#0F1520] border-r border-slate-800/80 z-30">
        <div className="h-14 px-5 flex items-center border-b border-slate-800/80">
          <span className="text-base font-bold tracking-tight text-white whitespace-nowrap">
            RP Guard
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            const count =
              item.id === 'rp' && pendingRpCount > 0
                ? pendingRpCount
                : item.id === 'punishments' && activeMutesCount > 0
                ? activeMutesCount
                : null;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`w-full min-h-[44px] px-3 py-2.5 rounded-lg flex items-center justify-between text-sm font-medium transition-colors ${
                  active
                    ? 'bg-blue-600/15 text-blue-400'
                    : 'text-slate-400 hover:text-slate-100 hover:bg-slate-800/50'
                }`}
              >
                <span className="flex items-center gap-3 whitespace-nowrap">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {count !== null && (
                  <span className="font-mono text-xs tabular-nums text-slate-400">
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-800/80 space-y-2 text-xs text-slate-400">
          <div className="flex items-center justify-between">
            <span>Группа</span>
            <span className="font-mono tabular-nums text-slate-300">
              {config ? config.allowedChatId : '-1003993067296'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Сессия L1</span>
            <span className={l1Session ? 'text-emerald-400' : 'text-slate-500'}>
              {l1Session ? 'Активна' : 'Нет'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>Сессия L2</span>
            <span className={l2Session ? 'text-blue-400' : 'text-slate-500'}>
              {l2Session ? 'Активна' : 'Нет'}
            </span>
          </div>
        </div>
      </aside>

      {/* Main Content Wrapper */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Bar (52px on mobile, 56px on desktop) */}
        <header className="sticky top-0 z-20 h-[52px] lg:h-14 px-4 lg:px-8 bg-[#0B0F17]/95 backdrop-blur-md border-b border-slate-800/80 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden text-sm font-bold tracking-tight text-white whitespace-nowrap shrink-0">
              RP Guard
            </span>
            <span className="lg:hidden text-slate-600" aria-hidden="true">
              /
            </span>
            <h1 className="text-sm lg:text-base font-semibold text-slate-100 truncate">
              {currentNav.label}
            </h1>
          </div>

          <div className="flex items-center gap-4 text-xs text-slate-400 shrink-0">
            <span className="hidden sm:inline font-mono tabular-nums">
              Группа {config ? config.allowedChatId : '-1003993067296'}
            </span>
            {config && (
              <span
                className={
                  config.botPollingActive
                    ? 'text-emerald-400 whitespace-nowrap'
                    : 'text-amber-400 whitespace-nowrap'
                }
              >
                {config.botPollingActive
                  ? `Бот @${config.botUsername || 'активен'}`
                  : 'Бот ожидает токен'}
              </span>
            )}
          </div>
        </header>

        {/* Scrollable Workspace */}
        <main className="flex-1 w-full max-w-7xl mx-auto px-4 lg:px-8 py-5 pb-24 lg:pb-10">
          {children}
        </main>
      </div>

      {/* Mobile / Telegram Mini App Bottom Tab Bar (64px) */}
      <nav
        aria-label="Основная навигация"
        className="lg:hidden fixed bottom-0 left-0 right-0 z-30 bg-[#0F1520]/95 backdrop-blur-md border-t border-slate-800/90 pb-safe"
      >
        <div className="grid grid-cols-5 h-16">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectTab(item.id)}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-1 transition-colors ${
                  active ? 'text-blue-400' : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="w-5 h-5" />
                <span className="text-[10px] font-medium whitespace-nowrap">
                  {item.shortLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>
    </div>
  );
}
