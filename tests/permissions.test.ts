import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const invoke = vi.fn();
vi.mock('@tauri-apps/api/core', () => ({ invoke, convertFileSrc: (p: string) => p }));

import { allowPermission, checkPermissions, openAppSettings, requestAllPermissions } from '../src/lib/permissions';
import { en } from '../src/i18n/en';
import { es } from '../src/i18n/es';
import { pt } from '../src/i18n/pt';

let system: Record<string, string>;
/** What the person answers to the system question. */
let answer: string;
const calls = (command: string) => invoke.mock.calls.filter(([c]) => c === command).map(([, args]) => args?.kind);

describe('permissões no macOS', () => {
  beforeEach(() => {
    system = { mic: 'prompt', camera: 'prompt', media: 'granted', notify: 'prompt' };
    answer = 'granted';
    invoke.mockReset();
    invoke.mockImplementation(async (command: string, args?: { kind: string }) => {
      if (command === 'permission_status') return { ...system };
      if (command === 'permission_request') {
        if (system[args!.kind] === 'prompt') system[args!.kind] = answer;
        return system[args!.kind];
      }
      return undefined;
    });
    vi.stubGlobal('window', { __TAURI_INTERNALS__: {} });
    vi.stubGlobal('navigator', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('lê o estado do sistema, não do WebView', async () => {
    system.mic = 'granted';
    system.camera = 'denied';
    expect(await checkPermissions()).toEqual({ mic: 'granted', camera: 'denied', media: 'granted', notify: 'prompt' });
  });

  it('o primeiro clique mostra a pergunta do sistema, sem abrir os Ajustes', async () => {
    expect(await allowPermission('mic')).toBe('granted');
    expect(calls('permission_request')).toEqual(['mic']);
    expect(calls('permission_open_settings')).toEqual([]);
  });

  it('respeita a recusa e só abre os Ajustes no clique seguinte', async () => {
    answer = 'denied';
    expect(await allowPermission('camera')).toBe('denied');
    expect(calls('permission_open_settings')).toEqual([]);
    expect(await allowPermission('camera')).toBe('denied');
    expect(calls('permission_open_settings')).toEqual(['camera']);
    expect(calls('permission_request')).toEqual(['camera']);
  });

  it('"Permitir tudo" pergunta só o que falta', async () => {
    system.mic = 'granted';
    system.camera = 'denied';
    const result = await requestAllPermissions();
    expect(calls('permission_request')).toEqual(['notify']);
    expect(result.notify).toBe('granted');
  });

  it('abre a tela pedida dos Ajustes', async () => {
    expect(await openAppSettings('camera')).toBe(true);
    expect(calls('permission_open_settings')).toEqual(['camera']);
  });

  it('textos novos existem nos três idiomas', () => {
    for (const key of ['perm.macTitle', 'perm.macIntro', 'perm.allow', 'perm.openSettings', 'perm.hintAnswer', 'perm.hintBanner', 'perm.hintSettings', 'perm.done', 'update.systemBody']) {
      for (const dict of [pt, en, es] as Record<string, string>[]) expect(dict[key], key).toBeTruthy();
    }
  });
});
