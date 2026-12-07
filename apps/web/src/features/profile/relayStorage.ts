/** 强制使用 TURN 中继偏好，保存在当前浏览器，用于直连受限或抖动时手动切换。 */
export const FORCE_RELAY_STORAGE_KEY = 'samewave:force-relay';
type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): PreferenceStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadForceRelay(storage = browserStorage()): boolean {
  if (!storage) return false;
  try {
    return storage.getItem(FORCE_RELAY_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export function saveForceRelay(
  enabled: boolean,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (enabled) storage.setItem(FORCE_RELAY_STORAGE_KEY, '1');
    else storage.removeItem(FORCE_RELAY_STORAGE_KEY);
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}
