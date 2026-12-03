import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  Check,
  Crown,
  Lock,
  MapPin,
  MessageSquare,
  Pin,
  Plus,
  Send,
  Shield,
  Swords,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import { AnimatePresence, motion } from 'motion/react';
import { useNexora } from '../context/NexoraContext';
import { useRealtime } from '../context/RealtimeContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { AvatarWithFrame } from '../components/profile/AvatarWithFrame';
import { RankBadge, RoleBadges } from '../components/ranks/RankBadge';
import { PlayerContextMenu } from '../components/social/PlayerContextMenu';
import {
  AnimatedTabs,
  EASE_EXPO,
  InteractiveCard,
  MagneticButton,
  SPRING_SNAPPY,
} from '../components/ui/MotionPrimitives';
import type {
  ChatMessageRecord,
  ClanMemberRecord,
  ClanRecord,
  PresenceStatus,
  TerritoryNode,
} from '../types/nexora';

interface ClanHQResponse {
  clan: ClanRecord & {
    bannerUrl?: string | null;
    logoUrl?: string | null;
    recruiting?: boolean;
    minEloReq?: number;
    discordInvite?: string | null;
  };
  myRole: string | null;
  members: Array<ClanMemberRecord & { avatarFrame?: string; presenceStatus?: PresenceStatus }>;
  announcements: Array<{
    id: string;
    title: string;
    body: string;
    authorName: string;
    pinned: boolean;
    createdAt: string;
  }>;
  applications: Array<{
    id: string;
    userId: string;
    displayName: string;
    avatarUrl: string;
    elo: number;
    createdAt: string;
  }>;
  wars: Array<Record<string, unknown>>;
  channels: {
    memberChannelId: string;
    officerChannelId: string | null;
  } | null;
}

