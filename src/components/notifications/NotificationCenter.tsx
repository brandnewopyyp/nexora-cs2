import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import {
  Bell,
  BellOff,
  CheckCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useNexora, type ActiveRoute } from '../../context/NexoraContext';
import { useRealtime } from '../../context/RealtimeContext';
import { formatUlaanbaatarDate } from '../../i18n/translations';
import { MagneticButton, SPRING_SNAPPY } from '../ui/MotionPrimitives';

const CATEGORY_TABS = [
  { id: 'all', en: 'All', mn: 'Бүгд' },
  { id: 'friend_request', en: 'Friends', mn: 'Найз' },
  { id: 'direct_message', en: 'Messages', mn: 'Зурвас' },
  { id: 'party_invite', en: 'Party', mn: 'Бүлэг' },
  { id: 'match_found', en: 'Matches', mn: 'Тоглолт' },
  { id: 'tournament_update', en: 'Tournaments', mn: 'Тэмцээн' },
  { id: 'clan_event', en: 'Clans', mn: 'Клан' },
  { id: 'chat_mention', en: 'Mentions', mn: 'Дуудлага' },
  { id: 'rank_promotion', en: 'Ranks', mn: 'Цол' },
  { id: 'reward_drop', en: 'Rewards', mn: 'Шагнал' },
  { id: 'moderation_notice', en: 'Moderation', mn: 'Хяналт' },
  { id: 'system_alert', en: 'System', mn: 'Систем' },
];

