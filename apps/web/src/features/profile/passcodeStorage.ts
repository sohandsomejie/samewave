/** 房间口令仅在服务端要求口令且验证通过后保存到当前浏览器，便于朋友下次自动回填。 */
export const PASSCODE_STORAGE_KEY = 'samewave:passcode';
type PasscodeStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function browserStorage(): PasscodeStorage | undefined {
  try {
    return typeof window === 'undefined' ? undefined : window.localStorage;
  } catch {
    return undefined;
  }
}

export function savePasscode(
  passcode: string,
  storage = browserStorage(),
): boolean {
  const value = passcode.trim();
  if (!value || !storage) return false;
  try {
    storage.setItem(PASSCODE_STORAGE_KEY, value);
    return true;
  } catch {
    return false;
  }
}

export function loadPasscode(storage = browserStorage()): string {
  if (!storage) return '';
  try {
    return storage.getItem(PASSCODE_STORAGE_KEY)?.trim() ?? '';
  } catch {
    return '';
  }
}

export function clearPasscode(storage = browserStorage()): void {
  if (!storage) return;
  try {
    storage.removeItem(PASSCODE_STORAGE_KEY);
  } catch {
    /* 忽略受限存储环境的清理异常。 */
  }
}
