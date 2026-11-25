import { WallpaperBackdrop } from '@/theme/WallpaperBackdrop';
import { isWallpaperActive, useAppWallpaper, wallpaperRaisedFill } from '@/theme/wallpaper';
import Constants from 'expo-constants';
import { Stack, useRouter } from 'expo-router';
import { HEADER_HIDDEN_OPTIONS } from '@/platform/stackScreenOptions';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from 'react';
import {
  Alert,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  View,
  useWindowDimensions,
  type NativeScrollEvent,
  type NativeSyntheticEvent,
  type ScrollViewProps,
} from 'react-native';
import { Text } from '@/components/AppText';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useTranslation } from 'react-i18next';
import { useAuth } from '@/auth/AuthContext';
import { loginText } from '@/auth/loginMessages';
import { CLASSICAL_REPLY_STYLES, isClassicalReplyStyle } from '@cindy/maker-shared/classical-reply';
import { SUPPORTED_LOCALES, type LocalePreference } from '@/i18n';
import { isClassicalLocale, type ClassicalLocale } from '@/i18n/locale';
import { useLocale } from '@/i18n/useLocale';
import { goBackGuarded } from '@/utils/backGuard';
import { dismissStackToRoot } from '@/utils/navigationReset';
import {
  MainWindowActionGroup,
  StatusDot,
} from '@/components/MobilePrimitives';
import { mobileInteractionStyles } from '@/components/mobileInteractionStyles';
import { MobileUserAvatar } from '@/components/MobileUserAvatar';
import {
  NativePullDownMenu,
  SimpleStackHeader,
  simpleScrollInsetProps,
  simpleScrollScreenSafeAreaEdges,
  usesNativePullDownMenu,
} from '@/platform/chrome';
import {
  isGiftCardEnabled,
  isMobileVoiceSettingsEnabled,
  isPersonalAndroidUpdateFeedEnabled,
  isSharedTasksEnabled,
} from '@/config/personalProfile';
import {
  APP_BINARY_VERSION,
  AUTH_API_BASE_URL,
  AUTH_REGION,
} from '@/config/env';
import { useDeviceLink } from '@/device-link/DeviceLinkContext';
import { buildMobileDeviceName } from '@/device-link/mobileDeviceIdentity';
import { formatRemoteError } from '@/device-link/remoteStatus';
import { useSelfHostedRelay } from '@/device-link/selfHostedRelay';
import { openManualGiftCard } from '@/gift-card/giftCardIntent';
import { buildMobileSettingsOverview } from '@/settings/mobileSettings';
import { SETTINGS_CONTENT_MAX_WIDTH, SettingsPaneHeader, SettingsPaneProvider } from '@/settings/SettingsSubpage';
import { useSessionPaneLayout } from '@/session/ResidentHomeList';
import { useAdaptiveWindow } from '@/platform/AdaptiveWindowContext';
import { floatingTopRow } from '@/platform/windowGeometry';
import { isPushSupported } from '@/notifications/pushNotifications';
import { NewTaskPermissionSettings } from '@/settings/NewTaskPermissionSettings';
import { PromptRecommendationSettings } from '@/settings/PromptRecommendationSettings';
import { MobileChoicePickerList } from '@/session/MobileChoicePickerList';
import { SheetModal } from '@/session/SheetModal';
import { SheetSurface } from '@/session/SheetSurface';
import { computeContextSheetSnapHeights, type ContextSheetSnap } from '@/session/contextSheetModel';
import type { MobileChoiceOption } from '@/session/agentCapabilities';
import {
  ActionInfoRow,
  ChoicePickerRow,
  SettingsGroup,
  SettingsCardFill,
} from '@/session/SettingsGroupRows';
import { useMobileVoiceFloatingTopInset } from '@/voice-call/mobileVoiceCallStore';
import { isHandheldModeSupported, useHandheldSettings } from '@/handheld/handheldMode';
import { confirmLogout } from '@/session/confirmLogout';
import { useTheme, useThemedStyles, type ThemeColors } from '@/theme';
import { fontWeight, lineHeight, navigationChrome, spacing, typeScale } from '@/theme/tokens';
import { remoteSessionStore } from '@/session/remoteSessionStore';
import { useGuardedPush } from '@/utils/useGuardedPush';
import { agentActivityNative } from '@/widgets/agentActivityPush';
import { TestFlightUpdateBadge } from '@/update/TestFlightUpdateIndicators';
import AboutSettingsScreen from './settings/about';
import AppearanceSettingsScreen from './settings/appearance';
import ConnectionSettingsScreen from './settings/connection';
import McpSettingsScreen from './settings/mcp';
import NotificationSettingsScreen from './settings/notifications';
import VoiceSettingsScreen from './settings/voice';

