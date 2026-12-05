import { describe, expect, it } from 'vitest';
import { compareSemver, selectReleaseAsset, type GitHubReleaseAsset } from '../src/lib/updater';
import { pt, en, es, t } from '../src/i18n';

const SAMPLE_ASSETS: GitHubReleaseAsset[] = [
  {
    name: 'gcp-video-editor-bin-1.2.0-1-x86_64.pkg.tar.zst',
    browser_download_url: 'https://example.com/arch.pkg.tar.zst',
    size: 20_000_000,
  },
  {
    name: 'gcp-video-editor-bin-1.2.0-1-x86_64.pkg.tar.zst.sha256',
    browser_download_url: 'https://example.com/arch.pkg.tar.zst.sha256',
    size: 100,
  },
  {
    name: 'gcp-video-editor_1.2.0_amd64.deb',
    browser_download_url: 'https://example.com/app.deb',
    size: 20_000_000,
  },
  {
    name: 'gcp-video-editor_1.2.0_amd64.deb.sha256',
    browser_download_url: 'https://example.com/app.deb.sha256',
    size: 100,
  },
  {
    name: 'gcp-video-editor-1.2.0-1.x86_64.rpm',
    browser_download_url: 'https://example.com/app.rpm',
    size: 20_000_000,
  },
  {
    name: 'GCP-Video-Editor-1.2.0-Android.apk',
    browser_download_url: 'https://example.com/app.apk',
    size: 25_000_000,
  },
  {
    name: 'GCP-Video-Editor-1.2.0-Android.apk.sha256',
    browser_download_url: 'https://example.com/app.apk.sha256',
    size: 100,
  },
  {
    name: 'GCP-Video-Editor-1.2.0-Windows-x64-Setup.exe',
    browser_download_url: 'https://example.com/app.exe',
    size: 22_000_000,
  },
  {
    name: 'GCP-Video-Editor-1.2.0-macOS-arm64.dmg',
    browser_download_url: 'https://example.com/app-arm64.dmg',
    size: 24_000_000,
  },
];

describe('GCP-Video Editor — Auto-Updater & i18n Integrity', () => {
  it('compares semver strings accurately', () => {
    expect(compareSemver('1.2.0', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('v1.0.1', '1.0.0')).toBeGreaterThan(0);
    expect(compareSemver('1.0.0', '1.0.0')).toBe(0);
    expect(compareSemver('1.0.0', '2.0.0')).toBeLessThan(0);
  });

  it('selects exact installer asset for BigLinux/Arch, Debian, RPM, Android, Windows, and macOS', () => {
    const arch = selectReleaseAsset(SAMPLE_ASSETS, { os: 'linux', arch: 'x86_64', package: 'arch', version: '1.0.0' });
    expect(arch.asset?.name).toContain('.pkg.tar.zst');
    expect(arch.sha256Asset?.browser_download_url).toContain('.sha256');

    const deb = selectReleaseAsset(SAMPLE_ASSETS, { os: 'linux', arch: 'x86_64', package: 'deb', version: '1.0.0' });
    expect(deb.asset?.name).toContain('.deb');

    const rpm = selectReleaseAsset(SAMPLE_ASSETS, { os: 'linux', arch: 'x86_64', package: 'rpm', version: '1.0.0' });
    expect(rpm.asset?.name).toContain('.rpm');

    const android = selectReleaseAsset(SAMPLE_ASSETS, { os: 'android', arch: 'aarch64', package: 'android', version: '1.0.0' });
    expect(android.asset?.name).toContain('.apk');

    const win = selectReleaseAsset(SAMPLE_ASSETS, { os: 'windows', arch: 'x86_64', package: 'windows', version: '1.0.0' });
    expect(win.asset?.name).toContain('Setup.exe');

    const mac = selectReleaseAsset(SAMPLE_ASSETS, { os: 'macos', arch: 'aarch64', package: 'macos', version: '1.0.0' });
    expect(mac.asset?.name).toContain('macOS-arm64.dmg');
  });

  it('maintains 100% key parity across PT-BR, EN, and ES translations', () => {
    const ptKeys = Object.keys(pt).sort();
    const enKeys = Object.keys(en).sort();
    const esKeys = Object.keys(es).sort();
    expect(enKeys).toEqual(ptKeys);
    expect(esKeys).toEqual(ptKeys);
    expect(t('pt', 'support.eyebrow').length).toBeGreaterThan(0);
    expect(t('en', 'support.eyebrow').length).toBeGreaterThan(0);
    expect(t('es', 'support.eyebrow').length).toBeGreaterThan(0);
  });
});
