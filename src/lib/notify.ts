import { isAndroid, isTauri } from './platform';

/** Native system notification (new version, finished export). Silent where it is not authorized. */
export async function notifySystem(title: string, body: string): Promise<boolean> {
  if (!isTauri() || isAndroid()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('system_notify', { title, body });
  } catch {
    return false;
  }
}
