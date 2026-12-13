/** 本机音频偏好：麦克风设备、独立音量、输入模式（自由麦/按键说话）与提示音开关。 */
export const MIC_DEVICE_STORAGE_KEY = 'samewave:mic-device-id';
export const PEER_VOLUMES_STORAGE_KEY = 'samewave:peer-volumes';
export const INPUT_MODE_STORAGE_KEY = 'samewave:input-mode';
export const PTT_KEY_STORAGE_KEY = 'samewave:ptt-key';
export const SOUND_EFFECTS_STORAGE_KEY = 'samewave:sound-effects';
export const AI_DENOISE_STORAGE_KEY = 'samewave:ai-denoise';
export const NOISE_GATE_ENABLED_STORAGE_KEY = 'samewave:noise-gate';
export const NOISE_GATE_DB_STORAGE_KEY = 'samewave:noise-gate-db';
export const AUTO_GAIN_STORAGE_KEY = 'samewave:auto-gain';

export type VoiceInputMode = 'voice' | 'ptt';
export const DEFAULT_PTT_KEY = 'Space';
export const DEFAULT_NOISE_GATE_DB = -50;
export const MIN_NOISE_GATE_DB = -75;
export const MAX_NOISE_GATE_DB = -20;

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

export function loadInputMode(storage = browserStorage()): VoiceInputMode {
  if (!storage) return 'voice';
  try {
    return storage.getItem(INPUT_MODE_STORAGE_KEY) === 'ptt' ? 'ptt' : 'voice';
  } catch {
    return 'voice';
  }
}

export function saveInputMode(
  mode: VoiceInputMode,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (mode === 'ptt') storage.setItem(INPUT_MODE_STORAGE_KEY, 'ptt');
    else storage.removeItem(INPUT_MODE_STORAGE_KEY);
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}

export function loadPttKey(storage = browserStorage()): string {
  if (!storage) return DEFAULT_PTT_KEY;
  try {
    const saved = (storage.getItem(PTT_KEY_STORAGE_KEY) ?? '').trim();
    return saved || DEFAULT_PTT_KEY;
  } catch {
    return DEFAULT_PTT_KEY;
  }
}

export function savePttKey(code: string, storage = browserStorage()): void {
  if (!storage) return;
  try {
    const trimmed = code.trim();
    if (!trimmed || trimmed === DEFAULT_PTT_KEY)
      storage.removeItem(PTT_KEY_STORAGE_KEY);
    else storage.setItem(PTT_KEY_STORAGE_KEY, trimmed);
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}

export function loadSoundEffectsEnabled(storage = browserStorage()): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(SOUND_EFFECTS_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveSoundEffectsEnabled(
  enabled: boolean,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (enabled) storage.removeItem(SOUND_EFFECTS_STORAGE_KEY);
    else storage.setItem(SOUND_EFFECTS_STORAGE_KEY, '0');
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}

const KEY_LABELS: Record<string, string> = {
  Space: '空格',
  Backquote: '`',
  CapsLock: 'CapsLock',
  Tab: 'Tab',
  ShiftLeft: '左 Shift',
  ShiftRight: '右 Shift',
  ControlLeft: '左 Ctrl',
  ControlRight: '右 Ctrl',
  AltLeft: '左 Alt',
  AltRight: '右 Alt',
  Enter: 'Enter',
  Backspace: 'Backspace',
};

export function formatPttKeyLabel(code: string): string {
  if (KEY_LABELS[code]) return KEY_LABELS[code]!;
  if (code.startsWith('Key') && code.length === 4) return code.slice(3);
  if (code.startsWith('Digit') && code.length === 6) return code.slice(5);
  return code || '空格';
}

export function clampNoiseGateDb(db: number): number {
  if (!Number.isFinite(db)) return DEFAULT_NOISE_GATE_DB;
  return Math.max(
    MIN_NOISE_GATE_DB,
    Math.min(MAX_NOISE_GATE_DB, Math.round(db)),
  );
}

export function loadAiNoiseSuppression(storage = browserStorage()): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(AI_DENOISE_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveAiNoiseSuppression(
  enabled: boolean,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (enabled) storage.removeItem(AI_DENOISE_STORAGE_KEY);
    else storage.setItem(AI_DENOISE_STORAGE_KEY, '0');
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}

export function loadNoiseGateEnabled(storage = browserStorage()): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(NOISE_GATE_ENABLED_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveNoiseGateEnabled(
  enabled: boolean,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (enabled) storage.removeItem(NOISE_GATE_ENABLED_STORAGE_KEY);
    else storage.setItem(NOISE_GATE_ENABLED_STORAGE_KEY, '0');
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}

export function loadNoiseGateThresholdDb(storage = browserStorage()): number {
  if (!storage) return DEFAULT_NOISE_GATE_DB;
  try {
    const raw = storage.getItem(NOISE_GATE_DB_STORAGE_KEY);
    if (raw === null) return DEFAULT_NOISE_GATE_DB;
    return clampNoiseGateDb(Number(raw));
  } catch {
    return DEFAULT_NOISE_GATE_DB;
  }
}

export function saveNoiseGateThresholdDb(
  db: number,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    const clamped = clampNoiseGateDb(db);
    if (clamped === DEFAULT_NOISE_GATE_DB)
      storage.removeItem(NOISE_GATE_DB_STORAGE_KEY);
    else storage.setItem(NOISE_GATE_DB_STORAGE_KEY, String(clamped));
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}

export function loadAutoGainControl(storage = browserStorage()): boolean {
  if (!storage) return true;
  try {
    return storage.getItem(AUTO_GAIN_STORAGE_KEY) !== '0';
  } catch {
    return true;
  }
}

export function saveAutoGainControl(
  enabled: boolean,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (enabled) storage.removeItem(AUTO_GAIN_STORAGE_KEY);
    else storage.setItem(AUTO_GAIN_STORAGE_KEY, '0');
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}
