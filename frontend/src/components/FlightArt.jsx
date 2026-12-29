// The Flightpath picture: a test release drawn as a flight from requirement to report.
// Decorative only (hidden from screen readers). Colours come from the hero tokens.

const Plane = ({ x, y, r = 0, s = 1 }) => (
  <g transform={`translate(${x} ${y}) rotate(${r}) scale(${s})`}>
    <path d="M30 0-22-20-10 0Z" fill="#fff" />
    <path d="M30 0-10 0-22 20Z" fill="#D9D4FF" />
    <path d="M-10 0-22-20-14 0-22 20Z" fill="#A79CF5" />
  </g>
);

const STARS = [[60, 50], [150, 118], [236, 34], [318, 92], [402, 40], [470, 128], [548, 62], [642, 110], [690, 36], [96, 170], [596, 176], [28, 128]];

/** Login panel: the whole route, with a named stop for each stage of testing. */
export function FlightRoute({ className = '', labels = true }) {
  const stops = [[74, 330, 'Requirement'], [214, 286, 'Test case'], [346, 214, 'Run'], [466, 142, 'Bug fixed']];
  return (
    <svg viewBox="0 0 720 420" className={className} aria-hidden="true" preserveAspectRatio="xMidYMid slice">
      <defs>
        <linearGradient id="fr-far" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#8E7DF0" stopOpacity=".55" /><stop offset="1" stopColor="#5B4FE8" stopOpacity=".15" /></linearGradient>
        <linearGradient id="fr-mid" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4A41BE" /><stop offset="1" stopColor="#332C93" /></linearGradient>
        <linearGradient id="fr-near" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#272466" /><stop offset="1" stopColor="#171A42" /></linearGradient>
      </defs>
      {STARS.map(([x, y], i) => <circle key={x} cx={x} cy={y} r={i % 3 ? 1.4 : 2.2} fill="#fff" opacity={i % 2 ? 0.45 : 0.75} />)}
      <circle cx="596" cy="196" r="58" fill="#C9C1FF" /><path d="M596 138a58 58 0 0 1 0 116c26-14 42-34 42-58s-16-44-42-58Z" fill="#A99DF6" />
      <path d="M0 330C70 292 128 300 190 262S318 236 384 270 520 214 590 250 690 252 720 236V420H0Z" fill="url(#fr-far)" />
      <path d="M0 372C90 330 150 352 232 326S388 304 452 336 610 286 720 330V420H0Z" fill="url(#fr-mid)" />
      <path d="M0 404C110 366 210 392 318 374S560 352 720 384V420H0Z" fill="url(#fr-near)" />
      <path d="M74 330C130 318 168 308 214 286S300 244 346 214 420 164 466 142 552 104 606 78" fill="none" stroke="#fff" strokeOpacity=".85" strokeWidth="2.5" strokeDasharray="2 9" strokeLinecap="round" />
      {stops.map(([x, y, text]) => (
        <g key={text}>
          <circle cx={x} cy={y} r="13" fill="#fff" />
          <path d={`M${x - 5} ${y + 0.5}l3.6 3.6 6.6-7.4`} fill="none" stroke="#1F8F64" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          {labels && <text x={x} y={y - 23} textAnchor="middle" fill="#fff" fontSize="15" fontWeight="500">{text}</text>}
        </g>
      ))}
      <Plane x={636} y={64} r={-26} s={1.25} />
    </svg>
  );
}

/** The same sky in a wide strip. wideOnly hides the route on narrow screens, where text would sit on top of it. */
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
