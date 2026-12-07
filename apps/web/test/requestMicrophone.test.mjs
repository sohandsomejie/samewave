import assert from 'node:assert/strict';
import { test } from 'node:test';
import { requestMicrophone } from '../src/features/room/requestMicrophone.ts';

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
}
function stream(t) {
  const stop = t.mock.fn();
  return { value: { getTracks: () => [{ stop }] }, stop };
}

test('浏览器始终不响应时，20 秒后结束等待并给出权限检查提示', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const waiting = requestMicrophone({
    request: () => new Promise(() => {}),
    signal: new AbortController().signal,
  });
  const rejected = assert.rejects(
    waiting,
    /等待麦克风响应超时.*系统是否允许 Chrome/,
  );
  t.mock.timers.tick(20000);
  await rejected;
});

test('超时后才授权的麦克风流立即释放', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = deferred();
  const mic = stream(t);
  const waiting = requestMicrophone({
    request: () => pending.promise,
    signal: new AbortController().signal,
  });
  const rejected = assert.rejects(waiting, /超时/);
  t.mock.timers.tick(20000);
  await rejected;
  pending.resolve(mic.value);
  await pending.promise;
  assert.equal(mic.stop.mock.callCount(), 1);
});

test('取消时立即结束等待，迟到的设备流不会保持采集', async (t) => {
  const pending = deferred();
  const controller = new AbortController();
  const mic = stream(t);
  const waiting = requestMicrophone({
    request: () => pending.promise,
    signal: controller.signal,
  });
  const rejected = assert.rejects(waiting, { name: 'AbortError' });
  controller.abort();
  await rejected;
  pending.resolve(mic.value);
  await pending.promise;
  assert.equal(mic.stop.mock.callCount(), 1);
});

test('正常授权移交设备流，不会被遗留超时或取消停止', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const mic = stream(t);
  const controller = new AbortController();
  assert.equal(
    await requestMicrophone({
      request: async () => mic.value,
      signal: controller.signal,
    }),
    mic.value,
  );
  t.mock.timers.tick(20000);
  controller.abort();
  assert.equal(mic.stop.mock.callCount(), 0);
});

test('授权拒绝原样返回，不等待超时', async () => {
  const denied = new DOMException('Permission denied', 'NotAllowedError');
  await assert.rejects(
    requestMicrophone({
      request: () => Promise.reject(denied),
      signal: new AbortController().signal,
    }),
    (error) => error === denied,
  );
});

test('已取消的操作不再请求设备', async (t) => {
  const controller = new AbortController();
  controller.abort();
  const request = t.mock.fn();
  await assert.rejects(
    requestMicrophone({ request, signal: controller.signal }),
    { name: 'AbortError' },
  );
  assert.equal(request.mock.callCount(), 0);
});

test('旧请求迟到只清理旧流，不影响重试后成功的流', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const pending = deferred();
  const oldMic = stream(t);
  const newMic = stream(t);
  const old = requestMicrophone({
    request: () => pending.promise,
    signal: new AbortController().signal,
  });
  const rejected = assert.rejects(old, /超时/);
  t.mock.timers.tick(20000);
  await rejected;
  await requestMicrophone({
    request: async () => newMic.value,
    signal: new AbortController().signal,
  });
  pending.resolve(oldMic.value);
  await pending.promise;
  assert.equal(oldMic.stop.mock.callCount(), 1);
  assert.equal(newMic.stop.mock.callCount(), 0);
});
