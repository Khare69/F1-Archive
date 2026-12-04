import React, { useId } from 'react';
import {
  getConstructorIdentity,
  type ConstructorIdentity,
  type CrestPattern,
} from '../FallbackImage/constructorEmblems';

export interface ConstructorCrestMarkProps {
  identity?: ConstructorIdentity;
  teamIdOrName?: string;
  className?: string;
  isDecorative?: boolean;
}

function renderTeamGeometry(
  identity: ConstructorIdentity,
  uid: string
): React.ReactNode {
  const { teamId, primaryColor, secondaryColor, accentColor = '#FFFFFF', pattern } = identity;

  switch (teamId) {
    case 'ferrari':
      return (
        <g>
          <path
            d="M8 6 H32 V21 C32 29 20 35 20 35 C20 35 8 29 8 21 Z"
            fill={`url(#${uid}-grad)`}
            stroke={secondaryColor}
            strokeWidth="1.5"
          />
          <path d="M16 7 H19 V33.5 L16 32 Z" fill={secondaryColor} opacity="0.92" />
          <path d="M21 7 H24 V32 L21 33.5 Z" fill={accentColor} opacity="0.85" />
          <path d="M12 17 L20 11 L28 17" fill="none" stroke="#111622" strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );

    case 'mclaren':
      return (
        <g>
          <polygon
            points="6,12 34,8 30,28 10,33"
            fill="#141821"
            stroke="rgba(255,255,255,0.22)"
            strokeWidth="1.2"
          />
          <path
            d="M9 27 C14 14 23 11 33 11 C27 16 20 22 14 29 Z"
            fill={primaryColor}
          />
          <path
            d="M15 29 C20 22 25 18 32 16 L28 26 Z"
            fill={secondaryColor}
            opacity="0.9"
          />
        </g>
      );

    case 'redbull':
      return (
        <g>
          <polygon
            points="20,4 34,13 30,32 10,32 6,13"
            fill="#121A2E"
            stroke={primaryColor}
            strokeWidth="1.6"
          />
          <path d="M9 17 L20 11 L31 17 L26 21 L20 17 L14 21 Z" fill={secondaryColor} />
          <circle cx="20" cy="24" r="4.2" fill={accentColor} />
          <path d="M12 29 H28" stroke={primaryColor} strokeWidth="2" strokeLinecap="round" />
        </g>
      );

    case 'mercedes':
      return (
        <g>
          <circle cx="20" cy="20" r="15" fill="#131720" stroke={primaryColor} strokeWidth="1.8" />
          <circle cx="20" cy="20" r="11.5" fill="none" stroke={secondaryColor} strokeWidth="1" opacity="0.7" />
          <path
            d="M20 6 L22.2 18.2 L32.5 26.8 L20 22.2 L7.5 26.8 L17.8 18.2 Z"
            fill={primaryColor}
          />
          <circle cx="20" cy="20" r="3" fill={secondaryColor} />
        </g>
      );

    case 'astonmartin':
      return (
        <g>
          <path
            d="M5 13 L20 8 L35 13 L30 28 L20 34 L10 28 Z"
            fill={`url(#${uid}-grad)`}
            stroke={secondaryColor}
            strokeWidth="1.4"
          />
          <path d="M8 16 H32 M11 21 H29 M14 26 H26" stroke={secondaryColor} strokeWidth="1.8" strokeLinecap="round" />
        </g>
      );

    case 'alpine':
      return (
        <g>
          <rect x="6" y="7" width="28" height="26" rx="5" fill="#101829" stroke={primaryColor} strokeWidth="1.5" />
          <polygon points="10,29 18,11 23,11 15,29" fill={primaryColor} />
          <polygon points="19,29 27,11 32,11 24,29" fill={secondaryColor} />
        </g>
      );

    case 'williams':
      return (
        <g>
          <path
            d="M8 7 H32 V22 L20 34 L8 22 Z"
            fill="#0A1B3D"
            stroke={primaryColor}
            strokeWidth="1.6"
          />
          <polyline points="12,14 20,23 28,14" fill="none" stroke={accentColor} strokeWidth="2.6" strokeLinejoin="round" />
          <polyline points="12,20 20,29 28,20" fill="none" stroke={primaryColor} strokeWidth="2.4" strokeLinejoin="round" />
        </g>
      );

    case 'rb':
      return (
        <g>
          <polygon points="20,4 35,20 20,36 5,20" fill="#111C38" stroke={primaryColor} strokeWidth="1.6" />
          <path d="M12 17 L20 10 L28 17 L20 21 Z" fill={secondaryColor} />
          <path d="M12 24 L20 20 L28 24 L20 30 Z" fill={accentColor} />
        </g>
      );

    case 'sauber':
      return (
        <g>
          <polygon points="13,6 27,6 34,13 34,27 27,34 13,34 6,27 6,13" fill="#11161F" stroke={primaryColor} strokeWidth="1.6" />
          <path d="M12 14 H28 M12 20 H28 M12 26 H28" stroke={primaryColor} strokeWidth="2.2" />
          <path d="M20 9 V31" stroke={accentColor} strokeWidth="1.6" opacity="0.7" />
        </g>
      );

    case 'haas':
      return (
        <g>
          <rect x="6" y="6" width="28" height="28" rx="6" fill="#181C24" stroke={primaryColor} strokeWidth="1.6" />
          <path d="M13 11 V29 M27 11 V29 M13 20 H27" stroke={secondaryColor} strokeWidth="3.6" strokeLinecap="square" />
        </g>
      );

    case 'audi':
      return (
        <g>
          <polygon points="8,9 32,9 35,20 32,31 8,31 5,20" fill="#14161D" stroke={secondaryColor} strokeWidth="1.5" />
          <polygon points="11,26 17,13 21,13 15,26" fill={primaryColor} />
          <polygon points="18,26 24,13 28,13 22,26" fill={secondaryColor} />
          <rect x="26" y="13" width="4" height="13" fill={primaryColor} opacity="0.9" />
        </g>
      );

    case 'cadillac':
      return (
        <g>
          <polygon points="20,5 33,12 31,28 20,35 9,28 7,12" fill="#141822" stroke={secondaryColor} strokeWidth="1.6" />
          <rect x="11" y="13" width="18" height="4" fill={secondaryColor} />
          <rect x="11" y="18.5" width="18" height="4" fill="#2563EB" />
          <rect x="11" y="24" width="18" height="4" fill="#DC2626" />
        </g>
      );

    default:
      return renderPatternFallback(pattern, primaryColor, secondaryColor, uid);
  }
}

