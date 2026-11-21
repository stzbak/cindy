// 后台切回前台(resume)时的静默更新检查 —— 纯逻辑(依赖可注入,便于单测)。
//
// 与启动路径(startupOtaUpdate / useBundleUpdatePrompt)互补:启动只查一次,长期驻留
// 后台的 App 永远吃不到新版本;这里在 background → active 时补一次检查,但表现必须无感:
// - JS OTA:静默 check → fetch,**绝不 reload**(reload 会闪屏断状态);下载好的 bundle
//   由 expo-updates 在下次冷启动自动生效。
// - 整包(runtimeVersion 变化):静默拉 /latest 比对，强更上报 onForcedUpdate 进入阻断态；
//   普通更新交给 onAvailableUpdate，Android 立即展示更新卡并在 Wi-Fi 下后台预下载。
// - 节流:只认真正的 background → active(iOS 通知中心/来电导致的 inactive 抖动不算),
//   两次检查最小间隔 minIntervalMs;创建时间视为"刚检查过"(冷启动路径刚跑完,首次
//   切回不重复查)。
// - 硬约束:任何异常/超时一律 fail-open 静默吞掉,绝不打扰用户、绝不影响 App 使用。

import { evaluateBundleUpdate, type BundleUpdateEvaluation } from './bundleUpdate';
import { withTimeout } from './startupOtaUpdate';

export type ResumeOtaOutcome = 'skipped' | 'up-to-date' | 'fetched' | 'error';
export type ResumeBundleOutcome = 'skipped' | 'up-to-date' | 'update-available' | 'forced' | 'error';

export interface ResumeUpdateOutcome {
  ota: ResumeOtaOutcome;
  bundle: ResumeBundleOutcome;
}

export interface ResumeOtaClient {
  checkForUpdateAsync: () => Promise<{ isAvailable: boolean }>;
  fetchUpdateAsync: () => Promise<{ isNew: boolean }>;
}

export interface ResumeUpdateCheckDeps {
  otaEnabled: boolean;
  withOtaClient?: <T>(operation: (client: ResumeOtaClient) => Promise<T>) => Promise<T>;
  checkForUpdateAsync: () => Promise<{ isAvailable: boolean }>;
  fetchUpdateAsync: () => Promise<{ isNew: boolean }>;
  bundleCheckEnabled: boolean;
  fetchLatest: () => Promise<unknown>;
  getCurrentRuntimeVersion: () => string | null | undefined;
  getCurrentVersion: () => string | null | undefined;
  /** Personal Android compares the native build number for full-APK releases. */
  getCurrentBuildNumber?: () => string | number | null | undefined;
  /**
   * 强更时的唯一 UI 出口(实参是 promptBundleUpdate → 进入模块级阻断态)。
   * 契约:实现必须幂等 —— 本层每次命中强更都会上报,不做去重;
   * 实现因故无法给出出口(如拿不到安装地址)时应自行 no-op,不要留下无出口的阻断屏。
   */
  onForcedUpdate: (evaluation: BundleUpdateEvaluation) => void;
  onAvailableUpdate?: (evaluation: BundleUpdateEvaluation) => void;
  now: () => number;
  isCurrent?: () => boolean;
}

export interface ResumeUpdateCheckOptions {
  minIntervalMs?: number;
  checkTimeoutMs?: number;
  fetchTimeoutMs?: number;
  latestTimeoutMs?: number;
}

const DEFAULT_MIN_INTERVAL_MS = 5 * 60 * 1000;
const DEFAULT_CHECK_TIMEOUT_MS = 10_000;
const DEFAULT_FETCH_TIMEOUT_MS = 60_000;
const DEFAULT_LATEST_TIMEOUT_MS = 10_000;

export interface ResumeUpdateChecker {
  handleAppStateChange: (next: string) => Promise<ResumeUpdateOutcome> | null;
}

export function createResumeUpdateChecker(
  deps: ResumeUpdateCheckDeps,
  {
    minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
    checkTimeoutMs = DEFAULT_CHECK_TIMEOUT_MS,
    fetchTimeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
    latestTimeoutMs = DEFAULT_LATEST_TIMEOUT_MS,
  }: ResumeUpdateCheckOptions = {},
): ResumeUpdateChecker {
  let lastRunAt = deps.now();
  let wasBackground = false;
  let inFlight = false;

  async function runOtaCheck(): Promise<ResumeOtaOutcome> {
    if (!deps.otaEnabled) return 'skipped';
    try {
      const operation = async (client: ResumeOtaClient): Promise<ResumeOtaOutcome> => {
        if (deps.isCurrent && !deps.isCurrent()) return 'skipped';
        const check = await withTimeout(client.checkForUpdateAsync(), checkTimeoutMs);
        if (deps.isCurrent && !deps.isCurrent()) return 'skipped';
        if (!check.isAvailable) return 'up-to-date';
        const fetched = await withTimeout(client.fetchUpdateAsync(), fetchTimeoutMs);
        if (deps.isCurrent && !deps.isCurrent()) return 'skipped';
        return fetched.isNew ? 'fetched' : 'up-to-date';
      };
      return deps.withOtaClient
        ? await deps.withOtaClient(operation)
        : await operation(deps);
    } catch {
      return 'error';
    }
  }

  async function runBundleCheck(): Promise<ResumeBundleOutcome> {
    if (!deps.bundleCheckEnabled) return 'skipped';
    try {
      const latest = await withTimeout(deps.fetchLatest(), latestTimeoutMs);
      if (deps.isCurrent && !deps.isCurrent()) return 'skipped';
      const evaluation = evaluateBundleUpdate({
        currentRuntimeVersion: deps.getCurrentRuntimeVersion(),
        currentVersion: deps.getCurrentVersion(),
        currentBuildNumber: deps.getCurrentBuildNumber?.(),
        latest,
      });
      if (!evaluation.needsUpdate || !evaluation.target) return 'up-to-date';
      if (!evaluation.forced) {
        deps.onAvailableUpdate?.(evaluation);
        return 'update-available';
      }
      if (deps.isCurrent && !deps.isCurrent()) return 'skipped';
      deps.onForcedUpdate(evaluation);
      return 'forced';
    } catch {
      return 'error';
    }
  }

  async function run(): Promise<ResumeUpdateOutcome> {
    inFlight = true;
    try {
      const [ota, bundle] = await Promise.all([runOtaCheck(), runBundleCheck()]);
      return { ota, bundle };
    } finally {
      inFlight = false;
    }
  }

  return {
    handleAppStateChange(next: string): Promise<ResumeUpdateOutcome> | null {
      if (next === 'background') {
        wasBackground = true;
        return null;
      }
      if (next !== 'active' || !wasBackground) return null;
      wasBackground = false;
      if (inFlight || deps.now() - lastRunAt < minIntervalMs) return null;
      lastRunAt = deps.now();
      return run();
    },
  };
}
