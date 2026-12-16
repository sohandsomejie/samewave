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
  if (options.RTCRtpSender) replace('RTCRtpSender', options.RTCRtpSender);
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

test('支持接收历史聊天记录、发送消息与接收实时聊天广播', async (t) => {
  const track = { enabled: true, onended: null, stop: t.mock.fn() };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const request = t.mock.fn(async () => stream);
  const { room, sentMessages, socket } = mountRoom(t, request);

  // 未加入前不可发送
  assert.equal(room.sendChatMessage('你好'), false);

  assert.equal(await room.join('老铁', true), true);
  assert.equal(room.sendChatMessage('  开黑房间号 8888  '), true);
  assert.deepEqual(sentMessages.at(-1), {
    type: 'chat',
    text: '开黑房间号 8888',
  });

  socket().receive({
    type: 'chat',
    message: {
      id: 'm1',
      senderId: 'self',
      senderName: '老铁',
      text: '开黑房间号 8888',
      sentAt: Date.now(),
    },
  });
  assert.equal(room.chatMessages.value.length, 1);
  assert.equal(room.chatMessages.value[0].text, '开黑房间号 8888');
  room.leave();
});

test('屏幕共享仅向主动观看的成员推流并限制码率，停止观看与停止共享不影响语音', async (t) => {
  const micTrack = {
    kind: 'audio',
    enabled: true,
    onended: null,
    stop: t.mock.fn(),
  };
  const screenVideoTrack = {
    kind: 'video',
    enabled: true,
    contentHint: '',
    onended: null,
    applyConstraints: t.mock.fn(async () => {}),
    stop: t.mock.fn(),
  };
  const getUserMedia = t.mock.fn(async () => ({
    getTracks: () => [micTrack],
    getAudioTracks: () => [micTrack],
  }));
  const getDisplayMedia = t.mock.fn(async () => ({
    getTracks: () => [screenVideoTrack],
    getVideoTracks: () => [screenVideoTrack],
    getAudioTracks: () => [],
  }));

  const addedTracks = [];
  const removedSenders = [];
  const appliedParams = [];
  const codecPreferencesCalls = [];
  const FakeRTCRtpSender = {
    getCapabilities: (kind) =>
      kind === 'video'
        ? {
            codecs: [
              { mimeType: 'video/VP8' },
              { mimeType: 'video/VP9' },
              {
                mimeType: 'video/H264',
                sdpFmtpLine: 'level-asymmetry-allowed=1;packetization-mode=0',
              },
              {
                mimeType: 'video/H264',
                sdpFmtpLine: 'level-asymmetry-allowed=1;packetization-mode=1',
              },
              { mimeType: 'video/rtx' },
            ],
          }
        : null,
  };
  class FakePeerConnection {
    connectionState = 'connected';
    signalingState = 'stable';
    transceivers = [];
    addTrack(track) {
      const sender = {
        track,
        getParameters: () => ({ encodings: [{}] }),
        setParameters: async (params) => {
          appliedParams.push(params);
        },
      };
      this.transceivers.push({
        sender,
        setCodecPreferences: (codecs) => {
          codecPreferencesCalls.push(codecs);
        },
      });
      addedTracks.push(track);
      return sender;
    }
    getTransceivers() {
      return this.transceivers;
    }
    removeTrack(sender) {
      removedSenders.push(sender);
    }
    close() {}
  }
  class FakeAudio {
    autoplay = true;
    srcObject = null;
    volume = 1;
    muted = false;
    pause() {}
    play() {
      return Promise.resolve();
    }
  }

  const { room, sentMessages, storageMap, socket } = mountRoom(
    t,
    getUserMedia,
    {
      otherMembers: [
        { id: 'peer-1', nickname: '好友A', muted: false, speaking: false },
      ],
      RTCPeerConnection: FakePeerConnection,
      RTCRtpSender: FakeRTCRtpSender,
      Audio: FakeAudio,
    },
  );
  globalThis.navigator.mediaDevices.getDisplayMedia = getDisplayMedia;

  assert.equal(await room.join('主播', false), true);
  assert.equal(addedTracks.length, 1); // 初始仅语音轨道

  // 开始共享：默认流畅优先（motion），未有人观看前不向 peer-1 发送视频轨道
  assert.equal(room.screenContentMode.value, 'motion');
  assert.equal(await room.startScreenShare(), true);
  assert.equal(screenVideoTrack.contentHint, 'motion');
  assert.deepEqual(sentMessages.at(-1), {
    type: 'share-start',
    hasAudio: false,
  });
  socket().receive({
    type: 'room',
    room: {
      capacity: 5,
      members: socket().members,
      screenShare: { sharerId: 'self', hasAudio: false, watchers: [] },
    },
  });
  assert.equal(addedTracks.length, 1);

  // peer-1 点击观看 -> 默认 1080p 30fps（3.5Mbps / 30fps / maintain-framerate）并优先协商 H.264 硬件编码
  socket().receive({
    type: 'room',
    room: {
      capacity: 5,
      members: socket().members,
      screenShare: { sharerId: 'self', hasAudio: false, watchers: ['peer-1'] },
    },
  });
  assert.equal(room.screenQuality.value, '1080p30');
  assert.equal(addedTracks.length, 2);
  assert.equal(addedTracks[1], screenVideoTrack);
  assert.equal(codecPreferencesCalls.length, 1);
  assert.equal(codecPreferencesCalls[0][0].mimeType, 'video/H264');
  assert.match(codecPreferencesCalls[0][0].sdpFmtpLine, /packetization-mode=1/);
  assert.equal(codecPreferencesCalls[0].at(-1).mimeType, 'video/rtx');
  assert.equal(appliedParams[0]?.encodings?.[0]?.maxBitrate, 3_500_000);
  assert.equal(appliedParams[0]?.encodings?.[0]?.maxFramerate, 30);
  assert.equal(appliedParams[0]?.degradationPreference, 'maintain-framerate');

  // 共享中热切换为清晰优先（detail） -> 更新 contentHint、degradationPreference 并持久化
  room.setScreenContentMode('detail');
  assert.equal(room.screenContentMode.value, 'detail');
  assert.equal(screenVideoTrack.contentHint, 'detail');
  assert.equal(storageMap.get('samewave:screen-mode'), 'detail');
  assert.equal(
    appliedParams.at(-1)?.degradationPreference,
    'maintain-resolution',
  );

  // 共享中热切换画质为 720p 15fps -> 应用新约束与码率上限并持久化
  await room.setScreenQuality('720p15');
  assert.equal(room.screenQuality.value, '720p15');
  assert.equal(screenVideoTrack.applyConstraints.mock.callCount(), 1);
  assert.equal(appliedParams.at(-1)?.encodings?.[0]?.maxBitrate, 1_200_000);
  assert.equal(appliedParams.at(-1)?.encodings?.[0]?.maxFramerate, 15);
  assert.equal(
    appliedParams.at(-1)?.degradationPreference,
    'maintain-resolution',
  );

  // peer-1 停止观看 -> 移除视频 sender，不停止本地采集与语音
  socket().receive({
    type: 'room',
    room: {
      capacity: 5,
      members: socket().members,
      screenShare: { sharerId: 'self', hasAudio: false, watchers: [] },
    },
  });
  assert.equal(removedSenders.length, 1);
  assert.equal(screenVideoTrack.stop.mock.callCount(), 0);
  assert.equal(micTrack.stop.mock.callCount(), 0);

  // 主动停止共享 -> 释放屏幕轨道、发 share-stop，但语音轨道继续运行
  room.stopScreenShare();
  assert.equal(screenVideoTrack.stop.mock.callCount(), 1);
  assert.equal(micTrack.stop.mock.callCount(), 0);
  assert.deepEqual(sentMessages.at(-1), { type: 'share-stop' });
  room.leave();
});

