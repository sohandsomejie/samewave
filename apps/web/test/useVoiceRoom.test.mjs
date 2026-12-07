import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRenderer } from 'vue';
import { useVoiceRoom } from '../src/features/room/useVoiceRoom.ts';

function mountRoom(t, getUserMedia, options = {}) {
  const original = new Map();
  function replace(name, value) {
    original.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, value });
  }
  const storageMap = new Map(Object.entries(options.storage ?? {}));
  const localStorage = {
    getItem: (key) => storageMap.get(key) ?? null,
    setItem: (key, value) => storageMap.set(key, String(value)),
    removeItem: (key) => storageMap.delete(key),
  };
  const audioContext = t.mock.fn(() => {
    throw new Error('音频输出初始化不可用');
  });
  replace('AudioContext', audioContext);
  replace('navigator', { mediaDevices: { getUserMedia } });
  replace('window', {
    isSecureContext: true,
    location: { href: 'http://localhost:5173/', protocol: 'http:' },
    localStorage,
  });
  const sentMessages = [];
  let activeSocket = null;
  class Socket {
    static OPEN = 1;
    readyState = 1;
    members = [];
    constructor() {
      activeSocket = this;
      queueMicrotask(() =>
        this.receive({
          type: 'welcome',
          room: this.room(),
          passcodeRequired: Boolean(options.passcodeRequired),
        }),
      );
    }
    room() {
      return { capacity: 5, members: this.members };
    }
    receive(message) {
      this.onmessage?.({ data: JSON.stringify(message) });
    }
    send(raw) {
      const message = JSON.parse(raw);
      sentMessages.push(message);
      if (message.type === 'join') {
        if (options.passcode && message.passcode !== options.passcode) {
          queueMicrotask(() =>
            this.receive({
              type: 'error',
              code: 'INVALID_PASSCODE',
              message: '房间口令不正确，请向朋友确认。',
            }),
          );
          return;
        }
        this.members = [
          {
            id: 'self',
            nickname: message.nickname,
            muted: message.muted,
            speaking: false,
          },
          ...(options.otherMembers ?? []),
        ];
        queueMicrotask(() =>
          this.receive({
            type: 'joined',
            id: 'self',
            room: this.room(),
            iceServers: options.iceServers ?? [],
            ...(options.iceExpiresAt !== undefined
              ? { iceExpiresAt: options.iceExpiresAt }
              : {}),
          }),
        );
      } else if (message.type === 'refresh-ice' && options.onRefreshIce) {
        queueMicrotask(() => this.receive(options.onRefreshIce()));
      }
    }
    close() {
      this.readyState = 3;
      this.onclose?.();
    }
  }
  replace('WebSocket', Socket);
  if (options.RTCPeerConnection)
    replace('RTCPeerConnection', options.RTCPeerConnection);
  if (options.Audio) replace('Audio', options.Audio);
  const renderer = createRenderer({
    createElement: () => ({}),
    createText: () => ({}),
    createComment: () => ({}),
    insert() {},
    remove() {},
    setText() {},
    setElementText() {},
    patchProp() {},
    parentNode: () => null,
    nextSibling: () => null,
  });
  let room;
  const app = renderer.createApp({
    setup() {
      room = useVoiceRoom();
      return () => null;
    },
  });
  app.mount({});
  t.after(() => {
    app.unmount();
    for (const [name, descriptor] of original) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else delete globalThis[name];
    }
  });
  return {
    room,
    audioContext,
    localStorage,
    storageMap,
    sentMessages,
    socket: () => activeSocket,
  };
}

test('加入流程不依赖 AudioContext 或输出设备初始化，静音加入后能正常退出', async (t) => {
  const track = { enabled: true, onended: null, stop: t.mock.fn() };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const request = t.mock.fn(async () => stream);
  const { room, audioContext } = mountRoom(t, request);
  assert.equal(await room.join('语音回归', true), true);
  assert.equal(audioContext.mock.callCount(), 0);
  assert.equal(request.mock.callCount(), 1);
  assert.equal(room.phase.value, 'joined');
  assert.equal(room.members.value.length, 1);
  assert.equal(track.enabled, false);
  room.leave();
  assert.equal(room.phase.value, 'idle');
  assert.equal(track.stop.mock.callCount(), 1);
});

