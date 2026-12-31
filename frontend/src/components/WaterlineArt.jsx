// The Waterline picture on the dashboard: the mark painted on a ship's hull (ring and line) above the water.
// Decorative only (hidden from screen readers). It has no tick on purpose: the picture is always the same, so a tick
// here would say "passed" even when tests fail. The pass rate beside it is the real result.

/** Dashboard banner. wideOnly hides the mark on narrow screens, where text would sit on top of it. */
export function WaterlineBanner({ className = '', wideOnly = false }) {
  return (
    <svg viewBox="0 0 760 150" className={className} aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <path d="M0 160C70 128 130 118 200 112S330 100 400 112 530 124 600 112 700 100 760 110V170H0Z" fill="#8E7DF0" opacity=".26" />
      <path d="M0 164C80 142 150 138 230 132S380 122 460 132 620 142 760 128V170H0Z" fill="#1D1F52" opacity=".55" />
      <g className={wideOnly ? 'hidden xl:block' : undefined} fill="none" strokeWidth="5" strokeLinecap="round">
        <circle cx="330" cy="62" r="25" stroke="#fff" />
        <path d="M290 62H370" stroke="var(--mint, #7BE8B5)" />
      </g>
    </svg>
  );
}