const CLASSICAL_OPTION = 'classical';
type LanguageOption = LocalePreference | typeof CLASSICAL_OPTION;
const LANGUAGE_OPTIONS: readonly LanguageOption[] = [
  'system',
  'en',
  ...SUPPORTED_LOCALES.filter((locale) => locale !== 'en' && !isClassicalLocale(locale)),
  CLASSICAL_OPTION,
];
const CLASSICAL_SCRIPTS: readonly { locale: ClassicalLocale; key: 'hans' | 'hant' }[] = [
  { locale: 'zh-Hans-x-lzh', key: 'hans' },
  { locale: 'zh-Hant-x-lzh', key: 'hant' },
];
type ClassicalPicker = 'script' | 'style';
type SettingsCategory = 'notifications' | 'appearance' | 'voice' | 'connection' | 'mcp' | 'about';
const CATEGORY_PAGES: Record<SettingsCategory, ComponentType> = {
  about: AboutSettingsScreen,
  appearance: AppearanceSettingsScreen,
  connection: ConnectionSettingsScreen,
  mcp: McpSettingsScreen,
  notifications: NotificationSettingsScreen,
  voice: VoiceSettingsScreen,
};

function hasRunningRemoteTasks(): boolean {
  return remoteSessionStore.getSessions().some((session) => remoteSessionStore.isSessionRunning(session.id));
}

