// The Flightpath picture on the dashboard: a test release drawn as a flight.
// Decorative only (hidden from screen readers). Colours come from the hero tokens.

const Plane = ({ x, y, r = 0, s = 1 }) => (
  <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
    <path d="M30 0-22-20-10 0Z" fill="#fff" />
    <path d="M30 0-10 0-22 20Z" fill="#D9D4FF" />
    <path d="M-10 0-22-20-14 0-22 20Z" fill="#A79CF5" />
  </g>
);

const STARS = [[60, 50], [150, 118], [236, 34], [318, 92], [402, 40], [470, 128], [548, 62], [642, 110], [690, 36], [96, 170], [596, 176], [28, 128]];

/** Dashboard banner. wideOnly hides the route on narrow screens, where text would sit on top of it. */
export function FlightBanner({ className = '', wideOnly = false }) {
  return (
    <svg viewBox="0 0 760 150" className={className} aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <path d="M0 160C90 112 170 134 262 104S430 92 512 114 680 76 760 94V170H0Z" fill="#8E7DF0" opacity=".28" />
      <path d="M0 160C130 132 250 146 372 126S610 112 760 130V170H0Z" fill="#1D1F52" opacity=".55" />
      <g className={wideOnly ? 'hidden xl:block' : undefined}>
        {STARS.map(([x, y], i) => <circle key={x} cx={x + 30} cy={12 + y * 0.6} r={i % 3 ? 1.1 : 1.7} fill="#fff" opacity={i % 2 ? 0.35 : 0.65} />)}
        <path d="M60 128C150 124 214 112 282 90S392 56 462 44" fill="none" stroke="#fff" strokeOpacity=".7" strokeWidth="2" strokeDasharray="2 7" strokeLinecap="round" />
        {[[150, 121.5], [282, 90], [384, 57.5]].map(([x, y]) => <circle key={x} cx={x} cy={y} r="5" fill="#fff" stroke="#5B4FE8" strokeWidth="2.5" />)}
        <Plane x={486} y={39} r={-14} s={0.8} />
      </g>
    </svg>
  );
}
