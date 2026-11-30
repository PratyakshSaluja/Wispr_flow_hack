export type IconName =
  | 'cart'
  | 'phone'
  | 'truck'
  | 'clock'
  | 'undo'
  | 'box'
  | 'bag'
  | 'card'
  | 'send'
  | 'sheet'
  | 'chat'
  | 'spark'
  | 'mic'
  | 'ear'
  | 'report';

/** Single-line stroke icons on a 24-grid, inheriting `color` via currentColor. */
export function Icon({ name, size = 22 }: { name: IconName; size?: number }) {
  const common = {
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.9,
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
    'aria-hidden': true,
  };

  switch (name) {
    case 'cart':
      return (
        <svg {...common}>
          <circle cx="9" cy="20" r="1.4" />
          <circle cx="18" cy="20" r="1.4" />
          <path d="M2 3h2.2l2.1 12.4a1.6 1.6 0 0 0 1.6 1.3h8.6a1.6 1.6 0 0 0 1.6-1.3L21 7H5" />
        </svg>
      );
    case 'phone':
      return (
        <svg {...common}>
          <rect x="6.5" y="2.5" width="11" height="19" rx="2.6" />
          <path d="M10.5 18.5h3" />
        </svg>
      );
    case 'truck':
      return (
        <svg {...common}>
          <path d="M2 6.5h11v9H2zM13 9.5h4l3 3v3h-7z" />
          <circle cx="6.5" cy="17.5" r="1.6" />
          <circle cx="17" cy="17.5" r="1.6" />
        </svg>
      );
    case 'clock':
      return (
        <svg {...common}>
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7.5V12l3 2" />
        </svg>
      );
    case 'undo':
      return (
        <svg {...common}>
          <path d="M9 14 4 9l5-5" />
          <path d="M4 9h11a5 5 0 0 1 0 10H8" />
        </svg>
      );
    case 'box':
      return (
        <svg {...common}>
          <path d="M3.5 7.5 12 3l8.5 4.5v9L12 21l-8.5-4.5z" />
          <path d="M3.5 7.5 12 12l8.5-4.5M12 12v9" />
        </svg>
      );
    case 'bag':
      return (
        <svg {...common}>
          <path d="M6 2 3.8 6.2V20a2 2 0 0 0 2 2h12.4a2 2 0 0 0 2-2V6.2L18 2z" />
          <path d="M3.8 6.2h16.4" />
          <path d="M16 10a4 4 0 0 1-8 0" />
        </svg>
      );
    case 'card':
      return (
        <svg {...common}>
          <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
          <path d="M2.5 10h19" />
        </svg>
      );
    case 'send':
      return (
        <svg {...common}>
          <path d="m21.5 2.5-7 19-4-8.5-8.5-4z" />
          <path d="M21.5 2.5 10.5 13" />
        </svg>
      );
    case 'sheet':
      return (
        <svg {...common}>
          <rect x="3.5" y="3.5" width="17" height="17" rx="2.2" />
          <path d="M3.5 9.5h17M3.5 15h17M9.5 3.5v17" />
        </svg>
      );
    case 'chat':
      return (
        <svg {...common}>
          <path d="M21 11.4a8.2 8.2 0 0 1-.9 3.7 8.3 8.3 0 0 1-7.4 4.6 8.2 8.2 0 0 1-3.7-.9L3 20.5l1.7-5.6a8.2 8.2 0 0 1-.9-3.7 8.3 8.3 0 0 1 4.6-7.4 8.2 8.2 0 0 1 3.7-.9h.5a8.3 8.3 0 0 1 7.8 7.8z" />
        </svg>
      );
    case 'spark':
      return (
        <svg {...common}>
          <path d="M12 3.2 13.9 9l5.8 1.9-5.8 1.9L12 18.6l-1.9-5.8L4.3 11 10.1 9z" />
          <path d="M18.5 3.5v3M17 5h3" />
        </svg>
      );
    case 'mic':
      return (
        <svg {...common}>
          <rect x="9" y="2.5" width="6" height="12" rx="3" />
          <path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3.5M8.5 21.5h7" />
        </svg>
      );
    case 'ear':
      return (
        <svg {...common}>
          <path d="M6.5 9.5a5.5 5.5 0 1 1 11 0c0 2.6-1.8 3.6-2.8 4.8-.9 1.1-.7 2.2-1.4 3.2a2.8 2.8 0 0 1-5-1.4" />
          <path d="M9.6 9.6a2.4 2.4 0 0 1 4.8 0" />
        </svg>
      );
    case 'report':
      return (
        <svg {...common}>
          <path d="M4 20.5h16M7 17v-5M12 17V6.5M17 17v-8.5" />
        </svg>
      );
  }
}
