/** The pop-up's faceted diamond: calm when idle, breathing and shimmering while listening or speaking. */
export function Gem({ size, live }: { size: number; live: boolean }) {
  return (
    <span aria-hidden className={`gem ${live ? "gem-live" : ""}`} style={{ width: size, height: size }} data-testid="gem">
      <svg viewBox="0 0 100 100">
        <defs>
          <linearGradient id="gem1" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#e9fff8" />
            <stop offset=".5" stopColor="#8ff0cf" />
            <stop offset="1" stopColor="#2f8f8a" />
          </linearGradient>
          <linearGradient id="gem2" x1="1" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#ffffff" />
            <stop offset="1" stopColor="#6fd8c0" />
          </linearGradient>
          <linearGradient id="gem3" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#5fc9ad" />
            <stop offset="1" stopColor="#1d4f63" />
          </linearGradient>
        </defs>
        <polygon points="50,6 88,34 50,96 12,34" fill="url(#gem3)" />
        <polygon points="12,34 30,14 50,6 50,34" fill="url(#gem2)" opacity=".95" />
        <polygon points="88,34 70,14 50,6 50,34" fill="url(#gem1)" />
        <polygon points="12,34 50,34 50,96" fill="#3fb39a" opacity=".85" />
        <polygon points="88,34 50,34 50,96" fill="#1f6d74" />
        <polygon points="30,34 50,34 50,60" fill="#bff7e6" opacity=".6" />
        <polyline points="12,34 88,34" stroke="#ffffff" strokeOpacity=".7" strokeWidth="1" />
        <circle cx="36" cy="20" r="2.2" fill="#fff" />
      </svg>
    </span>
  );
}
