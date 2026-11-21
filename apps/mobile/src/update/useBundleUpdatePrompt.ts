import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import * as Application from 'expo-application';
import * as Updates from 'expo-updates';
import { i18n } from '@/i18n';
import { isPersonalAndroidUpdateFeedEnabled } from '@/config/personalProfile';
import {
  APP_BINARY_VERSION,
  DESKTOP_PACKAGE_VERSION,
  ENDPOINT_MANIFEST_BASE_URL,
  IS_OTA_SELFHOST,
  IS_TESTFLIGHT_BUILD,
  REVIEW_MODE,
} from '@/config/env';
import { fetchLatestRelease } from './fetchLatestRelease';
import { androidInstaller } from './androidInstaller';
import { isGooglePlayInstallation } from './androidInstallSource';
import {
  evaluateBundleUpdate,
  preferredInstallUrl,
  shouldCheckBundleUpdate,
} from './bundleUpdate';
import type { BundleUpdateCheckOutcome } from './manualUpdateCheck';
import { enterForcedUpdate } from './forcedUpdateStore';
import { resolveUpdateChannelForDevice } from './canaryChannelStore';
import { mobileUpdateNoticeStore } from './mobileUpdateNoticeStore';
import type { UpdateChannel } from '@cindy/maker-shared/update-channel';

type CheckState = 'idle' | 'checking' | 'up-to-date' | 'update-available' | 'error';

interface Options {
  auto?: boolean;
  notifyWhenUpToDate?: boolean;
  channel?: UpdateChannel;
}

async function openInstall(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
    if (url.startsWith('itms-services://')) {
      Alert.alert(i18n.t('update.installHintTitle'), i18n.t('update.installHintBody'));
    }
  } catch {
    Alert.alert(i18n.t('update.openInstallFailedTitle'), i18n.t(
      Platform.OS === 'android' ? 'update.android.browserFailed' : 'update.openInstallFailedBody',
    ));
  }
}

async function openGooglePlay(packageName: string): Promise<void> {
  const id = encodeURIComponent(packageName);
  try {
    await Linking.openURL(`market://details?id=${id}`);
  } catch {
    await openInstall(`https://play.google.com/store/apps/details?id=${id}`);
  }
}

type BundleInstallTarget = {
  version?: string;
  itmsUrl?: string;
  installUrl?: string;
  releaseNotes?: string;
  noticeVersion?: string;
};

function startAndroidInstall(target: BundleInstallTarget, confirm: boolean, automatic = false): boolean {
  if (Platform.OS !== 'android' || isGooglePlayInstallation() || !target.version || !target.installUrl) return false;
  const releaseNotes = target.releaseNotes?.trim();
  const noticeVersion = target.noticeVersion?.trim();
  return androidInstaller.start({
    version: target.version,
    installUrl: target.installUrl,
    ...(releaseNotes ? { releaseNotes } : {}),
    ...(noticeVersion ? { noticeVersion } : {}),
  }, { confirm, ...(automatic ? { automatic: true } : {}) });
}

export function downloadAndroidBundleUpdate(evaluation: ReturnType<typeof evaluateBundleUpdate>): void {
  if (evaluation.target && !evaluation.forced) startAndroidInstall(evaluation.target, true, true);
}

export function openBundleInstall(target: BundleInstallTarget): void {
  if (Platform.OS === 'android' && isGooglePlayInstallation()) {
    const packageName = Application.applicationId;
    if (packageName) void openGooglePlay(packageName);
    return;
  }
  if (startAndroidInstall(target, false)) return;
  const url = preferredInstallUrl(target);
  if (url) void openInstall(url);
}

/**
 * 整包更新的统一出口。启动/设置页检查与 resume 静默检查共用。
 * - 强更:不弹窗,进入模块级阻断态,由 root 层渲染只有「去更新」的闸门屏。
 *   弹窗做不到阻断——RN Alert 的按钮点一下就关(cancelable: false 只挡点外部/返回键),
 *   弹窗消失后底下的 App 照旧可用,那是"强提醒"不是"强制"。
 * - 非强更:Android 自动检查立即展示更新卡；Wi-Fi 静默预下载只作为加速路径。
 * 两种情况都要求先解析出可跳转的安装地址:拿不到地址就什么都不做,
 * 尤其不能把用户关进一个没有出口的阻断屏(见 forcedUpdateStore 的三层保证)。
 */