test('支持按键说话（PTT）模式切换、快捷键持久化、按住开麦/松开闭麦与提示音开关', async (t) => {
  const track = {
    kind: 'audio',
    enabled: true,
    onended: null,
    stop: t.mock.fn(),
  };
  const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
  const request = t.mock.fn(async () => stream);
  const { room, storageMap } = mountRoom(t, request);

  assert.equal(room.inputMode.value, 'voice');
  assert.equal(room.pttKeyLabel.value, '空格');
  assert.equal(room.soundEffectsEnabled.value, true);

  assert.equal(await room.join('玩家1', false), true);
  assert.equal(room.muted.value, false);
  assert.equal(track.enabled, true);

  // 切换到按键说话 -> 自动闭麦并持久化
  room.setInputMode('ptt');
  assert.equal(room.inputMode.value, 'ptt');
  assert.equal(storageMap.get('samewave:input-mode'), 'ptt');
  assert.equal(room.muted.value, true);
  assert.equal(track.enabled, false);

  // 修改快捷键为 KeyV
  room.setPttKey('KeyV');
  assert.equal(room.pttKey.value, 'KeyV');
  assert.equal(room.pttKeyLabel.value, 'V');
  assert.equal(storageMap.get('samewave:ptt-key'), 'KeyV');

  // 按住说话 -> 开麦；立即松开 -> 恢复闭麦
  room.pressPtt();
  assert.equal(room.pttActive.value, true);
  assert.equal(room.muted.value, false);
  assert.equal(track.enabled, true);

  room.releasePtt(true);
  assert.equal(room.pttActive.value, false);
  assert.equal(room.muted.value, true);
  assert.equal(track.enabled, false);

  // 关闭提示音并持久化
  room.setSoundEffectsEnabled(false);
  assert.equal(room.soundEffectsEnabled.value, false);
  assert.equal(storageMap.get('samewave:sound-effects'), '0');

  // 切回自由麦 -> 自动恢复开麦
  room.setInputMode('voice');
  assert.equal(room.inputMode.value, 'voice');
  assert.equal(storageMap.has('samewave:input-mode'), false);
  assert.equal(room.muted.value, false);
  assert.equal(track.enabled, true);

  room.leave();
});