function renderPatternFallback(
  pattern: CrestPattern,
  primary: string,
  secondary: string,
  uid: string
): React.ReactNode {
  switch (pattern) {
    case 'heritage-roundel':
      return (
        <g>
          <circle cx="20" cy="20" r="14" fill={`url(#${uid}-grad)`} stroke={secondary} strokeWidth="2" />
          <circle cx="20" cy="20" r="8" fill="none" stroke="rgba(255,255,255,0.75)" strokeWidth="1.5" />
          <line x1="20" y1="7" x2="20" y2="33" stroke={secondary} strokeWidth="1.6" opacity="0.85" />
        </g>
      );

    case 'racing-stripes':
      return (
        <g>
          <rect x="6" y="7" width="28" height="26" rx="6" fill={`url(#${uid}-grad)`} stroke="rgba(255,255,255,0.28)" strokeWidth="1.3" />
          <polygon points="12,33 17,7 22,7 17,33" fill={secondary} opacity="0.92" />
          <polygon points="20,33 25,7 29,7 24,33" fill={secondary} opacity="0.55" />
        </g>
      );

    case 'chevron':
      return (
        <g>
          <polygon points="20,5 34,14 29,34 11,34 6,14" fill={`url(#${uid}-grad)`} stroke="rgba(255,255,255,0.28)" strokeWidth="1.3" />
          <polyline points="11,21 20,13 29,21" fill="none" stroke={secondary} strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
          <polyline points="13,27 20,20 27,27" fill="none" stroke={secondary} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
        </g>
      );

    case 'wings':
    case 'apex-wing':
      return (
        <g>
          <path d="M5 14 L20 9 L35 14 L29 29 L20 34 L11 29 Z" fill={`url(#${uid}-grad)`} stroke="rgba(255,255,255,0.3)" strokeWidth="1.3" />
          <path d="M9 18 H31 M12 24 H28" stroke={secondary} strokeWidth="2.2" strokeLinecap="round" />
        </g>
      );

    default:
      return (
        <g>
          <path d="M8 6 H32 V21 C32 29 20 35 20 35 C20 35 8 29 8 21 Z" fill={`url(#${uid}-grad)`} stroke={secondary} strokeWidth="1.5" />
          <path d="M14 14 L26 26 M26 14 L14 26" stroke={secondary} strokeWidth="2.2" strokeLinecap="round" opacity="0.85" />
        </g>
      );
  }
}

export const ConstructorCrestMark: React.FC<ConstructorCrestMarkProps> = ({
  identity,
  teamIdOrName,
  className = 'w-5 h-5',
  isDecorative = false,
}) => {
  const uid = useId().replace(/:/g, '_');
  const resolved = identity ?? getConstructorIdentity(teamIdOrName);

  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox="0 0 40 40"
      className={`constructor-crest-mark ${className}`}
      data-team-crest={resolved.teamId}
      data-crest-pattern={resolved.pattern}
      role={isDecorative ? undefined : 'img'}
      aria-label={isDecorative ? undefined : `${resolved.name} Crest`}
      aria-hidden={isDecorative ? 'true' : undefined}
    >
      <defs>
        <linearGradient id={`${uid}-grad`} x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stopColor={resolved.primaryColor} />
          <stop offset="100%" stopColor="#0D1119" />
        </linearGradient>
      </defs>
      {renderTeamGeometry(resolved, uid)}
    </svg>
  );
};
