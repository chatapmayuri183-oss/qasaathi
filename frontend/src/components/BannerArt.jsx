// The ring from the logo, large and faint, behind the dashboard's answer. Decorative only (hidden from screen readers).
// It has no tick on purpose: the checkpoints in front of it are the real results.
export function BannerArt({ className = '' }) {
  return (
    <svg viewBox="0 0 760 150" className={className} aria-hidden="true" preserveAspectRatio="xMaxYMid slice">
      <g fill="none" stroke="#A49CFF" strokeWidth="15" strokeLinecap="round" opacity=".2">
        <path d="M708 107A92 92 0 0 1 654 161M600 161A92 92 0 0 1 541 102M541 48A92 92 0 0 1 600 -11" />
        <g fill="#fff" stroke="none"><circle cx="719" cy="75" r="17" /><circle cx="627" cy="167" r="17" /><circle cx="535" cy="75" r="17" /></g>
      </g>
    </svg>
  );
}
