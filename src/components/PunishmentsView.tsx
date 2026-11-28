import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import {
  antiFraudLabel,
  formatCountdown,
  formatDateTime,
  formatDuration,
  punishmentSourceLabel,
  punishmentTypeLabel,
} from '../lib/format';
import type { PublicConfig, PunishmentRecord } from '../types';

interface PunishmentsViewProps {
  config: PublicConfig | null;
  punishments: PunishmentRecord[];
  stats: {
    activeMutes: number;
    pendingAntiFraudMutes: number;
    rejectedAntiFraudMutes: number;
    totalWarnsActive: number;
    irisEventsCount: number;
  } | null;
}

export function PunishmentsView({ config, punishments, stats }: PunishmentsViewProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | 'mute' | 'warn' | 'ban'>('all');
  const [sourceFilter, setSourceFilter] = useState<'all' | 'iris_tg' | 'bot' | 'miniapp'>('all');
  const [activeOnly, setActiveOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const antiFraudHold = config?.antiFraudHoldSeconds ?? 600;

  const filtered = punishments.filter((p) => {
    if (typeFilter !== 'all' && p.type !== typeFilter) return false;
    if (sourceFilter !== 'all' && p.source !== sourceFilter) return false;
    if (activeOnly && !p.isActive) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = `${p.targetLabel} ${p.targetId} ${p.moderatorLabel} ${p.reason}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Compact Metric Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-[#131A26] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Активные муты</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-white">
            {stats?.activeMutes ?? 0}
          </div>
        </div>
        <div className="bg-[#131A26] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Активные варны</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-amber-400">
            {stats?.totalWarnsActive ?? 0}
          </div>
        </div>
        <div className="bg-[#131A26] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Перехвачено из Iris / TG</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-blue-400">
            {stats?.irisEventsCount ?? 0}
          </div>
        </div>
        <div className="bg-[#131A26] border border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-400">Отсечено антифродом (&lt;10м)</div>
          <div className="mt-1 text-2xl font-bold font-mono tabular-nums text-red-400">
            {stats?.rejectedAntiFraudMutes ?? 0}
          </div>
        </div>
      </section>

      {/* Filters & Search */}
      <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-[#131A26] border border-slate-800 rounded-lg">
            {(
              [
                ['all', 'Все'],
                ['mute', 'Муты'],
                ['warn', 'Варны'],
                ['ban', 'Баны'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setTypeFilter(val)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  typeFilter === val ? 'bg-blue-600 text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center p-1 bg-[#131A26] border border-slate-800 rounded-lg">
            {(
              [
                ['all', 'Все источники'],
                ['iris_tg', 'Iris / TG'],
                ['miniapp', 'Mini App'],
                ['bot', 'Бот'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setSourceFilter(val)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  sourceFilter === val ? 'bg-slate-700 text-white' : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setActiveOnly((v) => !v)}
            className={`min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
              activeOnly
                ? 'bg-blue-600/15 border-blue-500/60 text-blue-300'
                : 'bg-[#131A26] border-slate-800 text-slate-400 hover:text-slate-200'
            }`}
          >
            Только активные
          </button>
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Поиск по нику, ID, причине..."
            className="w-full min-h-[44px] pl-9 pr-3 py-2 bg-[#131A26] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
          />
        </div>
      </section>

      {/* Punishments Table / Feed */}
      <section className="bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm text-slate-300">Записей наказаний по текущим фильтрам нет.</p>
            <p className="text-xs text-slate-500">
              Сюда автоматически попадают муты и баны, выданные Iris Chat Manager в группе{' '}
              <span className="font-mono">{config?.allowedChatId ?? -1003993067296}</span>, а также все муты и варны из бота и админки.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="py-3 px-4 font-medium">Тип и источник</th>
                  <th className="py-3 px-4 font-medium">Участник</th>
                  <th className="py-3 px-4 font-medium">Причина и срок</th>
                  <th className="py-3 px-4 font-medium">Модератор</th>
                  <th className="py-3 px-4 font-medium">Статус / Антифрод</th>
                  <th className="py-3 px-4 font-medium text-right">Время</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60 text-sm">
                {filtered.map((p) => {
                  const af = antiFraudLabel(p.antiFraudStatus);
                  const typeTone =
                    p.type === 'ban'
                      ? 'text-red-400'
                      : p.type === 'mute'
                      ? 'text-orange-400'
                      : 'text-amber-400';
                  const verifyAt = p.createdAt + antiFraudHold;
                  return (
                    <tr key={p.id} className="hover:bg-slate-800/30 transition-colors">
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className={`text-xs font-semibold ${typeTone}`}>
                          {punishmentTypeLabel(p.type)}
                        </div>
                        <div className="text-xs text-slate-500">{punishmentSourceLabel(p.source)}</div>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-100">{p.targetLabel}</div>
                        <div className="text-xs font-mono tabular-nums text-slate-500">ID {p.targetId}</div>
                      </td>
                      <td className="py-3 px-4 max-w-xs">
                        <div className="text-slate-200 truncate" title={p.reason}>
                          {p.reason || '—'}
                        </div>
                        {p.type === 'mute' && (
                          <div className="text-xs text-slate-500 font-mono tabular-nums">
                            Срок: {formatDuration(p.durationSec)}
                            {p.untilTs ? ` · до ${formatDateTime(p.untilTs)}` : ''}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-300 whitespace-nowrap">
                        {p.moderatorLabel}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="text-xs">
                          <span className={p.isActive ? 'text-red-400 font-medium' : 'text-slate-400'}>
                            {p.isActive ? 'Активно' : p.revokedAt ? 'Снято' : 'Истекло'}
                          </span>
                        </div>
                        {p.type === 'mute' && (
                          <div className={`text-xs ${af.tone}`}>
                            {af.text}
                            {p.antiFraudStatus === 'pending_10m' && !p.revokedAt && (
                              <span className="ml-1.5 font-mono tabular-nums">
                                ({formatCountdown(verifyAt, nowMs)})
                              </span>
                            )}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-400 whitespace-nowrap">
                        {formatDateTime(p.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