export default function SettingsScreen() {
  const styles = useThemedStyles(makeStyles);
  const { colors, mode, preference: themePreference } = useTheme();
  const appWallpaper = useAppWallpaper();
  const { selected: wallpaper, appearance } = appWallpaper;
  const wallpaperVisible = isWallpaperActive(wallpaper, appearance);
  const router = useRouter();
  const push = useGuardedPush();
  const auth = useAuth();
  const { t } = useTranslation();
  const { locale, effectiveLocale, setLocale, classicalStyle, setClassicalStyle } = useLocale();
  const classical = isClassicalLocale(locale) ? locale : null;
  const languageOption: LanguageOption = classical ? CLASSICAL_OPTION : locale;
  const windowDimensions = useWindowDimensions();
  const safeAreaInsets = useSafeAreaInsets();
  const { status } = useDeviceLink();
  const selfHostedRelay = useSelfHostedRelay();
  const [loggingOut, setLoggingOut] = useState(false);
  const [accountDeletionAvailable, setAccountDeletionAvailable] =
    useState(false);
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);
  const [languagePickerSnap, setLanguagePickerSnap] = useState<ContextSheetSnap>('half');
  const [classicalPicker, setClassicalPicker] = useState<ClassicalPicker | null>(null);
  const [classicalPickerSnap, setClassicalPickerSnap] = useState<ContextSheetSnap>('half');
  const floatingVoiceTopInset = useMobileVoiceFloatingTopInset();
  const menuOffset = useRef(0);
  const paneLayout = useSessionPaneLayout();
  const split = paneLayout.persistent;
  const windowGeometry = useAdaptiveWindow();
  const controls = windowGeometry.windowControls;
  const sidebarRow = split && controls
    ? floatingTopRow({
      ...windowGeometry,
      insets: safeAreaInsets,
      width: safeAreaInsets.left + paneLayout.sidebarWidth + safeAreaInsets.right,
      windowControls: { ...controls, height: safeAreaInsets.top + controls.height },
    }, navigationChrome.target)
    : null;
  const splitTopInset = Math.max(floatingVoiceTopInset, (sidebarRow?.top ?? 0) - safeAreaInsets.top);

  const deviceName = buildMobileDeviceName({
    constantsDeviceName: Constants.deviceName,
    platform: Platform.OS,
  });
  const overview = useMemo(
    () => buildMobileSettingsOverview({
      authBaseUrl: AUTH_API_BASE_URL,
      authRegion: AUTH_REGION,
      deviceId: auth.deviceId,
      deviceName,
      platform: Platform.OS,
      relayStatus: status,
      userEmail: auth.user?.email,
      userId: auth.user?.id,
      userName: auth.user?.name,
    }),
    [auth.deviceId, auth.user?.email, auth.user?.id, auth.user?.name, deviceName, status, t],
  );

  // 整包版本必须读原生烧进的值(CFBundleShortVersionString / versionName):
  // OTA 热更会把 manifest 里内嵌的 expoClient.version 覆盖给 Constants.expoConfig.version,
  // 而热更不改原生包,若读 expoConfig 会在热更后回退成打热更时主仓 app.json 的旧值。
  // APP_BINARY_VERSION 优先取原生层、热更后不漂移(与 mobileTapdb / env 上报同口径)。
  const appVersion = APP_BINARY_VERSION || '0.0.0';
  const personalApkUpdates = isPersonalAndroidUpdateFeedEnabled(Platform.OS);
  const updatesEnabled = Updates.isEnabled && !personalApkUpdates;
  // 当前运行的 OTA bundle 信息:检查更新时判断应急启动;版本细节展示在二级页「开发者」。
  const { currentlyRunning } = useUpdates();
  const updateChannel = useUpdateChannelGate(IS_OTA_SELFHOST);
  // 允许整包分发时统一入口先查整包;TestFlight 等禁用整包的环境直接进入 JS OTA。
  const { checkNow: checkBundleUpdate } = useBundleUpdatePrompt({
    auto: false,
    channel: updateChannel.channel,
  });
  const {
    enabled: tfUpdateCheckEnabled,
    checkNow: checkTestFlightUpdate,
  } = useTestFlightUpdatePrompt({ auto: false });
  const playManagedUpdates = Platform.OS === 'android' && isGooglePlayInstallation();
  const bundleCheckEnabled = shouldCheckBundleUpdate({
    isSelfHosted: IS_OTA_SELFHOST,
    isReviewMode: REVIEW_MODE,
    isTestFlightBuild: IS_TESTFLIGHT_BUILD,
    isGooglePlayInstallation: playManagedUpdates,
  });
  const updateCheckEnabled = bundleCheckEnabled || updatesEnabled;
  const manualUpdateCheckAvailable = updateCheckEnabled || tfUpdateCheckEnabled;
  // 保存未翻译的结果，语言切换触发重渲染时用当前 t() 重新生成提示。
  const updateMessage = useMemo(
    () => updateOutcome && manualUpdateCheckMessage(updateOutcome, {
      isTestFlightBuild: IS_TESTFLIGHT_BUILD,
      isGooglePlayInstallation: playManagedUpdates,
      t,
    }),
    [playManagedUpdates, t, updateOutcome],
  );

  const aboutSection = overview.sections.find((section) => section.id === 'about');
  const languagePickerOptions = useMemo<readonly MobileChoiceOption[]>(
    () => LANGUAGE_OPTIONS.map((option) => ({
      id: option,
      label: t(`settings.language.options.${option}`),
    })),
    [t],
  );
  const choicePickerHeights = useMemo(
    () => computeContextSheetSnapHeights({
      safeAreaTopInset: safeAreaInsets.top,
      screenHeight: windowDimensions.height,
    }),
    [safeAreaInsets.top, windowDimensions.height],
  );
  const openLanguagePicker = useCallback(() => {
    setLanguagePickerSnap('half');
    setLanguagePickerOpen(true);
  }, []);
  const selectLanguage = useCallback((next: string) => {
    const nextOption = LANGUAGE_OPTIONS.find((option) => option === next);
    if (!nextOption) return;
    setLanguagePickerOpen(false);
    if (nextOption !== CLASSICAL_OPTION) {
      setLocale(nextOption);
      return;
    }
    if (classical) return;
    setLocale(effectiveLocale === 'zh-TW' ? 'zh-Hant-x-lzh' : 'zh-Hans-x-lzh');
  }, [classical, effectiveLocale, setLocale]);
  const classicalScriptOptions = useMemo<readonly MobileChoiceOption[]>(
    () => CLASSICAL_SCRIPTS.map((script) => ({
      id: script.locale,
      label: t(`settings.language.classical.script.${script.key}`),
    })),
    [t],
  );
  const classicalStyleOptions = useMemo<readonly MobileChoiceOption[]>(
    () => CLASSICAL_REPLY_STYLES.lzh.map((style) => ({
      id: style.id,
      label: t(`settings.language.classical.styles.${style.id}`),
    })),
    [t],
  );
  const openClassicalPicker = useCallback((picker: ClassicalPicker) => {
    setClassicalPickerSnap('half');
    setClassicalPicker(picker);
  }, []);
  const selectClassicalScript = useCallback((next: string) => {
    const script = CLASSICAL_SCRIPTS.find((candidate) => candidate.locale === next);
    setClassicalPicker(null);
    if (script) setLocale(script.locale);
  }, [setLocale]);
  const selectClassicalStyle = useCallback((next: string) => {
    setClassicalPicker(null);
    if (isClassicalReplyStyle(next)) setClassicalStyle(next);
  }, [setClassicalStyle]);

  useEffect(() => {
    if (!auth.isAuthenticated) {
      setAccountDeletionAvailable(false);
      return;
    }
    let cancelled = false;
    setAccountDeletionAvailable(false);
    void auth
      .getAccountDeletionAvailability()
      .then((availability) => {
        if (!cancelled) {
          setAccountDeletionAvailable(availability.available);
        }
      })
      .catch(() => {
        if (!cancelled) setAccountDeletionAvailable(false);
      });
    return () => {
      cancelled = true;
    };
  }, [auth.getAccountDeletionAvailability, auth.isAuthenticated]);

  const logoutMountedRef = useRef(true);
  useEffect(() => () => { logoutMountedRef.current = false; }, []);
  const openPrivacyPolicy = useCallback(() => {
    void Linking.openURL(LEGAL_LINKS.privacyPolicy).catch(() => undefined);
  }, []);

  const openUserAgreement = useCallback(() => {
    void Linking.openURL(LEGAL_LINKS.termsOfService).catch(() => undefined);
  }, []);

  const checkForUpdate = useCallback(async () => {
    // 审核模式:入口按钮已隐藏,这里再挡一层(状态由代码保证,不依赖 UI 层记得隐藏)。
    if (REVIEW_MODE || !manualUpdateCheckAvailable || updateCheckInFlightRef.current) return;
    updateCheckInFlightRef.current = true;
    setUpdateOutcome(null);
    try {
      let tfOutcome: TestFlightCheckOutcome = 'skipped';
      if (tfUpdateCheckEnabled) {
        setUpdatePhase('checking');
        tfOutcome = await checkTestFlightUpdate();
        if (tfOutcome === 'update-available') {
          setUpdateOutcome({ kind: 'bundle-update-available' });
          setUpdatePhase('idle');
          return;
        }
        if (tfOutcome === 'busy') {
          setUpdateOutcome({ kind: 'busy' });
          setUpdatePhase('idle');
          return;
        }
      }
      const manualOutcome = await runManualUpdateCheck({
        checkBundleUpdate: bundleCheckEnabled ? checkBundleUpdate : undefined,
        otaEnabled: updatesEnabled,
        // 自建线由事务协调器覆盖共享 UUID，因此不再借用 analytics consent；EAS /
        // TestFlight 仍保留原同意闸门，TapDB 的 consent 状态也完全不在这里修改。
        ...(IS_OTA_SELFHOST
          ? {
              withOtaClient: (operation) => runSelfHostedOtaRequest(
                updateChannel.channel,
                operation,
              ),
            }
          : { isConsented: hasPrivacyConsent }),
        checkOtaUpdate: () => Updates.checkForUpdateAsync(),
        fetchOtaUpdate: () => Updates.fetchUpdateAsync(),
        reload: () => Updates.reloadAsync(),
        isEmergencyLaunch: () => currentlyRunning.isEmergencyLaunch,
        onPhase: (phase) => setUpdatePhase(phase),
      });
      const outcome = reconcileTestFlightManualOutcome(tfOutcome, manualOutcome);
      setUpdateOutcome(outcome);
      if (outcome.kind === 'bundle-update-available') {
        setUpdatePhase('idle');
      } else if (outcome.kind === 'up-to-date') {
        setUpdatePhase('uptodate');
      } else if (outcome.kind === 'ota-unavailable') {
        setUpdatePhase('uptodate');
      } else if (outcome.kind === 'reloading') {
        setUpdatePhase('downloading');
      } else if (outcome.kind === 'restart-required') {
        // 更新已经拿到了,只是本进程重启不了 —— 不是失败态,提示文案负责说明要手动重开。
        setUpdatePhase('uptodate');
      } else if (outcome.kind === 'busy') {
        setUpdatePhase('idle');
      } else {
        setUpdatePhase('error');
      }
    } finally {
      updateCheckInFlightRef.current = false;
    }
  }, [
    bundleCheckEnabled,
    checkBundleUpdate,
    checkTestFlightUpdate,
    currentlyRunning.isEmergencyLaunch,
    manualUpdateCheckAvailable,
    t,
    tfUpdateCheckEnabled,
    personalApkUpdates,
    updateChannel.channel,
    updatesEnabled,
  ]);

  const openSelfDeviceNameEditor = useCallback(() => {
    push('/settings/device-name');
  }, [push]);

  const logout = useCallback(async () => {
    if (loggingOut) return;
    setLoggingOut(true);
    try {
      await auth.logout();
      if (!logoutMountedRef.current) return;
      dismissStackToRoot(router);
      router.replace('/login');
    } catch (error) {
      if (logoutMountedRef.current) {
        Alert.alert(t('devices.list.alert.actionFailed'), formatRemoteError(error));
      }
    } finally {
      if (logoutMountedRef.current) setLoggingOut(false);
    }
  }, [auth, loggingOut, router, t]);

  const requestLogout = useCallback(() => {
    if (loggingOut) return;
    confirmLogout(t, hasRunningRemoteTasks(), () => void logout());
  }, [loggingOut, logout, t]);


  const openAccountDeletion = useCallback(() => {
    push('/account-deletion');
  }, [push]);

  const openVoiceSettings = useCallback(() => {
    if (split) setSelectedCategory('voice');
    else push('/settings/voice');
  }, [push, split]);
  const voiceSettingsEnabled = isMobileVoiceSettingsEnabled(Platform.OS);
  const sharedTasksEnabled = isSharedTasksEnabled(Platform.OS);
  const giftCardEnabled = isGiftCardEnabled(Platform.OS);

  const handheldSupported = isHandheldModeSupported();
  const handheld = useHandheldSettings();
  const openHandheldSettings = useCallback(() => {
    push('/settings/handheld');
  }, [push]);

  const appVersion = APP_BINARY_VERSION || '0.0.0';
  const relayName = selfHostedRelay?.name ?? t('relay.settings.official');
  const notificationsAvailable = isPushSupported() || Boolean(agentActivityNative);
  const [selectedCategory, setSelectedCategory] = useState<SettingsCategory>(
    notificationsAvailable ? 'notifications' : 'appearance',
  );
  const openCategory = useCallback((category: SettingsCategory) => {
    if (split) setSelectedCategory(category);
    else push(`/settings/${category}`);
  }, [push, split]);
  const categoryRow = (category: SettingsCategory) => (
    split ? { chevron: false, selected: selectedCategory === category } : {}
  );

  const homeContent = (
      <>
        <View style={styles.headerCard} testID="settings.accountHeader">
          <MobileUserAvatar imageUrl={auth.user?.avatar} name={overview.header.name} size="large" />
          <View style={styles.headerTexts}>
            <Text style={styles.headerName} numberOfLines={1}>{overview.header.name}</Text>
            {overview.header.email ? (
              <Text style={styles.headerEmail} numberOfLines={1}>{overview.header.email}</Text>
            ) : null}
            <View style={styles.headerStatusRow}>
              <StatusDot tone={overview.header.relayTone} pulsing={status === 'connecting'} />
              <Text style={styles.headerStatusText} numberOfLines={1}>
                {`${overview.header.relayLabel} · ${overview.header.relayDetail}`}
              </Text>
            </View>
          </View>
        </View>

        <SettingsGroup
          footer={`${t('settings.voice.entryHint')}\n${t('settings.language.hint')}`}
          testID="settings.general"
        >
          {notificationsAvailable ? (
            <ActionInfoRow
              accessibilityLabel={t('settings.notifications.sectionTitle')}
              label={t('settings.notifications.sectionTitle')}
              onPress={() => openCategory('notifications')}
              testID="settings.notifications.row"
              {...categoryRow('notifications')}
            />
          ) : null}
          <ActionInfoRow
            accessibilityLabel={t('settings.appearance.title')}
            label={t('settings.appearance.title')}
            onPress={() => openCategory('appearance')}
            testID="settings.appearance.row"
            {...categoryRow('appearance')}
            value={t(`settings.appearance.options.${themePreference}`)}
          />
          {accountRelays.map((offer) => (
            <ActionInfoRow
              accessibilityLabel={t('relay.settings.accountSwitchTitle', { name: offer.name })}
              disabled={relaySwitching}
              key={`relay-account-${offer.ownerDeviceId}-${offer.relayId}`}
              label={offer.name}
              onPress={() => requestJoinAccountRelay(offer)}
              testID={`settings.relay.account.${offer.relayId}`}
              value={offer.kind === 'shared'
                ? t(offer.sharedBy ? 'relay.settings.accountSharedBy' : 'relay.settings.accountSharedOn',
                  { device: offer.ownerDeviceName, owner: offer.sharedBy ?? '' })
                : t('relay.settings.accountManagedOn', { device: offer.ownerDeviceName })}
            />
          ))}
          {selfHostedRelay ? (
            <ActionInfoRow
              accessibilityLabel={t('relay.settings.switchToOfficial')}
              chevron={false}
              disabled={relaySwitching}
              key="relay-switch-official"
              label={t('relay.settings.switchToOfficial')}
              onPress={requestSwitchToOfficialRelay}
              testID="settings.relay.switchToOfficial"
            />
          ) : null}
        </SettingsGroup>

        <AgentNetSettingsGroup deviceName={deviceName} />

        {/* 版本:当前版本 + 统一检查入口(允许整包分发时先查整包,否则直接查热更);
            更新方式与检查结果写在分组下方。检查不可用或审核模式时不显示检查行。 */}
        <SettingsGroup
          footer={updateMethodHint}
          footerAction={showIosBetaWebsiteHint ? {
            accessibilityLabel: t('settings.version.tryBetaHintAccessibility'),
            accessibilityRole: 'link',
            label: t('settings.version.tryBetaHint'),
            onPress: openIosBetaWebsite,
            testID: 'settings.version.betaWebsiteHint',
          } : null}
          footerTestID="settings.updateMethod"
          messages={[updateMessage ? { text: updateMessage, testID: 'settings.updateMessage' } : null]}
          testID="settings.version"
          title={t('settings.version.sectionTitle')}
        >
          <View key="current-version" style={rowStyles.row}>
            <View style={rowStyles.rowLine}>
              <Text style={rowStyles.rowLabel}>{t('settings.version.currentLabel')}</Text>
              {showBetaBadge ? (
                <View style={styles.betaChannelBadge} testID="settings.betaChannelBadge">
                  <Text style={styles.betaChannelBadgeText}>{t('settings.betaChannel.badge')}</Text>
                </View>
              ) : null}
              <Text style={rowStyles.rowValue} numberOfLines={1} testID="settings.appVersion">{appVersion}</Text>
            </View>
          </View>
          {/* 二级版本号:自建线打包所配对的桌面产品线版本(0.0.x),不是在线电脑的实时版本;仅自建线且已注入时显示 */}
          {IS_OTA_SELFHOST && DESKTOP_PACKAGE_VERSION ? (
            <InfoRow
              key="desktop-version"
              label={t('settings.version.pairedDesktopLabel')}
              testID="settings.desktopVersion"
              value={DESKTOP_PACKAGE_VERSION}
            />
          ) : null}
          {showManualUpdateCheck ? (
            <ActionInfoRow
              accessibilityLabel={updateBusy
                ? t(
                  IS_TESTFLIGHT_BUILD || playManagedUpdates
                    ? 'settings.version.testFlightCheckingAccessibility'
                    : 'settings.version.checkingAccessibility',
                )
                : updateActionLabel}
              chevron={false}
              disabled={updateBusy}
              key="check-update"
              label={updateActionLabel}
              onPress={() => void checkForUpdate()}
              testID="settings.checkUpdateButton"
              value={updateBusy ? t('settings.version.checking') : ''}
            />
          ) : null}
          {showReleaseNotes ? (
            <ActionInfoRow
              accessibilityLabel={t('settings.version.releaseNotesAction')}
              key="release-notes"
              label={t('settings.version.releaseNotesAction')}
              onPress={openReleaseNotes}
              testID="settings.releaseNotesButton"
            />
          ) : null}
        </SettingsGroup>

        {/* Notification permission and preview preferences belong to this installation. */}
        {isPushSupported() ? (
          <SettingsGroup
            footer={t('settings.notifications.taskDoneHint')
              + (isChatBackgroundSupported() ? ` ${t('settings.notifications.backgroundHint')}` : '')
              + (selfHostedRelay ? ` ${t('relay.settings.pushUnavailable')}` : '')}
            messages={[pushMessage ? { text: pushMessage, testID: 'settings.pushMessage' } : null]}
            title={t('settings.notifications.sectionTitle')}
          >
            <SettingsSwitchRow
              accessibilityLabel={t('settings.notifications.taskDone')}
              disabled={pushBusy}
              key="push-toggle"
              label={t('settings.notifications.taskDone')}
              onValueChange={() => void togglePushNotifications()}
              switchTestID="settings.pushToggle"
              testID="settings.pushToggleRow"
              value={pushEnabled}
            />
            <SettingsSwitchRow
              accessibilityLabel={t('settings.notifications.preview')}
              label={t('settings.notifications.preview')}
              value={pushPreview}
              disabled={pushBusy || !pushEnabled}
              onValueChange={() => {
                const next = !pushPreview;
                setPushBusy(true);
                void writePushPreviewEnabled(next).then(() => {
                  setPushPreview(next);
                  return syncPushRegistration({ enabled: pushEnabled, apiFetch: auth.apiFetch });
                }).catch(error => setPushMessage(formatRemoteError(error))).finally(() => setPushBusy(false));
              }}
            />
            {isChatBackgroundSupported() ? <ChoicePickerRow
              expanded={backgroundPickerOpen}
              label={t('settings.notifications.background')}
              value={t(`settings.notifications.backgroundModes.${chatBackground}`)}
              onPress={() => { setBackgroundPickerSnap('half'); setBackgroundPickerOpen(true); }}
              testID="settings.backgroundPicker"
            /> : null}
          </SettingsGroup>
        ) : null}

        {/* 语音:统一承载全局语音对话配置(与电脑同步)、语音词典与识别我的声音 */}
        <SettingsGroup
          footer={t('settings.voice.entryHint')}
          testID="settings.voice.group"
          title={t('settings.voice.sectionTitle')}
        >
          {voiceSettingsEnabled ? (
          <ActionInfoRow
            accessibilityLabel={t('settings.voice.openAccessibility')}
            label={t('settings.voice.sectionTitle')}
            onPress={openVoiceSettings}
            testID="settings.voice.row"
            {...categoryRow('voice')}
          />
          ) : null}
          {handheldSupported ? (
            <ActionInfoRow
              accessibilityLabel={t('settings.handheld.openAccessibility')}
              label={t('settings.handheld.label')}
              onPress={openHandheldSettings}
              testID="settings.handheld.row"
              value={t(handheld.settings.enabled ? 'settings.handheld.on' : 'settings.handheld.off')}
            />
          ) : null}
          <NativePullDownMenu
            actions={LANGUAGE_OPTIONS.map((option) => ({
              id: option,
              state: option === languageOption ? 'on' : 'off',
              title: t(`settings.language.options.${option}`),
            }))}
            onAction={selectLanguage}
          >
            <ChoicePickerRow
              expanded={languagePickerOpen}
              label={t('settings.language.title')}
              onPress={usesNativePullDownMenu() ? () => undefined : openLanguagePicker}
              testID="settings.language.picker"
              value={t(`settings.language.options.${languageOption}`)}
            />
          </NativePullDownMenu>
          {classical ? (
            <NativePullDownMenu
              actions={CLASSICAL_SCRIPTS.map((script) => ({
                id: script.locale,
                state: script.locale === classical ? 'on' : 'off',
                title: t(`settings.language.classical.script.${script.key}`),
              }))}
              onAction={selectClassicalScript}
            >
              <ChoicePickerRow
                expanded={classicalPicker === 'script'}
                label={t('settings.language.classical.scriptAriaLabel')}
                onPress={usesNativePullDownMenu() ? () => undefined : () => openClassicalPicker('script')}
                testID="settings.language.classicalScript"
                value={t(`settings.language.classical.script.${classical === 'zh-Hant-x-lzh' ? 'hant' : 'hans'}`)}
              />
            </NativePullDownMenu>
          ) : null}
          {classical ? (
            <NativePullDownMenu
              actions={CLASSICAL_REPLY_STYLES.lzh.map((style) => ({
                id: style.id,
                state: style.id === classicalStyle ? 'on' : 'off',
                title: t(`settings.language.classical.styles.${style.id}`),
              }))}
              onAction={selectClassicalStyle}
            >
              <ChoicePickerRow
                expanded={classicalPicker === 'style'}
                label={t('settings.language.classical.styleAriaLabel')}
                onPress={usesNativePullDownMenu() ? () => undefined : () => openClassicalPicker('style')}
                testID="settings.language.classicalStyle"
                value={t(`settings.language.classical.styles.${classicalStyle}`)}
              />
            </NativePullDownMenu>
          ) : null}
        </SettingsGroup>

        <NewTaskPermissionSettings />

        <PromptRecommendationSettings />

        <SettingsGroup testID="settings.connectionGroup">
          <ActionInfoRow
            accessibilityLabel={t('settings.connection.title')}
            label={t('settings.connection.title')}
            onPress={() => openCategory('connection')}
            testID="settings.connection.row"
            {...categoryRow('connection')}
            value={relayName}
          />
          <ActionInfoRow
            accessibilityLabel={t('settings.mcp.title')}
            label={t('settings.mcp.title')}
            onPress={() => openCategory('mcp')}
            testID="settings.mcp.row"
            {...categoryRow('mcp')}
          />
        </SettingsGroup>

        <SettingsGroup footer={t('giftCard.settingsFooter')} testID="settings.sharing" title={t('settings.sharing.title')}>
          {sharedTasksEnabled ? (
          <ActionInfoRow
            accessibilityLabel={t('sharedTask.manageSharing')}
            label={t('sharedTask.title')}
            onPress={() => push({ pathname: '/shared-session', params: { mode: 'manage' } })}
            testID="settings.sharedTasks.row"
          />
          ) : null}
          <ActionInfoRow
            accessibilityLabel={t('providerShare.manage.list.title')}
            label={t('providerShare.link.title')}
            onPress={() => push('/provider-shares')}
            testID="settings.providerShares.row"
          />
          {giftCardEnabled ? (
          <ActionInfoRow
            accessibilityLabel={t('giftCard.action')}
            chevron={false}
            label={t('giftCard.action')}
            onPress={openManualGiftCard}
            testID="settings.giftCard.redeem"
          />
          ) : null}
        </SettingsGroup>

        <SettingsGroup testID="settings.version">
          <ActionInfoRow
            accessibilityLabel={t('settings.aboutCindy.title')}
            label={t('settings.aboutCindy.title')}
            onPress={() => openCategory('about')}
            testID="settings.about.row"
            trailing={<TestFlightUpdateBadge />}
            {...categoryRow('about')}
            value={appVersion}
          />
        </SettingsGroup>

        <View style={styles.dangerArea} testID="settings.accountActions">
          <MainWindowActionGroup
            dangerActions={[
              {
                accessibilityLabel: loggingOut ? t('settings.account.loggingOutAccessibility') : t('settings.account.logout'),
                busy: loggingOut,
                label: t('settings.account.logout'),
                onPress: requestLogout,
                testID: 'settings.logoutButton',
                tone: 'danger',
              },
            ]}
            testID="settings.logoutActions"
          />
          <Text style={styles.dangerHint}>
            {t('settings.account.logoutHint')}
          </Text>
          {accountDeletionAvailable ? (
            <Pressable
              accessibilityLabel={loginText('accountDeletionSettingsAction')}
              accessibilityRole="button"
              onPress={openAccountDeletion}
              style={({ pressed }) => [
                styles.accountDeletionLink,
                pressed && styles.pressed,
              ]}
              testID="settings.deleteAccountButton"
            >
              <Text style={styles.accountDeletionLinkText}>
                {loginText('accountDeletionSettingsAction')}
              </Text>
            </Pressable>
          ) : null}
        </View>
      </>
  );

  const cardFill = wallpaperVisible ? wallpaperRaisedFill(colors.surfaceElevated, mode, appearance) : undefined;
  const sheets = (
    <>
      <SheetModal
        backdropTestID="settings.languagePicker.backdrop"
        nativePresentation
        onBackdropPress={() => setLanguagePickerOpen(false)}
        onRequestClose={() => setLanguagePickerOpen(false)}
        visible={languagePickerOpen}
      >
        <SheetSurface
          bottomInset={safeAreaInsets.bottom}
          heights={choicePickerHeights}
          onClose={() => setLanguagePickerOpen(false)}
          onSnapChange={setLanguagePickerSnap}
          snap={languagePickerSnap}
          testID="settings.languagePicker"
          title={t('settings.language.title')}
        >
          <MobileChoicePickerList
            activeId={languageOption}
            onSelect={selectLanguage}
            options={languagePickerOptions}
            testID="settings.languagePicker.option"
          />
        </SheetSurface>
      </SheetModal>
      <SheetModal
        backdropTestID="settings.classicalPicker.backdrop"
        nativePresentation
        onBackdropPress={() => setClassicalPicker(null)}
        onRequestClose={() => setClassicalPicker(null)}
        visible={classicalPicker !== null}
      >
        <SheetSurface
          bottomInset={safeAreaInsets.bottom}
          heights={choicePickerHeights}
          onClose={() => setClassicalPicker(null)}
          onSnapChange={setClassicalPickerSnap}
          snap={classicalPickerSnap}
          testID="settings.classicalPicker"
          title={t(classicalPicker === 'script'
            ? 'settings.language.classical.scriptAriaLabel'
            : 'settings.language.classical.styleAriaLabel')}
        >
          <MobileChoicePickerList
            activeId={classicalPicker === 'script' ? (classical ?? '') : classicalStyle}
            onSelect={classicalPicker === 'script' ? selectClassicalScript : selectClassicalStyle}
            options={classicalPicker === 'script' ? classicalScriptOptions : classicalStyleOptions}
            testID="settings.classicalPicker.option"
          />
        </SheetSurface>
      </SheetModal>
    </>
  );

  if (split) {
    const sideEdges = simpleScrollScreenSafeAreaEdges();
    return (
      <SafeAreaView edges={sideEdges ? ['top', ...sideEdges] : undefined} style={styles.safeArea} testID="settings.screen">
        <Stack.Screen options={HEADER_HIDDEN_OPTIONS} />
        <WallpaperBackdrop scope="app" />
        <SettingsCardFill.Provider value={cardFill}>
          <View style={[styles.split, splitTopInset > 0 && { paddingTop: splitTopInset }]}>
            <View style={{ width: paneLayout.sidebarWidth }} testID="settings.sidebar">
              <SettingsPaneHeader
                backTestID="settings.backButton"
                leadingInset={sidebarRow ? Math.max(spacing.lg, sidebarRow.left - safeAreaInsets.left) : undefined}
                onBack={() => goBackGuarded(router)}
                title={t('settings.title')}
                titleTestID="settings.title"
              />
              <SettingsMenuScroll contentContainerStyle={styles.content} offset={menuOffset}>
                {homeContent}
              </SettingsMenuScroll>
            </View>
            <View style={paneLayout.sidebarGap > 0 ? { width: paneLayout.sidebarGap } : styles.splitDivider} />
            <View style={styles.detail} testID="settings.detail">
              <SettingsPaneProvider value>
                <CategoryPage category={selectedCategory} key={selectedCategory} />
              </SettingsPaneProvider>
            </View>
          </View>
        </SettingsCardFill.Provider>
        {sheets}
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={simpleScrollScreenSafeAreaEdges()} style={styles.safeArea} testID="settings.screen">
      <WallpaperBackdrop scope="app" />
      <SimpleStackHeader
        wallpaper={appWallpaper}
        scrollEdge
        backTestID="settings.backButton"
        onBack={() => goBackGuarded(router)}
        title={t('settings.title')}
        titleTestID="settings.title"
      />

      <SettingsCardFill.Provider value={cardFill}>
      <SettingsMenuScroll
        contentContainerStyle={[
          styles.content,
          styles.singleColumn,
          floatingVoiceTopInset > 0 && { paddingTop: spacing.lg + floatingVoiceTopInset },
        ]}
        offset={menuOffset}
      >
        {homeContent}
      </SettingsMenuScroll>
      </SettingsCardFill.Provider>
      {sheets}
    </SafeAreaView>
  );
}

