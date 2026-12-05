import { getGcpNative, isAndroid, isTauri } from './platform';

export type PermissionValue = 'granted' | 'denied' | 'prompt';

export interface PermissionStatusMap {
  mic: PermissionValue;
  camera: PermissionValue;
  media: PermissionValue;
  notify: PermissionValue;
}

function normalizePerm(val: unknown): PermissionValue {
  if (val === 'granted' || val === true) return 'granted';
  if (val === 'denied' || val === false) return 'denied';
  return 'prompt';
}

export function nativeAllGranted(): boolean {
  const native = getGcpNative();
  if (!native) return false;
  try {
    if (typeof native.allGranted === 'function') {
      return Boolean(native.allGranted());
    }
    if (typeof native.hasAllPermissions === 'function') {
      return Boolean(native.hasAllPermissions());
    }
    if (typeof native.checkPermissions === 'function') {
      const raw = JSON.parse(native.checkPermissions()) as Partial<Record<keyof PermissionStatusMap, unknown>>;
      return (
        normalizePerm(raw.mic) === 'granted' &&
        normalizePerm(raw.media) === 'granted' &&
        normalizePerm(raw.notify) === 'granted'
      );
    }
  } catch {
    return false;
  }
  return false;
}

async function queryBrowserPermission(name: 'microphone' | 'camera' | 'notifications'): Promise<PermissionValue> {
  if (typeof navigator === 'undefined' || !navigator.permissions?.query) {
    if (name === 'notifications' && typeof Notification !== 'undefined') {
      return Notification.permission === 'granted'
        ? 'granted'
        : Notification.permission === 'denied'
          ? 'denied'
          : 'prompt';
    }
    return 'prompt';
  }
  try {
    const status = await navigator.permissions.query({ name: name as PermissionName });
    return normalizePerm(status.state);
  } catch {
    if (name === 'notifications' && typeof Notification !== 'undefined') {
      return Notification.permission === 'granted'
        ? 'granted'
        : Notification.permission === 'denied'
          ? 'denied'
          : 'prompt';
    }
    return 'prompt';
  }
}

export async function checkPermissions(): Promise<PermissionStatusMap> {
  const native = getGcpNative();
  if (native && typeof native.permission === 'function') {
    return {
      mic: normalizePerm(native.permission('mic')),
      camera: normalizePerm(native.permission('camera')),
      media: normalizePerm(native.permission('media')),
      notify: normalizePerm(native.permission('notify')),
    };
  }
  if (native && typeof native.checkPermissions === 'function') {
    try {
      const parsed = JSON.parse(native.checkPermissions()) as Partial<
        Record<keyof PermissionStatusMap, unknown>
      >;
      return {
        mic: normalizePerm(parsed.mic),
        camera: normalizePerm(parsed.camera),
        media: normalizePerm(parsed.media),
        notify: normalizePerm(parsed.notify),
      };
    } catch {
      // Fall through to browser checks
    }
  }

  const [mic, camera] = await Promise.all([
    queryBrowserPermission('microphone'),
    queryBrowserPermission('camera'),
  ]);

  let notify: PermissionValue = await queryBrowserPermission('notifications');
  if (isTauri()) {
    try {
      const notif = await import('@tauri-apps/plugin-notification');
      const granted = await notif.isPermissionGranted();
      notify = granted ? 'granted' : 'prompt';
    } catch {
      // Keep browser status
    }
  }

  return {
    mic,
    camera,
    media: isAndroid() ? (nativeAllGranted() ? 'granted' : 'prompt') : 'granted',
    notify,
  };
}

export async function requestAllPermissions(): Promise<PermissionStatusMap> {
  const native = getGcpNative();
  const reqFn = native?.requestPermissions ?? native?.requestAllPermissions;
  if (native && typeof reqFn === 'function') {
    try {
      reqFn.call(native);
      await new Promise((r) => setTimeout(r, 450));
      return await checkPermissions();
    } catch {
      // Fall through to web permission requests
    }
  }

  let mic: PermissionValue = 'prompt';
  let camera: PermissionValue = 'prompt';

  if (typeof navigator !== 'undefined' && navigator.mediaDevices?.getUserMedia) {
    try {
      const audioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      audioStream.getTracks().forEach((t) => t.stop());
      mic = 'granted';
    } catch {
      mic = 'denied';
    }

    try {
      const videoStream = await navigator.mediaDevices.getUserMedia({ video: true });
      videoStream.getTracks().forEach((t) => t.stop());
      camera = 'granted';
    } catch {
      camera = 'prompt';
    }
  }

  let notify: PermissionValue = 'prompt';
  if (isTauri()) {
    try {
      const notif = await import('@tauri-apps/plugin-notification');
      let granted = await notif.isPermissionGranted();
      if (!granted) {
        const res = await notif.requestPermission();
        granted = res === 'granted';
      }
      notify = granted ? 'granted' : 'denied';
    } catch {
      notify = 'prompt';
    }
  } else if (typeof Notification !== 'undefined' && typeof Notification.requestPermission === 'function') {
    try {
      const res = await Notification.requestPermission();
      notify = res === 'granted' ? 'granted' : res === 'denied' ? 'denied' : 'prompt';
    } catch {
      notify = 'prompt';
    }
  }

  return {
    mic,
    camera,
    media: 'granted',
    notify,
  };
}

export async function openAppSettings(): Promise<boolean> {
  const native = getGcpNative();
  if (native && typeof native.openAppSettings === 'function') {
    try {
      native.openAppSettings();
      return true;
    } catch {
      return false;
    }
  }
  return false;
}
