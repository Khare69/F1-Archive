import React, { useEffect, useState } from 'react';
import { getDriverById } from '../../data/dataService';
import { useDriverPortrait } from '../../services/driverPortraitClient';
import { DriverHelmetAvatar } from '../FallbackImage/DriverHelmetAvatar';

export type DriverAvatarSize = 'xs' | 'sm' | 'md' | 'lg' | 'xl';

export interface DriverAvatarProps {
  driverId?: string;
  driverName: string;
  driverCode?: string | null;
  teamColor?: string;
  size?: DriverAvatarSize;
  className?: string;
  allowLiveLookup?: boolean;
}

const SIZE_CLASSES: Record<DriverAvatarSize, string> = {
  xs: 'w-6 h-6',
  sm: 'w-8 h-8',
  md: 'w-12 h-12',
  lg: 'w-24 h-24',
  xl: 'w-32 h-32 sm:w-40 sm:h-40',
};

export const DriverAvatar: React.FC<DriverAvatarProps> = ({
  driverId,
  driverName,
  driverCode,
  teamColor = '#00D2FF',
  size = 'md',
  className = '',
  allowLiveLookup = false,
}) => {
  const [hasError, setHasError] = useState(false);

  const entry = useDriverPortrait({
    driverId,
    driverName,
    driverCode,
    enableLiveFallback: allowLiveLookup,
  });

  const portraitUrl = entry?.url ?? null;

  useEffect(() => {
    setHasError(false);
  }, [portraitUrl, driverId, driverName]);

  const driverMeta = getDriverById(driverId || driverCode || driverName);
  const effectiveCode =
    driverCode ||
    driverMeta?.code ||
    driverName
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .slice(0, 3)
      .join('')
      .toUpperCase() ||
    'DRV';

  return (
    <div
      className={`relative shrink-0 rounded-[4px] border border-white/10 bg-[#181D28] overflow-hidden ${SIZE_CLASSES[size]} ${className}`}
      style={{
        borderBottom: `2px solid ${teamColor}`,
        borderLeft: `2px solid ${teamColor}`,
      }}
      data-testid="driver-avatar"
    >
      {portraitUrl && !hasError ? (
        <img
          src={portraitUrl}
          alt={driverName}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setHasError(true)}
          className="w-full h-full object-cover object-top"
        />
      ) : (
        <DriverHelmetAvatar
          accentColor={teamColor}
          driverCode={effectiveCode}
          driverNumber={driverMeta?.number}
          championships={driverMeta?.championships}
          alt={driverName}
          className="w-full h-full"
        />
      )}
    </div>
  );
};

export default DriverAvatar;
