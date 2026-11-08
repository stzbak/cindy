export interface LatestReleaseRecord {
  version: string;
  buildNumber: string | number;
  runtimeVersion: string;
  installUrl: string;
  itmsUrl: string;
  releaseNotes?: string;
  noticeVersion?: string;
  minVersion?: string;
}

export interface BundleUpdateEvaluation {
  needsUpdate: boolean;
  forced: boolean;
  target: {
    version: string;
    runtimeVersion: string;
    installUrl: string;
    itmsUrl: string;
    releaseNotes?: string;
    noticeVersion?: string;
  } | null;
}

export interface EvaluateBundleUpdateInput {
  currentRuntimeVersion: string | null | undefined;
  currentVersion: string | null | undefined;
  /**
   * 当前原生 buildNumber。仅 Personal Android 的独立整包通道传入；传入后
   * buildNumber 必须严格递增，即使 runtimeVersion 未变化也提示安装新 APK。
   */
  currentBuildNumber?: string | number | null;
  /** `/latest` 返回体(已解析)。无效/缺字段视为无更新。 */
  latest: unknown;
}

const NO_UPDATE: BundleUpdateEvaluation = { needsUpdate: false, forced: false, target: null };

export function shouldCheckBundleUpdate({
  isSelfHosted,
  isReviewMode,
  isTestFlightBuild,
  isGooglePlayInstallation,
}: {
  isSelfHosted: boolean;
  isReviewMode: boolean;
  isTestFlightBuild: boolean;
  isGooglePlayInstallation: boolean;
}): boolean {
  return isSelfHosted && !isReviewMode && !isTestFlightBuild && !isGooglePlayInstallation;
}

export function isSupportedBundleVersion(version: string): boolean {
  return /^\d+(?:\.\d+)*$/.test(version)
    && version.split('.').every((part) => Number.isSafeInteger(Number(part)));
}

export function parseLatestRelease(value: unknown): LatestReleaseRecord | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const runtimeVersion = typeof v.runtimeVersion === 'string' ? v.runtimeVersion.trim() : '';
  const version = typeof v.version === 'string' ? v.version.trim() : '';
  const installUrl = typeof v.installUrl === 'string' ? v.installUrl.trim() : '';
  const itmsUrl = typeof v.itmsUrl === 'string' ? v.itmsUrl.trim() : '';
  if (!runtimeVersion || !isSupportedBundleVersion(version) || (!installUrl && !itmsUrl)) return null;
  const record: LatestReleaseRecord = {
    version,
    buildNumber: (typeof v.buildNumber === 'string' || typeof v.buildNumber === 'number') ? v.buildNumber : '',
    runtimeVersion,
    installUrl,
    itmsUrl,
  };
  if (typeof v.releaseNotes === 'string') record.releaseNotes = v.releaseNotes;
  if (typeof v.noticeVersion === 'string' && isSupportedBundleVersion(v.noticeVersion.trim())) {
    record.noticeVersion = v.noticeVersion.trim();
  }
  if (typeof v.minVersion === 'string' && v.minVersion.trim()) {
    const minVersion = v.minVersion.trim();
    if (!isSupportedBundleVersion(minVersion)) return null;
    record.minVersion = minVersion;
  }
  return record;
}

/** 比较已校验的点分纯数字版本:a<b → -1,a==b → 0,a>b → 1,缺失段按 0 处理。 */
function positiveBuildNumber(value: unknown): number | null {
  const text = String(value ?? '').trim();
  if (!/^[1-9]\d*$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) ? number : null;
}

export function compareVersions(a: string, b: string): number {
  const pa = String(a).split('.').map((x) => Number(x));
  const pb = String(b).split('.').map((x) => Number(x));
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i += 1) {
    const av = Number.isFinite(pa[i]) ? pa[i] : 0;
    const bv = Number.isFinite(pb[i]) ? pb[i] : 0;
    if (av !== bv) return av > bv ? 1 : -1;
  }
  return 0;
}

export function evaluateBundleUpdate({
  currentRuntimeVersion,
  currentVersion,
  currentBuildNumber,
  latest,
}: EvaluateBundleUpdateInput): BundleUpdateEvaluation {
  const record = parseLatestRelease(latest);
  if (!record) return NO_UPDATE;

  const currentAppVersion = String(currentVersion ?? '').trim();
  if (!isSupportedBundleVersion(currentAppVersion)) return NO_UPDATE;
  if ((currentBuildNumber === undefined || currentBuildNumber === null)
      && compareVersions(record.version, currentAppVersion) <= 0) return NO_UPDATE;

  const usesBuildNumber = currentBuildNumber !== undefined && currentBuildNumber !== null;
  const currentBuild = usesBuildNumber ? positiveBuildNumber(currentBuildNumber) : null;
  const latestBuild = usesBuildNumber ? positiveBuildNumber(record.buildNumber) : null;
  if (usesBuildNumber && (!currentBuild || !latestBuild || latestBuild <= currentBuild)) {
    return NO_UPDATE;
  }
  const buildNumberAdvanced = usesBuildNumber && latestBuild !== null && currentBuild !== null;

  const current = String(currentRuntimeVersion ?? '').trim();
  if (!current && !buildNumberAdvanced) return NO_UPDATE;

  const forced = Boolean(
    record.minVersion &&
    compareVersions(currentAppVersion, record.minVersion) < 0 &&
    compareVersions(record.version, record.minVersion) >= 0,
  );

  if (!forced && record.runtimeVersion === current && !buildNumberAdvanced) return NO_UPDATE;

  return {
    needsUpdate: true,
    forced,
    target: {
      version: record.version,
      runtimeVersion: record.runtimeVersion,
      installUrl: record.installUrl,
      itmsUrl: record.itmsUrl,
      releaseNotes: record.releaseNotes,
      ...(record.noticeVersion ? { noticeVersion: record.noticeVersion } : {}),
    },
  };
}

export function preferredInstallUrl(target: { itmsUrl?: string; installUrl?: string }): string | null {
  const itms = target.itmsUrl?.trim();
  if (itms) return itms;
  const web = target.installUrl?.trim();
  return web || null;
}
