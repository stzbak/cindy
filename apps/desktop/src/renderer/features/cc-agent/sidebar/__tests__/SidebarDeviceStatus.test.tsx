// @vitest-environment jsdom
import { cleanup, render } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import type { SessionLampAggregate } from '../../lib/sessionLampAggregation';
import { SidebarDeviceButton, SidebarDeviceList } from '../SidebarDeviceStatus';

const fixture = vi.hoisted(() => ({ rttMs: null as number | null, subscribe: vi.fn() }));
vi.mock('react-i18next', () => ({ useTranslation: () => ({
  t: (key: string, options?: { value: number }) => options ? String(options.value) : key,
}) }));
vi.mock('@/components/ui/tooltip', () => ({
  Tip: ({ children, text }: { children: React.ReactNode; text: string }) => (
    <div data-tip={text}>{children}</div>
  ),
}));
vi.mock('@/features/remote-device/LinkedDeviceIcon', () => ({ LinkedDeviceIcon: () => null }));
vi.mock('@/features/device-link/useDeviceLinkDeviceList', () => ({
  useDeviceLinkDeviceList: () => [{ deviceId: 'remote', online: true, platform: 'win32', remoteControlEnabled: true }],
}));
vi.mock('@/features/remote-connection-v2/usePeerLinks', () => ({
  usePeerLinks: (active: boolean, mode: string) => {
    fixture.subscribe(active, mode);
    return { takenAt: 1, links: [{ deviceId: 'remote', open: true, path: 'relay', rttMs: fixture.rttMs }] };
  },
}));

afterEach(() => {
  cleanup();
  fixture.subscribe.mockClear();
  fixture.rttMs = null;
});

function header(dotTone: SessionLampAggregate['dotTone'], collapsed = true, deviceId: string | null = 'remote') {
  return <SidebarDeviceButton deviceId={deviceId} name="Computer" online collapsed={collapsed}
    lamp={{ running: true, dotTone }} hasActions sessionVariant="list" onToggle={vi.fn()} />;
}

it.each(['error', 'awaiting', 'done'] as const)('shows only %s until cleared, then restores the activity icon', (tone) => {
  const { container, rerender } = render(header(tone));
  const indicators = () => Array.from(container.querySelectorAll('[data-sidebar-right-status]'),
    (element) => element.getAttribute('data-sidebar-right-status'));
  expect(indicators()).toEqual([tone]);
  expect(container.querySelector('button')?.getAttribute('aria-description')).toContain('ccAgent.sidebar.status.running');
  rerender(header(null));
  expect(indicators()).toEqual(['running']);
  expect(container.querySelector('.lucide-activity')).not.toBeNull();
  rerender(header(tone, false));
  expect(indicators()).toEqual([]);
  expect(container.querySelector('[data-tip]')?.getAttribute('data-tip')).toBe('');
  expect(container.querySelectorAll('rect[fill="var(--text-tertiary)"]')).toHaveLength(4);
});

it.each([[40, 4], [41, 3], [180, 3], [181, 2], [400, 2], [401, 1]])(
  'uses the official meter for a %i ms relay without a local signal icon', (latency, bars) => {
    fixture.rttMs = latency;
    const { container } = render(
      <SidebarDeviceList active>{header(null, true, null)}{header('done')}</SidebarDeviceList>,
    );
    expect(fixture.subscribe).toHaveBeenCalledTimes(1);
    expect(fixture.subscribe).toHaveBeenCalledWith(true, 'push');
    const [local, remote] = container.querySelectorAll('button');
    expect(local.querySelector('rect')).toBeNull();
    expect(remote.parentElement?.getAttribute('data-tip')).toBe('ccAgent.sidebar.status.done · ccAgent.sidebar.status.running');
    expect(remote.querySelectorAll('rect:not([fill="var(--border-default)"])')).toHaveLength(bars);
    expect(remote.lastElementChild?.lastElementChild?.getAttribute('aria-label')).toContain('relay · ' + latency);
  },
);
