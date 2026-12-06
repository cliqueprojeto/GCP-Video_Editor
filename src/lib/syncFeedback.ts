import { toast } from '../store/uiStore';

type Translate = (key: string, vars?: Record<string, string | number>) => string;

/** Tells the user what the automatic audio sync did, in their language. */
export function announceSyncResult(
  result: { synced: number; failed: number; reason?: 'none' | 'unreadable' },
  t: Translate,
): void {
  if (result.synced > 0) {
    toast(
      result.failed > 0
        ? t('sync.partial', { n: result.synced, failed: result.failed })
        : t('sync.done', { n: result.synced }),
      'ok',
    );
  } else if (result.reason === 'none') {
    toast(t('sync.needClips'), 'info');
  } else if (result.reason === 'unreadable') {
    toast(t('sync.unreadable'), 'warn');
  } else {
    toast(t('sync.noMatch'), 'warn');
  }
}
