// The Plimsure name and logo: the safety ring on a ship's hull, with a waterline that rises into a tick.
// The only place they are drawn, so every page matches.
// Below 48 px it uses favicon.svg, a simpler drawing that stays clear at small sizes; logo.svg has the full detail.
export const LogoMark = ({ size = 32, className = '' }) => (
  <img src={size < 48 ? '/favicon.svg' : '/logo.svg'} alt="" width={size} height={size} className={`shrink-0 ${className}`} data-testid="logo-mark" />
);

/** compact: icon only. light: white text for dark pictures. large: login page size. */
export const Logo = ({ compact = false, light = false, large = false }) => (
  <span className="relative flex items-center gap-2.5">
    <LogoMark size={large ? 40 : 32} />
    {!compact && (
      <span className={`font-display font-semibold tracking-tight ${large ? 'text-base' : 'text-base'} ${light ? '' : 'text-[color:var(--heading)]'}`}>
        Plimsure
      </span>
    )}
  </span>
);