export function NotificationCenter() {
  const { user, lang, navigate, apiFetch, refreshData } = useNexora();
  const {
    notifications,
    unreadNotificationCount,
    liveToasts,
    dismissLiveToast,
    markNotificationRead,
    markAllNotificationsRead,
    deleteNotification,
  } = useRealtime();

  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState('all');
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const reduceMotion = useReducedMotion();

  useEffect(() => {
    if (!open) return;
    const onOutside = (e: MouseEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    window.addEventListener('mousedown', onOutside);
    return () => window.removeEventListener('mousedown', onOutside);
  }, [open]);

  const handleActionUrl = (actionUrl?: string | null) => {
    if (!actionUrl) return;
    const raw = actionUrl.replace(/^#\//, '');
    const [head, ...rest] = raw.split('/');
    if (head) {
      navigate(head as ActiveRoute, rest.length > 0 ? decodeURIComponent(rest.join('/')) : null);
      setOpen(false);
    }
  };

  const toggleQuietMode = async () => {
    if (!user) return;
    await apiFetch('/api/notifications/preferences', {
      method: 'PUT',
      body: JSON.stringify({ quietMode: !user.quietMode }),
    });
    await refreshData();
  };

  const filtered =
    filter === 'all' ? notifications : notifications.filter((n) => n.category === filter);

  return (
    <>
      <div ref={wrapRef} className="relative">
        <MagneticButton
          variant="secondary"
          strength={3}
          onClick={() => setOpen((o) => !o)}
          className="relative rounded-lg p-2"
          aria-label="Notifications"
        >
          <Bell className="h-4 w-4" />
          {unreadNotificationCount > 0 && (
            <span className="absolute -top-1 -right-1 flex h-4 min-w-[16px] items-center justify-center rounded-full bg-[var(--nx-accent)] px-1 text-[10px] font-bold text-black tabular-nums">
              {unreadNotificationCount > 9 ? '9+' : unreadNotificationCount}
            </span>
          )}
        </MagneticButton>

        <AnimatePresence>
          {open && (
            <motion.div
              initial={reduceMotion ? false : { opacity: 0, y: 6, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={reduceMotion ? undefined : { opacity: 0, y: 4, scale: 0.96 }}
              transition={SPRING_SNAPPY}
              className="absolute right-0 mt-2 w-80 sm:w-96 rounded-2xl border border-white/15 nx-glass-overlay shadow-2xl z-50 overflow-hidden"
            >
              <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="text-xs font-bold text-white">
                    {lang === 'mn' ? 'Мэдэгдлийн Төв' : 'Notification Center'}
                  </span>
                  {unreadNotificationCount > 0 && (
                    <span className="text-[11px] font-mono text-[var(--nx-accent)] tabular-nums">
                      ({unreadNotificationCount})
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5">
                  {user && (
                    <>
                      <button
                        type="button"
                        onClick={toggleQuietMode}
                        title={lang === 'mn' ? 'Чимээгүй горим' : 'Quiet Mode'}
                        className={`rounded p-1 text-xs transition-colors ${
                          user.quietMode ? 'text-[#F2CB7B] bg-white/10' : 'text-[var(--nx-muted)] hover:text-white'
                        }`}
                      >
                        <BellOff className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={markAllNotificationsRead}
                        title={lang === 'mn' ? 'Бүгдийг уншсан болгох' : 'Mark all read'}
                        className="rounded p-1 text-[var(--nx-muted)] hover:text-white"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="rounded p-1 text-[var(--nx-muted)] hover:text-white"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {user && (
                <div className="flex gap-1 overflow-x-auto border-b border-white/10 px-3 py-2">
                  {CATEGORY_TABS.map((ct) => (
                    <button
                      key={ct.id}
                      type="button"
                      onClick={() => setFilter(ct.id)}
                      className={`rounded-md px-2 py-1 text-[11px] font-medium whitespace-nowrap transition-colors ${
                        filter === ct.id
                          ? 'bg-[var(--nx-accent)]/20 text-white'
                          : 'text-[var(--nx-muted)] hover:text-white'
                      }`}
                    >
                      {lang === 'mn' ? ct.mn : ct.en}
                    </button>
                  ))}
                </div>
              )}

              <div className="max-h-80 overflow-y-auto p-2 space-y-1.5">
                {!user ? (
                  <div className="py-8 text-center text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Мэдэгдэл харахын тулд нэвтэрнэ үү.' : 'Sign in to view account notifications.'}
                  </div>
                ) : filtered.length === 0 ? (
                  <div className="py-8 text-center text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Шинэ мэдэгдэл алга.' : 'No notifications in this category.'}
                  </div>
                ) : (
                  filtered.map((n) => (
                    <div
                      key={n.id}
                      className={`group flex items-start justify-between gap-2.5 rounded-xl border p-2.5 text-xs transition-colors ${
                        n.read
                          ? 'border-white/5 bg-white/[0.02] text-white/75'
                          : 'border-[var(--nx-accent)]/30 bg-[var(--nx-accent)]/10 text-white'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => {
                          if (!n.read) markNotificationRead(n.id);
                          handleActionUrl(n.actionUrl);
                        }}
                        className="flex-1 text-left min-w-0"
                      >
                        <div className="font-semibold truncate">{n.title}</div>
                        <div className="mt-0.5 text-[11px] text-white/75 line-clamp-2">{n.body}</div>
                        <div className="mt-1 text-[10px] text-[var(--nx-muted)]">
                          {formatUlaanbaatarDate(n.createdAt, lang)}
                        </div>
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteNotification(n.id)}
                        className="rounded p-1 text-[var(--nx-muted)] opacity-0 group-hover:opacity-100 hover:text-[#F05252]"
                        title="Delete"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* Live Toast Queue */}
      <div className="fixed bottom-20 lg:bottom-16 right-4 z-50 flex flex-col gap-2 max-w-xs pointer-events-none">
        <AnimatePresence>
          {liveToasts.map((t) => (
            <motion.div
              key={t.id}
              initial={reduceMotion ? false : { opacity: 0, x: 24, scale: 0.96 }}
              animate={{ opacity: 1, x: 0, scale: 1 }}
              exit={reduceMotion ? undefined : { opacity: 0, x: 24, scale: 0.96 }}
              transition={SPRING_SNAPPY}
              className="pointer-events-auto rounded-xl border border-[var(--nx-accent)]/40 nx-glass-overlay p-3 shadow-2xl flex items-start gap-2.5"
            >
              <div className="flex-1 min-w-0">
                <button
                  type="button"
                  onClick={() => {
                    dismissLiveToast(t.id);
                    handleActionUrl(t.actionUrl);
                  }}
                  className="text-left w-full"
                >
                  <div className="text-xs font-bold text-white truncate">{t.title}</div>
                  <div className="mt-0.5 text-[11px] text-white/75 line-clamp-2">{t.body}</div>
                </button>
              </div>
              <button
                type="button"
                onClick={() => dismissLiveToast(t.id)}
                className="text-[var(--nx-muted)] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
    </>
  );
}