test('麦克风无响应时可取消，旧请求后来授权不会把用户带入房间', async (t) => {
  let resolve;
  const request = t.mock.fn(
    () =>
      new Promise((yes) => {
        resolve = yes;
      }),
  );
  const { room, audioContext } = mountRoom(t, request);
  const joining = room.join('取消回归', true);
  // 等待已连接的信令和加入流程的微任务；不等待真实时钟。
  await Promise.resolve();
  await Promise.resolve();
  assert.equal(request.mock.callCount(), 1);
  assert.equal(audioContext.mock.callCount(), 0);
  assert.equal(room.joinProgress.value, '正在等待麦克风…');
  room.cancelJoin();
  assert.equal(await joining, false);
  const stop = t.mock.fn();
  resolve({ getTracks: () => [{ stop }] });
  await Promise.resolve();
  assert.equal(stop.mock.callCount(), 1);
  assert.equal(room.phase.value, 'idle');
  assert.equal(room.members.value.length, 0);
});

test('开启口令时缺少口令提前拦截，错误口令清除缓存，正确口令保存并成功加入', async (t) => {
  const track = { enabled: true, onended: null, stop: t.mock.fn() };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const request = t.mock.fn(async () => stream);
  const { room, storageMap } = mountRoom(t, request, {
    passcodeRequired: true,
    passcode: 'party-night',
    storage: { 'samewave:passcode': 'stale-code' },
  });

  // 缺口令时在请求麦克风前直接失败
  assert.equal(await room.join('小明', true, ''), false);
  assert.equal(request.mock.callCount(), 0);
  assert.equal(room.error.value, '请输入房间口令。');

  // 旧错误口令会清空本地缓存
  assert.equal(await room.join('小明', true, 'stale-code'), false);
  assert.equal(room.savedPasscode.value, '');
  assert.equal(storageMap.has('samewave:passcode'), false);

  // 正确口令加入并写入缓存
  assert.equal(await room.join('小明', true, 'party-night'), true);
  assert.equal(room.phase.value, 'joined');
  assert.equal(room.savedPasscode.value, 'party-night');
  assert.equal(storageMap.get('samewave:passcode'), 'party-night');
  room.leave();
});

test('收到 ice-servers 后热更新现有 PeerConnection 配置并更新到期时间', async (t) => {
  const track = { enabled: true, onended: null, stop: t.mock.fn() };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const request = t.mock.fn(async () => stream);
  const setConfiguration = t.mock.fn();
  class FakePeerConnection {
    connectionState = 'connected';
    signalingState = 'stable';
    addTrack() {}
    setConfiguration(config) {
      setConfiguration(config);
    }
    close() {}
  }
  class FakeAudio {
    autoplay = true;
    srcObject = null;
    pause() {}
    play() {
      return Promise.resolve();
    }
  }
  const initialExpiry = Date.now() + 3600_000;
  const renewedExpiry = Date.now() + 7200_000;
  const { room, socket } = mountRoom(t, request, {
    otherMembers: [
      { id: 'peer-1', nickname: '好友', muted: false, speaking: false },
    ],
    iceServers: [
      {
        urls: ['turn:turn.example.com:3478?transport=udp'],
        username: 'old',
        credential: 'old-cred',
      },
    ],
    iceExpiresAt: initialExpiry,
    RTCPeerConnection: FakePeerConnection,
    Audio: FakeAudio,
  });

  assert.equal(await room.join('老铁', true), true);
  assert.equal(room.iceExpiresAt.value, initialExpiry);

  const renewedServers = [
    {
      urls: ['turn:turn.example.com:3478?transport=udp'],
      username: 'new',
      credential: 'new-cred',
    },
  ];
  socket().receive({
    type: 'ice-servers',
    iceServers: renewedServers,
    iceExpiresAt: renewedExpiry,
  });
  assert.equal(room.iceExpiresAt.value, renewedExpiry);
  assert.equal(setConfiguration.mock.callCount(), 1);
  assert.deepEqual(setConfiguration.mock.calls[0].arguments[0], {
    iceServers: renewedServers,
    iceTransportPolicy: 'all',
  });
  room.leave();
});

