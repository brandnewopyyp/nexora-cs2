import { useState } from 'react';
import type { FormEvent } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { ShieldCheck, X, KeyRound } from 'lucide-react';
import { useNexora } from '../../context/NexoraContext';
import { MagneticButton, SPRING_SNAPPY } from '../ui/MotionPrimitives';
import { SteamIcon } from '../ui/SteamIcon';

export function AuthModal() {
  const {
    authModalOpen,
    setAuthModalOpen,
    adminClaimed,
    steamApiConfigured,
    apiFetch,
    setSessionToken,
    refreshData,
    lang,
    showToast,
  } = useNexora();

  const reduceMotion = useReducedMotion();
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('Temuujin');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSteamOpenId = async () => {
    setError(null);
    try {
      const { url } = await apiFetch<{ url: string }>('/api/auth/steam/url');
      const popup = window.open(url, 'steam_openid', 'width=680,height=720');
      if (!popup) {
        setError(
          lang === 'mn'
            ? 'Popup цонх хаагдсан байна. Хөтөчийн popup зөвшөөрлийг идэвхжүүлнэ үү.'
            : 'Popup blocked. Please allow popups to sign in via Steam OpenID.'
        );
      }
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const handleStaffAuth = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const endpoint = adminClaimed ? '/api/auth/admin-login' : '/api/auth/admin-claim';
      const body = adminClaimed ? { password } : { password, displayName };
      const res = await apiFetch<{ token: string }>(endpoint, {
        method: 'POST',
        body: JSON.stringify(body),
      });
      setSessionToken(res.token);
      await refreshData();
      setAuthModalOpen(false);
      setPassword('');
      showToast(
        adminClaimed
          ? lang === 'mn'
            ? 'Удирдлагын эрхээр нэвтэрлээ'
            : 'Signed in as Owner'
          : lang === 'mn'
          ? 'Анхдагч эзэмшигчийн нууц үг амжилттай тохируулагдлаа'
          : 'Owner access claimed successfully'
      );
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AnimatePresence>
      {authModalOpen && (
        <motion.div
          initial={reduceMotion ? false : { opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={reduceMotion ? undefined : { opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={() => setAuthModalOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 p-4"
        >
          <motion.div
            initial={reduceMotion ? false : { opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? undefined : { opacity: 0, y: 12, scale: 0.96 }}
            transition={SPRING_SNAPPY}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-md rounded-2xl border border-white/15 nx-glass-overlay p-6 shadow-[0_24px_60px_-15px_rgba(0,0,0,0.9)]"
          >
            <button
              type="button"
              onClick={() => setAuthModalOpen(false)}
              className="absolute top-4 right-4 rounded-lg p-1.5 text-[var(--nx-muted)] hover:bg-white/10 hover:text-white transition-colors"
              aria-label="Close"
            >
              <X className="h-4 w-4" />
            </button>

            <h2 className="font-display text-lg font-bold text-white">
              {lang === 'mn' ? 'NEXORA CS2 — Баталгаажуулалт' : 'NEXORA CS2 — Sign In'}
            </h2>
            <p className="mt-1 text-xs text-[var(--nx-muted)]">
              {lang === 'mn'
                ? 'Албан ёсны Steam OpenID 2.0 эсвэл админ баталгаажуулалтаар нэвтэрнэ үү.'
                : 'Authenticate via official Steam OpenID 2.0 or Owner staff credentials.'}
            </p>

            {/* Official Steam OpenID Section */}
            <div className="mt-5 rounded-xl border border-white/12 nx-glass-elevated p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-white">Steam OpenID 2.0</span>
                <span className="text-xs text-[var(--nx-muted)]">
                  {steamApiConfigured
                    ? lang === 'mn'
                      ? 'Web API идэвхтэй'
                      : 'Web API Active'
                    : lang === 'mn'
                    ? 'Зөвхөн SteamID64'
                    : 'OpenID Only'}
                </span>
              </div>
              <p className="mt-1.5 text-xs text-[var(--nx-muted)] leading-relaxed">
                {lang === 'mn'
                  ? 'Бид таны Steam нууц үгийг хэзээ ч асуухгүй. Албан ёсны steamcommunity.com руу шилжиж баталгаажуулна.'
                  : 'Redirects directly to steamcommunity.com. NEXORA never collects Steam passwords.'}
              </p>
              <MagneticButton
                variant="steam"
                onClick={handleSteamOpenId}
                className="mt-3 w-full rounded-lg px-4 py-2.5 text-sm"
              >
                <SteamIcon className="h-4 w-4 text-[#66C0F4]" />
                <span>{lang === 'mn' ? 'Steam-ээр нэвтрэх' : 'Continue with Steam'}</span>
              </MagneticButton>
            </div>

            {/* First-Run Owner Setup / Staff Login */}
            <form onSubmit={handleStaffAuth} className="mt-4 rounded-xl border border-white/10 bg-[#141720] p-4">
              <div className="flex items-center gap-2">
                <KeyRound className="h-4 w-4 text-[var(--nx-accent)]" />
                <span className="text-sm font-semibold text-white">
                  {adminClaimed
                    ? lang === 'mn'
                      ? 'Эзэмшигч / Админ нэвтрэх'
                      : 'Owner / Staff Sign In'
                    : lang === 'mn'
                    ? 'Анхны Админ нууц үг үүсгэх'
                    : 'First-Run Owner Setup'}
                </span>
              </div>
              <p className="mt-1 text-xs text-[var(--nx-muted)]">
                {adminClaimed
                  ? lang === 'mn'
                    ? 'Сервер дээр тохируулсан админ нууц үгээ оруулна уу.'
                    : 'Enter your claimed Owner passcode to unlock RBAC tools.'
                  : lang === 'mn'
                  ? 'Шинэ админ нууц үг (8+ тэмдэгт) үүсгэж удирдлагын самбарыг нээнэ үү.'
                  : 'Set an initial Owner password (8+ chars) to claim this workspace.'}
              </p>

              {!adminClaimed && (
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder={lang === 'mn' ? 'Харагдах нэр' : 'Display name'}
                  className="mt-3 w-full rounded-lg border border-white/10 bg-[#0A0C11] px-3 py-2 text-sm text-white focus:border-[var(--nx-accent)] focus:outline-none"
                />
              )}

              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={adminClaimed ? 1 : 8}
                placeholder={lang === 'mn' ? 'Админ нууц үг' : 'Owner passcode'}
                className="mt-2.5 w-full rounded-lg border border-white/10 bg-[#0A0C11] px-3 py-2 text-sm text-white focus:border-[var(--nx-accent)] focus:outline-none"
              />

              {error && <p className="mt-2 text-xs text-[#F05252]">{error}</p>}

              <MagneticButton
                type="submit"
                disabled={loading}
                className="mt-3 w-full rounded-lg px-4 py-2 text-sm"
              >
                <ShieldCheck className="h-4 w-4" />
                <span>
                  {loading
                    ? '...'
                    : adminClaimed
                    ? lang === 'mn'
                      ? 'Нэвтрэх'
                      : 'Sign In'
                    : lang === 'mn'
                    ? 'Эзэмшигчийн эрх авах'
                    : 'Claim Owner Access'}
                </span>
              </MagneticButton>
            </form>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
