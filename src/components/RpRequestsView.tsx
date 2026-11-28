import { useState } from 'react';
import { ExternalLink, Plus, X } from 'lucide-react';
import { apiRequest } from '../lib/api';
import { formatDateTime, isSafeHttpUrl, rpStatusLabel } from '../lib/format';
import type { MemberUser, RpRequestRecord } from '../types';

interface RpRequestsViewProps {
  authToken: string;
  currentUser: MemberUser | null;
  requests: RpRequestRecord[];
  onRefresh: () => Promise<void>;
  onNotify: (msg: string, type?: 'ok' | 'err') => void;
}

export function RpRequestsView({
  authToken,
  currentUser,
  requests,
  onRefresh,
  onNotify,
}: RpRequestsViewProps) {
  const [filter, setFilter] = useState<'all' | 'pending' | 'approved' | 'rejected'>('all');
  const [onlyMine, setOnlyMine] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [proofLink, setProofLink] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const filtered = requests.filter((r) => {
    if (filter !== 'all' && r.status !== filter) return false;
    if (onlyMine && currentUser && r.userId !== currentUser.userId) return false;
    return true;
  });

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!currentUser) {
      onNotify('Сначала подключите профиль участника во вкладке «Профиль и ранги».', 'err');
      return;
    }
    setSubmitting(true);
    try {
      await apiRequest('/api/rp-requests', {
        method: 'POST',
        token: authToken,
        body: {
          userId: currentUser.userId,
          title: title.trim(),
          description: description.trim(),
          proofLink: proofLink.trim(),
        },
      });
      setTitle('');
      setDescription('');
      setProofLink('');
      setSheetOpen(false);
      onNotify('Заявка на зачёт РП отправлена РП-админам.', 'ok');
      await onRefresh();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Ошибка отправки заявки', 'err');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      {/* Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-1 bg-[#131A26] border border-slate-800 rounded-lg">
            {(
              [
                ['all', 'Все'],
                ['pending', 'На проверке'],
                ['approved', 'Одобрено'],
                ['rejected', 'Отклонено'],
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setFilter(val)}
                className={`min-h-[36px] px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  filter === val
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-400 hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {currentUser && (
            <button
              type="button"
              onClick={() => setOnlyMine((v) => !v)}
              className={`min-h-[44px] px-3.5 py-2 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                onlyMine
                  ? 'bg-blue-600/15 border-blue-500/60 text-blue-300'
                  : 'bg-[#131A26] border-slate-800 text-slate-400 hover:text-slate-200'
              }`}
            >
              Только мои
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="min-h-[44px] px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          Подать заявку на РП
        </button>
      </div>

      {/* Request List */}
      <div className="bg-[#131A26] border border-slate-800 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-10 text-center space-y-3">
            <p className="text-sm text-slate-400">
              Заявок по выбранному фильтру пока нет.
            </p>
            <button
              type="button"
              onClick={() => setSheetOpen(true)}
              className="min-h-[44px] px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors"
            >
              Создать первую заявку
            </button>
          </div>
        ) : (
          <div className="divide-y divide-slate-800/70">
            {filtered.map((req) => {
              const st = rpStatusLabel(req.status);
              return (
                <article key={req.id} className="p-5 flex flex-col gap-2">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <h3 className="text-base font-semibold text-white">{req.title}</h3>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
                        <span className="font-mono tabular-nums">#{req.id}</span>
                        <span aria-hidden="true">·</span>
                        <span className="text-slate-200">{req.userLabel}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums">{formatDateTime(req.createdAt)}</span>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className={`text-xs font-semibold ${st.tone}`}>{st.text}</div>
                      {req.status === 'approved' && (
                        <div className="text-xs font-mono tabular-nums text-emerald-400">
                          +{req.pointsAwarded} балл
                        </div>
                      )}
                    </div>
                  </div>

                  <p className="text-sm text-slate-300 leading-relaxed whitespace-pre-wrap">
                    {req.description}
                  </p>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-1 text-xs text-slate-400">
                    <div>
                      {req.proofLink && isSafeHttpUrl(req.proofLink) ? (
                        <a
                          href={req.proofLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="text-blue-400 hover:text-blue-300 inline-flex items-center gap-1"
                        >
                          Ссылка на отчёт / тему
                          <ExternalLink className="w-3.5 h-3.5" />
                        </a>
                      ) : (
                        <span>Без ссылки</span>
                      )}
                    </div>

                    {req.reviewedAt && (
                      <span>
                        Проверил {req.reviewerLabel} ·{' '}
                        <span className="font-mono tabular-nums">{formatDateTime(req.reviewedAt)}</span>
                        {req.reviewComment ? ` · «${req.reviewComment}»` : ''}
                      </span>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      {/* Submit Bottom Sheet / Modal */}
      {sheetOpen && (
        <div className="fixed inset-0 z-50 bg-black/65 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="w-full sm:max-w-lg bg-[#131A26] border border-slate-800 rounded-t-2xl sm:rounded-xl p-5 space-y-4">
            <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto sm:hidden" />
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-white">Новая заявка на зачёт РП</h3>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center text-slate-400 hover:text-white rounded-lg"
                aria-label="Закрыть"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {!currentUser ? (
              <p className="text-sm text-amber-400">
                Сначала подключите свой профиль участника во вкладке «Профиль и ранги».
              </p>
            ) : (
              <form onSubmit={handleSubmit} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Название проведённого РП</label>
                  <input
                    type="text"
                    required
                    minLength={3}
                    maxLength={120}
                    placeholder="Например: Ночной патруль сектора 4"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">Краткое описание и участники</label>
                  <textarea
                    required
                    minLength={5}
                    maxLength={1000}
                    rows={4}
                    placeholder="Опишите сюжет, длительность и сколько игроков участвовало..."
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 resize-none"
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-300">
                    Ссылка на сообщение / тему в Telegram (необязательно)
                  </label>
                  <input
                    type="url"
                    placeholder="https://t.me/c/3993067296/..."
                    value={proofLink}
                    onChange={(e) => setProofLink(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 bg-[#0B0F17] border border-slate-800 rounded-lg text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-blue-500 font-mono"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setSheetOpen(false)}
                    className="min-h-[44px] px-4 py-2 text-sm text-slate-300 hover:text-white rounded-lg"
                  >
                    Отмена
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="min-h-[44px] px-5 py-2 text-sm font-semibold text-white bg-blue-600 hover:bg-blue-500 rounded-lg transition-colors disabled:opacity-50"
                  >
                    {submitting ? 'Отправка...' : 'Отправить на проверку'}
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
