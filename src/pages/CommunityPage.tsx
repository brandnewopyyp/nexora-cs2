import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import {
  AtSign,
  Calendar,
  Check,
  Edit3,
  ExternalLink,
  Hash,
  ImagePlus,
  Lock,
  MessageSquare,
  Newspaper,
  Pin,
  Plus,
  Reply,
  Search,
  Send,
  Shield,
  Smile,
  Star,
  Trash2,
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
  SkeletonBlock,
  SPRING_SNAPPY,
} from '../components/ui/MotionPrimitives';
import type {
  ArticleRecord,
  ChatAttachmentRecord,
  ChatChannelRecord,
  ChatMessageRecord,
  ConversationRecord,
  DirectMessageRecord,
  EventRecord,
  RankDefinition,
  UserCustomRole,
} from '../types/nexora';

type CommunityMainTab = 'chat' | 'feed' | 'finder' | 'reviews' | 'discord';

interface DiscordSyncStatus {
  configured: boolean;
  connection: {
    discordId: string | null;
    discordUsername: string | null;
    guildMember: boolean;
    syncRank: boolean;
    syncClan: boolean;
    richPresenceEnabled: boolean;
    connectedAt: string;
    lastSyncedAt: string | null;
  } | null;
  rules: Array<{
    id: string;
    ruleType: string;
    nexoraKey: string;
    discordRoleName: string;
    discordChannelLabel: string;
    enabled: boolean;
  }>;
}

const QUICK_EMOJIS = ['🔥', '🎯', '👍', '💀', '👑', '⚡'];