test('切换强制中继（TURN）设置会持久化并热更新现有 PeerConnection 与触发 ICE 重启', async (t) => {
  const track = { enabled: true, onended: null, stop: t.mock.fn() };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const request = t.mock.fn(async () => stream);
  const setConfiguration = t.mock.fn();
  const restartIce = t.mock.fn();
  const initConfigs = [];
  class FakePeerConnection {
    connectionState = 'connected';
    signalingState = 'stable';
    constructor(config) {
      initConfigs.push(config);
    }
    addTrack() {}
    setConfiguration(config) {
      setConfiguration(config);
    }
    restartIce() {
      restartIce();
    }
    close() {}
  }
  class FakeAudio {
    autoplay = true;
    srcObject = null;
    pause() {}
    play() {
      return Promise.resolve();
    }
  }
  const servers = [
    {
      urls: ['turn:turn.example.com:3478?transport=udp'],
      username: 'u1',
      credential: 'c1',
    },
  ];
  const { room, storageMap } = mountRoom(t, request, {
    otherMembers: [
      { id: 'peer-1', nickname: '好友', muted: false, speaking: false },
    ],
    iceServers: servers,
    RTCPeerConnection: FakePeerConnection,
    Audio: FakeAudio,
  });

  assert.equal(room.forceRelay.value, false);
  assert.equal(await room.join('老铁', true), true);
  assert.equal(initConfigs[0].iceTransportPolicy, 'all');

  room.setForceRelay(true);
  assert.equal(room.forceRelay.value, true);
  assert.equal(storageMap.get('samewave:force-relay'), '1');
  assert.equal(setConfiguration.mock.callCount(), 1);
  assert.equal(
    setConfiguration.mock.calls[0].arguments[0].iceTransportPolicy,
    'relay',
  );
  assert.equal(restartIce.mock.callCount(), 1);
  assert.equal(room.connectionDetails.value[0]?.state, 'connected');
  assert.equal(room.connectionDetails.value[0]?.route, 'unknown');

  room.setForceRelay(false);
  assert.equal(room.forceRelay.value, false);
  assert.equal(storageMap.has('samewave:force-relay'), false);
  assert.equal(setConfiguration.mock.callCount(), 2);
  assert.equal(
    setConfiguration.mock.calls[1].arguments[0].iceTransportPolicy,
    'all',
  );
  assert.equal(restartIce.mock.callCount(), 2);
  room.leave();
});

test('支持单人音量调节、本地静音、耳麦静音（Deafen）及通话中热切换麦克风', async (t) => {
  const track1 = {
    kind: 'audio',
    label: '默认麦克风',
    enabled: true,
    muted: false,
    onended: null,
    onmute: null,
    onunmute: null,
    stop: t.mock.fn(),
  };
  const track2 = {
    kind: 'audio',
    label: 'USB 耳机麦',
    enabled: true,
    muted: false,
    onended: null,
    onmute: null,
    onunmute: null,
    stop: t.mock.fn(),
  };
  let callCount = 0;
  const request = t.mock.fn(async () => {
    const track = ++callCount === 1 ? track1 : track2;
    return { getTracks: () => [track], getAudioTracks: () => [track] };
  });
  const replaceTrack = t.mock.fn(async () => {});
  class FakePeerConnection {
    connectionState = 'connected';
    signalingState = 'stable';
    addTrack() {}
    getSenders() {
      return [{ track: track1, replaceTrack }];
    }
    close() {}
  }
  const createdAudios = [];
  class FakeAudio {
    autoplay = true;
    srcObject = null;
    volume = 1;
    muted = false;
    constructor() {
      createdAudios.push(this);
    }
    pause() {}
    play() {
      return Promise.resolve();
    }
  }
  const { room, storageMap } = mountRoom(t, request, {
    otherMembers: [
      { id: 'peer-1', nickname: '好友A', muted: false, speaking: false },
    ],
    RTCPeerConnection: FakePeerConnection,
    Audio: FakeAudio,
  });

  assert.equal(await room.join('我', false), true);
  assert.equal(createdAudios.length, 1);
  assert.equal(createdAudios[0].volume, 1);
  assert.equal(createdAudios[0].muted, false);

  // 单人音量调节与持久化
  room.setPeerVolume('peer-1', 40);
  assert.equal(createdAudios[0].volume, 0.4);
  assert.equal(createdAudios[0].muted, false);
  assert.equal(
    JSON.parse(storageMap.get('samewave:peer-volumes'))['好友A'],
    0.4,
  );

  // 本地屏蔽单个好友
  room.togglePeerMute('peer-1');
  assert.equal(createdAudios[0].muted, true);
  room.togglePeerMute('peer-1');
  assert.equal(createdAudios[0].muted, false);

  // 耳麦静音：同时静音远端与本地麦克风，关闭后恢复
  room.toggleDeafen();
  assert.equal(room.deafened.value, true);
  assert.equal(room.muted.value, true);
  assert.equal(createdAudios[0].muted, true);
  assert.equal(track1.enabled, false);
  room.toggleDeafen();
  assert.equal(room.deafened.value, false);
  assert.equal(room.muted.value, false);
  assert.equal(createdAudios[0].muted, false);
  assert.equal(track1.enabled, true);

  // 通话中热切换麦克风（replaceTrack）
  assert.equal(await room.selectMicrophone('usb-mic-2'), true);
  assert.equal(storageMap.get('samewave:mic-device-id'), 'usb-mic-2');
  assert.equal(replaceTrack.mock.callCount(), 1);
  assert.equal(replaceTrack.mock.calls[0].arguments[0], track2);
  assert.equal(track1.stop.mock.callCount(), 1);
  assert.equal(room.activeMicLabel.value, 'USB 耳机麦');

  room.leave();
  assert.equal(track2.stop.mock.callCount(), 1);
});
