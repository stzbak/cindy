export function SignalMeter({ rttMs, online, neutral = false }: {
  rttMs: number | null;
  online: boolean;
  neutral?: boolean;
}) {
  if (!online) return null;
  const bars =
    rttMs == null
      ? 3
      : rttMs <= 40
        ? 4
        : rttMs <= 180
          ? 3
          : rttMs <= 400
            ? 2
            : 1;
  const activeColor =
    bars >= 3
      ? 'var(--remote-status-ready)'
      : bars === 2
        ? 'var(--warning-accent)'
        : 'var(--error-fg)';
  const geometry = [
    { x: 0, y: 7, h: 4 },
    { x: 3.8, y: 5, h: 6 },
    { x: 7.6, y: 2.5, h: 8.5 },
    { x: 11.4, y: 0, h: 11 },
  ] as const;

  return (
    <svg width={14} height={11} viewBox="0 0 14 11" aria-hidden className="shrink-0">
      {geometry.map((bar, index) => (
        <rect
          key={bar.x}
          x={bar.x}
          y={bar.y}
          width={2.4}
          height={bar.h}
          rx={1}
          fill={neutral ? 'var(--text-tertiary)' : index < bars ? activeColor : 'var(--border-default)'}
        />
      ))}
    </svg>
  );
}
