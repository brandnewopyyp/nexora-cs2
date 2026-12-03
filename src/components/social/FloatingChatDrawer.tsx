import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Hash, MessageSquare, Send, X } from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { useRealtime } from '../../context/RealtimeContext';
import { SPRING_SNAPPY } from '../ui/MotionPrimitives';
import type { ChatMessageRecord, ConversationRecord, DirectMessageRecord } from '../../types/nexora';

export function FloatingChatDrawer() {
  const { user, apiFetch, lang, navigate } = useNexora();
  const { chatDrawerOpen, setChatDrawerOpen, activeParty, subscribeScopes, onEvent } = useRealtime();

  const [mode, setMode] = useState<'channel' | 'dm' | 'party'>('channel');
  const [channelMsgs, setChannelMsgs] = useState<ChatMessageRecord[]>([]);
  const [conversations, setConversations] = useState<ConversationRecord[]>([]);
  const [selectedDmId, setSelectedDmId] = useState<string | null>(null);
  const [dmMsgs, setDmMsgs] = useState<DirectMessageRecord[]>([]);
  const [draft, setDraft] = useState('');

  const loadQuickChannel = useCallback(async () => {
    try {
      const res = await apiFetch<{ messages: ChatMessageRecord[] }>('/api/chat/channels/ch_general/messages?limit=30');
      setChannelMsgs(res.messages || []);
    } catch {
      // ignore
    }
  }, [apiFetch]);

  const loadDms = useCallback(async () => {
    if (!user) return;
    try {
      const res = await apiFetch<{ conversations: ConversationRecord[] }>('/api/dms/conversations');
      setConversations(res.conversations || []);
      if (!selectedDmId && res.conversations?.length > 0) {
        setSelectedDmId(res.conversations[0].id);
      }
    } catch {
      // ignore
    }
  }, [apiFetch, selectedDmId, user]);

  useEffect(() => {
    if (!chatDrawerOpen) return;
    subscribeScopes(['channel:ch_general']);
    loadQuickChannel();
    if (user) loadDms();
  }, [chatDrawerOpen, user, subscribeScopes, loadQuickChannel, loadDms]);

  useEffect(() => {
    if (!chatDrawerOpen || !selectedDmId || !user) return;
    subscribeScopes([`dm:${selectedDmId}`]);
    apiFetch<{ messages: DirectMessageRecord[] }>(`/api/dms/conversations/${selectedDmId}/messages`)
      .then((res) => setDmMsgs(res.messages || []))
      .catch(() => {});
  }, [apiFetch, chatDrawerOpen, selectedDmId, subscribeScopes, user]);

  useEffect(() => {
    return onEvent((ev) => {
      if (ev.eventType === 'chat_message' && ev.payload.channelId === 'ch_general') {
        const m = ev.payload.message as ChatMessageRecord;
        setChannelMsgs((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m].slice(-40)));
      }
      if (ev.eventType === 'dm_message' && ev.payload.conversationId === selectedDmId) {
        const m = ev.payload.message as DirectMessageRecord;
        setDmMsgs((prev) => (prev.some((x) => x.id === m.id) ? prev : [...prev, m].slice(-50)));
      }
    });
  }, [onEvent, selectedDmId]);

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text) return;
    setDraft('');
    try {
      if (mode === 'channel') {
        await apiFetch('/api/chat/channels/ch_general/messages', {
          method: 'POST',
          body: JSON.stringify({ body: text }),
        });
      } else if (mode === 'dm' && selectedDmId) {
        await apiFetch(`/api/dms/conversations/${selectedDmId}/messages`, {
          method: 'POST',
          body: JSON.stringify({ body: text }),
        });
      } else if (mode === 'party' && activeParty) {
        await apiFetch('/api/parties/messages', {
          method: 'POST',
          body: JSON.stringify({ body: text }),
        });
      }
    } catch {
      // keep silent in quick drawer
    }
  };

  return (
    <AnimatePresence>
      {chatDrawerOpen && (
        <motion.div
          initial={{ opacity: 0, y: 16, scale: 0.96 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 16, scale: 0.96 }}
          transition={SPRING_SNAPPY}
          className="fixed bottom-16 lg:bottom-5 right-4 z-50 flex h-[430px] w-[340px] max-w-[92vw] flex-col rounded-2xl border border-white/15 nx-glass-overlay shadow-[0_24px_60px_rgba(0,0,0,0.9)] overflow-hidden"
        >
          <div className="flex items-center justify-between border-b border-white/10 px-3.5 py-2.5 bg-white/[0.03]">
            <div className="flex items-center gap-2">
              <MessageSquare className="h-4 w-4 text-[var(--nx-accent)]" />
              <span className="text-xs font-bold text-white">
                {lang === 'mn' ? 'Шуурхай Чат' : 'Quick Chat'}
              </span>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setChatDrawerOpen(false);
                  navigate('community');
                }}
                className="rounded px-2 py-0.5 text-[10px] font-semibold text-[var(--nx-accent)] hover:bg-white/10"
              >
                {lang === 'mn' ? 'Томсгох' : 'Full Hub'}
              </button>
              <button
                type="button"
                onClick={() => setChatDrawerOpen(false)}
                className="rounded p-1 text-[var(--nx-muted)] hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <div className="flex border-b border-white/10 px-2 pt-1.5 gap-1 text-[11px]">
            <button
              type="button"
              onClick={() => setMode('channel')}
              className={`px-2.5 py-1 rounded-t-md font-medium ${
                mode === 'channel' ? 'bg-white/10 text-white' : 'text-[var(--nx-muted)] hover:text-white'
              }`}
            >
              #general
            </button>
            <button
              type="button"
              onClick={() => setMode('dm')}
              className={`px-2.5 py-1 rounded-t-md font-medium ${
                mode === 'dm' ? 'bg-white/10 text-white' : 'text-[var(--nx-muted)] hover:text-white'
              }`}
            >
              DMs ({conversations.length})
            </button>
            {activeParty && (
              <button
                type="button"
                onClick={() => setMode('party')}
                className={`px-2.5 py-1 rounded-t-md font-medium ${
                  mode === 'party' ? 'bg-white/10 text-white' : 'text-[var(--nx-muted)] hover:text-white'
                }`}
              >
                Party ({activeParty.members.length})
              </button>
            )}
          </div>

          {mode === 'dm' && conversations.length > 0 && (
            <div className="flex gap-1 overflow-x-auto border-b border-white/10 px-2 py-1.5">
              {conversations.map((c) => {
                const other = c.members.find((m) => m.userId !== user?.id) || c.members[0];
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedDmId(c.id)}
                    className={`rounded-md px-2 py-0.5 text-[11px] whitespace-nowrap ${
                      selectedDmId === c.id ? 'bg-[var(--nx-accent)]/20 text-white' : 'text-[var(--nx-muted)] hover:bg-white/10'
                    }`}
                  >
                    {c.name || other?.displayName || 'DM'}
                  </button>
                );
              })}
            </div>
          )}

          <div className="flex-1 overflow-y-auto p-3 space-y-2 text-xs">
            {mode === 'channel' &&
              channelMsgs.map((m) => (
                <div key={m.id} className="leading-relaxed">
                  <span className="font-semibold text-[var(--nx-accent)]">{m.displayName}: </span>
                  <span className="text-white/90 break-words">{m.body}</span>
                </div>
              ))}
            {mode === 'dm' &&
              (dmMsgs.length === 0 ? (
                <div className="py-12 text-center text-[var(--nx-muted)]">
                  {lang === 'mn' ? 'Зурвас сонгоно уу.' : 'Select or start a DM from Community Hub.'}
                </div>
              ) : (
                dmMsgs.map((m) => (
                  <div key={m.id} className="leading-relaxed">
                    <span className="font-semibold text-[#38BDF8]">{m.displayName}: </span>
                    <span className="text-white/90 break-words">{m.body}</span>
                  </div>
                ))
              ))}
            {mode === 'party' &&
              activeParty?.messages.map((m) => (
                <div key={m.id} className="leading-relaxed">
                  <span className="font-semibold text-[#F2CB7B]">{m.displayName}: </span>
                  <span className="text-white/90 break-words">{m.body}</span>
                </div>
              ))}
          </div>

          <form onSubmit={handleSend} className="flex items-center gap-1.5 border-t border-white/10 p-2 bg-black/40">
            <Hash className="h-3.5 w-3.5 text-[var(--nx-muted)] ml-1 shrink-0" />
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              disabled={!user}
              placeholder={
                user
                  ? lang === 'mn'
                    ? 'Зурвас бичих...'
                    : 'Send message...'
                  : lang === 'mn'
                  ? 'Нэвтэрч бичнэ үү'
                  : 'Sign in to chat'
              }
              className="flex-1 bg-transparent text-xs text-white placeholder:text-[var(--nx-muted)] focus:outline-none"
            />
            <button
              type="submit"
              disabled={!user || !draft.trim()}
              className="rounded-lg bg-[var(--nx-accent)] p-1.5 text-black disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
