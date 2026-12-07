/** 本机音频偏好：麦克风设备 ID 与各成员的独立音量设置。 */
export const MIC_DEVICE_STORAGE_KEY = 'samewave:mic-device-id';
export const PEER_VOLUMES_STORAGE_KEY = 'samewave:peer-volumes';

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): PreferenceStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadMicDeviceId(storage = browserStorage()): string {
  if (!storage) return '';
  try {
    return (storage.getItem(MIC_DEVICE_STORAGE_KEY) ?? '').trim();
  } catch {
    return '';
  }
}

export function saveMicDeviceId(
  deviceId: string,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    const trimmed = deviceId.trim();
    if (trimmed) storage.setItem(MIC_DEVICE_STORAGE_KEY, trimmed);
    else storage.removeItem(MIC_DEVICE_STORAGE_KEY);
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}

export function loadPeerVolumes(
  storage = browserStorage(),
): Record<string, number> {
  if (!storage) return {};
  try {
    const raw = storage.getItem(PEER_VOLUMES_STORAGE_KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed))
      return {};
    const result: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (
        typeof value === 'number' &&
        Number.isFinite(value) &&
        key.length > 0 &&
        key.length <= 32
      ) {
        result[key] = Math.max(0, Math.min(1, value));
      }
    }
    return result;
  } catch {
    return {};
  }
}

export function savePeerVolumes(
  volumes: Record<string, number>,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    const entries = Object.entries(volumes)
      .filter(([, value]) => Number.isFinite(value) && value !== 1)
      .slice(-50);
    if (!entries.length) {
      storage.removeItem(PEER_VOLUMES_STORAGE_KEY);
      return;
    }
    storage.setItem(
      PEER_VOLUMES_STORAGE_KEY,
      JSON.stringify(Object.fromEntries(entries)),
    );
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}
