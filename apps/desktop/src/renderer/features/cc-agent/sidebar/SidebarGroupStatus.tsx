import { Activity } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { SessionLampAggregate } from '../lib/sessionLampAggregation';
import { SidebarRightStatusIndicator } from './SidebarRightStatusIndicator';

export function useGroupStatusLabel(lamp?: SessionLampAggregate) {
  const { t } = useTranslation();
  const tone = lamp?.dotTone;
  const notice = tone === 'error'
    ? t('ccAgent.sidebar.status.error')
    : tone === 'awaiting'
      ? t('ccAgent.sidebar.status.needsAttention')
      : tone === 'done' ? t('ccAgent.sidebar.status.done') : null;
  return [notice, lamp?.running && t('ccAgent.sidebar.status.running')].filter(Boolean).join(' · ');
}

export function SidebarGroupStatus({ lamp }: { lamp: SessionLampAggregate }) {
  const { t } = useTranslation();
  if (lamp.dotTone) return <SidebarRightStatusIndicator kind={lamp.dotTone} isActive={false} />;
  if (!lamp.running) return null;
  return (
    <Activity
      size={16}
      role="img"
      aria-label={t('ccAgent.sidebar.status.running')}
      data-sidebar-right-status="running"
      className="shrink-0 text-[var(--warning-accent)]"
    />
  );
}
