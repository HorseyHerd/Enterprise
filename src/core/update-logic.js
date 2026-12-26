// Which Enterprise release to update to, shared by the desktop app (its main process does the download and install)
// and the Android app. Releases come from the public GitHub repository; nothing about the person or the device is
// sent. Developer builds (versions like 2.0.0-dev.6) are offered the newest developer or regular release; regular
// builds are offered regular releases only.

export const REPO = 'HorseyHerd/Enterprise';
export const RELEASES_API = `https://api.github.com/repos/${REPO}/releases?per_page=30`;
export const RELEASE_PAGE = `https://github.com/${REPO}/releases/`;
export const DOWNLOAD_PREFIX = `https://github.com/${REPO}/releases/download/`;
/** Hosts a release download may come from (GitHub sends the file from its storage after a redirect). */
export const DOWNLOAD_HOSTS = ['github.com', 'objects.githubusercontent.com', 'release-assets.githubusercontent.com', 'github-releases.githubusercontent.com'];
export const UPDATE_HEADERS = { 'User-Agent': 'Enterprise-Updater', Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' };

/** "v2.0.0-dev.6" -> { major, minor, patch, pre: ['dev', '6'] }, or null. */
export function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/.exec(String(v ?? '').trim());
  return m ? { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] ? m[4].split('.') : [] } : null;
}
/** Semantic-version order: -1, 0 or 1 (2.0.0-dev.9 < 2.0.0-dev.10 < 2.0.0 < 2.0.1-dev). Unreadable versions are equal. */
export function compareVersions(a, b) {
  const A = parseVersion(a), B = parseVersion(b); if (!A || !B) return 0;
  for (const k of ['major', 'minor', 'patch']) if (A[k] !== B[k]) return A[k] < B[k] ? -1 : 1;
  if (!A.pre.length || !B.pre.length) return A.pre.length === B.pre.length ? 0 : A.pre.length ? -1 : 1;
  for (let i = 0; i < Math.max(A.pre.length, B.pre.length); i++) {
    const x = A.pre[i], y = B.pre[i];
    if (x === undefined) return -1; if (y === undefined) return 1;
    const nx = /^\d+$/.test(x), ny = /^\d+$/.test(y);
    if (nx && ny) { if (+x !== +y) return +x < +y ? -1 : 1; } else if (nx !== ny) return nx ? -1 : 1; else if (x !== y) return x < y ? -1 : 1;
  }
  return 0;
}
export const isDevBuild = (v) => !!parseVersion(v)?.pre.length;

/** The release file for an install: kind is nsis (Windows installer), portable, mac, appimage, deb or android. */
export function assetName(version, kind, arch) {
  const a64 = arch === 'arm64';
  switch (kind) {
    case 'nsis': return `Enterprise-${version}-win-${a64 ? 'arm64' : 'x64'}-setup.exe`;
    case 'portable': return `Enterprise-${version}-win-x64-portable.exe`; // (made for x64 only; Windows on ARM runs it too)
    case 'mac': return `Enterprise-${version}-mac-${a64 ? 'arm64' : 'x64'}.zip`;
    case 'appimage': return `Enterprise-${version}-linux-${a64 ? 'arm64' : 'x86_64'}.AppImage`;
    case 'deb': return a64 ? null : `Enterprise-${version}-linux-amd64.deb`;
    case 'android': return `Enterprise-${version}-android.apk`;
    default: return null;
  }
}

/**
 * The update to offer, from GitHub's list of releases: { available: false, current, latest? } or
 * { available: true, current, version, prerelease, notes, page, published, kind, asset: { name, size, url, sha256 } | null,
 *   canInstall } (canInstall: the file exists for this install and has a checksum to verify it against).
 */
export function pickUpdate(releases, { current, kind, arch }) {
  const dev = isDevBuild(current);
  const list = (Array.isArray(releases) ? releases : [])
    .filter((r) => r && !r.draft && (dev || !r.prerelease) && parseVersion(r.tag_name))
    .sort((a, b) => compareVersions(b.tag_name, a.tag_name));
  const latest = list[0];
  if (!latest) return { available: false, current };
  const version = String(latest.tag_name).replace(/^v/, '');
  if (compareVersions(version, current) <= 0) return { available: false, current, latest: version };
  const name = assetName(version, kind, arch);
  const a = name ? (latest.assets || []).find((x) => x.name === name) : null;
  const url = a?.browser_download_url || '';
  const sha256 = /^sha256:([0-9a-f]{64})$/i.exec(a?.digest || '')?.[1]?.toLowerCase() || null;
  const asset = a && url.startsWith(DOWNLOAD_PREFIX) ? { name: a.name, size: a.size, url, sha256 } : null;
  const page = String(latest.html_url || '').startsWith(RELEASE_PAGE) ? latest.html_url : RELEASE_PAGE;
  return {
    available: true, current, version, prerelease: !!latest.prerelease, notes: String(latest.body || '').slice(0, 6000), page,
    published: latest.published_at || null, kind, asset, canInstall: !!(asset && sha256 && asset.size > 0),
  };
}