export function ClansPage({ initialTab }: { initialTab?: string | null }) {
  const { apiFetch, user, setAuthModalOpen, refreshData, lang, navigate, showToast, uploadProfileMedia } = useNexora();
  const { subscribeScopes, onEvent, typingByScope, sendTyping } = useRealtime();

  const [tab, setTab] = useState<'territories' | 'directory' | 'hq' | 'create'>(
    initialTab === 'create'
      ? 'create'
      : initialTab === 'directory'
      ? 'directory'
      : initialTab === 'hq'
      ? 'hq'
      : 'territories'
  );
  const [clans, setClans] = useState<ClanRecord[]>([]);
  const [territories, setTerritories] = useState<TerritoryNode[]>([]);
  const [wars, setWars] = useState<Array<Record<string, unknown>>>([]);
  const [selectedTerritory, setSelectedTerritory] = useState<TerritoryNode | null>(null);
  const [selectedClanRoster, setSelectedClanRoster] = useState<{ clan: ClanRecord; members: ClanMemberRecord[] } | null>(null);

  // Clan HQ state
  const [hqClanId, setHqClanId] = useState<string | null>(user?.clanId || null);
  const [hqData, setHqData] = useState<ClanHQResponse | null>(null);
  const [hqLoading, setHqLoading] = useState(false);
  const [hqChannelKind, setHqChannelKind] = useState<'member' | 'officer'>('member');
  const [hqMessages, setHqMessages] = useState<ChatMessageRecord[]>([]);
  const [hqChatBody, setHqChatBody] = useState('');
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  // HQ management forms
  const [annTitle, setAnnTitle] = useState('');
  const [annBody, setAnnBody] = useState('');
  const [annPinned, setAnnPinned] = useState(false);
  const [hqDesc, setHqDesc] = useState('');
  const [hqRecruiting, setHqRecruiting] = useState(true);
  const [hqMinElo, setHqMinElo] = useState(0);
  const [hqAccent, setHqAccent] = useState('#659BFF');
  const [hqBannerUrl, setHqBannerUrl] = useState<string | null>(null);
  const [hqLogoUrl, setHqLogoUrl] = useState<string | null>(null);

  // Create clan form
  const [name, setName] = useState('');
  const [tag, setTag] = useState('');
  const [description, setDescription] = useState('');
  const [accentColor, setAccentColor] = useState('#659BFF');

  const loadClans = async () => {
    try {
      const res = await apiFetch<{
        clans: ClanRecord[];
        territories: TerritoryNode[];
        wars: Array<Record<string, unknown>>;
      }>('/api/clans');
      setClans(res.clans);
      setTerritories(res.territories);
      setWars(res.wars);
      if (!selectedTerritory && res.territories[0]) {
        setSelectedTerritory(res.territories[0]);
      }
      if (!hqClanId && (user?.clanId || res.clans[0]?.id)) {
        setHqClanId(user?.clanId || res.clans[0].id);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadClans();
  }, [user?.clanId]);

  const loadHq = async (targetClanId = hqClanId) => {
    if (!targetClanId) return;
    setHqLoading(true);
    try {
      const res = await apiFetch<ClanHQResponse>(`/api/clans/${encodeURIComponent(targetClanId)}/hq`);
      setHqData(res);
      setHqDesc(res.clan.description || '');
      setHqRecruiting(res.clan.recruiting ?? true);
      setHqMinElo(res.clan.minEloReq ?? 0);
      setHqAccent(res.clan.accentColor || '#659BFF');
      setHqBannerUrl(res.clan.bannerUrl || null);
      setHqLogoUrl(res.clan.logoUrl || null);
      subscribeScopes([`clan:${targetClanId}`]);
    } catch {
      setHqData(null);
    } finally {
      setHqLoading(false);
    }
  };

  useEffect(() => {
    if (tab === 'hq' && hqClanId) {
      loadHq(hqClanId);
    }
  }, [tab, hqClanId, user?.id]);

  const activeChannelId =
    hqData?.channels
      ? hqChannelKind === 'officer' && hqData.channels.officerChannelId
        ? hqData.channels.officerChannelId
        : hqData.channels.memberChannelId
      : null;

  const loadClanMessages = async (channelId: string) => {
    try {
      const res = await apiFetch<{ messages: ChatMessageRecord[] }>(
        `/api/chat/channels/${encodeURIComponent(channelId)}/messages?limit=50`
      );
      setHqMessages(res.messages || []);
      subscribeScopes([`channel:${channelId}`]);
      setTimeout(() => {
        if (chatScrollRef.current) {
          chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
        }
      }, 60);
    } catch {
      setHqMessages([]);
    }
  };

  useEffect(() => {
    if (activeChannelId && tab === 'hq') {
      loadClanMessages(activeChannelId);
    } else {
      setHqMessages([]);
    }
  }, [activeChannelId, tab]);

  useEffect(() => {
    return onEvent((evt) => {
      if (evt.eventType === 'clan_updated' || evt.eventType === 'clan_announcement') {
        if (hqClanId && evt.scope === `clan:${hqClanId}`) {
          loadHq(hqClanId);
        }
      }
      if (activeChannelId && evt.scope === `channel:${activeChannelId}`) {
        if (evt.eventType === 'chat_message') {
          const msg = evt.payload.message as ChatMessageRecord | undefined;
          if (msg) {
            setHqMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
            setTimeout(() => {
              if (chatScrollRef.current) {
                chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
              }
            }, 40);
          }
        } else if (evt.eventType === 'chat_message_deleted') {
          const id = String(evt.payload.messageId || '');
          setHqMessages((prev) => prev.filter((m) => m.id !== id));
        }
      }
    });
  }, [onEvent, hqClanId, activeChannelId]);

  const handleCreateClan = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      const res = await apiFetch<{ id?: string }>('/api/clans', {
        method: 'POST',
        body: JSON.stringify({ name, tag, description, accentColor }),
      });
      setName('');
      setTag('');
      setDescription('');
      await Promise.all([loadClans(), refreshData()]);
      if (res.id) setHqClanId(res.id);
      setTab('hq');
      showToast(lang === 'mn' ? 'Клан амжилттай үүсгэгдлээ' : 'Clan created');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleApply = async (clanId: string) => {
    if (!user) {
      setAuthModalOpen(true);
      return;
    }
    try {
      await apiFetch(`/api/clans/${clanId}/apply`, { method: 'POST' });
      showToast(lang === 'mn' ? 'Элсэх хүсэлт илгээгдлээ' : 'Application submitted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleOpenRoster = async (clan: ClanRecord) => {
    try {
      const res = await apiFetch<{ members: ClanMemberRecord[] }>(`/api/clans/${clan.id}/members`);
      setSelectedClanRoster({ clan, members: res.members || [] });
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSaveHqSettings = async (e: FormEvent) => {
    e.preventDefault();
    if (!hqData) return;
    try {
      await apiFetch(`/api/clans/${encodeURIComponent(hqData.clan.id)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          description: hqDesc,
          recruiting: hqRecruiting,
          minEloReq: Number(hqMinElo) || 0,
          accentColor: hqAccent,
          bannerUrl: hqBannerUrl,
          logoUrl: hqLogoUrl,
        }),
      });
      await loadHq(hqData.clan.id);
      await loadClans();
      showToast(lang === 'mn' ? 'Кланы HQ шинэчлэгдлээ' : 'Clan HQ settings saved');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handlePostAnnouncement = async (e: FormEvent) => {
    e.preventDefault();
    if (!hqData) return;
    try {
      await apiFetch(`/api/clans/${encodeURIComponent(hqData.clan.id)}/announcements`, {
        method: 'POST',
        body: JSON.stringify({ title: annTitle, body: annBody, pinned: annPinned }),
      });
      setAnnTitle('');
      setAnnBody('');
      setAnnPinned(false);
      await loadHq(hqData.clan.id);
      showToast(lang === 'mn' ? 'Зар нийтлэгдлээ' : 'Announcement posted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleApplicationDecision = async (appId: string, decision: 'accept' | 'reject') => {
    if (!hqData) return;
    try {
      await apiFetch(`/api/clans/${encodeURIComponent(hqData.clan.id)}/applications/${encodeURIComponent(appId)}/decide`, {
        method: 'POST',
        body: JSON.stringify({ decision }),
      });
      await loadHq(hqData.clan.id);
      showToast(decision === 'accept' ? 'Applicant accepted' : 'Applicant declined');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleMemberRole = async (targetUserId: string, role: 'Officer' | 'Member' | 'Leader') => {
    if (!hqData) return;
    try {
      await apiFetch(`/api/clans/${encodeURIComponent(hqData.clan.id)}/members/${encodeURIComponent(targetUserId)}/role`, {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      await loadHq(hqData.clan.id);
      showToast(lang === 'mn' ? 'Гишүүний эрх шинэчлэгдлээ' : `Role updated to ${role}`);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleKickMember = async (targetUserId: string) => {
    if (!hqData) return;
    try {
      await apiFetch(`/api/clans/${encodeURIComponent(hqData.clan.id)}/members/${encodeURIComponent(targetUserId)}`, {
        method: 'DELETE',
      });
      await loadHq(hqData.clan.id);
      showToast(lang === 'mn' ? 'Гишүүнийг кланаас гаргалаа' : 'Member removed from clan');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleLeaveClan = async () => {
    if (!hqData) return;
    try {
      await apiFetch(`/api/clans/${encodeURIComponent(hqData.clan.id)}/leave`, { method: 'POST' });
      await Promise.all([refreshData(), loadHq(hqData.clan.id), loadClans()]);
      showToast(lang === 'mn' ? 'Кланаас гарлаа' : 'Left clan');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSendClanChat = async (e: FormEvent) => {
    e.preventDefault();
    if (!activeChannelId || !hqChatBody.trim()) return;
    try {
      await apiFetch(`/api/chat/channels/${encodeURIComponent(activeChannelId)}/messages`, {
        method: 'POST',
        body: JSON.stringify({ body: hqChatBody.trim() }),
      });
      setHqChatBody('');
      sendTyping(`channel:${activeChannelId}`, false);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const canManageHq = Boolean(hqData && (hqData.myRole === 'Leader' || hqData.myRole === 'Officer'));
  const isLeader = Boolean(hqData && hqData.myRole === 'Leader');
  const typingUsers = activeChannelId ? typingByScope[`channel:${activeChannelId}`] || [] : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'Кланууд ба Газар нутгийн дайн' : 'Clans, HQ & Seasonal Territory Map'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Салбарын дайн, кланы дотоод чат, зар болон элсэлтийн удирдлага'
              : 'Regional sector control, Clan HQ announcements, rosters, and live clan chat'}
          </p>
        </div>

        <AnimatedTabs
          items={[
            { id: 'territories' as const, label: lang === 'mn' ? 'Газрын зураг' : 'Territory Map' },
            { id: 'hq' as const, label: lang === 'mn' ? 'Кланы HQ' : 'Clan HQ' },
            { id: 'directory' as const, label: lang === 'mn' ? 'Кланууд' : 'Directory' },
            { id: 'create' as const, label: lang === 'mn' ? 'Клан үүсгэх' : 'Create Clan' },
          ]}
          active={tab}
          onChange={setTab}
          layoutGroupId="clans-page-tabs"
          className="self-start"
        />
      </div>

      {tab === 'territories' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <InteractiveCard tilt={false} className="lg:col-span-8 p-4 relative overflow-hidden">
            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-[var(--nx-accent)]">
                {lang === 'mn' ? '1-р улирал: Талын Салбарууд' : 'Season 1: Steppe Sector Map'}
              </span>
              <span className="text-xs text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Салбар дээр дарж дэлгэрэнгүйг харна уу' : 'Select a sector node to inspect'}
              </span>
            </div>

            <div className="relative aspect-[16/9] w-full rounded-xl border border-white/10 bg-[#06080D] overflow-hidden">
              <svg viewBox="0 0 100 60" className="h-full w-full">
                <defs>
                  <pattern id="gridMap" width="5" height="5" patternUnits="userSpaceOnUse">
                    <path d="M 5 0 L 0 0 0 5" fill="none" stroke="rgba(255,255,255,0.04)" strokeWidth="0.2" />
                  </pattern>
                </defs>
                <rect width="100" height="60" fill="url(#gridMap)" />
                <path
                  d="M8,28 L16,14 L34,10 L52,14 L70,12 L88,20 L92,36 L80,48 L56,52 L30,49 L14,40 Z"
                  fill="rgba(101, 155, 255, 0.05)"
                  stroke="rgba(101, 155, 255, 0.28)"
                  strokeWidth="0.45"
                />
                {territories.map((t, i) =>
                  territories[i + 1] ? (
                    <line
                      key={`line-${t.id}`}
                      x1={t.x}
                      y1={(t.y / 100) * 60}
                      x2={territories[i + 1].x}
                      y2={(territories[i + 1].y / 100) * 60}
                      stroke="rgba(255,255,255,0.14)"
                      strokeWidth="0.32"
                      strokeDasharray="1.2,1.2"
                    />
                  ) : null
                )}
              </svg>

              {territories.map((ter) => {
                const isSelected = selectedTerritory?.id === ter.id;
                const color = ter.ownerColor || '#64748B';
                return (
                  <motion.button
                    key={ter.id}
                    type="button"
                    whileHover={{ scale: 1.12 }}
                    whileTap={{ scale: 0.94 }}
                    transition={SPRING_SNAPPY}
                    onClick={() => setSelectedTerritory(ter)}
                    style={{ left: `${ter.x}%`, top: `${ter.y}%` }}
                    className="absolute -translate-x-1/2 -translate-y-1/2 flex flex-col items-center group focus:outline-none"
                  >
                    <span className="relative flex h-8 w-8 items-center justify-center">
                      {isSelected && (
                        <motion.span
                          layoutId="sector-active-ring"
                          transition={SPRING_SNAPPY}
                          className="absolute -inset-1.5 rounded-full border border-white/75"
                          style={{ boxShadow: `0 0 18px ${color}` }}
                          aria-hidden="true"
                        />
                      )}
                      <span
                        className={`relative flex h-7 w-7 items-center justify-center rounded-full border-2 text-[10px] font-mono font-bold transition-colors ${
                          isSelected ? 'border-white' : 'border-white/40'
                        }`}
                        style={{ backgroundColor: `${color}CC`, color: '#fff' }}
                      >
                        {ter.ownerClanTag || '—'}
                      </span>
                    </span>
                    <span className="mt-1 rounded bg-black/85 px-1.5 py-0.5 text-[10px] font-medium text-white whitespace-nowrap">
                      {lang === 'mn' ? ter.nameMn : ter.name}
                    </span>
                  </motion.button>
                );
              })}
            </div>
          </InteractiveCard>

          <div className="lg:col-span-4 space-y-4">
            <AnimatePresence mode="wait">
              {selectedTerritory && (
                <motion.div
                  key={selectedTerritory.id}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  transition={{ duration: 0.25, ease: EASE_EXPO }}
                >
                  <InteractiveCard tilt={false} className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <span className="font-mono text-xs text-[var(--nx-accent)]">{selectedTerritory.regionCode}</span>
                      <span className="font-mono text-xs text-[#F2CB7B] tabular-nums">
                        +{selectedTerritory.pointsPerDay} NEX/day
                      </span>
                    </div>
                    <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                      {lang === 'mn' ? selectedTerritory.nameMn : selectedTerritory.name}
                    </h2>
                    <div className="text-xs space-y-1.5 text-[var(--nx-muted)]">
                      <div className="flex justify-between">
                        <span>{lang === 'mn' ? 'Эзэмшигч клан:' : 'Controlling Clan:'}</span>
                        <span className="font-semibold text-[var(--nx-text)]">
                          {selectedTerritory.ownerClanName
                            ? `[${selectedTerritory.ownerClanTag}] ${selectedTerritory.ownerClanName}`
                            : lang === 'mn'
                            ? 'Эзэнгүй'
                            : 'Unclaimed'}
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span>{lang === 'mn' ? 'Өрсөлдөгч:' : 'Contested by:'}</span>
                        <span className="font-mono text-[#F59E0B]">{selectedTerritory.contestedBy || '—'}</span>
                      </div>
                      <div className="flex justify-between">
                        <span>{lang === 'mn' ? 'Дараагийн тулаан:' : 'Next Match:'}</span>
                        <span className="tabular-nums">{formatUlaanbaatarDate(selectedTerritory.nextMatchAt, lang)}</span>
                      </div>
                    </div>
                  </InteractiveCard>
                </motion.div>
              )}
            </AnimatePresence>

            <InteractiveCard tilt={false} className="p-5 space-y-3">
              <div className="flex items-center gap-2 pb-2 border-b border-[var(--nx-border)]">
                <Swords className="h-4 w-4 text-[var(--nx-accent)]" />
                <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                  {lang === 'mn' ? 'Хуваарьт Клан Дайн' : 'Clan War Schedule'}
                </h3>
              </div>
              {wars.map((w) => (
                <div
                  key={String(w.id)}
                  className="rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-xs space-y-1"
                >
                  <div className="flex items-center justify-between font-semibold text-[var(--nx-text)]">
                    <span>
                      [{String(w.tag_a)}] vs [{String(w.tag_b)}]
                    </span>
                    <span className="font-mono text-[#F2CB7B] tabular-nums">
                      {String(w.status) === 'completed' ? `${w.score_a} : ${w.score_b}` : String(w.map)}
                    </span>
                  </div>
                  <div className="text-[var(--nx-muted)] flex justify-between">
                    <span>{String(w.territory_name || 'Sector')}</span>
                    <span className="tabular-nums">{formatUlaanbaatarDate(String(w.scheduled_at), lang)}</span>
                  </div>
                </div>
              ))}
            </InteractiveCard>
          </div>
        </div>
      )}

      {tab === 'hq' && (
        <div className="space-y-6">
          {/* Clan Selector Bar */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {clans.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setHqClanId(c.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                    hqClanId === c.id
                      ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/15 text-white'
                      : 'border-[var(--nx-border)] bg-[var(--nx-surface-panel)] text-[var(--nx-muted)] hover:text-white'
                  }`}
                >
                  [{c.tag}] {c.name}
                  {user?.clanId === c.id ? (lang === 'mn' ? ' · Миний' : ' · Yours') : ''}
                </button>
              ))}
            </div>

            {hqData?.myRole && (
              <MagneticButton variant="danger" onClick={handleLeaveClan} className="rounded-lg px-3 py-1.5 text-xs">
                <UserMinus className="h-3.5 w-3.5" />
                <span>{lang === 'mn' ? 'Кланаас гарах' : 'Leave Clan'}</span>
              </MagneticButton>
            )}
          </div>

          {hqLoading ? (
            <InteractiveCard tilt={false} className="p-8 text-center text-xs text-[var(--nx-muted)]">
              Loading Clan HQ...
            </InteractiveCard>
          ) : !hqData ? (
            <InteractiveCard tilt={false} className="p-8 text-center text-xs text-[var(--nx-muted)]">
              {lang === 'mn' ? 'Клан сонгоно уу.' : 'Select a clan above to inspect its HQ.'}
            </InteractiveCard>
          ) : (
            <div className="space-y-6">
              {/* Clan HQ Banner */}
              <InteractiveCard tilt={false} className="overflow-hidden">
                <div
                  className="relative h-36 sm:h-44 w-full bg-[#07090F]"
                  style={{
                    background: hqData.clan.bannerUrl
                      ? undefined
                      : `radial-gradient(ellipse 75% 70% at 25% 30%, ${hqData.clan.accentColor}40, transparent 70%), linear-gradient(135deg, #07090E 0%, #0E1422 100%)`,
                  }}
                >
                  {hqData.clan.bannerUrl && (
                    <img
                      src={hqData.clan.bannerUrl}
                      alt={hqData.clan.name}
                      referrerPolicy="no-referrer"
                      className="h-full w-full object-cover"
                    />
                  )}
                  <div className="absolute inset-0 bg-gradient-to-t from-[#0A0C12] via-[#0A0C12]/50 to-transparent" />
                </div>

                <div className="relative -mt-10 px-6 pb-5 flex flex-col md:flex-row md:items-end justify-between gap-4">
                  <div className="flex items-end gap-4">
                    <div
                      className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl border-2 border-white/15 bg-[#0B0E14] font-mono text-lg font-bold text-white shadow-xl overflow-hidden"
                      style={{ borderColor: hqData.clan.accentColor }}
                    >
                      {hqData.clan.logoUrl ? (
                        <img src={hqData.clan.logoUrl} alt={hqData.clan.tag} className="h-full w-full object-cover" />
                      ) : (
                        hqData.clan.tag
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold" style={{ color: hqData.clan.accentColor }}>
                          [{hqData.clan.tag}]
                        </span>
                        <h2 className="font-display text-xl font-bold text-[var(--nx-text)]">{hqData.clan.name}</h2>
                        {hqData.myRole && (
                          <span className="text-xs font-semibold text-[#F2CB7B]">· {hqData.myRole}</span>
                        )}
                      </div>
                      <p className="mt-1 text-xs text-[var(--nx-muted)]">{hqData.clan.description}</p>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums">
                    <div>
                      <span className="text-[var(--nx-muted)]">ELO: </span>
                      <span className="font-bold text-[#F2CB7B]">{hqData.clan.elo}</span>
                    </div>
                    <div>
                      <span className="text-[var(--nx-muted)]">Record: </span>
                      <span className="font-bold text-[var(--nx-text)]">
                        {hqData.clan.wins}W/{hqData.clan.losses}L
                      </span>
                    </div>
                    <div>
                      <span className="text-[var(--nx-muted)]">Recruiting: </span>
                      <span className={hqData.clan.recruiting ? 'text-[#59D98E]' : 'text-[#F05252]'}>
                        {hqData.clan.recruiting ? `Open (${hqData.clan.minEloReq ?? 0}+)` : 'Closed'}
                      </span>
                    </div>
                    {!user?.clanId && hqData.clan.recruiting && (
                      <MagneticButton onClick={() => handleApply(hqData.clan.id)} className="rounded-lg px-3 py-1.5 text-xs">
                        {lang === 'mn' ? 'Элсэх хүсэлт' : 'Apply to Join'}
                      </MagneticButton>
                    )}
                  </div>
                </div>
              </InteractiveCard>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Left Column: Clan Announcements & Roster Management */}
                <div className="lg:col-span-7 space-y-5">
                  {/* Announcements */}
                  <InteractiveCard tilt={false} className="p-5 space-y-3">
                    <div className="flex items-center justify-between">
                      <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                        {lang === 'mn' ? 'Кланы Зарлалууд' : 'Clan Announcements'}
                      </h3>
                    </div>

                    {canManageHq && (
                      <form onSubmit={handlePostAnnouncement} className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 space-y-2">
                        <input
                          required
                          value={annTitle}
                          onChange={(e) => setAnnTitle(e.target.value)}
                          placeholder={lang === 'mn' ? 'Зарын гарчиг...' : 'Announcement title...'}
                          className="w-full rounded-lg border border-[var(--nx-border)] bg-[#080A0F] px-3 py-1.5 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                        />
                        <textarea
                          required
                          rows={2}
                          value={annBody}
                          onChange={(e) => setAnnBody(e.target.value)}
                          placeholder={lang === 'mn' ? 'Бэлтгэлийн хуваарь, тулааны мэдээлэл...' : 'Scrim schedule or roster callout...'}
                          className="w-full rounded-lg border border-[var(--nx-border)] bg-[#080A0F] px-3 py-1.5 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                        />
                        <div className="flex items-center justify-between">
                          <label className="inline-flex items-center gap-1.5 text-xs text-[var(--nx-muted)] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={annPinned}
                              onChange={(e) => setAnnPinned(e.target.checked)}
                              className="accent-[var(--nx-accent)]"
                            />
                            <span>{lang === 'mn' ? 'Дээр нь тогтоох' : 'Pin announcement'}</span>
                          </label>
                          <MagneticButton type="submit" className="rounded-lg px-3 py-1.5 text-xs">
                            <Plus className="h-3.5 w-3.5" />
                            <span>{lang === 'mn' ? 'Нийтлэх' : 'Post'}</span>
                          </MagneticButton>
                        </div>
                      </form>
                    )}

                    {hqData.announcements.length === 0 ? (
                      <p className="text-xs text-[var(--nx-muted)]">
                        {lang === 'mn' ? 'Одоогоор кланы зар алга.' : 'No announcements posted yet.'}
                      </p>
                    ) : (
                      <div className="space-y-2.5">
                        {hqData.announcements.map((a) => (
                          <div
                            key={a.id}
                            className="rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3.5 text-xs space-y-1"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="font-semibold text-[var(--nx-text)] flex items-center gap-1.5">
                                {a.pinned && <Pin className="h-3 w-3 text-[#F2CB7B]" />}
                                {a.title}
                              </span>
                              <span className="text-[11px] text-[var(--nx-muted)]">
                                {a.authorName} · {formatUlaanbaatarDate(a.createdAt, lang)}
                              </span>
                            </div>
                            <p className="text-[var(--nx-muted)] leading-relaxed">{a.body}</p>
                          </div>
                        ))}
                      </div>
                    )}
                  </InteractiveCard>

                  {/* Roster with Leader/Officer Controls */}
                  <InteractiveCard tilt={false} className="p-5 space-y-3">
                    <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                      {lang === 'mn' ? `Гишүүд (${hqData.members.length})` : `Active Roster (${hqData.members.length})`}
                    </h3>
                    <div className="space-y-2">
                      {hqData.members.map((m) => (
                        <div
                          key={m.userId}
                          className="flex items-center justify-between gap-3 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-xs"
                        >
                          <PlayerContextMenu targetUserId={m.userId} targetName={m.displayName} targetClanId={hqData.clan.id}>
                            <div className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer">
                            <AvatarWithFrame
                              src={m.avatarUrl}
                              alt={m.displayName}
                              frameId={m.avatarFrame}
                              size="sm"
                              isOnline={m.presenceStatus !== 'offline'}
                            />
                            <div className="min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="truncate font-semibold text-[var(--nx-text)]">{m.displayName}</span>
                                {m.clanRole === 'Leader' && <Crown className="h-3.5 w-3.5 text-[#F2CB7B]" />}
                              </div>
                              <div className="flex items-center gap-2 text-[11px] text-[var(--nx-muted)]">
                                <span>{m.clanRole}</span>
                                <RankBadge rank={m.rankInfo} lang={lang} size="xs" />
                              </div>
                            </div>
                            </div>
                          </PlayerContextMenu>

                          <div className="flex items-center gap-2 shrink-0">
                            <span className="font-mono font-bold text-[var(--nx-accent)] tabular-nums">{m.elo}</span>
                            {isLeader && m.userId !== user?.id && (
                              <select
                                value={m.clanRole}
                                onChange={(e) => handleMemberRole(m.userId, e.target.value as 'Officer' | 'Member' | 'Leader')}
                                className="rounded border border-[var(--nx-border)] bg-[#080A0F] px-1.5 py-1 text-[11px] text-[var(--nx-text)]"
                              >
                                <option value="Member">Member</option>
                                <option value="Officer">Officer</option>
                                <option value="Leader">Leader (Transfer)</option>
                              </select>
                            )}
                            {canManageHq && m.userId !== user?.id && m.clanRole !== 'Leader' && (
                              <button
                                type="button"
                                onClick={() => handleKickMember(m.userId)}
                                title={lang === 'mn' ? 'Гаргах' : 'Remove member'}
                                className="rounded border border-rose-500/30 p-1 text-rose-400 hover:bg-rose-500/15"
                              >
                                <UserMinus className="h-3.5 w-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  </InteractiveCard>

                  {/* Pending Applications (Leader / Officer) */}
                  {canManageHq && (
                    <InteractiveCard tilt={false} className="p-5 space-y-3">
                      <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                        {lang === 'mn'
                          ? `Элсэх хүсэлтүүд (${hqData.applications.length})`
                          : `Pending Applications (${hqData.applications.length})`}
                      </h3>
                      {hqData.applications.length === 0 ? (
                        <p className="text-xs text-[var(--nx-muted)]">
                          {lang === 'mn' ? 'Хүлээгдэж буй хүсэлт алга.' : 'No pending applications.'}
                        </p>
                      ) : (
                        <div className="space-y-2">
                          {hqData.applications.map((ap) => (
                            <div
                              key={ap.id}
                              className="flex items-center justify-between gap-2 rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-xs"
                            >
                              <div className="flex items-center gap-2.5">
                                <AvatarWithFrame src={ap.avatarUrl} alt={ap.displayName} size="sm" />
                                <div>
                                  <div className="font-semibold text-[var(--nx-text)]">{ap.displayName}</div>
                                  <div className="font-mono text-[11px] text-[var(--nx-muted)]">{ap.elo} ELO</div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => handleApplicationDecision(ap.id, 'accept')}
                                  className="rounded-lg bg-[#59D98E]/20 px-2.5 py-1 text-[#59D98E] hover:bg-[#59D98E]/30"
                                >
                                  <Check className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleApplicationDecision(ap.id, 'reject')}
                                  className="rounded-lg bg-rose-500/20 px-2.5 py-1 text-rose-400 hover:bg-rose-500/30"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </InteractiveCard>
                  )}

                  {/* HQ Customization Settings (Leader / Officer) */}
                  {canManageHq && (
                    <InteractiveCard tilt={false} className="p-5">
                      <form onSubmit={handleSaveHqSettings} className="space-y-3 text-xs">
                        <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                          {lang === 'mn' ? 'HQ Тохиргоо & Элсэлт' : 'Clan HQ Settings & Recruitment'}
                        </h3>
                        <textarea
                          rows={2}
                          value={hqDesc}
                          onChange={(e) => setHqDesc(e.target.value)}
                          className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)]"
                        />
                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                          <label className="flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-2">
                            <input
                              type="checkbox"
                              checked={hqRecruiting}
                              onChange={(e) => setHqRecruiting(e.target.checked)}
                              className="accent-[var(--nx-accent)]"
                            />
                            <span>{lang === 'mn' ? 'Элсэлт нээлттэй' : 'Recruiting Open'}</span>
                          </label>
                          <div className="flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5">
                            <span className="text-[var(--nx-muted)]">Min ELO</span>
                            <input
                              type="number"
                              min={0}
                              max={5000}
                              value={hqMinElo}
                              onChange={(e) => setHqMinElo(Number(e.target.value))}
                              className="w-20 bg-transparent font-mono text-[var(--nx-text)] focus:outline-none"
                            />
                          </div>
                          <div className="flex items-center gap-2 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-2.5 py-1.5">
                            <span className="text-[var(--nx-muted)]">Accent</span>
                            <input type="color" value={hqAccent} onChange={(e) => setHqAccent(e.target.value)} />
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <label className="cursor-pointer rounded-lg border border-[var(--nx-border)] bg-white/[0.03] px-3 py-1.5 hover:border-[var(--nx-accent)]">
                            <span>{lang === 'mn' ? 'Баннер зураг хуулах' : 'Upload HQ Banner'}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                try {
                                  const url = await uploadProfileMedia(f);
                                  setHqBannerUrl(url);
                                } catch (err) {
                                  showToast((err as Error).message);
                                }
                              }}
                            />
                          </label>
                          <label className="cursor-pointer rounded-lg border border-[var(--nx-border)] bg-white/[0.03] px-3 py-1.5 hover:border-[var(--nx-accent)]">
                            <span>{lang === 'mn' ? 'Лого хуулах' : 'Upload Logo'}</span>
                            <input
                              type="file"
                              accept="image/png,image/jpeg,image/webp,image/gif"
                              className="hidden"
                              onChange={async (e) => {
                                const f = e.target.files?.[0];
                                if (!f) return;
                                try {
                                  const url = await uploadProfileMedia(f);
                                  setHqLogoUrl(url);
                                } catch (err) {
                                  showToast((err as Error).message);
                                }
                              }}
                            />
                          </label>
                          <MagneticButton type="submit" className="ml-auto rounded-lg px-4 py-1.5 text-xs">
                            {lang === 'mn' ? 'Хадгалах' : 'Save HQ'}
                          </MagneticButton>
                        </div>
                      </form>
                    </InteractiveCard>
                  )}
                </div>

                {/* Right Column: Live Clan Chat */}
                <div className="lg:col-span-5">
                  <InteractiveCard tilt={false} className="p-4 flex flex-col h-[520px]">
                    <div className="flex items-center justify-between pb-3 border-b border-[var(--nx-border)]">
                      <div className="flex items-center gap-2">
                        <MessageSquare className="h-4 w-4 text-[var(--nx-accent)]" />
                        <h3 className="font-display text-sm font-bold text-[var(--nx-text)]">
                          {lang === 'mn' ? 'Кланы Дотоод Чат' : 'Clan Internal Chat'}
                        </h3>
                      </div>

                      {hqData.channels?.officerChannelId && (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => setHqChannelKind('member')}
                            className={`rounded-md px-2 py-1 text-[11px] ${
                              hqChannelKind === 'member'
                                ? 'bg-[var(--nx-accent)]/20 text-[var(--nx-accent)] font-semibold'
                                : 'text-[var(--nx-muted)]'
                            }`}
                          >
                            #hq
                          </button>
                          <button
                            type="button"
                            onClick={() => setHqChannelKind('officer')}
                            className={`rounded-md px-2 py-1 text-[11px] ${
                              hqChannelKind === 'officer'
                                ? 'bg-[#F2CB7B]/20 text-[#F2CB7B] font-semibold'
                                : 'text-[var(--nx-muted)]'
                            }`}
                          >
                            #officers
                          </button>
                        </div>
                      )}
                    </div>

                    {!hqData.channels ? (
                      <div className="flex-1 flex flex-col items-center justify-center text-center p-6 text-xs text-[var(--nx-muted)] gap-2">
                        <Lock className="h-6 w-6 opacity-60" />
                        <p>
                          {lang === 'mn'
                            ? 'Зөвхөн энэ кланы идэвхтэй гишүүд дотоод чатад нэвтэрнэ.'
                            : 'Clan internal chat is strictly restricted to active members of this clan.'}
                        </p>
                      </div>
                    ) : (
                      <>
                        <div ref={chatScrollRef} className="flex-1 overflow-y-auto py-3 space-y-2.5 pr-1">
                          {hqMessages.length === 0 ? (
                            <p className="text-xs text-[var(--nx-muted)] text-center py-6">
                              {lang === 'mn' ? 'Анхны зурвасаа бичнэ үү.' : 'Start a conversation with your squad.'}
                            </p>
                          ) : (
                            hqMessages.map((msg) => (
                              <div key={msg.id} className="flex items-start gap-2.5 text-xs">
                                <AvatarWithFrame
                                  src={msg.avatarUrl}
                                  alt={msg.displayName}
                                  frameId={msg.avatarFrame}
                                  size="xs"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="flex items-center gap-1.5">
                                    <span className="font-semibold text-[var(--nx-text)]">{msg.displayName}</span>
                                    <span className="text-[10px] text-[var(--nx-muted)] tabular-nums">
                                      {formatUlaanbaatarDate(msg.createdAt, lang)}
                                    </span>
                                  </div>
                                  <p className="text-[var(--nx-muted)] break-words mt-0.5">{msg.body}</p>
                                </div>
                              </div>
                            ))
                          )}
                        </div>

                        {typingUsers.length > 0 && (
                          <div className="text-[10px] text-[var(--nx-accent)] pb-1">
                            {typingUsers.map((u) => u.displayName).join(', ')} typing...
                          </div>
                        )}

                        <form onSubmit={handleSendClanChat} className="flex items-center gap-2 pt-2 border-t border-[var(--nx-border)]">
                          <input
                            value={hqChatBody}
                            onChange={(e) => {
                              setHqChatBody(e.target.value);
                              if (activeChannelId) sendTyping(`channel:${activeChannelId}`, true);
                            }}
                            placeholder={lang === 'mn' ? 'Кланы чат руу бичих...' : 'Message clan chat...'}
                            className="flex-1 rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-xs text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                          />
                          <MagneticButton type="submit" className="rounded-lg px-3 py-2 text-xs">
                            <Send className="h-3.5 w-3.5" />
                          </MagneticButton>
                        </form>
                      </>
                    )}
                  </InteractiveCard>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === 'directory' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {clans.map((c, idx) => (
              <InteractiveCard
                key={c.id}
                delay={Math.min(idx * 0.04, 0.25)}
                className="p-5 flex flex-col justify-between gap-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span
                        className="inline-block h-3 w-3 rounded-sm"
                        style={{ backgroundColor: c.accentColor }}
                      />
                      <span className="font-mono text-xs font-bold text-[var(--nx-accent)]">[{c.tag}]</span>
                      <h3 className="font-display text-base font-bold text-[var(--nx-text)]">{c.name}</h3>
                    </div>
                    <p className="mt-1.5 text-xs text-[var(--nx-muted)]">{c.description}</p>
                  </div>
                  <span className="font-mono text-sm font-bold text-[#F2CB7B] tabular-nums">{c.elo} ELO</span>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-[var(--nx-border)] text-xs gap-2">
                  <div className="flex items-center gap-4 text-[var(--nx-muted)] font-mono tabular-nums">
                    <span className="inline-flex items-center gap-1">
                      <Users className="h-3.5 w-3.5" /> {c.memberCount}
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <MapPin className="h-3.5 w-3.5" /> {c.territoryCount}
                    </span>
                    <span>
                      {c.wins}W / {c.losses}L
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <MagneticButton
                      variant="secondary"
                      onClick={() => {
                        setHqClanId(c.id);
                        setTab('hq');
                      }}
                      className="rounded-lg px-3 py-1.5 text-xs"
                    >
                      HQ
                    </MagneticButton>
                    <MagneticButton
                      variant="secondary"
                      onClick={() => handleOpenRoster(c)}
                      className="rounded-lg px-3 py-1.5 text-xs"
                    >
                      {lang === 'mn' ? 'Бүрэлдэхүүн' : 'Roster'}
                    </MagneticButton>
                    {!user?.clanId && (
                      <MagneticButton onClick={() => handleApply(c.id)} className="rounded-lg px-3 py-1.5 text-xs">
                        {lang === 'mn' ? 'Элсэх хүсэлт' : 'Apply'}
                      </MagneticButton>
                    )}
                  </div>
                </div>
              </InteractiveCard>
            ))}
          </div>

          {selectedClanRoster && (
            <InteractiveCard tilt={false} className="p-5 space-y-3">
              <div className="flex items-center justify-between border-b border-[var(--nx-border)] pb-3">
                <div className="flex items-center gap-2">
                  <span
                    className="h-3 w-3 rounded-sm"
                    style={{ backgroundColor: selectedClanRoster.clan.accentColor }}
                  />
                  <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
                    [{selectedClanRoster.clan.tag}] {selectedClanRoster.clan.name} —{' '}
                    {lang === 'mn' ? 'Гишүүд' : 'Member Roster'}
                  </h3>
                </div>
                <button
                  type="button"
                  onClick={() => setSelectedClanRoster(null)}
                  className="text-xs text-[var(--nx-muted)] hover:text-white"
                >
                  {lang === 'mn' ? 'Хаах' : 'Close'}
                </button>
              </div>
              {selectedClanRoster.members.length === 0 ? (
                <p className="text-xs text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Бүртгэгдсэн гишүүн алга.' : 'No roster members listed yet.'}
                </p>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {selectedClanRoster.members.map((m) => (
                    <PlayerContextMenu
                      key={m.userId}
                      targetUserId={m.userId}
                      targetName={m.displayName}
                      targetClanId={selectedClanRoster.clan.id}
                    >
                      <div className="flex items-center justify-between rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-left text-xs hover:border-[var(--nx-accent)]/60 transition-colors cursor-pointer">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <AvatarWithFrame src={m.avatarUrl} alt={m.displayName} size="sm" />
                          <div className="min-w-0">
                            <div className="truncate font-semibold text-[var(--nx-text)]">{m.displayName}</div>
                            <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                              <span className="text-[11px] text-[var(--nx-muted)]">{m.clanRole}</span>
                              <RoleBadges roles={m.customRoles} lang={lang} max={1} />
                            </div>
                          </div>
                        </div>
                        <span className="font-mono font-bold text-[var(--nx-accent)] tabular-nums shrink-0">
                          {m.elo}
                        </span>
                      </div>
                    </PlayerContextMenu>
                  ))}
                </div>
              )}
            </InteractiveCard>
          )}
        </div>
      )}

      {tab === 'create' && (
        <InteractiveCard tilt={false} className="max-w-lg p-6">
          <form onSubmit={handleCreateClan} className="space-y-4">
            <div className="flex items-center gap-2">
              <Shield className="h-4 w-4 text-[var(--nx-accent)]" />
              <h2 className="font-display text-base font-bold text-[var(--nx-text)]">
                {lang === 'mn' ? 'Шинэ Клан бүртгүүлэх' : 'Register New Clan'}
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="text-xs text-[var(--nx-muted)]">{lang === 'mn' ? 'Кланы нэр' : 'Clan Name'}</label>
                <input
                  required
                  minLength={3}
                  maxLength={28}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Nomad Strikers"
                  className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs text-[var(--nx-muted)]">Tag (2–5)</label>
                <input
                  required
                  minLength={2}
                  maxLength={5}
                  value={tag}
                  onChange={(e) => setTag(e.target.value.toUpperCase())}
                  placeholder="NOMD"
                  className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-sm uppercase text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
                />
              </div>
            </div>

            <div className="space-y-1">
              <label className="text-xs text-[var(--nx-muted)]">{lang === 'mn' ? 'Тайлбар' : 'Description'}</label>
              <textarea
                rows={3}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              />
            </div>

            <div className="flex items-center gap-3">
              <label className="text-xs text-[var(--nx-muted)]">{lang === 'mn' ? 'Өнгө:' : 'Accent Color:'}</label>
              <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} />
            </div>

            <MagneticButton type="submit" className="rounded-xl px-4 py-2.5 text-sm">
              <Plus className="h-4 w-4" />
              <span>{lang === 'mn' ? 'Клан үүсгэх' : 'Create Clan'}</span>
            </MagneticButton>
          </form>
        </InteractiveCard>
      )}
    </div>
  );
}
