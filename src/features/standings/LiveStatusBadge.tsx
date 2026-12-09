import React from 'react';

interface LiveStatusBadgeProps {
  source: 'live' | 'cached' | 'fallback' | 'offline';
  updatedAt: number;
  isFetching?: boolean;
  seasonLabel?: string;
  compact?: boolean;
}

export const LiveStatusBadge: React.FC<LiveStatusBadgeProps> = ({
  source,
  updatedAt,
  isFetching = false,
  seasonLabel,
  compact = false,
}) => {
  const formattedTime = React.useMemo(() => {
    if (!updatedAt) return 'Just now';
    try {
      const d = new Date(updatedAt);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    } catch {
      return 'Recent';
    }
  }, [updatedAt]);

  const sourceMeta = React.useMemo(() => {
    switch (source) {
      case 'live':
        return {
          label: 'LIVE JOLPICA REST FEED',
          color: '#00E701',
          bg: 'rgba(0, 231, 1, 0.12)',
          border: 'rgba(0, 231, 1, 0.35)',
          icon: '⚡'
        };
      case 'cached':
        return {
          label: 'OFFLINE CACHE (PERSISTED)',
          color: '#FFB300',
          bg: 'rgba(255, 179, 0, 0.12)',
          border: 'rgba(255, 179, 0, 0.35)',
          icon: '📦'
        };
      case 'offline':
        return {
          label: 'OFFLINE // NO ARCHIVE SNAPSHOT',
          color: '#F87171',
          bg: 'rgba(239, 68, 68, 0.12)',
          border: 'rgba(239, 68, 68, 0.35)',
          icon: '⚠️'
        };
      case 'fallback':
      default:
        return {
          label: seasonLabel ? `ARCHIVE SNAPSHOT (${seasonLabel})` : 'F1DB ARCHIVE SNAPSHOT',
          color: '#00D2FF',
          bg: 'rgba(0, 210, 255, 0.12)',
          border: 'rgba(0, 210, 255, 0.35)',
          icon: '🔒'
        };
    }
  }, [source, seasonLabel]);

  if (compact) {
    return (
      <span
        className="inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider"
        style={{
          backgroundColor: sourceMeta.bg,
          borderColor: sourceMeta.border,
          color: sourceMeta.color,
        }}
        title={`Updated ${formattedTime}`}
      >
        <span>{source === 'live' ? 'LIVE' : source === 'fallback' ? 'ARCHIVE' : source.toUpperCase()}</span>
      </span>
    );
  }

  return (
    <div className="live-status-container">
      <div
        className="live-status-pill telemetry"
        style={{
          backgroundColor: sourceMeta.bg,
          borderColor: sourceMeta.border,
          color: sourceMeta.color
        }}
      >
        <span className="source-icon">{sourceMeta.icon}</span>
        <span className="source-label">{sourceMeta.label}</span>
        <span className="timestamp-separator">•</span>
        <span className="source-timestamp">Data as of {formattedTime}</span>
        {isFetching && <span className="fetching-indicator">⟳ Syncing...</span>}
      </div>

      {source === 'fallback' && (
        <div className="fallback-banner telemetry" role="status">
          <span>
            ⚠️ Live Jolpica API currently unreachable — displaying verified F1DB archive records
            {seasonLabel ? ` (${seasonLabel})` : ''}.
          </span>
        </div>
      )}

      {source === 'offline' && (
        <div className="fallback-banner telemetry" role="status">
          <span>⚠️ Live Jolpica API and local archive snapshot are unavailable offline.</span>
        </div>
      )}
    </div>
  );
};