export function promptBundleUpdate(evaluation: ReturnType<typeof evaluateBundleUpdate>, automatic = false): void {
  if (!evaluation.target) return;
  const url = preferredInstallUrl(evaluation.target);
  if (!url) return;

  if (evaluation.forced) {
    enterForcedUpdate(evaluation.target);
    return;
  }
  // 自动检查立即展示更新卡，并在 Wi-Fi 下后台预下载；失败或未连 Wi-Fi 时卡片仍可用。
  if (startAndroidInstall(evaluation.target, true, automatic)) return;

  const target = evaluation.target;
  mobileUpdateNoticeStore.showBundleUpdate({
    version: target.version,
    currentVersion: APP_BINARY_VERSION || '',
    preferredUrl: url,
    fallbackNotes: target.releaseNotes?.trim(),
    noticeVersion: target.noticeVersion,
    cdnBaseUrl: ENDPOINT_MANIFEST_BASE_URL || '',
    currentDesktopVersion: DESKTOP_PACKAGE_VERSION || '',
    locale: i18n.language || '',
    onUpdate: () => openBundleInstall(target),
  });
}

export function useBundleUpdatePrompt({
  auto = true,
  notifyWhenUpToDate = false,
  channel = resolveUpdateChannelForDevice(),
}: Options = {}) {
  const [state, setState] = useState<CheckState>('idle');
  const personalAndroidUpdates = isPersonalAndroidUpdateFeedEnabled(Platform.OS);
  const bundleCheckEnabled = shouldCheckBundleUpdate({
    isSelfHosted: IS_OTA_SELFHOST,
    isReviewMode: REVIEW_MODE,
    isTestFlightBuild: IS_TESTFLIGHT_BUILD,
    isGooglePlayInstallation: isGooglePlayInstallation(),
  });
  const inFlightChannels = useRef(new Set<UpdateChannel>());
  const channelEpochRef = useRef(0);
  const previousChannelRef = useRef(channel);
  if (previousChannelRef.current !== channel) {
    previousChannelRef.current = channel;
    channelEpochRef.current += 1;
  }

  const checkNow = useCallback(async (): Promise<BundleUpdateCheckOutcome> => {
    if (!bundleCheckEnabled) return 'skipped';
    if (inFlightChannels.current.has(channel)) return 'busy';
    inFlightChannels.current.add(channel);
    const requestEpoch = channelEpochRef.current;
    setState('checking');
    try {
      const latest = await fetchLatestRelease(
        Platform.OS === 'android' ? 'android' : 'ios',
        undefined,
        undefined,
        channel,
      );
      if (requestEpoch !== channelEpochRef.current) return 'skipped';
      const evaluation = evaluateBundleUpdate({
        currentRuntimeVersion: Updates.runtimeVersion,
        currentVersion: APP_BINARY_VERSION || null,
        currentBuildNumber: personalAndroidUpdates
          ? Application.nativeBuildVersion
          : undefined,
        latest,
      });
      if (evaluation.needsUpdate) {
        setState('update-available');
        promptBundleUpdate(evaluation, auto);
        return 'update-available';
      } else {
        setState('up-to-date');
        if (notifyWhenUpToDate) Alert.alert(i18n.t('update.upToDateTitle'), i18n.t('update.upToDateBody'));
        return 'up-to-date';
      }
    } catch {
      if (requestEpoch !== channelEpochRef.current) return 'skipped';
      setState('error');
      if (notifyWhenUpToDate) Alert.alert(i18n.t('update.checkFailedTitle'), i18n.t('update.checkFailedBody'));
      return 'error';
    } finally {
      inFlightChannels.current.delete(channel);
    }
  }, [auto, bundleCheckEnabled, channel, notifyWhenUpToDate, personalAndroidUpdates]);

  useEffect(() => {
    if (!auto || !bundleCheckEnabled) return;
    void checkNow();
    return () => {
      channelEpochRef.current += 1;
      androidInstaller.cancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auto, bundleCheckEnabled, channel]);

  return { state, checkNow };
}