test('支持 AI 降噪、人声门限阈值持久化与自动增益（AGC）热切换', async (t) => {
  const track1 = {
    kind: 'audio',
    label: '桌面麦克风',
    enabled: true,
    muted: false,
    onended: null,
    onmute: null,
    onunmute: null,
    stop: t.mock.fn(),
  };
  const track2 = {
    kind: 'audio',
    label: '桌面麦克风',
    enabled: true,
    muted: false,
    onended: null,
    onmute: null,
    onunmute: null,
    stop: t.mock.fn(),
  };
  const capturedConstraints = [];
  let callIdx = 0;
  const request = t.mock.fn(async (constraints) => {
    capturedConstraints.push(constraints);
    const track = ++callIdx === 1 ? track1 : track2;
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
  class FakeAudio {
    autoplay = true;
    srcObject = null;
    volume = 1;
    muted = false;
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

  // 默认开启 AI 降噪、人声门限（-50dB）与 AGC
  assert.equal(room.aiNoiseSuppression.value, true);
  assert.equal(room.noiseGateEnabled.value, true);
  assert.equal(room.noiseGateThresholdDb.value, -50);
  assert.equal(room.autoGainControl.value, true);

  assert.equal(await room.join('玩家', false), true);
  assert.equal(capturedConstraints[0]?.audio?.autoGainControl, true);

  // 关闭 AI 降噪与门限并验证持久化
  room.setAiNoiseSuppression(false);
  assert.equal(room.aiNoiseSuppression.value, false);
  assert.equal(storageMap.get('samewave:ai-denoise'), '0');

  room.setNoiseGateThresholdDb(-38);
  assert.equal(room.noiseGateThresholdDb.value, -38);
  assert.equal(storageMap.get('samewave:noise-gate-db'), '-38');

  // 超范围阈值自动钳制到 [-75, -20]
  room.setNoiseGateThresholdDb(-100);
  assert.equal(room.noiseGateThresholdDb.value, -75);

  room.setNoiseGateEnabled(false);
  assert.equal(room.noiseGateEnabled.value, false);
  assert.equal(storageMap.get('samewave:noise-gate'), '0');

  // 关闭 AGC 会以 autoGainControl: false 重新采集并热替换发送轨
  assert.equal(await room.setAutoGainControl(false), true);
  assert.equal(room.autoGainControl.value, false);
  assert.equal(storageMap.get('samewave:auto-gain'), '0');
  assert.equal(capturedConstraints[1]?.audio?.autoGainControl, false);
  assert.equal(replaceTrack.mock.callCount(), 1);
  assert.equal(replaceTrack.mock.calls[0].arguments[0], track2);
  assert.equal(track1.stop.mock.callCount(), 1);

  room.leave();
  assert.equal(track2.stop.mock.callCount(), 1);
});
