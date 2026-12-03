export function SteamIcon({ className = 'h-4 w-4' }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="1.65" opacity="0.28" />
      <path
        d="M12 2a10 10 0 0 0-9.66 7.42l4.86 2.01a3.25 3.25 0 0 1 2.2-.68l2.22-3.22v-.05a4.2 4.2 0 1 1 4.2 4.2h-.1l-3.16 2.26a3.26 3.26 0 0 1-5.82 2.13L2.88 14.5A10 10 0 1 0 12 2Z"
        fill="currentColor"
      />
      <circle cx="15.8" cy="8.5" r="2.1" fill="#0D1520" />
      <circle cx="15.8" cy="8.5" r="1.25" fill="currentColor" />
      <circle cx="8.9" cy="14.7" r="1.4" fill="#0D1520" />
    </svg>
  );
}
