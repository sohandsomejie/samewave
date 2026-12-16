export type ScreenShareQualityId = '720p15' | '720p30' | '1080p30' | '1080p60';
export type ScreenShareContentMode = 'motion' | 'detail';

export interface ScreenShareQualityPreset {
  id: ScreenShareQualityId;
  label: string;
  shortLabel: string;
  width: number;
  height: number;
  frameRate: number;
  maxBitrateBps: number;
}

export const DEFAULT_SCREEN_QUALITY_ID: ScreenShareQualityId = '1080p30';
export const DEFAULT_SCREEN_CONTENT_MODE: ScreenShareContentMode = 'motion';

export const SCREEN_SHARE_QUALITY_PRESETS: readonly ScreenShareQualityPreset[] =
  [
    {
      id: '720p15',
      label: '720p · 15 帧（省流量）',
      shortLabel: '720p 15fps',
      width: 1280,
      height: 720,
      frameRate: 15,
      maxBitrateBps: 1_200_000,
    },
    {
      id: '720p30',
      label: '720p · 30 帧（流畅）',
      shortLabel: '720p 30fps',
      width: 1280,
      height: 720,
      frameRate: 30,
      maxBitrateBps: 2_200_000,
    },
    {
      id: '1080p30',
      label: '1080p · 30 帧（默认）',
      shortLabel: '1080p 30fps',
      width: 1920,
      height: 1080,
      frameRate: 30,
      maxBitrateBps: 3_500_000,
    },
    {
      id: '1080p60',
      label: '1080p · 60 帧（高帧率）',
      shortLabel: '1080p 60fps',
      width: 1920,
      height: 1080,
      frameRate: 60,
      maxBitrateBps: 5_500_000,
    },
  ];

export const SCREEN_QUALITY_STORAGE_KEY = 'samewave:screen-quality';
export const SCREEN_MODE_STORAGE_KEY = 'samewave:screen-mode';

type PreferenceStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): PreferenceStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function getScreenQualityPreset(
  id: string | null | undefined,
): ScreenShareQualityPreset {
  return (
    SCREEN_SHARE_QUALITY_PRESETS.find((preset) => preset.id === id) ??
    SCREEN_SHARE_QUALITY_PRESETS.find(
      (preset) => preset.id === DEFAULT_SCREEN_QUALITY_ID,
    )!
  );
}

export function loadScreenQuality(
  storage = browserStorage(),
): ScreenShareQualityId {
  if (!storage) return DEFAULT_SCREEN_QUALITY_ID;
  try {
    return getScreenQualityPreset(storage.getItem(SCREEN_QUALITY_STORAGE_KEY))
      .id;
  } catch {
    return DEFAULT_SCREEN_QUALITY_ID;
  }
}

export function saveScreenQuality(
  id: ScreenShareQualityId,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (id === DEFAULT_SCREEN_QUALITY_ID)
      storage.removeItem(SCREEN_QUALITY_STORAGE_KEY);
    else storage.setItem(SCREEN_QUALITY_STORAGE_KEY, id);
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}

export function loadScreenContentMode(
  storage = browserStorage(),
): ScreenShareContentMode {
  if (!storage) return DEFAULT_SCREEN_CONTENT_MODE;
  try {
    return storage.getItem(SCREEN_MODE_STORAGE_KEY) === 'detail'
      ? 'detail'
      : 'motion';
  } catch {
    return DEFAULT_SCREEN_CONTENT_MODE;
  }
}

export function saveScreenContentMode(
  mode: ScreenShareContentMode,
  storage = browserStorage(),
): void {
  if (!storage) return;
  try {
    if (mode === DEFAULT_SCREEN_CONTENT_MODE)
      storage.removeItem(SCREEN_MODE_STORAGE_KEY);
    else storage.setItem(SCREEN_MODE_STORAGE_KEY, mode);
  } catch {
    /* 忽略受限存储环境的写入异常。 */
  }
}