function SettingsMenuScroll({ children, contentContainerStyle, offset }: Pick<ScrollViewProps, 'children' | 'contentContainerStyle'> & {
  offset: { current: number };
}) {
  const android = Platform.OS === 'android';
  const [initialOffset] = useState(() => ({ x: 0, y: offset.current }));
  const active = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  const rememberScroll = useCallback(({ nativeEvent }: NativeSyntheticEvent<NativeScrollEvent>) => {
    const y = nativeEvent.contentOffset.y;
    if (active.current && Number.isFinite(y)) offset.current = Math.max(0, y);
  }, [offset]);
  const onAndroidScroll = android ? rememberScroll : undefined;
  return (
    <ScrollView
      {...simpleScrollInsetProps}
      contentContainerStyle={contentContainerStyle}
      contentOffset={android ? initialOffset : undefined}
      onScroll={onAndroidScroll}
      onScrollEndDrag={onAndroidScroll}
      onMomentumScrollEnd={onAndroidScroll}
      scrollEventThrottle={android ? 32 : undefined}
      testID="settings.scroll"
    >
      {children}
    </ScrollView>
  );
}

function CategoryPage({ category }: { category: SettingsCategory }) {
  const Page = CATEGORY_PAGES[category];
  return <Page />;
}

const makeStyles = (colors: ThemeColors) => StyleSheet.create({
  safeArea: { backgroundColor: colors.surface, flex: 1 },
  content: {
    gap: spacing.xl,
    paddingBottom: spacing.xxl,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  singleColumn: { alignSelf: 'center', maxWidth: SETTINGS_CONTENT_MAX_WIDTH, width: '100%' },
  split: { flex: 1, flexDirection: 'row' },
  splitDivider: { backgroundColor: colors.border, width: StyleSheet.hairlineWidth },
  detail: { flex: 1, minWidth: 0 },
  headerCard: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: spacing.md,
    paddingHorizontal: spacing.xs,
    paddingVertical: spacing.sm,
  },
  headerTexts: { flex: 1, gap: spacing.xs, minWidth: 0 },
  headerName: { color: colors.textPrimary, fontSize: typeScale.title, lineHeight: lineHeight.title, fontWeight: fontWeight.semibold },
  headerEmail: { color: colors.textSecondary, fontSize: typeScale.footnote, lineHeight: lineHeight.caption },
  headerStatusRow: { alignItems: 'center', flexDirection: 'row', gap: spacing.xs },
  headerStatusText: { color: colors.textSecondary, flex: 1, fontSize: typeScale.footnote, lineHeight: lineHeight.caption, minWidth: 0 },
  dangerArea: { gap: spacing.md, paddingTop: spacing.sm },
  dangerHint: { color: colors.textSecondary, fontSize: typeScale.footnote, lineHeight: lineHeight.caption, paddingHorizontal: spacing.md },
  accountDeletionLink: {
    alignItems: 'center',
    alignSelf: 'center',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: spacing.md,
  },
  accountDeletionLinkText: {
    color: colors.textSecondary,
    fontSize: typeScale.footnote,
    lineHeight: lineHeight.caption,
  },
  pressed: mobileInteractionStyles.pressed,
});
