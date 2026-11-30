import { useId } from 'react';

/**
 * The "fanned tiles" brik mark — three overlapping rounded tiles fanned out like
 * a hand of cards: purple (megaphone) tilted left, dark navy (phone) upright
 * behind, brand-indigo (cart) tilted right in front. Used small in the nav/footer
 * and enlarged as the floating hero graphic.
 */
export function BrikMark({ size = 30, className }: { size?: number; className?: string }) {
  const uid = useId().replace(/:/g, '');
  const purple = `p${uid}`;
  const indigo = `i${uid}`;
  const height = (size * 56) / 60;
  return (
    <svg
      width={size}
      height={height}
      viewBox="0 0 60 56"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={purple} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#9366F7" />
          <stop offset="1" stopColor="#6C3AD6" />
        </linearGradient>
        <linearGradient id={indigo} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#6A5CF2" />
          <stop offset="1" stopColor="#4B39DD" />
        </linearGradient>
      </defs>

      {/* back-left · purple · megaphone (tilted left) */}
      <g transform="translate(23 34) rotate(-17)">
        <rect x="-13" y="-13" width="26" height="26" rx="7.5" fill={`url(#${purple})`} />
        <g
          transform="translate(-7 -7) scale(.583)"
          stroke="#fff"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="m3 11 15-4.5v12L3 14v-3z" />
          <path d="M10.4 15.6a2.4 2.4 0 0 1-4.5-.9" />
        </g>
      </g>

      {/* middle · dark navy · phone (upright) */}
      <g transform="translate(31 29) rotate(-3)">
        <rect x="-13" y="-13" width="26" height="26" rx="7.5" fill="#2E2A6B" />
        <g
          transform="translate(-7 -7) scale(.583)"
          stroke="#fff"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="6.5" y="2.5" width="11" height="19" rx="2.6" />
          <path d="M10.5 18.5h3" />
        </g>
      </g>

      {/* front-right · brand indigo · cart (tilted right) */}
      <g transform="translate(40 34) rotate(16)">
        <rect x="-13" y="-13" width="26" height="26" rx="7.5" fill={`url(#${indigo})`} />
        <g
          transform="translate(-7 -7) scale(.583)"
          stroke="#fff"
          strokeWidth="2.5"
          fill="none"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="9" cy="20" r="1.3" />
          <circle cx="18" cy="20" r="1.3" />
          <path d="M2.5 3.5h2.6L7 15h11l2-8H6" />
        </g>
      </g>
    </svg>
  );
}

/** The real Brik wordmark (mark + lowercase "brik") with a small Voice tag for this prototype. */
export function Wordmark({ size = 26 }: { size?: number }) {
  return (
    <span className="wordmark">
      <BrikMark size={size} />
      <span className="wordmark-text">brik</span>
      <span className="wordmark-tag">Voice</span>
    </span>
  );
}
