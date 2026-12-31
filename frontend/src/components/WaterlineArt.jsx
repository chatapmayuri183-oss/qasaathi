// The water behind the dashboard's answer. Decorative only (hidden from screen readers): the checkpoints in front of it are the real results.
export function WaterlineBanner({ className = '' }) {
  return (
    <svg viewBox="0 0 760 150" className={className} aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <path d="M0 160C70 128 130 118 200 112S330 100 400 112 530 124 600 112 700 100 760 110V170H0Z" fill="#8E7DF0" opacity=".26" />
      <path d="M0 164C80 142 150 138 230 132S380 122 460 132 620 142 760 128V170H0Z" fill="#1D1F52" opacity=".55" />
    </svg>
  );
}
