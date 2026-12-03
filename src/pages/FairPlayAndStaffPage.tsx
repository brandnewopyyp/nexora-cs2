import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { AlertTriangle, FileText, LifeBuoy, Scale, UserCheck } from 'lucide-react';
import { useNexora } from '../context/NexoraContext';
import { formatUlaanbaatarDate } from '../i18n/translations';
import { RankBadge, RoleBadges } from '../components/ranks/RankBadge';
import {
  AnimatedTabs,
  InteractiveCard,
  MagneticButton,
} from '../components/ui/MotionPrimitives';
import type { ModerationRecord, RankDefinition, TicketRecord, UserCustomRole } from '../types/nexora';

export function FairPlayAndStaffPage({
  mode = 'fairplay',
  initialTab,
}: {
  mode?: 'fairplay' | 'staff';
  initialTab?: string | null;
}) {
  const { apiFetch, user, setAuthModalOpen, lang, showToast } = useNexora();

  const [tab, setTab] = useState<'rules' | 'bans' | 'mutes' | 'report' | 'appeal' | 'staff' | 'tickets'>(
    mode === 'staff'
      ? initialTab === 'tickets'
        ? 'tickets'
        : 'staff'
      : initialTab === 'bans'
      ? 'bans'
      : initialTab === 'mutes'
      ? 'mutes'
      : initialTab === 'report'
      ? 'report'
      : initialTab === 'appeal'
      ? 'appeal'
      : 'rules'
  );

  const [actions, setActions] = useState<ModerationRecord[]>([]);
  const [staff, setStaff] = useState<Array<Record<string, unknown>>>([]);
  const [tickets, setTickets] = useState<TicketRecord[]>([]);

  const [targetName, setTargetName] = useState('');
  const [targetSteamId, setTargetSteamId] = useState('');
  const [reportReason, setReportReason] = useState('Suspected Cheating');
  const [reportDetails, setReportDetails] = useState('');

  const [appealStatement, setAppealStatement] = useState('');
  const [ticketSubject, setTicketSubject] = useState('');
  const [ticketCategory, setTicketCategory] = useState('Account');
  const [ticketMessage, setTicketMessage] = useState('');

  const loadData = async () => {
    try {
      const [fp, st] = await Promise.all([
        apiFetch<{ actions: ModerationRecord[] }>('/api/fairplay'),
        apiFetch<{ staff: Array<Record<string, unknown>> }>('/api/staff/directory'),
      ]);
      setActions(fp.actions);
      setStaff(st.staff);
      if (user) {
        const tk = await apiFetch<{ tickets: TicketRecord[] }>('/api/tickets');
        setTickets(tk.tickets);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    loadData();
  }, [user]);

  useEffect(() => {
    if (mode === 'staff') {
      setTab(initialTab === 'tickets' ? 'tickets' : 'staff');
    } else if (initialTab && ['rules', 'bans', 'mutes', 'report', 'appeal'].includes(initialTab)) {
      setTab(initialTab as typeof tab);
    }
  }, [mode, initialTab]);

  const handleReport = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    try {
      await apiFetch('/api/fairplay/reports', {
        method: 'POST',
        body: JSON.stringify({ targetName, targetSteamId, reason: reportReason, details: reportDetails }),
      });
      setTargetName('');
      setTargetSteamId('');
      setReportDetails('');
      showToast(lang === 'mn' ? 'Мэдэгдэл илгээгдлээ' : 'Report submitted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleAppeal = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    try {
      await apiFetch('/api/fairplay/appeals', {
        method: 'POST',
        body: JSON.stringify({ statement: appealStatement }),
      });
      setAppealStatement('');
      showToast(lang === 'mn' ? 'Давж заалдах хүсэлт бүртгэгдлээ' : 'Appeal submitted');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const handleTicket = async (e: FormEvent) => {
    e.preventDefault();
    if (!user) return setAuthModalOpen(true);
    try {
      await apiFetch('/api/tickets', {
        method: 'POST',
        body: JSON.stringify({
          subject: ticketSubject,
          category: ticketCategory,
          priority: 'normal',
          message: ticketMessage,
        }),
      });
      setTicketSubject('');
      setTicketMessage('');
      await loadData();
      showToast(lang === 'mn' ? 'Тикет үүсгэгдлээ' : 'Support ticket created');
    } catch (err) {
      showToast((err as Error).message);
    }
  };

  const tabItems =
    mode === 'staff'
      ? ([
          { id: 'staff' as const, label: lang === 'mn' ? 'Ажилтнууд' : 'Staff' },
          { id: 'tickets' as const, label: lang === 'mn' ? 'Тикетүүд' : 'Tickets' },
        ] as const)
      : ([
          { id: 'rules' as const, label: lang === 'mn' ? 'Дүрэм' : 'Rules' },
          { id: 'bans' as const, label: 'Bans' },
          { id: 'mutes' as const, label: 'Mutes' },
          { id: 'report' as const, label: lang === 'mn' ? 'Мэдээлэх' : 'Report' },
          { id: 'appeal' as const, label: lang === 'mn' ? 'Гомдол' : 'Appeal' },
        ] as const);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold text-[var(--nx-text)]">
            {mode === 'staff'
              ? lang === 'mn'
                ? 'Багийн бүрэлдэхүүн ба Дэмжлэг'
                : 'Staff Directory & Support Tickets'
              : lang === 'mn'
              ? 'Шударга тоглолт ба Ил тод байдал'
              : 'Fair Play & Moderation Transparency'}
          </h1>
          <p className="mt-1 text-xs sm:text-sm text-[var(--nx-muted)]">
            {lang === 'mn'
              ? 'Олон нийтийн дүрэм, хориг/дуу хаалтын бүртгэл ба дэмжлэгийн систем'
              : 'Community guidelines, public ban/mute logs, player reports, appeals, and tickets'}
          </p>
        </div>

        <AnimatedTabs
          items={tabItems}
          active={tab}
          onChange={setTab}
          layoutGroupId={`fairplay-staff-${mode}-tabs`}
          className="self-start"
        />
      </div>

      {tab === 'rules' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {[
            {
              title: lang === 'mn' ? '1. Шударга тоглолт ба Anti-Cheat' : '1. Zero Tolerance for Cheating',
              body:
                lang === 'mn'
                  ? 'Гуравдагч програм, wallhack, aimbot, макро болон алдаа ашиглах нь байнгын хоригт хүргэнэ.'
                  : 'Any external software, memory manipulation, or exploit abuse results in permanent removal.',
            },
            {
              title: lang === 'mn' ? '2. Хүндэтгэл ба Харилцаа' : '2. Respectful Communication',
              body:
                lang === 'mn'
                  ? 'Ялгаварлан гадуурхах, доромжлох, дууны сувагт саад хийхэд дуу хаалт (mute) ногдуулна.'
                  : 'Harassment, hate speech, and voice mic-spamming result in progressive mutes.',
            },
            {
              title: lang === 'mn' ? '3. Өрсөлдөөнт сахилга бат' : '3. Match Integrity',
              body:
                lang === 'mn'
                  ? 'Санаатайгаар тоглолт орхих, багийнхандаа саад хийх (griefing) хориотой.'
                  : 'Intentional throwing, griefing, or abandoning ranked matches incurs ELO and cooldown penalties.',
            },
            {
              title: lang === 'mn' ? '4. Давж заалдах эрх' : '4. Right to Appeal',
              body:
                lang === 'mn'
                  ? 'Буруу шийдвэр гарсан гэж үзвэл 14 хоногийн дотор гомдлын маягтаар хянагдах боломжтой.'
                  : 'Players may submit an evidence-backed appeal for Senior Moderator review within 14 days.',
            },
          ].map((r, idx) => (
            <InteractiveCard key={r.title} delay={idx * 0.04} className="p-5 space-y-2">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[var(--nx-text)]">
                <Scale className="h-4 w-4 text-[var(--nx-accent)]" />
                <span>{r.title}</span>
              </div>
              <p className="text-sm text-[var(--nx-muted)]">{r.body}</p>
            </InteractiveCard>
          ))}
        </div>
      )}

      {(tab === 'bans' || tab === 'mutes') && (
        <InteractiveCard tilt={false} className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[var(--nx-border)] text-[var(--nx-muted)]">
              <tr>
                <th className="py-3 px-4">{lang === 'mn' ? 'Тоглогч' : 'Target'}</th>
                <th className="py-3 px-3">SteamID64</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Шалтгаан' : 'Reason'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Хугацаа' : 'Duration'}</th>
                <th className="py-3 px-3">{lang === 'mn' ? 'Админ' : 'Staff'}</th>
                <th className="py-3 px-4">{lang === 'mn' ? 'Огноо' : 'Issued'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--nx-border)]">
              {actions
                .filter((a) => a.type === (tab === 'bans' ? 'ban' : 'mute'))
                .map((a) => (
                  <tr key={a.id} className="transition-colors hover:bg-white/[0.03]">
                    <td className="py-2.5 px-4 font-semibold text-[var(--nx-text)]">{a.targetName}</td>
                    <td className="py-2.5 px-3 font-mono text-[var(--nx-muted)]">{a.steamId64 || '—'}</td>
                    <td className="py-2.5 px-3 text-[var(--nx-text)]">{a.reason}</td>
                    <td className="py-2.5 px-3 text-[#F2CB7B]">{a.durationLabel}</td>
                    <td className="py-2.5 px-3 text-[var(--nx-text)]">{a.issuedBy}</td>
                    <td className="py-2.5 px-4 text-[var(--nx-muted)] tabular-nums">
                      {formatUlaanbaatarDate(a.createdAt, lang)}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </InteractiveCard>
      )}

      {tab === 'report' && (
        <InteractiveCard tilt={false} className="max-w-lg p-6">
          <form onSubmit={handleReport} className="space-y-4">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[var(--nx-text)]">
              <AlertTriangle className="h-4 w-4 text-[#F05252]" />
              <span>{lang === 'mn' ? 'Зөрчил мэдээлэх' : 'Report a Player'}</span>
            </div>
            <input
              required
              value={targetName}
              onChange={(e) => setTargetName(e.target.value)}
              placeholder={lang === 'mn' ? 'Тоглогчийн нэр' : 'Target player name'}
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
            />
            <input
              value={targetSteamId}
              onChange={(e) => setTargetSteamId(e.target.value)}
              placeholder="SteamID64 (optional)"
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 font-mono text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
            />
            <select
              value={reportReason}
              onChange={(e) => setReportReason(e.target.value)}
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
            >
              <option value="Suspected Cheating">Suspected Cheating</option>
              <option value="Griefing / Throwing">Griefing / Throwing</option>
              <option value="Voice / Chat Harassment">Voice / Chat Harassment</option>
            </select>
            <textarea
              required
              minLength={5}
              rows={3}
              value={reportDetails}
              onChange={(e) => setReportDetails(e.target.value)}
              placeholder={lang === 'mn' ? 'Тоглолтын цаг, сервер болон баримт...' : 'Match ID, server, and details...'}
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
            />
            <MagneticButton type="submit" className="rounded-xl px-4 py-2.5 text-xs">
              {lang === 'mn' ? 'Мэдэгдэл илгээх' : 'Submit Report'}
            </MagneticButton>
          </form>
        </InteractiveCard>
      )}

      {tab === 'appeal' && (
        <InteractiveCard tilt={false} className="max-w-lg p-6">
          <form onSubmit={handleAppeal} className="space-y-4">
            <div className="flex items-center gap-2 font-display text-base font-bold text-[var(--nx-text)]">
              <FileText className="h-4 w-4 text-[var(--nx-accent)]" />
              <span>{lang === 'mn' ? 'Хориг / Дуу хаалтын гомдол гаргах' : 'Submit Moderation Appeal'}</span>
            </div>
            <textarea
              required
              minLength={10}
              rows={4}
              value={appealStatement}
              onChange={(e) => setAppealStatement(e.target.value)}
              placeholder={lang === 'mn' ? 'Тайлбар болон нотлох баримтаа бичнэ үү...' : 'Explain why your penalty should be reviewed...'}
              className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
            />
            <MagneticButton type="submit" className="rounded-xl px-4 py-2.5 text-xs">
              {lang === 'mn' ? 'Хүсэлт илгээх' : 'Submit Appeal'}
            </MagneticButton>
          </form>
        </InteractiveCard>
      )}

      {tab === 'staff' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {staff.map((st, idx) => (
            <InteractiveCard
              key={String(st.id)}
              delay={Math.min(idx * 0.04, 0.25)}
              className="p-4 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-3 min-w-0">
                {st.rankInfo ? (
                  <RankBadge rank={st.rankInfo as RankDefinition} lang={lang} size="md" showName={false} />
                ) : (
                  <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-[var(--nx-accent)]/15 text-[var(--nx-accent)]">
                    <UserCheck className="h-5 w-5" />
                  </div>
                )}
                <div className="min-w-0">
                  <div className="truncate font-semibold text-sm text-[var(--nx-text)]">
                    {String(st.display_name)}
                  </div>
                  <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                    <RoleBadges roles={st.customRoles as UserCustomRole[] | undefined} lang={lang} max={2} />
                    {!(st.customRoles as UserCustomRole[] | undefined)?.length && (
                      <span className="text-xs text-[var(--nx-accent)]">{String(st.role)}</span>
                    )}
                  </div>
                </div>
              </div>
              <span className="font-mono text-xs text-[var(--nx-muted)] tabular-nums shrink-0">
                {String(st.elo)} ELO
              </span>
            </InteractiveCard>
          ))}
        </div>
      )}

      {tab === 'tickets' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <InteractiveCard tilt={false} className="lg:col-span-5 p-5 h-fit">
            <form onSubmit={handleTicket} className="space-y-3">
              <div className="flex items-center gap-2 font-display text-base font-bold text-[var(--nx-text)]">
                <LifeBuoy className="h-4 w-4 text-[var(--nx-accent)]" />
                <span>{lang === 'mn' ? 'Шинэ дэмжлэгийн тикет' : 'New Support Ticket'}</span>
              </div>
              <input
                required
                value={ticketSubject}
                onChange={(e) => setTicketSubject(e.target.value)}
                placeholder={lang === 'mn' ? 'Гарчиг' : 'Subject'}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              />
              <select
                value={ticketCategory}
                onChange={(e) => setTicketCategory(e.target.value)}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] px-3 py-2 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              >
                <option value="Account">Account / Steam</option>
                <option value="Server">Server Issue</option>
                <option value="Cosmetics">Cosmetics & NEX Points</option>
                <option value="Clan">Clan Support</option>
              </select>
              <textarea
                required
                minLength={5}
                rows={4}
                value={ticketMessage}
                onChange={(e) => setTicketMessage(e.target.value)}
                placeholder={lang === 'mn' ? 'Асуудлын дэлгэрэнгүй...' : 'Describe your issue...'}
                className="w-full rounded-lg border border-[var(--nx-border)] bg-[var(--nx-surface-elevated)] p-3 text-sm text-[var(--nx-text)] focus:border-[var(--nx-accent)] focus:outline-none"
              />
              <MagneticButton type="submit" className="w-full rounded-xl py-2.5 text-xs">
                {lang === 'mn' ? 'Тикет илгээх' : 'Create Ticket'}
              </MagneticButton>
            </form>
          </InteractiveCard>

          <div className="lg:col-span-7 space-y-3">
            {!user ? (
              <InteractiveCard tilt={false} className="p-8 text-center text-sm text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Тикетүүдээ харахын тулд нэвтэрнэ үү.' : 'Sign in to view your support tickets.'}
              </InteractiveCard>
            ) : tickets.length === 0 ? (
              <InteractiveCard tilt={false} className="p-8 text-center text-sm text-[var(--nx-muted)]">
                {lang === 'mn' ? 'Нээлттэй тикет алга.' : 'No tickets submitted yet.'}
              </InteractiveCard>
            ) : (
              tickets.map((tk, idx) => (
                <InteractiveCard
                  key={tk.id}
                  delay={Math.min(idx * 0.04, 0.25)}
                  tilt={false}
                  className="p-4 flex items-center justify-between"
                >
                  <div>
                    <div className="text-xs font-semibold text-[var(--nx-accent)]">{tk.category}</div>
                    <div className="font-semibold text-sm text-[var(--nx-text)]">{tk.subject}</div>
                    <div className="text-[11px] text-[var(--nx-muted)] tabular-nums">
                      {formatUlaanbaatarDate(tk.createdAt, lang)}
                    </div>
                  </div>
                  <span className="font-mono text-xs text-[#F2CB7B]">{tk.status}</span>
                </InteractiveCard>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
