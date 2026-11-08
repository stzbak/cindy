import { useEffect, useRef, useState } from 'react';
import * as Updates from 'expo-updates';
import { APP_PLATFORM, IS_OTA_SELFHOST, REVIEW_MODE } from '@/config/env';
import { isPersonalAndroidUpdateFeedEnabled } from '@/config/personalProfile';
import {
  runEmergencyOtaRecovery,
  runStartupOtaUpdate,
  type StartupOtaOutcome,
} from './startupOtaUpdate';
import type { UpdateChannel } from '@cindy/maker-shared/update-channel';
import { runSelfHostedOtaRequest, type OtaRequestClient } from './otaRequestCoordinator';
import {
  clearOtaReloadGuardIfLaunched,
  readOtaReloadGuard,
  recordOtaReload,
  shouldBlockOtaReload,
} from './otaReloadGuard';

export function markStartupOtaLaunchSuccess(): void {
  void clearOtaReloadGuardIfLaunched(Updates.updateId);
}

function logStartupOtaLaunch(outcome: StartupOtaOutcome): void {
  console.info(
    '[ota] startup gate',
    JSON.stringify({
      outcome,
      updateId: Updates.updateId,
      isEmbeddedLaunch: Updates.isEmbeddedLaunch,
      isEmergencyLaunch: Updates.isEmergencyLaunch,
      emergencyLaunchReason: Updates.emergencyLaunchReason,
      createdAt: Updates.createdAt?.toISOString() ?? null,
      runtimeVersion: Updates.runtimeVersion,
    }),
  );
}

export function useStartupOtaGate(channel: UpdateChannel = 'release'): boolean {
  // 仅自建变体 + 非 dev + expo-updates 运行时可用才走热更门;其余一律直接放行。
  // 审核模式(清单 review 送审版本号命中当前二进制版本)本门关闭:启动不走 JS
  // 显式 check→fetch→reload,直接进主界面(expo-updates 原生层的后台静默检查是
  // build-time 配置,不受此字段控制,边界见 maker-shared clientEndpoints 的
  // CLIENT_ENDPOINT_REVIEW_KEY)。REVIEW_MODE 是 live binding,本 hook 挂载在
  // 端点闸门 ready 之后,读到的必是清单匹配结果。
  const baseEnabled =
    IS_OTA_SELFHOST &&
    !__DEV__ &&
    Updates.isEnabled &&
    !REVIEW_MODE &&
    !isPersonalAndroidUpdateFeedEnabled(APP_PLATFORM);
  const [ready, setReady] = useState(!baseEnabled);
  const started = useRef(false);

  useEffect(() => {
    if (!baseEnabled) return;
    if (started.current) return;
    started.current = true;
    let cancelled = false;
    const otaDeps = (client: OtaRequestClient) => ({
      enabled: true,
      configureUpdateUrl: () => undefined,
      checkForUpdateAsync: client.checkForUpdateAsync,
      fetchUpdateAsync: client.fetchUpdateAsync,
      reloadAsync: client.reloadAsync,
      isEmergencyLaunch: () => Updates.isEmergencyLaunch,
      currentUpdateId: () => Updates.updateId,
      isReloadBlocked: async (targetUpdateId: string) =>
        shouldBlockOtaReload(await readOtaReloadGuard(), targetUpdateId),
      recordReload: recordOtaReload,
    });

    void runSelfHostedOtaRequest(
      channel,
      (client) => runStartupOtaUpdate(otaDeps(client)),
    ).then((outcome) => {
      logStartupOtaLaunch(outcome);
      if (outcome === 'emergency-launch') {
        void runSelfHostedOtaRequest(
          channel,
          (client) => runEmergencyOtaRecovery(otaDeps(client)),
        ).then((recovery) => {
          console.info('[ota] emergency recovery', JSON.stringify({ recovery }));
        }).catch(() => undefined);
      }
      if (!cancelled && outcome !== 'reloading') setReady(true);
    }).catch(() => {
      logStartupOtaLaunch('error');
      if (!cancelled) setReady(true);
    });
    return () => { cancelled = true; };
  }, [baseEnabled, channel]);

  return ready;
}
