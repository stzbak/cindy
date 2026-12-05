import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';

const checkPlatformVersions = process.argv[2] === '--check-platform-versions';
const isVersion = (value) => typeof value === 'string' && /^\d+\.\d+\.\d+$/.test(value);
const endpoints = JSON.parse(fs.readFileSync('config/endpoint.json', 'utf8'));
async function read(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(20000), headers: { 'cache-control': 'no-cache' } });
  if (!response.ok) throw new Error('Official version lookup failed: HTTP ' + response.status);
  return response.json();
}
const [desktop, android] = await Promise.all([
  read(endpoints.cdnBaseUrl + '/manifest-win32-x64.json'),
  read(endpoints.mobileUpdateBaseUrl + '/latest?platform=android'),
]);
const desktopVersion = desktop.app?.version;
const androidVersion = android.version;
if (!isVersion(desktopVersion) || !isVersion(androidVersion)) throw new Error('Invalid official release version');
const sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
if (sourceCommit !== process.env.GITHUB_SHA) throw new Error('Release source mismatch');

let previous;
if (process.env.GH_TOKEN) {
  const latest = JSON.parse(execFileSync('gh', ['api', 'repos/stzbak/cindy/releases/latest'], { encoding: 'utf8' }));
  if (checkPlatformVersions) {
    const names = latest.assets?.map(asset => asset.name) ?? [];
    const required = ['release-identity.json', 'cindy-personal-windows.json', 'cindy-personal-windows-cn-x64.exe',
      'cindy-personal-android.json', 'cindy-personal-android.apk', 'SHA256SUMS'];
    if (latest.draft !== false || latest.prerelease !== false || !required.every(name => names.includes(name)) ||
        !names.some(name => /^cindy-personal-windows-cn-x64-\d+-hotfix\.zip$/.test(name))) {
      throw new Error('Latest stable Personal release is incomplete');
    }
  }
  const asset = latest.assets?.find(asset => asset.name === 'release-identity.json');
  if (asset) {
    // Use the official asset API: release web URLs can return persistent 5xx.
    previous = JSON.parse(execFileSync('gh', [
      'api', 'repos/stzbak/cindy/releases/assets/' + asset.id,
      '-H', 'Accept: application/octet-stream',
    ], { encoding: 'utf8' }));
  }
}

if (checkPlatformVersions) {
  if (!isVersion(previous?.desktopVersion) || !isVersion(previous?.androidVersion) ||
      !/^[a-f0-9]{40}$/.test(previous.sourceCommit)) throw new Error('Missing or invalid previous release identity');
  const compare = (next, last) => {
    const previousParts = last.split('.').map(Number);
    return next.split('.').map((part, index) => Number(part) - previousParts[index]).find(diff => diff !== 0) ?? 0;
  };
  const windowsDelta = compare(desktopVersion, previous.desktopVersion);
  const androidDelta = compare(androidVersion, previous.androidVersion);
  if (windowsDelta < 0 || androidDelta < 0) throw new Error('An official version went backwards; investigate before releasing');
  const versionsChanged = windowsDelta > 0 || androidDelta > 0;
  fs.appendFileSync(process.env.GITHUB_OUTPUT, 'versionsChanged=' + versionsChanged + '\n');
  const summary = 'Windows CN ' + previous.desktopVersion + ' → ' + desktopVersion +
    ', Android CN ' + previous.androidVersion + ' → ' + androidVersion + '. ' +
    (versionsChanged ? 'An official version advanced.' : 'No new official version; source-only changes stay queued.');
  fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, summary + '\n');
  console.log(summary);
  process.exit(0);
}

const buildNumber = 200000 + Number(process.env.GITHUB_RUN_NUMBER);
if (!Number.isSafeInteger(buildNumber) || buildNumber <= 200000 || buildNumber > 2100000000) throw new Error('Invalid Personal build sequence');
const needed = !previous || previous.sourceCommit !== sourceCommit ||
  previous.desktopVersion !== desktopVersion || previous.androidVersion !== androidVersion;
const identity = {
  desktopVersion, androidVersion, buildNumber, sourceCommit, needed,
  tag: 'personal-win-' + desktopVersion + '-android-' + androidVersion + '-r' + process.env.GITHUB_RUN_NUMBER,
};
const dir = path.join(process.env.RUNNER_TEMP, 'personal-release-identity');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'release-identity.json'), JSON.stringify(identity, null, 2) + '\n');
fs.appendFileSync(process.env.GITHUB_OUTPUT, Object.entries(identity).map(([key, value]) => key + '=' + value).join('\n') + '\n');
console.log(JSON.stringify(identity));
