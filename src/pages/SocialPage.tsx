import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Calendar, ExternalLink, MessageSquare, Newspaper, Search, Star, Users } from 'lucide-react';
import { motion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { AvatarWithFrame } from '../components/profile/AvatarWithFrame';
import { RankBadge, RoleBadges } from '../components/ranks/RankBadge';
import {
  AnimatedTabs,
  EASE_EXPO,
  InteractiveCard,
  MagneticButton,
  SkeletonBlock,
} from '../components/ui/MotionPrimitives';
import type { ArticleRecord, EventRecord, RankDefinition, UserCustomRole } from '../types/nexora';

export function SocialPage({ initialTab }: { initialTab?: string | null }) {
  const { apiFetch, user, setAuthModalOpen, discordConfigured, lang, navigate, showToast } = useNexora();

  const [tab, setTab] = useState<'feed' | 'finder' | 'reviews' | 'discord'>(
    initialTab === 'finder'
      ? 'finder'
      : initialTab === 'reviews'
      ? 'reviews'
      : initialTab === 'discord'
      ? 'discord'
      : 'feed'
  );
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [reviews, setReviews] = useState<Array<Record<string, unknown>>>([]);
  const [players, setPlayers] = useState<Array<Record<string, unknown>>>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [reviewRating, setReviewRating] = useState(5);

  const loadFeed = async () => {
    try {
      const res = await apiFetch<{
        articles: ArticleRecord[];
        events: EventRecord[];
        reviews: Array<Record<string, unknown>>;
      }>('/api/social/feed');
      setArticles(res.articles);
      setEvents(res.events);
      setReviews(res.reviews);
    } catch {
      // ignore
    } finally {
      setLoading(false);
    }
  };

  const searchPlayers = async (q: string) => {
    try {
      const res = await apiFetch<{ players: Array<Record<string, unknown>> }>(
        `/api/social/players?q=${encodeURIComponent(q)}`
      );
      setPlayers(res.players);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadFeed();
    searchPlayers('');
  }, []);

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      await apiFetch('/api/social/reviews', {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, body: reviewBody }),
      });
      setReviewBody('');
      await loadFeed();
      showToast(lang === 'mn' ? 'Сэтгэгдэл нэмэгдлээ' : 'Review posted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDiscordConnect = async () => {
    try {
      const res = await apiFetch<{ configured: boolean; url?: string }>('/api/auth/discord/url');
      if (res.url) {
        window.open(res.url, 'discord_oauth', 'width=600,height=720');
      }
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'Нийгэмлэг, Мэдээ ба Discord' : 'Community, News & Discord Sync'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Монголын CS2 тоглогчдын мэдээлэл, тэмцээний хуваарь ба тоглогч хайлт'
              : 'News, patch notes, tournament calendar, player finder, and Discord role sync'}
          </p>
        </div>

        <AnimatedTabs
          items={[
            { id: 'feed' as const, label: lang === 'mn' ? 'Мэдээ & Эвент' : 'News & Events' },
            { id: 'finder' as const, label: lang === 'mn' ? 'Тоглогч хайх' : 'Player Finder' },
            { id: 'reviews' as const, label: lang === 'mn' ? 'Сэтгэгдэл' : 'Reviews' },
            { id: 'discord' as const, label: 'Discord' },
          ]}
          active={tab}
          onChange={setTab}
          layoutGroupId="social-page-tabs"
          className="self-start"
        />
      </div>

      {tab === 'feed' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
              <Newspaper className="h-4 w-4 text-[var(--nx-accent)]" />
              <span>{lang === 'mn' ? 'Сүүлийн мэдээ, шинэчлэлт' : 'Announcements & Patch Notes'}</span>
            </div>
            {loading ? (
              <div className="space-y-3">
                {[0, 1, 2].map((i) => (
                  <SkeletonBlock key={i} className="h-28 rounded-xl" />
                ))}
              </div>
            ) : (
              articles.map((a, idx) => (
                <InteractiveCard key={a.id} delay={Math.min(idx * 0.04, 0.25)} className="p-5 space-y-2">
                  <div className="flex items-center justify-between text-xs text-[var(--nx-muted)]">
                    <span className="text-[var(--nx-accent)] font-semibold">{a.category}</span>
                    <span>
                      {a.authorName} · {formatUlaanbaatarDate(a.publishedAt, lang)}
                    </span>
                  </div>
                  <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                    {lang === 'mn' ? a.titleMn : a.title}
                  </h2>
                  <p className="text-sm text-[var(--nx-muted)]">{lang === 'mn' ? a.summaryMn : a.summary}</p>
                </InteractiveCard>
              ))
            )}
          </div>

          <div className="lg:col-span-4 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
              <Calendar className="h-4 w-4 text-[#F2CB7B]" />
              <span>{lang === 'mn' ? 'Тэмцээний хуваарь' : 'Upcoming Events'}</span>
            </div>
            {events.map((ev, idx) => (
              <InteractiveCard key={ev.id} delay={Math.min(idx * 0.04, 0.25)} className="p-4 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-[var(--nx-accent)] font-semibold">{ev.type}</span>
                  <span className="font-mono text-[#F2CB7B]">{ev.prizePool}</span>
                </div>
                <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? ev.titleMn : ev.title}
                </h3>
                <div className="text-xs text-[var(--nx-muted)] flex justify-between pt-1 tabular-nums">
                  <span>{formatUlaanbaatarDate(ev.startsAt, lang)}</span>
                  <span>
                    {ev.participantsCount} {lang === 'mn' ? 'баг' : 'entries'}
                  </span>
                </div>
              </InteractiveCard>
            ))}
          </div>
        </div>
      )}

      {tab === 'finder' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--nx-muted)]" />
            <input
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                searchPlayers(e.target.value);
              }}
              placeholder={lang === 'mn' ? 'Нэр эсвэл SteamID64-ээр хайх...' : 'Search by name or SteamID64...'}
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] pl-9 pr-3 py-2 text-sm text-[var(--nx-text)] placeholder:text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none transition-colors"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {players.map((p, idx) => (
              <InteractiveCard
                key={String(p.id)}
                delay={Math.min(idx * 0.03, 0.25)}
                onClick={() => navigate('profile', String(p.id))}
                className="p-4 flex items-center justify-between gap-3"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <AvatarWithFrame
                    src={p.avatar_url ? String(p.avatar_url) : ''}
                    alt={String(p.display_name)}
                    frameId={p.avatar_frame ? String(p.avatar_frame) : 'default'}
                    size="md"
                  />
                  <div className="min-w-0">
                    <div className="truncate font-semibold text-sm text-[var(--nx-text)]">
                      {String(p.display_name)}
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                      <RankBadge rank={p.rankInfo as RankDefinition | undefined} lang={lang} size="xs" />
                      <RoleBadges roles={p.customRoles as UserCustomRole[] | undefined} lang={lang} max={2} />
                    </div>
                    <div className="mt-0.5 font-mono text-[11px] text-[var(--nx-muted)]">
                      Lv.{String(p.level)} · {p.steam_id64 ? String(p.steam_id64) : 'No SteamID'}
                    </div>
                  </div>
                </div>
                <span className="font-mono text-sm font-bold text-[var(--nx-accent)] tabular-nums shrink-0">
                  {String(p.elo)}
                </span>
              </InteractiveCard>
            ))}
          </div>
        </div>
      )}

      {tab === 'reviews' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <InteractiveCard tilt={false} className="lg:col-span-4 p-5 h-fit">
            <form onSubmit={handleReviewSubmit} className="space-y-4">
              <div className="flex items-center gap-2">
                <MessageSquare className="h-4 w-4 text-[var(--nx-accent)]" />
                <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Сэтгэгдэл үлдээх' : 'Leave Community Review'}
                </h2>
              </div>
              <div className="flex items-center gap-1.5">
                {[1, 2, 3, 4, 5].map((r) => (
                  <motion.button
                    key={r}
                    type="button"
                    whileHover={{ scale: 1.18 }}
                    whileTap={{ scale: 0.92 }}
                    onClick={() => setReviewRating(r)}
                    className="p-1"
                  >
                    <Star className={`h-5 w-5 transition-colors ${r <= reviewRating ? 'fill-[#F2CB7B] text-[#F2CB7B]' : 'text-[var(--nx-muted)]/40'}`} />
                  </motion.button>
                ))}
              </div>
              <textarea
                required
                minLength={4}
                rows={3}
                value={reviewBody}
                onChange={(e) => setReviewBody(e.target.value)}
                placeholder={lang === 'mn' ? 'Серверийн хурд, пинг, зохион байгуулалтын тухай...' : 'Share feedback...'}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-sm text-[var(--nx-text)] placeholder:text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none"
              />
              <MagneticButton type="submit" className="w-full rounded-xl py-2.5 text-xs">
                {lang === 'mn' ? 'Илгээх' : 'Submit Review'}
              </MagneticButton>
            </form>
          </InteractiveCard>

          <div className="lg:col-span-8 space-y-3">
            {reviews.length === 0 ? (
              <InteractiveCard tilt={false} className="p-8 text-center text-sm text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Одоогоор сэтгэгдэл алга. Анхны сэтгэгдлийг үлдээнэ үү.' : 'No community reviews yet.'}
              </InteractiveCard>
            ) : (
              reviews.map((rev, idx) => (
                <motion.div
                  key={String(rev.id)}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.04, duration: 0.28, ease: EASE_EXPO }}
                >
                  <InteractiveCard tilt={false} className="p-4 space-y-1.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-semibold text-[var(--nx-text)]">{String(rev.display_name)}</span>
                      <span className="inline-flex items-center gap-0.5 text-[#F2CB7B]">
                        {Array.from({ length: Number(rev.rating) || 0 }).map((_, sIdx) => (
                          <Star key={sIdx} className="h-3.5 w-3.5 fill-[#F2CB7B] text-[#F2CB7B]" />
                        ))}
                      </span>
                    </div>
                    <p className="text-sm text-[var(--nx-muted)]">{String(rev.body)}</p>
                  </InteractiveCard>
                </motion.div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === 'discord' && (
        <InteractiveCard tilt={false} className="max-w-xl p-6 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <Users className="h-5 w-5 text-[#5865F2]" />
              <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">Discord Role Synchronization</h2>
            </div>
            <span className={`text-xs font-semibold ${discordConfigured ? 'text-[#59D98E]' : 'text-[#F2CB7B]'}`}>
              {discordConfigured
                ? lang === 'mn'
                  ? 'Тохируулагдсан'
                  : 'Configured'
                : lang === 'mn'
                ? 'Тохируулаагүй (Credentials шаардлагатай)'
                : 'Unconfigured (Credentials Required)'}
            </span>
          </div>
          <p className="text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Өөрийн Discord бүртгэлийг холбосноор өрсөлдөөнт зэрэглэл, клан болон VIP үүргийг автоматаар синк хийнэ.'
              : 'Link your Discord account to automatically sync competitive rank divisions, clan roles, and membership perks.'}
          </p>
          {user?.discordUsername ? (
            <div className="rounded-lg border border-[#59D98E]/35 bg-[#59D98E]/10 px-4 py-3 text-xs text-[#59D98E]">
              Connected as @{user.discordUsername}
            </div>
          ) : (
            <MagneticButton
              onClick={handleDiscordConnect}
              className="rounded-xl bg-[#5865F2] px-4 py-2.5 text-xs text-white"
            >
              <ExternalLink className="h-4 w-4" />
              <span>{lang === 'mn' ? 'Discord OAuth холбох' : 'Connect Discord OAuth'}</span>
            </MagneticButton>
          )}
        </InteractiveCard>
      )}
    </div>
  );
}
