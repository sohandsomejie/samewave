interface MicrophoneRequest {
  request: () => Promise<MediaStream>;
  signal: AbortSignal;
  timeoutMs?: number;
}

/** getUserMedia 无法主动取消；停止等待后仍需释放迟到的设备流。 */
export function requestMicrophone({
  request,
  signal,
  timeoutMs = 20000,
}: MicrophoneRequest): Promise<MediaStream> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('加入已取消。', 'AbortError'));
      return;
    }
    let settled = false;
    const finish = () => {
      settled = true;
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    };
    const cancel = () => {
      finish();
      reject(new DOMException('加入已取消。', 'AbortError'));
    };
    const timer = setTimeout(() => {
      finish();
      reject(
        new Error(
          '等待麦克风响应超时。请检查地址栏的网站麦克风权限，以及系统是否允许 Chrome 使用麦克风，然后重试。',
        ),
      );
    }, timeoutMs);
    signal.addEventListener('abort', cancel, { once: true });
    try {
      void request().then(
        (stream) => {
          if (settled) {
            stream.getTracks().forEach((track) => track.stop());
            return;
          }
          finish();
          resolve(stream);
        },
        (reason: unknown) => {
          if (settled) return;
          finish();
          reject(reason);
        },
      );
    } catch (reason) {
      finish();
      reject(reason);
    }
  });
}