export function CommunityPage({ initialFilter }: { initialFilter?: string | null }) {
  const { user, apiFetch, lang, navigate, showToast, setAuthModalOpen, discordConfigured } = useNexora();
  const {
    presenceMap,
    typingByScope,
    subscribeScopes,
    sendTyping,
    onEvent,
    setFriendsDrawerOpen,
  } = useRealtime();

  const resolveInitialState = (raw?: string | null): {
    tab: CommunityMainTab;
    channelId: string | null;
    dmId: string | null;
  } => {
    if (!raw) return { tab: 'chat', channelId: 'ch_general', dmId: null };
    if (raw.startsWith('dm:') || raw.startsWith('dm/')) {
      return { tab: 'chat', channelId: null, dmId: raw.slice(3) };
    }
    if (raw.startsWith('channel:')) {
      return { tab: 'chat', channelId: raw.slice(8), dmId: null };
    }
    if (raw === 'feed' || raw === 'finder' || raw === 'reviews' || raw === 'discord') {
      return { tab: raw, channelId: 'ch_general', dmId: null };
    }
    if (raw.startsWith('ch_')) {
      return { tab: 'chat', channelId: raw, dmId: null };
    }
    return { tab: 'chat', channelId: 'ch_general', dmId: null };
  };

  const initial = resolveInitialState(initialFilter);
  const [mainTab, setMainTab] = useState<CommunityMainTab>(initial.tab);
  const [channels, setChannels] = useState<ChatChannelRecord[]>([]);
  const [activeChannelId, setActiveChannelId] = useState<string | null>(initial.channelId);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [activeDmId, setActiveDmId] = useState<string | null>(initial.dmId);

  const [messages, setMessages] = useState<ChatMessageRecord[]>([]);
  const [pinnedMessages, setPinnedMessages] = useState<ChatMessageRecord[]>([]);
  const [channelPerms, setChannelPerms] = useState<{ canWrite: boolean; canAttach: boolean; canPin: boolean; canModerate: boolean }>({
    canWrite: true,
    canAttach: true,
    canPin: false,
    canModerate: false,
  });
  const [dmMessages, setDmMessages] = useState<DirectMessageRecord[]>([]);

  const [chatSearch, setChatSearch] = useState('');
  const [showPinnedDrawer, setShowPinnedDrawer] = useState(false);
  const [draft, setDraft] = useState('');
  const [replyTo, setReplyTo] = useState<ChatMessageRecord | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<string | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [pendingAttachments, setPendingAttachments] = useState<ChatAttachmentRecord[]>([]);
  const [uploadingAtt, setUploadingAtt] = useState(false);

  // Create Group DM Modal
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [groupName, setGroupName] = useState('');
  const [selectedParticipantIds, setSelectedParticipantIds] = useState<string[]>([]);

  // Legacy Social tabs (News, Finder, Reviews, Discord)
  const [articles, setArticles] = useState<ArticleRecord[]>([]);
  const [events, setEvents] = useState<EventRecord[]>([]);
  const [reviews, setReviews] = useState<Array<Record<string, unknown>>>([]);
  const [players, setPlayers] = useState<Array<Record<string, unknown>>>([]);
  const [playerQuery, setPlayerQuery] = useState('');
  const [reviewBody, setReviewBody] = useState('');
  const [reviewRating, setReviewRating] = useState(5);
  const [feedLoading, setFeedLoading] = useState(true);
  const [discordStatus, setDiscordStatus] = useState<DiscordSyncStatus | null>(null);

  const feedScrollRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const parsed = resolveInitialState(initialFilter);
    setMainTab(parsed.tab);
    if (parsed.dmId) {
      setActiveDmId(parsed.dmId);
      setActiveChannelId(null);
    } else if (parsed.channelId) {
      setActiveChannelId(parsed.channelId);
      setActiveDmId(null);
    }
  }, [initialFilter]);

  const loadChannels = useCallback(async () => {
    try {
      const res = await apiFetch<{ channels: ChatChannelRecord[] }>('/api/chat/channels');
      setChannels(res.channels || []);
      if (!activeChannelId && !activeDmId && res.channels?.length > 0) {
        setActiveChannelId(res.channels[0].id);
      }
    } catch {
      // ignore
    }
  }, [activeChannelId, activeDmId, apiFetch]);

  const loadConversations = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ conversations: ConversationRecord[] }>('/api/dms/conversations');
      setConversations(res.conversations || []);
    } catch {
      // ignore
    }
  }, [apiFetch, user]);

  const loadPlayersAndFeed = useCallback(async () => {
    try {
      const [feedRes, plRes] = await Promise.all([
        apiFetch<{ articles: ArticleRecord[]; events: EventRecord[]; reviews: Array<Record<string, unknown>> }>('/api/social/feed'),
        apiFetch<{ players: Array<Record<string, unknown>> }>(`/api/social/players?q=${encodeURIComponent(playerQuery)}`),
      ]);
      setArticles(feedRes.articles || []);
      setEvents(feedRes.events || []);
      setReviews(feedRes.reviews || []);
      setPlayers(plRes.players || []);
    } catch {
      // ignore
    } finally {
      setFeedLoading(false);
    }
  }, [apiFetch, playerQuery]);

  const loadDiscord = useCallback(async () => {
    try {
      const res = await apiFetch<DiscordSyncStatus>('/api/discord/status');
      setDiscordStatus(res);
    } catch {
      // ignore
    }
  }, [apiFetch]);

  useEffect(() => {
    loadChannels();
    loadConversations();
    loadPlayersAndFeed();
    loadDiscord();
  }, [loadChannels, loadConversations, loadPlayersAndFeed, loadDiscord]);

  // Load Channel Messages
  const loadChannelMessages = useCallback(async () => {
    if (!activeChannelId) return;
    try {
      const res = await apiFetch<{
        messages: ChatMessageRecord[];
        pinnedMessages: ChatMessageRecord[];
        permissions: { canWrite: boolean; canAttach: boolean; canPin: boolean; canModerate: boolean };
      }>(`/api/chat/channels/${encodeURIComponent(activeChannelId)}/messages?q=${encodeURIComponent(chatSearch)}`);
      setMessages(res.messages || []);
      setPinnedMessages(res.pinnedMessages || []);
      if (res.permissions) setChannelPerms(res.permissions);
      if (user) {
        apiFetch(`/api/chat/channels/${encodeURIComponent(activeChannelId)}/read`, { method: 'POST' }).catch(() => {});
        setChannels((prev) => prev.map((c) => (c.id === activeChannelId ? { ...c, unreadCount: 0 } : c)));
      }
    } catch {
      // ignore
    }
  }, [activeChannelId, apiFetch, chatSearch, user]);

  // Load DM Messages
  const loadDmMessages = useCallback(async () => {
    if (!activeDmId || !user) return;
    try {
      const res = await apiFetch<{ messages: DirectMessageRecord[] }>(
        `/api/dms/conversations/${encodeURIComponent(activeDmId)}/messages`
      );
      setDmMessages(res.messages || []);
      setConversations((prev) => prev.map((c) => (c.id === activeDmId ? { ...c, unreadCount: 0 } : c)));
    } catch {
      // ignore
    }
  }, [activeDmId, apiFetch, user]);

  useEffect(() => {
    if (activeChannelId) {
      subscribeScopes([`channel:${activeChannelId}`]);
      loadChannelMessages();
    }
  }, [activeChannelId, loadChannelMessages, subscribeScopes]);

  useEffect(() => {
    if (activeDmId && user) {
      subscribeScopes([`dm:${activeDmId}`]);
      loadDmMessages();
    }
  }, [activeDmId, loadDmMessages, subscribeScopes, user]);

  // Real-time event wiring
  useEffect(() => {
    return onEvent((ev) => {
      if (ev.eventType === 'chat_message' && ev.payload.channelId === activeChannelId) {
        const msg = ev.payload.message as ChatMessageRecord;
        setMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
      } else if (ev.eventType === 'chat_message' && ev.payload.channelId !== activeChannelId) {
        const cid = String(ev.payload.channelId || '');
        setChannels((prev) => prev.map((c) => (c.id === cid ? { ...c, unreadCount: (c.unreadCount || 0) + 1 } : c)));
      } else if (ev.eventType === 'chat_message_updated' && ev.payload.channelId === activeChannelId) {
        const mid = String(ev.payload.messageId);
        setMessages((prev) =>
          prev.map((m) => (m.id === mid ? { ...m, body: String(ev.payload.body), editedAt: String(ev.payload.editedAt) } : m))
        );
      } else if (ev.eventType === 'chat_message_deleted' && ev.payload.channelId === activeChannelId) {
        const mid = String(ev.payload.messageId);
        setMessages((prev) => prev.filter((m) => m.id !== mid));
      } else if (ev.eventType === 'chat_reaction_updated' && ev.payload.channelId === activeChannelId) {
        loadChannelMessages();
      } else if (ev.eventType === 'chat_pin_updated' && ev.payload.channelId === activeChannelId) {
        loadChannelMessages();
      } else if (ev.eventType === 'dm_message') {
        const cid = String(ev.payload.conversationId || '');
        if (cid === activeDmId) {
          const msg = ev.payload.message as DirectMessageRecord;
          setDmMessages((prev) => (prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]));
        } else {
          loadConversations();
        }
      } else if (ev.eventType === 'dm_message_deleted' && ev.payload.conversationId === activeDmId) {
        const mid = String(ev.payload.messageId);
        setDmMessages((prev) => prev.filter((m) => m.id !== mid));
      } else if (ev.eventType === 'dm_conversation_created') {
        loadConversations();
      }
    });
  }, [activeChannelId, activeDmId, loadChannelMessages, loadConversations, onEvent]);

  const activeChannel = useMemo(
    () => channels.find((c) => c.id === activeChannelId) || null,
    [activeChannelId, channels]
  );
  const activeConversation = useMemo(
    () => conversations.find((c) => c.id === activeDmId) || null,
    [activeDmId, conversations]
  );

  const activeScopeKey = activeDmId ? `dm:${activeDmId}` : activeChannelId ? `channel:${activeChannelId}` : '';
  const activeTypers = typingByScope[activeScopeKey] || [];

  const handleUploadAttachment = async (file: File) => {
    if (!user) return setAuthModalOpen(true);
    const scopeType = activeDmId ? 'dm' : 'channel';
    const scopeId = activeDmId || activeChannelId;
    if (!scopeId) return;
    setUploadingAtt(true);
    try {
      const headers = new Headers();
      headers.set('Content-Type', file.type || 'application/octet-stream');
      const res = await fetch(
        `/api/attachments/upload?scopeType=${encodeURIComponent(scopeType)}&scopeId=${encodeURIComponent(scopeId)}`,
        {
          method: 'POST',
          credentials: 'include',
          headers,
          body: await file.arrayBuffer(),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed');
      setPendingAttachments((prev) => [...prev, data.attachment]);
    } catch (err) {
      showToast((err as Error).message);
    } finally {
      setUploadingAtt(false);
    }
  };

  const handleSendMessage = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    const bodyText = draft.trim();
    if (!bodyText && pendingAttachments.length === 0) return;

    const attachmentIds = pendingAttachments.map((a) => a.id);
    setDraft('');
    setPendingAttachments([]);
    if (activeScopeKey) sendTyping(activeScopeKey, false);

    try {
      if (activeDmId) {
        await apiFetch(`/api/dms/conversations/${encodeURIComponent(activeDmId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({ body: bodyText, attachmentIds }),
        });
      } else if (activeChannelId) {
        await apiFetch(`/api/chat/channels/${encodeURIComponent(activeChannelId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            body: bodyText,
            replyToId: replyTo?.id ?? null,
            attachmentIds,
          }),
        });
        setReplyTo(null);
      }
      setTimeout(() => {
        feedScrollRef.current?.scrollTo({ top: feedScrollRef.current.scrollHeight, behavior: 'smooth' });
      }, 60);
    } catch (err) {
      showToast((err as Error).message);
      setDraft(bodyText);
    }
  };

  const handleReact = async (messageId: string, emoji: string) => {
    if (!user) return setAuthModalOpen(true);
    try {
      await apiFetch(`/api/chat/messages/${encodeURIComponent(messageId)}/reactions`, {
        method: 'POST',
        body: JSON.stringify({ emoji }),
      });
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handlePin = async (messageId: string) => {
    if (!activeChannelId) return;
    try {
      await apiFetch(`/api/chat/channels/${encodeURIComponent(activeChannelId)}/pins/${encodeURIComponent(messageId)}`, {
        method: 'POST',
      });
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleSaveEdit = async (messageId: string) => {
    const clean = editDraft.trim();
    if (!clean) return;
    try {
      await apiFetch(`/api/chat/messages/${encodeURIComponent(messageId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ body: clean }),
      });
      setEditingMsgId(null);
      setEditDraft('');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleDeleteMessage = async (messageId: string, isDm = false) => {
    try {
      await apiFetch(isDm ? `/api/dms/messages/${messageId}` : `/api/chat/messages/${messageId}`, {
        method: 'DELETE',
      });
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAcceptDmRequest = async (convId: string, accept: boolean) => {
    try {
      await apiFetch(`/api/dms/conversations/${encodeURIComponent(convId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: accept ? 'accepted' : 'archived' }),
      });
      await loadConversations();
      if (!accept && activeDmId === convId) {
        setActiveDmId(null);
        setActiveChannelId('ch_general');
      }
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleCreateGroupDm = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    if (selectedParticipantIds.length === 0) {
      return showToast(lang === 'mn' ? 'Ядаж 1 тоглогч сонгоно уу' : 'Select at least 1 player');
    }
    try {
      const res = await apiFetch<{ conversationId: string }>('/api/dms/conversations', {
        method: 'POST',
        body: JSON.stringify({
          participantIds: selectedParticipantIds,
          name: groupName.trim() || undefined,
        }),
      });
      setGroupModalOpen(false);
      setGroupName('');
      setSelectedParticipantIds([]);
      await loadConversations();
      setActiveChannelId(null);
      setActiveDmId(res.conversationId);
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    try {
      await apiFetch('/api/social/reviews', {
        method: 'POST',
        body: JSON.stringify({ rating: reviewRating, body: reviewBody }),
      });
      setReviewBody('');
      await loadPlayersAndFeed();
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

  const handleDiscordPrefs = async (patch: { syncRank?: boolean; syncClan?: boolean; richPresenceEnabled?: boolean }) => {
    if (!user) return setAuthModalOpen(true);
    try {
      await apiFetch('/api/discord/preferences', {
        method: 'PUT',
        body: JSON.stringify(patch),
      });
      await loadDiscord();
      showToast(lang === 'mn' ? 'Discord тохиргоо хадгалагдлаа' : 'Discord preferences updated');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const communityChannels = channels.filter((c) => c.category === 'community');
  const clanChannels = channels.filter((c) => c.category === 'clan');

  return (
    <div className="space-y-5">
      {/* Header & Top Navigation Tabs */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
            {lang === 'mn' ? 'NEXORA Нийгэмлэг & Чат Төв' : 'NEXORA Community & Live Chat Hub'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Сувгийн чат, хувийн зурвас, кланы төв, мэдээлэл ба Discord интеграци'
              : 'Live WebSocket community channels, encrypted-cookie DMs, player directory, news & Discord sync'}
          </p>
        </div>

        <AnimatedTabs
          layoutGroupId="community-hub-tabs"
          active={mainTab}
          onChange={setMainTab}
          items={[
            { id: 'chat' as const, label: lang === 'mn' ? 'Чат & Зурвас' : 'Live Chat & DMs', icon: MessageSquare },
            { id: 'feed' as const, label: lang === 'mn' ? 'Мэдээ & Эвент' : 'News & Events', icon: Newspaper },
            { id: 'finder' as const, label: lang === 'mn' ? 'Тоглогчид' : 'Player Finder', icon: Search },
            { id: 'reviews' as const, label: lang === 'mn' ? 'Сэтгэгдэл' : 'Reviews', icon: Star },
            { id: 'discord' as const, label: 'Discord Bridge', icon: Users },
          ]}
          className="self-start max-w-full overflow-x-auto"
        />
      </div>

      {/* TAB 1: DISCORD-STYLE 3-COLUMN LIVE CHAT & DMs */}
      {mainTab === 'chat' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[620px]">
          {/* Column 1: Channel & DM Directory */}
          <InteractiveCard tilt={false} className="lg:col-span-3 p-3 flex flex-col gap-4 h-[620px] overflow-y-auto">
            <div>
              <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Нийгэмлэгийн сувгууд' : 'Community Channels'}
              </div>
              <div className="space-y-0.5">
                {communityChannels.map((ch) => {
                  const active = activeChannelId === ch.id && !activeDmId;
                  return (
                    <button
                      key={ch.id}
                      type="button"
                      onClick={() => {
                        setActiveDmId(null);
                        setActiveChannelId(ch.id);
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
                        active
                          ? 'bg-[var(--nx-accent)]/18 text-white font-semibold'
                          : 'text-[var(--nx-muted)] hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <span className="flex items-center gap-2 truncate">
                        {ch.isPrivate ? <Lock className="h-3.5 w-3.5 shrink-0" /> : <Hash className="h-3.5 w-3.5 shrink-0" />}
                        <span className="truncate">{lang === 'mn' ? ch.nameMn : ch.name}</span>
                      </span>
                      {(ch.unreadCount || 0) > 0 && (
                        <span className="rounded-full bg-[var(--nx-accent)] px-1.5 py-0.5 text-[10px] font-bold text-black tabular-nums">
                          {ch.unreadCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>

            {clanChannels.length > 0 && (
              <div>
                <div className="px-2 pb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Кланы суваг' : 'Clan Channels'}
                </div>
                <div className="space-y-0.5">
                  {clanChannels.map((ch) => {
                    const active = activeChannelId === ch.id && !activeDmId;
                    return (
                      <button
                        key={ch.id}
                        type="button"
                        onClick={() => {
                          setActiveDmId(null);
                          setActiveChannelId(ch.id);
                        }}
                        className={`flex w-full items-center justify-between rounded-lg px-2.5 py-2 text-xs transition-colors ${
                          active
                            ? 'bg-[var(--nx-accent)]/18 text-white font-semibold'
                            : 'text-[var(--nx-muted)] hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2 truncate">
                          <Shield className="h-3.5 w-3.5 text-[#F2CB7B] shrink-0" />
                          <span className="truncate">{lang === 'mn' ? ch.nameMn : ch.name}</span>
                        </span>
                        {(ch.unreadCount || 0) > 0 && (
                          <span className="rounded-full bg-[#F2CB7B] px-1.5 py-0.5 text-[10px] font-bold text-black tabular-nums">
                            {ch.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Direct Messages & Group Chats */}
            <div className="border-t border-[var(--nx-border)] pt-3">
              <div className="flex items-center justify-between px-2 pb-1.5">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Хувийн зурвас' : 'Direct Messages'}
                </span>
                {user && (
                  <button
                    type="button"
                    onClick={() => setGroupModalOpen(true)}
                    title={lang === 'mn' ? 'Бүлгийн чат үүсгэх' : 'New Group DM'}
                    className="rounded p-1 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {!user ? (
                <div className="px-2 py-2 text-[11px] text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'DM ашиглахын тулд нэвтэрнэ үү.' : 'Sign in for direct & group messages.'}
                </div>
              ) : conversations.length === 0 ? (
                <div className="px-2 py-2 text-[11px] text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Зурвас эхлүүлэхийн тулд тоглогч дээр дарна уу.' : 'Click any player to start a DM.'}
                </div>
              ) : (
                <div className="space-y-1">
                  {conversations.map((conv) => {
                    const active = activeDmId === conv.id;
                    const other = conv.members.find((m) => m.userId !== user.id) || conv.members[0];
                    const title = conv.name || other?.displayName || 'DM';
                    return (
                      <button
                        key={conv.id}
                        type="button"
                        onClick={() => {
                          setActiveChannelId(null);
                          setActiveDmId(conv.id);
                        }}
                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-xs transition-colors ${
                          active ? 'bg-[#38BDF8]/18 text-white font-semibold' : 'text-[var(--nx-muted)] hover:bg-white/5 hover:text-white'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5 truncate">
                            {other && (
                              <span
                                className={`h-2 w-2 rounded-full shrink-0 ${
                                  other.presenceStatus === 'online' || other.presenceStatus === 'in_lobby' || other.presenceStatus === 'in_match'
                                    ? 'bg-[#59D98E]'
                                    : other.presenceStatus === 'away'
                                    ? 'bg-[#F2CB7B]'
                                    : 'bg-slate-500'
                                }`}
                              />
                            )}
                            <span className="truncate">{title}</span>
                          </div>
                          {conv.status === 'request' ? (
                            <div className="text-[10px] text-[#F2CB7B]">
                              {lang === 'mn' ? 'Зурвасын хүсэлт' : 'Message Request'}
                            </div>
                          ) : conv.lastMessagePreview ? (
                            <div className="truncate text-[10px] text-[var(--nx-muted)]">{conv.lastMessagePreview}</div>
                          ) : null}
                        </div>
                        {conv.unreadCount > 0 && (
                          <span className="rounded-full bg-[#38BDF8] px-1.5 py-0.5 text-[10px] font-bold text-black tabular-nums shrink-0">
                            {conv.unreadCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </InteractiveCard>

          {/* Column 2: Center Live Stream & Composer */}
          <InteractiveCard tilt={false} className="lg:col-span-6 flex flex-col h-[620px] overflow-hidden">
            {/* Channel / DM Top Header */}
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--nx-border)] px-4 py-3 bg-white/[0.02]">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <Hash className="h-4 w-4 text-[var(--nx-accent)] shrink-0" />
                  <h2 className="font-display text-sm font-bold text-[var(--nx-text)] truncate">
                    {activeConversation
                      ? activeConversation.name ||
                        activeConversation.members.find((m) => m.userId !== user?.id)?.displayName ||
                        'Direct Message'
                      : activeChannel
                      ? lang === 'mn'
                        ? activeChannel.nameMn
                        : activeChannel.name
                      : '#general'}
                  </h2>
                  {activeChannel && activeChannel.slowModeSec > 0 && (
                    <span className="font-mono text-[10px] text-[#F2CB7B]">
                      · Slow {activeChannel.slowModeSec}s
                    </span>
                  )}
                </div>
                {activeChannel && (
                  <p className="truncate text-[11px] text-[var(--nx-muted)]">
                    {lang === 'mn' ? activeChannel.descriptionMn : activeChannel.description}
                  </p>
                )}
              </div>

              {!activeDmId && (
                <div className="flex items-center gap-2">
                  <div className="relative">
                    <Search className="pointer-events-none absolute left-2 top-1.5 h-3.5 w-3.5 text-[var(--nx-muted)]" />
                    <input
                      value={chatSearch}
                      onChange={(e) => setChatSearch(e.target.value)}
                      placeholder={lang === 'mn' ? 'Хайх...' : 'Search...'}
                      className="w-32 sm:w-40 rounded-lg border border-[var(--nx-border)] bg-black/30 pl-7 pr-2 py-1 text-xs text-white focus:border-[var(--nx-accent)] focus:outline-none"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowPinnedDrawer((p) => !p)}
                    className={`rounded-lg border px-2.5 py-1 text-xs flex items-center gap-1 transition-colors ${
                      showPinnedDrawer
                        ? 'border-[#F2CB7B] bg-[#F2CB7B]/15 text-[#F2CB7B]'
                        : 'border-[var(--nx-border)] text-[var(--nx-muted)] hover:text-white'
                    }`}
                  >
                    <Pin className="h-3.5 w-3.5" />
                    <span className="tabular-nums">{pinnedMessages.length}</span>
                  </button>
                </div>
              )}
            </div>

            {/* DM Request Banner */}
            {activeConversation?.status === 'request' && (
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#F2CB7B]/30 bg-[#F2CB7B]/10 px-4 py-2 text-xs">
                <span className="text-[#F2CB7B]">
                  {lang === 'mn'
                    ? 'Таны зурвасын нууцлалын улмаас энэ чат хүсэлт төлөвтэй байна.'
                    : 'Message request: accept to move this conversation to your inbox.'}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleAcceptDmRequest(activeConversation.id, true)}
                    className="rounded bg-[#59D98E] px-2.5 py-1 font-bold text-black"
                  >
                    {lang === 'mn' ? 'Зөвшөөрөх' : 'Accept'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAcceptDmRequest(activeConversation.id, false)}
                    className="rounded bg-white/10 px-2.5 py-1 text-white"
                  >
                    {lang === 'mn' ? 'Татгалзах' : 'Decline'}
                  </button>
                </div>
              </div>
            )}

            {/* Collapsible Pinned Messages Bar */}
            {showPinnedDrawer && !activeDmId && (
              <div className="border-b border-[#F2CB7B]/25 bg-[#F2CB7B]/5 px-4 py-2.5 space-y-1.5 max-h-40 overflow-y-auto">
                <div className="flex items-center justify-between text-[11px] font-bold text-[#F2CB7B]">
                  <span>{lang === 'mn' ? 'Бэхлэгдсэн зурвасууд' : 'Pinned Messages'}</span>
                  <button type="button" onClick={() => setShowPinnedDrawer(false)}>
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
                {pinnedMessages.length === 0 ? (
                  <div className="text-[11px] text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Бэхлэгдсэн зурвас алга.' : 'No pinned messages in this channel.'}
                  </div>
                ) : (
                  pinnedMessages.map((pm) => (
                    <div key={pm.id} className="text-xs text-white/90 border-l-2 border-[#F2CB7B] pl-2">
                      <span className="font-semibold text-[#F2CB7B]">{pm.displayName}: </span>
                      <span>{pm.body}</span>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* Live Message Feed */}
            <div ref={feedScrollRef} className="flex-1 overflow-y-auto p-4 space-y-3">
              {activeDmId ? (
                dmMessages.length === 0 ? (
                  <div className="py-16 text-center text-xs text-[var(--nx-muted)]">
                    {lang === 'mn' ? 'Анхны хувийн зурвасаа бичнэ үү.' : 'No messages yet. Say hello!'}
                  </div>
                ) : (
                  dmMessages.map((m) => (
                    <div key={m.id} className="group flex items-start gap-3">
                      <AvatarWithFrame src={m.avatarUrl} alt={m.displayName} frameId={m.avatarFrame} size="xs" />
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-semibold text-white">{m.displayName}</span>
                          <span className="text-[10px] text-[var(--nx-muted)] tabular-nums">
                            {formatUlaanbaatarDate(m.createdAt, lang)}
                          </span>
                          {m.senderId === user?.id && !m.deletedAt && (
                            <button
                              type="button"
                              onClick={() => handleDeleteMessage(m.id, true)}
                              className="opacity-0 group-hover:opacity-100 text-[var(--nx-muted)] hover:text-[#F05252] ml-auto"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          )}
                        </div>
                        {m.deletedAt ? (
                          <p className="text-xs italic text-[var(--nx-muted)]">[deleted]</p>
                        ) : (
                          <p className="mt-0.5 text-sm text-white/90 break-words whitespace-pre-wrap">{m.body}</p>
                        )}
                        {m.attachments.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {m.attachments.map((att) => (
                              <img
                                key={att.id}
                                src={att.url}
                                alt={att.filename}
                                className="max-h-48 rounded-xl border border-white/10 object-contain"
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  ))
                )
              ) : messages.length === 0 ? (
                <div className="py-16 text-center text-xs text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Энэ сувагт одоогоор зурвас алга.' : 'No messages in this channel yet.'}
                </div>
              ) : (
                messages.map((m) => {
                  const isOwn = m.userId === user?.id;
                  const canDelete = isOwn || channelPerms.canModerate;
                  return (
                    <div key={m.id} className="group rounded-xl px-2 py-1.5 hover:bg-white/[0.03] transition-colors">
                      {m.replyPreview && (
                        <div className="ml-10 mb-1 flex items-center gap-1.5 text-[11px] text-[var(--nx-muted)] border-l-2 border-[var(--nx-accent)]/60 pl-2">
                          <Reply className="h-3 w-3 shrink-0" />
                          <span className="font-semibold text-[var(--nx-accent)]">{m.replyPreview.displayName}:</span>
                          <span className="truncate">{m.replyPreview.body}</span>
                        </div>
                      )}

                      <div className="flex items-start gap-3">
                        <AvatarWithFrame src={m.avatarUrl} alt={m.displayName} frameId={m.avatarFrame} size="xs" />
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 text-xs">
                            {m.clanTag && (
                              <span className="font-mono text-[11px] font-bold text-[var(--nx-accent)]">
                                [{m.clanTag}]
                              </span>
                            )}
                            <PlayerContextMenu targetUserId={m.userId} targetName={m.displayName}>
                              <span className="font-semibold text-white">{m.displayName}</span>
                            </PlayerContextMenu>
                            <RankBadge rank={m.rankInfo} lang={lang} size="xs" showName={false} />
                            <RoleBadges roles={m.customRoles} lang={lang} max={2} />
                            <span className="text-[10px] text-[var(--nx-muted)] tabular-nums">
                              {formatUlaanbaatarDate(m.createdAt, lang)}
                            </span>
                            {m.editedAt && (
                              <span className="text-[10px] text-[var(--nx-muted)]">(edited)</span>
                            )}
                            {m.pinned && <Pin className="h-3 w-3 text-[#F2CB7B]" />}
                          </div>

                          {editingMsgId === m.id ? (
                            <div className="mt-1.5 flex items-center gap-2">
                              <input
                                value={editDraft}
                                onChange={(e) => setEditDraft(e.target.value)}
                                className="flex-1 rounded-lg border border-[var(--nx-accent)] bg-black/40 px-2.5 py-1 text-xs text-white focus:outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleSaveEdit(m.id)}
                                className="rounded bg-[var(--nx-accent)] px-2 py-1 text-[11px] font-bold text-black"
                              >
                                <Check className="h-3.5 w-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingMsgId(null)}
                                className="rounded bg-white/10 px-2 py-1 text-[11px] text-white"
                              >
                                <X className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : m.deletedAt ? (
                            <p className="mt-0.5 text-xs italic text-[var(--nx-muted)]">[deleted]</p>
                          ) : (
                            <p className="mt-0.5 text-sm text-white/90 break-words whitespace-pre-wrap">{m.body}</p>
                          )}

                          {m.attachments.length > 0 && (
                            <div className="mt-2 flex flex-wrap gap-2">
                              {m.attachments.map((att) => (
                                <img
                                  key={att.id}
                                  src={att.url}
                                  alt={att.filename}
                                  className="max-h-52 rounded-xl border border-white/10 object-contain"
                                />
                              ))}
                            </div>
                          )}

                          {/* Reactions + Quick Action Toolbar */}
                          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                            {m.reactions.map((r) => (
                              <button
                                key={r.emoji}
                                type="button"
                                onClick={() => handleReact(m.id, r.emoji)}
                                className={`inline-flex items-center gap-1 rounded-md border px-1.5 py-0.5 text-[11px] transition-colors ${
                                  r.reacted
                                    ? 'border-[var(--nx-accent)] bg-[var(--nx-accent)]/20 text-white'
                                    : 'border-white/10 bg-white/[0.04] text-white/80 hover:border-white/25'
                                }`}
                              >
                                <span>{r.emoji}</span>
                                <span className="font-mono text-[10px] tabular-nums">{r.count}</span>
                              </button>
                            ))}

                            <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 ml-1 transition-opacity">
                              {QUICK_EMOJIS.slice(0, 3).map((em) => (
                                <button
                                  key={em}
                                  type="button"
                                  onClick={() => handleReact(m.id, em)}
                                  className="rounded p-1 text-xs hover:bg-white/10"
                                >
                                  {em}
                                </button>
                              ))}
                              <button
                                type="button"
                                onClick={() => setReplyTo(m)}
                                title="Reply"
                                className="rounded p-1 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
                              >
                                <Reply className="h-3.5 w-3.5" />
                              </button>
                              {isOwn && !m.deletedAt && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingMsgId(m.id);
                                    setEditDraft(m.body);
                                  }}
                                  title="Edit"
                                  className="rounded p-1 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {channelPerms.canPin && (
                                <button
                                  type="button"
                                  onClick={() => handlePin(m.id)}
                                  title="Pin / Unpin"
                                  className="rounded p-1 text-[var(--nx-muted)] hover:bg-white/10 hover:text-[#F2CB7B]"
                                >
                                  <Pin className="h-3.5 w-3.5" />
                                </button>
                              )}
                              {canDelete && !m.deletedAt && (
                                <button
                                  type="button"
                                  onClick={() => handleDeleteMessage(m.id)}
                                  title="Delete"
                                  className="rounded p-1 text-[var(--nx-muted)] hover:bg-white/10 hover:text-[#F05252]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* Typing Indicator */}
            {activeTypers.length > 0 && (
              <div className="px-4 py-1 text-[11px] text-[var(--nx-accent)]">
                {activeTypers.map((t) => t.displayName).join(', ')} {lang === 'mn' ? 'бичиж байна...' : 'is typing...'}
              </div>
            )}

            {/* Reply / Pending Attachment Strip */}
            {(replyTo || pendingAttachments.length > 0) && (
              <div className="border-t border-white/10 bg-white/[0.02] px-4 py-2 space-y-1.5 text-xs">
                {replyTo && (
                  <div className="flex items-center justify-between text-[var(--nx-muted)]">
                    <span className="truncate">
                      Replying to <strong className="text-[var(--nx-accent)]">{replyTo.displayName}</strong>: {replyTo.body}
                    </span>
                    <button type="button" onClick={() => setReplyTo(null)}>
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                {pendingAttachments.length > 0 && (
                  <div className="flex flex-wrap gap-2">
                    {pendingAttachments.map((att) => (
                      <div key={att.id} className="relative rounded-lg border border-white/15 bg-black/40 p-1">
                        <img src={att.url} alt={att.filename} className="h-12 w-16 object-contain" />
                        <button
                          type="button"
                          onClick={() => setPendingAttachments((prev) => prev.filter((a) => a.id !== att.id))}
                          className="absolute -top-1.5 -right-1.5 rounded-full bg-black p-0.5 text-white border border-white/20"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Message Composer */}
            <form onSubmit={handleSendMessage} className="flex items-center gap-2 border-t border-[var(--nx-border)] p-3 bg-black/30">
              <label className="cursor-pointer rounded-lg border border-white/10 p-2 text-[var(--nx-muted)] hover:text-white hover:border-[var(--nx-accent)]">
                <ImagePlus className={`h-4 w-4 ${uploadingAtt ? 'animate-pulse text-[var(--nx-accent)]' : ''}`} />
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  disabled={!user || uploadingAtt || (!activeDmId && !channelPerms.canAttach)}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) handleUploadAttachment(f);
                    e.target.value = '';
                  }}
                />
              </label>

              <button
                type="button"
                onClick={() => setDraft((d) => `${d}@`)}
                className="rounded-lg border border-white/10 p-2 text-[var(--nx-muted)] hover:text-white"
                title="Mention player"
              >
                <AtSign className="h-4 w-4" />
              </button>

              <input
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  if (activeScopeKey) sendTyping(activeScopeKey, e.target.value.length > 0);
                }}
                disabled={!user || (!activeDmId && !channelPerms.canWrite)}
                placeholder={
                  !user
                    ? lang === 'mn'
                      ? 'Чатлахын тулд Steam-ээр нэвтэрнэ үү'
                      : 'Sign in with Steam to chat...'
                    : !activeDmId && !channelPerms.canWrite
                    ? lang === 'mn'
                      ? 'Энэ суваг зөвхөн унших горимтой'
                      : 'Channel is read-only'
                    : lang === 'mn'
                    ? 'Зурвас бичих... (@нэр дуудах боломжтой)'
                    : 'Send a message... (use @name to mention)'
                }
                className="flex-1 bg-transparent px-2 text-sm text-white placeholder:text-[var(--nx-muted)] focus:outline-none"
              />

              <div className="hidden sm:flex items-center gap-0.5">
                {QUICK_EMOJIS.slice(0, 3).map((em) => (
                  <button
                    key={em}
                    type="button"
                    onClick={() => setDraft((d) => `${d}${em}`)}
                    className="rounded p-1.5 text-xs hover:bg-white/10"
                  >
                    {em}
                  </button>
                ))}
              </div>

              <MagneticButton
                type="submit"
                disabled={!user || (!draft.trim() && pendingAttachments.length === 0)}
                className="rounded-xl px-3.5 py-2 text-xs"
              >
                <Send className="h-3.5 w-3.5" />
                <span>{lang === 'mn' ? 'Илгээх' : 'Send'}</span>
              </MagneticButton>
            </form>
          </InteractiveCard>

          {/* Column 3: Right Online Players & Quick Actions */}
          <InteractiveCard tilt={false} className="lg:col-span-3 p-3 flex flex-col gap-3 h-[620px] overflow-y-auto">
            <div className="flex items-center justify-between px-1">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Тоглогчид' : 'Community Roster'}
              </span>
              <button
                type="button"
                onClick={() => setFriendsDrawerOpen(true)}
                className="text-[11px] font-semibold text-[var(--nx-accent)] hover:underline"
              >
                {lang === 'mn' ? 'Найзууд' : 'Friends Drawer'}
              </button>
            </div>

            <div className="space-y-1.5">
              {players.slice(0, 18).map((p) => {
                const uid = String(p.id);
                const livePres = presenceMap[uid]?.status || (p.presenceStatus ? String(p.presenceStatus) : 'offline');
                const dotColor =
                  livePres === 'online' || livePres === 'in_lobby' || livePres === 'in_match'
                    ? 'bg-[#59D98E]'
                    : livePres === 'away'
                    ? 'bg-[#F2CB7B]'
                    : livePres === 'busy'
                    ? 'bg-[#F05252]'
                    : 'bg-slate-600';

                return (
                  <div
                    key={uid}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1.5 hover:bg-white/5 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <div className="relative shrink-0">
                        <AvatarWithFrame
                          src={p.avatar_url ? String(p.avatar_url) : ''}
                          alt={String(p.display_name)}
                          frameId={p.avatar_frame ? String(p.avatar_frame) : 'default'}
                          size="xs"
                        />
                        <span className={`absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border border-[#0A0C12] ${dotColor}`} />
                      </div>
                      <div className="min-w-0">
                        <PlayerContextMenu targetUserId={uid} targetName={String(p.display_name)}>
                          <div className="truncate text-xs font-semibold text-white">{String(p.display_name)}</div>
                        </PlayerContextMenu>
                        <div className="text-[10px] text-[var(--nx-muted)] font-mono tabular-nums">
                          {String(p.elo)} ELO · {livePres.replace('_', ' ')}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </InteractiveCard>
        </div>
      )}

      {/* TAB 2: NEWS & EVENTS */}
      {mainTab === 'feed' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 space-y-4">
            <div className="flex items-center gap-2 text-sm font-semibold text-[var(--nx-text)]">
              <Newspaper className="h-4 w-4 text-[var(--nx-accent)]" />
              <span>{lang === 'mn' ? 'Сүүлийн мэдээ, шинэчлэлт' : 'Announcements & Patch Notes'}</span>
            </div>
            {feedLoading ? (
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

      {/* TAB 3: PLAYER FINDER */}
      {mainTab === 'finder' && (
        <div className="space-y-4">
          <div className="relative max-w-md">
            <Search className="absolute left-3 top-2.5 h-4 w-4 text-[var(--nx-muted)]" />
            <input
              value={playerQuery}
              onChange={(e) => setPlayerQuery(e.target.value)}
              placeholder={lang === 'mn' ? 'Нэр эсвэл SteamID64-ээр хайх...' : 'Search by name or SteamID64...'}
              className="w-full rounded-xl border border-[var(--nx-border)] bg-[var(--nx-surface-panel)] pl-9 pr-3 py-2 text-sm text-[var(--nx-text)] placeholder:text-[var(--nx-muted)] focus:border-[var(--nx-accent)] focus:outline-none"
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
                    <div className="truncate font-semibold text-sm text-[var(--nx-text)]">{String(p.display_name)}</div>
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

      {/* TAB 4: REVIEWS */}
      {mainTab === 'reviews' && (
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
                  <button key={r} type="button" onClick={() => setReviewRating(r)} className="p-1">
                    <Star
                      className={`h-5 w-5 transition-colors ${
                        r <= reviewRating ? 'fill-[#F2CB7B] text-[#F2CB7B]' : 'text-[var(--nx-muted)]/40'
                      }`}
                    />
                  </button>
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
                {lang === 'mn' ? 'Одоогоор сэтгэгдэл алга.' : 'No community reviews yet.'}
              </InteractiveCard>
            ) : (
              reviews.map((rev, idx) => (
                <motion.div
                  key={String(rev.id)}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: idx * 0.04, duration: 0.25, ease: EASE_EXPO }}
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

      {/* TAB 5: DISCORD INTEGRATION & ROLE SYNC BRIDGE */}
      {mainTab === 'discord' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <InteractiveCard tilt={false} className="lg:col-span-6 p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Users className="h-5 w-5 text-[#5865F2]" />
                <h2 className="font-display text-lg font-bold text-[var(--nx-text)]">
                  Discord OAuth2 & Rich Presence
                </h2>
              </div>
              <span className={`text-xs font-semibold ${discordConfigured ? 'text-[#59D98E]' : 'text-[#F2CB7B]'}`}>
                {discordConfigured
                  ? lang === 'mn'
                    ? 'OAuth бэлэн'
                    : 'Configured'
                  : lang === 'mn'
                  ? 'Тохируулаагүй (Server Env шаардлагатай)'
                  : 'Unconfigured (Server Env Required)'}
              </span>
            </div>

            <p className="text-sm text-[var(--nx-muted)]">
              {lang === 'mn'
                ? 'Discord бүртгэлээ холбосноор өрсөлдөөнт зэрэглэл, клан болон тэмцээний мэдэгдлийг автоматаар синк хийнэ.'
                : 'Link your verified Discord identity to synchronize competitive division roles, clan tags, and Rich Presence status.'}
            </p>

            {discordStatus?.connection?.discordUsername ? (
              <div className="space-y-4">
                <div className="flex items-center justify-between rounded-xl border border-[#59D98E]/35 bg-[#59D98E]/10 px-4 py-3 text-xs text-[#59D98E]">
                  <span>Connected as @{discordStatus.connection.discordUsername}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch('/api/discord/unlink', { method: 'DELETE' });
                      await loadDiscord();
                    }}
                    className="text-rose-400 hover:underline"
                  >
                    {lang === 'mn' ? 'Салгах' : 'Unlink'}
                  </button>
                </div>

                <div className="space-y-2.5 pt-2">
                  {[
                    {
                      key: 'syncRank' as const,
                      val: discordStatus.connection.syncRank,
                      en: 'Sync Competitive Rank Role',
                      mn: 'Цолны Discord үүргийг синк хийх',
                    },
                    {
                      key: 'syncClan' as const,
                      val: discordStatus.connection.syncClan,
                      en: 'Sync Clan Role & Tag',
                      mn: 'Кланы үүргийг синк хийх',
                    },
                    {
                      key: 'richPresenceEnabled' as const,
                      val: discordStatus.connection.richPresenceEnabled,
                      en: 'Display Match Lobby Rich Presence',
                      mn: 'Тоглолтын төлөвийг харуулах',
                    },
                  ].map((item) => (
                    <div key={item.key} className="flex items-center justify-between text-xs border-t border-white/10 pt-2.5">
                      <span className="text-white">{lang === 'mn' ? item.mn : item.en}</span>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.val}
                        onClick={() => handleDiscordPrefs({ [item.key]: !item.val })}
                        className={`relative flex h-5 w-10 items-center rounded-full p-0.5 transition-colors ${
                          item.val ? 'bg-[#5865F2]' : 'bg-white/15'
                        }`}
                      >
                        <span className={`h-4 w-4 rounded-full bg-white transition-transform ${item.val ? 'translate-x-5' : ''}`} />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <MagneticButton
                onClick={handleDiscordConnect}
                className="rounded-xl bg-[#5865F2] px-4 py-2.5 text-xs text-white"
              >
                <ExternalLink className="h-4 w-4" />
                <span>{lang === 'mn' ? 'Discord OAuth холбох' : 'Connect Discord Account'}</span>
              </MagneticButton>
            )}
          </InteractiveCard>

          <InteractiveCard tilt={false} className="lg:col-span-6 p-6 space-y-3">
            <h3 className="font-display text-base font-bold text-[var(--nx-text)]">
              {lang === 'mn' ? 'Discord Үүрэг ба Сувгийн Синк Дүрэм' : 'Guild Role & Channel Mapping Rules'}
            </h3>
            <div className="divide-y divide-[var(--nx-border)] text-xs">
              {(discordStatus?.rules || []).map((rule) => (
                <div key={rule.id} className="flex items-center justify-between py-2.5 gap-2">
                  <div>
                    <div className="font-semibold text-white">
                      {rule.nexoraKey} → <span className="text-[#5865F2]">{rule.discordRoleName}</span>
                    </div>
                    <div className="text-[11px] text-[var(--nx-muted)]">
                      {rule.ruleType} {rule.discordChannelLabel ? `· ${rule.discordChannelLabel}` : ''}
                    </div>
                  </div>
                  <span className={`font-mono text-[11px] ${rule.enabled ? 'text-[#59D98E]' : 'text-[var(--nx-muted)]'}`}>
                    {rule.enabled ? 'ACTIVE' : 'PAUSED'}
                  </span>
                </div>
              ))}
            </div>
          </InteractiveCard>
        </div>
      )}

      {/* Group DM Modal */}
      <AnimatePresence>
        {groupModalOpen && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
            onClick={() => setGroupModalOpen(false)}
          >
            <motion.form
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              transition={SPRING_SNAPPY}
              onClick={(e) => e.stopPropagation()}
              onSubmit={handleCreateGroupDm}
              className="w-full max-w-md rounded-[24px] border border-white/15 nx-glass-overlay nx-glass-rim p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between">
                <h3 className="font-display text-base font-bold text-white">
                  {lang === 'mn' ? 'Бүлгийн Чат Үүсгэх' : 'Create Group Conversation'}
                </h3>
                <button type="button" onClick={() => setGroupModalOpen(false)} className="text-[var(--nx-muted)] hover:text-white">
                  <X className="h-4 w-4" />
                </button>
              </div>
              <input
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder={lang === 'mn' ? 'Чатын нэр (заавал биш)' : 'Group Name (optional)'}
                className="w-full rounded-lg border border-white/15 bg-black/40 px-3 py-2 text-xs text-white"
              />
              <div className="max-h-48 overflow-y-auto space-y-1.5 border border-white/10 rounded-xl p-2">
                {players
                  .filter((p) => String(p.id) !== user?.id)
                  .map((p) => {
                    const pid = String(p.id);
                    const checked = selectedParticipantIds.includes(pid);
                    return (
                      <label key={pid} className="flex items-center justify-between rounded-lg px-2.5 py-1.5 text-xs hover:bg-white/5 cursor-pointer">
                        <span className="text-white">{String(p.display_name)}</span>
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={(e) => {
                            setSelectedParticipantIds((prev) =>
                              e.target.checked ? [...prev, pid] : prev.filter((id) => id !== pid)
                            );
                          }}
                          className="accent-[var(--nx-accent)]"
                        />
                      </label>
                    );
                  })}
              </div>
              <MagneticButton type="submit" className="w-full rounded-xl py-2 text-xs">
                {lang === 'mn' ? 'Чат эхлүүлэх' : 'Create Group DM'}
              </MagneticButton>
            </motion.form>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

void Smile;
