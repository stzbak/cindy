import { createContext, useContext, useSyncExternalStore, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, WifiOff } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Tip } from '@/components/ui/tooltip';
import { useDeviceLinkDeviceList } from '@/features/device-link/useDeviceLinkDeviceList';
import { unresponsiveDevicesStore } from '@/features/device-link/unresponsiveDevicesStore';
import { untrustedTransportDevicesStore } from '@/features/device-link/untrustedTransportDevicesStore';
import { derivePeerNode } from '@/features/remote-connection-v2/topologyModel';
import { formatRtt, pathLabel } from '@/features/remote-connection-v2/topologyPresentation';
import { usePeerLinks, type PeerLinksState } from '@/features/remote-connection-v2/usePeerLinks';
import { LinkedDeviceIcon } from '@/features/remote-device/LinkedDeviceIcon';
import { SignalMeter } from '@/features/remote-device/SignalMeter';
import { cn } from '@/lib/utils';
import type { SessionLampAggregate } from '../lib/sessionLampAggregation';
import { SidebarGroupStatus, useGroupStatusLabel } from './SidebarGroupStatus';

const PeerLinks = createContext<PeerLinksState | null>(null);

export function SidebarDeviceList({ active, children }: { active: boolean; children: ReactNode }) {
  const snapshot = usePeerLinks(active, 'sidebar');
  return (
    <PeerLinks.Provider value={snapshot}>
      <div className="flex flex-col gap-1">{children}</div>
    </PeerLinks.Provider>
  );
}

function useSidebarConnection(deviceId: string | null, online: boolean) {
  const { t } = useTranslation();
  const snapshot = useContext(PeerLinks);
  const devices = useDeviceLinkDeviceList();
  const unresponsive = useSyncExternalStore(unresponsiveDevicesStore.subscribe, unresponsiveDevicesStore.getSnapshot);
  const untrusted = useSyncExternalStore(untrustedTransportDevicesStore.subscribe, untrustedTransportDevicesStore.getSnapshot);
  if (!deviceId) return null;
  if (!online) return { label: t('ccAgent.sidebar.deviceGroup.offline'), rttMs: null };
  const device = devices?.find((peer) => peer.deviceId === deviceId);
  const route = snapshot?.agentNetRoutes?.find((peer) => peer.deviceId === deviceId);
  const node = device && snapshot?.takenAt ? derivePeerNode(
    device,
    snapshot.links.find((link) => link.deviceId === deviceId),
    route,
    false,
    unresponsive.has(deviceId),
    untrusted.has(deviceId),
  ) : null;
  if (node?.status === 'attention') return { label: pathLabel(node, '', t), rttMs: null };
  if (node?.status !== 'direct' && node?.status !== 'relay') {
    return { label: t('settings.devices.status.online'), rttMs: null };
  }
  const pathRtt = node.status === 'direct' ? route?.directRttMs : route?.relayRttMs;
  const rttMs = node.rttMs ?? (route?.path === node.status ? route.rttMs ?? pathRtt : null) ?? null;
  const path = t(`settings.remoteControl.v2.group.${node.path}`);
  return { label: rttMs == null ? path : `${path} · ${formatRtt(rttMs, t)}`, rttMs };
}

export function SidebarDeviceButton({
  deviceId, name, online, collapsed, lamp, hasActions, sessionVariant, onToggle,
}: {
  deviceId: string | null;
  name: string;
  online: boolean;
  collapsed: boolean;
  lamp: SessionLampAggregate;
  hasActions: boolean;
  sessionVariant: 'text' | 'list';
  onToggle: () => void;
}) {
  const { t } = useTranslation();
  const connection = useSidebarConnection(deviceId, online);
  const status = useGroupStatusLabel(collapsed ? lamp : undefined);
  const details = [status, connection?.label].filter(Boolean).join(' · ');
  const Chevron = collapsed ? ChevronRight : ChevronDown;
  return (
    <Tip text={status} side="right">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={!collapsed}
        aria-label={t(collapsed ? 'ccAgent.sidebar.deviceGroup.expand' : 'ccAgent.sidebar.deviceGroup.collapse')}
        aria-description={details || undefined}
        className={cn(
          'flex h-8 min-w-0 flex-1 items-center gap-1 rounded-lg pl-3',
          sessionVariant === 'list' ? 'pr-2.5' : 'pr-2',
          'text-[var(--text-primary)] transition-colors hover:text-[var(--sidebar-nav-text)]',
        )}
      >
        <LinkedDeviceIcon deviceId={deviceId ?? 'self'} size={16} className={cn('mr-0.5', !online && 'opacity-50')} />
        <span className="min-w-0 truncate text-15 font-semibold">{name}</span>
        <Chevron size={11} strokeWidth={2} className="shrink-0 text-[var(--cmd-palette-item-meta)]" aria-hidden />
        {(connection || status) && (
          <span className={cn(
            'ml-auto flex shrink-0 items-center gap-2',
            hasActions && [
              'transition-opacity duration-[var(--motion-fast)] motion-reduce:transition-none',
              'group-hover/device-header:w-0 group-hover/device-header:overflow-hidden group-hover/device-header:opacity-0',
              'group-has-[[data-device-header-action]:focus-visible]/device-header:w-0 group-has-[[data-device-header-action]:focus-visible]/device-header:overflow-hidden group-has-[[data-device-header-action]:focus-visible]/device-header:opacity-0',
            ],
          )}>
            {collapsed && <SidebarGroupStatus lamp={lamp} />}
            {connection && (
              <span role="img" aria-label={connection.label} className="inline-flex size-4 items-center justify-center">
                {online ? (
                  <SignalMeter rttMs={connection.rttMs} online neutral={connection.rttMs == null} />
                ) : (
                  <WifiOff size={14} className="text-[var(--cmd-palette-item-meta)]" aria-hidden />
                )}
              </span>
            )}
          </span>
        )}
      </button>
    </Tip>
  );
}
