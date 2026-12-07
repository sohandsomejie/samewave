/** 用户偏好独立于房间原型保存，接入真实业务时沿用此键。 */
export const NICKNAME_STORAGE_KEY = 'samewave:nickname';
const LEGACY_NICKNAME_STORAGE_KEY = 'samewave:prototype:nickname';
type NicknameStorage = Pick<Storage, 'getItem' | 'setItem'>;

function browserStorage(): NicknameStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function saveNickname(
  nickname: string,
  storage = browserStorage(),
): boolean {
  const value = nickname.trim();
  if (!value || !storage) return false;
  try {
    storage.setItem(NICKNAME_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}

export function loadNickname(storage = browserStorage()): string {
  if (!storage) return '';
  try {
    const saved = storage.getItem(NICKNAME_STORAGE_KEY)?.trim();
    if (saved) return saved;
    const legacy = storage.getItem(LEGACY_NICKNAME_STORAGE_KEY)?.trim() ?? '';
    if (legacy) saveNickname(legacy, storage);
    return legacy;
  } catch {
    return '';
  }
}
