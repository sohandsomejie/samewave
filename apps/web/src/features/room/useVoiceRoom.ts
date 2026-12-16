import {
  computed,
  markRaw,
  onBeforeUnmount,
  onMounted,
  ref,
  shallowRef,
} from 'vue';
import type {
  ChatMessage,
  ClientMessage,
  IceServerConfig,
  RoomParticipant,
  RoomSnapshot,
  ScreenShareState,
  ServerMessage,
} from '@samewave/shared';
import {
  CHAT_HISTORY_LIMIT,
  CHAT_MESSAGE_MAX_LENGTH,
  PASSCODE_MAX_LENGTH,
  ROOM_CAPACITY,
} from '@samewave/shared';
import { loadNickname, saveNickname } from '../profile/nicknameStorage';
import {
  clearPasscode,
  loadPasscode,
  savePasscode,
} from '../profile/passcodeStorage';
import {
  clampNoiseGateDb,
  formatPttKeyLabel,
  loadAiNoiseSuppression,
  loadAutoGainControl,
  loadInputMode,
  loadMicDeviceId,
  loadNoiseGateEnabled,
  loadNoiseGateThresholdDb,
  loadPeerVolumes,
  loadPttKey,
  loadSoundEffectsEnabled,
  saveAiNoiseSuppression,
  saveAutoGainControl,
  saveInputMode,
  saveMicDeviceId,
  saveNoiseGateEnabled,
  saveNoiseGateThresholdDb,
  savePeerVolumes,
  savePttKey,
  saveSoundEffectsEnabled,
} from '../profile/audioStorage';
import type { VoiceInputMode } from '../profile/audioStorage';
import { loadForceRelay, saveForceRelay } from '../profile/relayStorage';
import type { MicAudioProcessor } from './micAudioProcessor';
import {
  getScreenQualityPreset,
  loadScreenContentMode,
  loadScreenQuality,
  saveScreenContentMode,
  saveScreenQuality,
} from './screenShareQuality';
import type {
  ScreenShareContentMode,
  ScreenShareQualityId,
} from './screenShareQuality';
import { disposeRoomSound, playRoomSound } from './soundEffects';
import type { RoomSoundCue } from './soundEffects';
import type {
  AudioDeviceOption,
  PeerConnectionDetail,
  PeerRoute,
  RoomMember,
  SharingState,
  VideoLimitationReason,
  VideoStatsSummary,
} from './types';
import { VoicePeer } from './VoicePeer';
import { requestMicrophone } from './requestMicrophone';

interface PeerState {
  state: RTCPeerConnectionState;
  route: PeerRoute;
  rttMs: number | null;
  sendKbps: number | null;
  recvKbps: number | null;
  packetLossPercent: number | null;
  videoCodec: string | null;
  videoWidth: number | null;
  videoHeight: number | null;
  videoFps: number | null;
  videoEncoder: string | null;
  videoLimitation: VideoLimitationReason;
}
interface PeerEntry {
  peer: VoicePeer;
  audio: HTMLAudioElement;
}

const emptyPeerState = (
  state: RTCPeerConnectionState = 'connecting',
): PeerState => ({
  state,
  route: 'unknown',
  rttMs: null,
  sendKbps: null,
  recvKbps: null,
  packetLossPercent: null,
  videoCodec: null,
  videoWidth: null,
  videoHeight: null,
  videoFps: null,
  videoEncoder: null,
  videoLimitation: null,
});

export function useVoiceRoom() {
  const savedNickname = ref(loadNickname());
  const nickname = ref(savedNickname.value);
  const savedPasscode = ref(loadPasscode());
  const passcodeRequired = ref(false);
  const forceRelay = ref(loadForceRelay());
  const phase = ref<'idle' | 'joining' | 'joined'>('idle');
  const joinProgress = ref('正在连接房间…');
  const muted = ref(false);
  const deafened = ref(false);
  const inputMode = ref<VoiceInputMode>(loadInputMode());
  const pttKey = ref(loadPttKey());
  const pttKeyLabel = computed(() => formatPttKeyLabel(pttKey.value));
  const pttActive = ref(false);
  const soundEffectsEnabled = ref(loadSoundEffectsEnabled());
  const aiNoiseSuppression = ref(loadAiNoiseSuppression());
  const aiDenoiseActive = ref(false);
  const noiseGateEnabled = ref(loadNoiseGateEnabled());
  const noiseGateThresholdDb = ref(loadNoiseGateThresholdDb());
  const autoGainControl = ref(loadAutoGainControl());
  const localInputDb = ref(-90);
  const noiseGateOpen = ref(true);
  const audioInputs = ref<AudioDeviceOption[]>([]);
  const selectedMicId = ref(loadMicDeviceId());
  const activeMicLabel = ref('');
  const micHardwareMuted = ref(false);
  const localInputLevel = ref(0);
  const peerVolumes = ref<Record<string, number>>(loadPeerVolumes());
  const locallyMutedPeers = ref<Record<string, boolean>>({});
  const error = ref('');
  const toast = ref('');
  const playbackBlocked = ref(false);
  const signalState = ref<'connecting' | 'connected' | 'disconnected'>(
    'connecting',
  );
  const participants = ref<RoomParticipant[]>([]);
  const chatMessages = ref<ChatMessage[]>([]);
  const screenShare = ref<ScreenShareState | null>(null);
  const screenQuality = ref<ScreenShareQualityId>(loadScreenQuality());
  const screenContentMode = ref<ScreenShareContentMode>(
    loadScreenContentMode(),
  );
  const localScreenStream = shallowRef<MediaStream | null>(null);
  const remoteScreenStream = shallowRef<MediaStream | null>(null);
  const watchingScreen = ref(false);
  const peerStates = ref<Record<string, PeerState>>({});
  const selfId = ref('');
  const retrying = ref(false);
  const iceExpiresAt = ref<number | null>(null);
  const peers = new Map<string, PeerEntry>();
  let socket: WebSocket | null = null;
  let ready: Promise<void> | null = null;
  let rejectReady: ((error: Error) => void) | undefined;
  let pendingJoin: {
    resolve: () => void;
    reject: (error: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;
  let localStream: MediaStream | null = null;
  let audioProcessor: MicAudioProcessor | null = null;
  let audioProcessorGeneration = 0;
  let microphoneRequest: AbortController | null = null;
  let iceServers: IceServerConfig[] = [];
  let activePasscode = savedPasscode.value;
  let speaking = false;
  let lastSoundAt = 0;
  let mutedBeforeDeafen = false;
  let knownRemoteIds = new Set<string>();
  let pttReleaseTimer: ReturnType<typeof setTimeout> | undefined;
  let previewContext: AudioContext | null = null;
  let previewTimer: ReturnType<typeof setInterval> | undefined;
  let previewLevel: number | null = null;
  let desiredMembership = false;
  let disposed = false;
  let operation = 0;
  let reconnectAttempt = 0;
  let reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  let keepaliveTimer: ReturnType<typeof setInterval> | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let connectTimer: ReturnType<typeof setTimeout> | undefined;
  let activityTimer: ReturnType<typeof setInterval> | undefined;
  let statsTimer: ReturnType<typeof setInterval> | undefined;
  let iceRefreshTimer: ReturnType<typeof setTimeout> | undefined;
  let iceRefreshRetryTimer: ReturnType<typeof setTimeout> | undefined;

  function stopKeepalive() {
    clearInterval(keepaliveTimer);
    keepaliveTimer = undefined;
  }
  function startKeepalive() {
    stopKeepalive();
    keepaliveTimer = setInterval(() => {
      if (disposed) return;
      send({ type: 'ping' });
    }, 20000);
  }

  function clearIceRefreshTimers() {
    clearTimeout(iceRefreshTimer);
    clearTimeout(iceRefreshRetryTimer);
    iceRefreshTimer = undefined;
    iceRefreshRetryTimer = undefined;
  }
  function scheduleIceRefresh(expiresAt: number | undefined) {
    clearIceRefreshTimers();
    iceExpiresAt.value = expiresAt ?? null;
    if (!expiresAt || !desiredMembership || disposed) return;
    const remaining = expiresAt - Date.now();
    const delay = Math.max(1000, Math.floor(remaining * 0.75));
    iceRefreshTimer = setTimeout(() => {
      iceRefreshTimer = undefined;
      if (disposed || !desiredMembership) return;
      if (signalState.value === 'connected') send({ type: 'refresh-ice' });
      iceRefreshRetryTimer = setTimeout(() => {
        iceRefreshRetryTimer = undefined;
        if (
          !disposed &&
          desiredMembership &&
          phase.value === 'joined' &&
          signalState.value === 'connected'
        )
          send({ type: 'refresh-ice' });
      }, 30000);
    }, delay);
  }

  function notify(message: string) {
    clearTimeout(toastTimer);
    toast.value = message;
    toastTimer = setTimeout(() => {
      toast.value = '';
    }, 3500);
  }
  function send(message: ClientMessage) {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  }
  function getOutboundStream(): MediaStream | null {
    return audioProcessor?.outputStream ?? localStream;
  }
  function setMicTracksEnabled(enabled: boolean) {
    for (const track of localStream?.getAudioTracks() ?? [])
      track.enabled = enabled;
    if (audioProcessor) audioProcessor.outputTrack.enabled = enabled;
  }
  function destroyAudioProcessor() {
    ++audioProcessorGeneration;
    if (audioProcessor) {
      audioProcessor.destroy();
      audioProcessor = null;
    }
    aiDenoiseActive.value = false;
    noiseGateOpen.value = true;
    localInputDb.value = -90;
  }
  async function syncAudioProcessing(): Promise<void> {
    if (
      disposed ||
      phase.value !== 'joined' ||
      !localStream ||
      typeof AudioContext === 'undefined' ||
      typeof AudioWorkletNode === 'undefined'
    )
      return;

    const needsProcessor = aiNoiseSuppression.value || noiseGateEnabled.value;

    if (!needsProcessor) {
      if (audioProcessor) {
        const rawTrack = localStream.getAudioTracks()[0];
        if (rawTrack) {
          rawTrack.enabled = !muted.value;
          await Promise.all(
            [...peers.values()].map((entry) =>
              entry.peer.replaceAudioTrack(rawTrack),
            ),
          );
        }
        destroyAudioProcessor();
      }
      return;
    }

    if (audioProcessor) {
      await audioProcessor.updateConfig({
        aiNoiseSuppression: aiNoiseSuppression.value,
        noiseGateEnabled: noiseGateEnabled.value,
        noiseGateThresholdDb: noiseGateThresholdDb.value,
      });
      aiDenoiseActive.value = audioProcessor.aiActive();
      if (!noiseGateEnabled.value) noiseGateOpen.value = true;
      return;
    }

    const generation = ++audioProcessorGeneration;
    const rawStream = localStream;
    try {
      const { createMicAudioProcessor } = await import('./micAudioProcessor');
      if (
        generation !== audioProcessorGeneration ||
        disposed ||
        phase.value !== 'joined' ||
        localStream !== rawStream
      )
        return;

      const processor = await createMicAudioProcessor(
        rawStream,
        {
          aiNoiseSuppression: aiNoiseSuppression.value,
          noiseGateEnabled: noiseGateEnabled.value,
          noiseGateThresholdDb: noiseGateThresholdDb.value,
        },
        (sample) => {
          if (disposed || audioProcessor !== processor) return;
          if (muted.value) {
            localInputDb.value = -90;
            localInputLevel.value = 0;
            noiseGateOpen.value = false;
            return;
          }
          localInputDb.value = sample.db;
          localInputLevel.value = sample.level;
          noiseGateOpen.value = sample.open;
        },
      );

      if (
        generation !== audioProcessorGeneration ||
        disposed ||
        phase.value !== 'joined' ||
        localStream !== rawStream
      ) {
        processor.destroy();
        return;
      }

      audioProcessor = processor;
      processor.outputTrack.enabled = !muted.value;
      aiDenoiseActive.value = processor.aiActive();
      await Promise.all(
        [...peers.values()].map((entry) =>
          entry.peer.replaceAudioTrack(processor.outputTrack),
        ),
      );
    } catch {
      /* 浏览器不支持或初始化失败时静默保持原生麦克风轨道，不影响语音通话。 */
      aiDenoiseActive.value = false;
    }
  }
  function stopMicPreview() {
    clearInterval(previewTimer);
    previewTimer = undefined;
    previewLevel = null;
    const ctx = previewContext;
    previewContext = null;
    if (ctx) void ctx.close().catch(() => {});
  }
  function startMicPreview() {
    stopMicPreview();
    if (audioProcessor) return;
    if (!localStream || disposed || typeof AudioContext === 'undefined') return;
    try {
      const ctx = new AudioContext();
      const source = ctx.createMediaStreamSource(localStream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      const buffer = new Uint8Array(analyser.fftSize);
      previewContext = ctx;
      previewTimer = setInterval(() => {
        if (disposed || !localStream || muted.value) {
          previewLevel = 0;
          localInputLevel.value = 0;
          return;
        }
        analyser.getByteTimeDomainData(buffer);
        let sum = 0;
        for (let i = 0; i < buffer.length; i++) {
          const sample = (buffer[i]! - 128) / 128;
          sum += sample * sample;
        }
        const rms = Math.sqrt(sum / buffer.length);
        const normalized = Math.min(1, rms * 4.5);
        previewLevel = normalized;
        localInputLevel.value = normalized;
        localInputDb.value = Math.max(
          -90,
          Math.min(0, Math.round(20 * Math.log10(rms + 1e-5) * 10) / 10),
        );
      }, 80);
    } catch {
      /* 忽略受限环境的本地电平预览初始化失败，保持通话不受影响。 */
    }
  }
  function getPeerVolume(id: string): number {
    const member = participants.value.find((item) => item.id === id);
    if (!member) return 1;
    const saved = peerVolumes.value[member.nickname];
    return typeof saved === 'number' ? Math.max(0, Math.min(1, saved)) : 1;
  }
  function applyAudioOutput(id: string, entry = peers.get(id)) {
    if (!entry) return;
    const volume = getPeerVolume(id);
    const localMute = Boolean(locallyMutedPeers.value[id]);
    entry.audio.volume = volume;
    entry.audio.muted = deafened.value || localMute || volume <= 0;
  }
  function applyAllAudioOutputs() {
    for (const [id, entry] of peers) applyAudioOutput(id, entry);
  }
  async function refreshAudioDevices() {
    const enumerate = navigator.mediaDevices?.enumerateDevices;
    if (typeof enumerate !== 'function') return;
    try {
      const devices = await enumerate.call(navigator.mediaDevices);
      const inputs = devices
        .filter((device) => device.kind === 'audioinput')
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label.trim() || `麦克风 ${index + 1}`,
        }));
      audioInputs.value = inputs;
      const track = localStream?.getAudioTracks()[0];
      if (track) {
        activeMicLabel.value = track.label || activeMicLabel.value;
        const currentId = track.getSettings?.().deviceId;
        if (currentId && inputs.some((item) => item.deviceId === currentId)) {
          selectedMicId.value = currentId;
        }
      }
    } catch {
      /* 忽略无权限或受限浏览器的设备枚举失败。 */
    }
  }
  function bindLocalTrack(track: MediaStreamTrack) {
    track.enabled = !muted.value;
    micHardwareMuted.value = Boolean(track.muted);
    activeMicLabel.value = track.label || '';
    track.onmute = () => {
      if (localStream?.getAudioTracks().includes(track))
        micHardwareMuted.value = true;
    };
    track.onunmute = () => {
      if (localStream?.getAudioTracks().includes(track))
        micHardwareMuted.value = false;
    };
    track.onended = () => {
      if (!localStream?.getAudioTracks().includes(track)) return;
      leave();
      error.value = '麦克风已断开，请检查设备后重新加入。';
      notify(error.value);
    };
  }
  const handleDeviceChange = () => {
    void refreshAudioDevices();
  };

  function stopLocalScreenTracks() {
    const stream = localScreenStream.value;
    localScreenStream.value = null;
    if (!stream) return;
    for (const track of stream.getTracks()) {
      track.onended = null;
      track.stop();
    }
  }
  function clearRemoteScreen() {
    watchingScreen.value = false;
    remoteScreenStream.value = null;
  }
  function syncScreenSenders() {
    const sharingNow =
      Boolean(localScreenStream.value) &&
      Boolean(selfId.value) &&
      screenShare.value?.sharerId === selfId.value;
    const watchers = new Set(
      sharingNow ? (screenShare.value?.watchers ?? []) : [],
    );
    const quality = getScreenQualityPreset(screenQuality.value);
    for (const [id, entry] of peers) {
      entry.peer.setScreenStream(
        sharingNow && watchers.has(id) ? localScreenStream.value : null,
        quality,
        screenContentMode.value,
      );
    }
  }
  function applyScreenShare(nextShare: ScreenShareState | null) {
    const prevSharer = screenShare.value?.sharerId ?? null;
    const nextSharer = nextShare?.sharerId ?? null;
    screenShare.value = nextShare;
    if (!nextShare || prevSharer !== nextSharer) {
      clearRemoteScreen();
      if (localScreenStream.value && nextSharer !== selfId.value)
        stopLocalScreenTracks();
    }
    syncScreenSenders();
  }

  function playCue(cue: RoomSoundCue) {
    if (!soundEffectsEnabled.value || deafened.value || disposed) return;
    playRoomSound(cue);
  }
  function clearPttReleaseTimer() {
    clearTimeout(pttReleaseTimer);
    pttReleaseTimer = undefined;
  }

  function closePeers() {
    for (const entry of peers.values()) {
      entry.peer.close();
      entry.audio.pause();
      entry.audio.srcObject = null;
    }
    peers.clear();
    peerStates.value = {};
    locallyMutedPeers.value = {};
    knownRemoteIds = new Set();
    clearRemoteScreen();
    playbackBlocked.value = false;
  }
  function releaseMedia() {
    clearPttReleaseTimer();
    pttActive.value = false;
    stopLocalScreenTracks();
    clearRemoteScreen();
    stopMicPreview();
    destroyAudioProcessor();
    clearIceRefreshTimers();
    iceExpiresAt.value = null;
    microphoneRequest?.abort();
    microphoneRequest = null;
    clearInterval(activityTimer);
    clearInterval(statsTimer);
    for (const track of localStream?.getTracks() ?? []) {
      track.onended = null;
      track.onmute = null;
      track.onunmute = null;
      track.stop();
    }
    localStream = null;
    speaking = false;
    lastSoundAt = 0;
    deafened.value = false;
    mutedBeforeDeafen = false;
    micHardwareMuted.value = false;
    localInputLevel.value = 0;
    activeMicLabel.value = '';
  }
  function rejectJoin(reason: string) {
    if (!pendingJoin) return;
    const pending = pendingJoin;
    pendingJoin = null;
    clearTimeout(pending.timer);
    pending.reject(new Error(reason));
  }
  function applyRoom(room: RoomSnapshot, notifyPresence = false) {
    const nextRemoteIds = new Set(
      room.members
        .filter((member) => member.id !== selfId.value)
        .map((member) => member.id),
    );
    if (notifyPresence && phase.value === 'joined' && selfId.value) {
      let joinedAny = false;
      let leftAny = false;
      for (const id of nextRemoteIds)
        if (!knownRemoteIds.has(id)) joinedAny = true;
      for (const id of knownRemoteIds)
        if (!nextRemoteIds.has(id)) leftAny = true;
      if (joinedAny) playCue('join');
      else if (leftAny) playCue('leave');
    }
    knownRemoteIds = nextRemoteIds;
    participants.value = room.members;
    syncPeers();
    applyScreenShare(room.screenShare ?? null);
  }
  function syncPeers() {
    const others = new Set(
      participants.value
        .filter((member) => member.id !== selfId.value)
        .map((member) => member.id),
    );
    for (const [id, entry] of peers)
      if (!others.has(id)) {
        entry.peer.close();
        entry.audio.pause();
        entry.audio.srcObject = null;
        peers.delete(id);
        const next = { ...peerStates.value };
        delete next[id];
        peerStates.value = next;
      }
    if (
      !selfId.value ||
      !localStream ||
      !desiredMembership ||
      !participants.value.some((member) => member.id === selfId.value)
    )
      return;
    for (const id of others) {
      if (peers.has(id)) continue;
      const audio = new Audio();
      audio.autoplay = true;
      let entry: PeerEntry;
      const active = () => peers.get(id) === entry;
      const outbound = getOutboundStream();
      if (!outbound) continue;
      const peer = new VoicePeer({
        selfId: selfId.value,
        peerId: id,
        stream: outbound,
        iceServers,
        iceTransportPolicy: forceRelay.value ? 'relay' : 'all',
        onSignal: (data) => {
          if (active() && signalState.value === 'connected' && !pendingJoin)
            send({ type: 'signal', to: id, data });
        },
        onTrack: (event) => {
          if (!active()) return;
          audio.srcObject = event.streams[0] ?? new MediaStream([event.track]);
          applyAudioOutput(id, entry);
          void audio.play().catch(() => {
            if (active()) playbackBlocked.value = true;
          });
        },
        onScreenTrack: (track) => {
          if (!active() || !watchingScreen.value) return;
          if (screenShare.value?.sharerId !== id) return;
          const existing = remoteScreenStream.value?.getTracks() ?? [];
          const nextTracks = existing.filter(
            (item) => item.id !== track.id && item.kind !== track.kind,
          );
          nextTracks.push(track);
          remoteScreenStream.value = markRaw(new MediaStream(nextTracks));
          track.onended = () => {
            if (!remoteScreenStream.value) return;
            const remaining = remoteScreenStream.value
              .getTracks()
              .filter(
                (item) => item.id !== track.id && item.readyState === 'live',
              );
            remoteScreenStream.value = remaining.length
              ? markRaw(new MediaStream(remaining))
              : null;
          };
        },
        onState: (state) => {
          if (active())
            peerStates.value = {
              ...peerStates.value,
              [id]: {
                ...(peerStates.value[id] ?? emptyPeerState(state)),
                state,
              },
            };
        },
        onError: () => {
          if (active())
            peerStates.value = {
              ...peerStates.value,
              [id]: emptyPeerState('failed'),
            };
        },
      });
      entry = { peer, audio };
      peers.set(id, entry);
      applyAudioOutput(id, entry);
      peerStates.value = {
        ...peerStates.value,
        [id]: emptyPeerState('connecting'),
      };
    }
  }
  function requestMembership(passcode = activePasscode) {
    return new Promise<void>((resolve, reject) => {
      pendingJoin = {
        resolve,
        reject,
        timer: setTimeout(() => rejectJoin('加入房间超时，请重试。'), 10000),
      };
      const payload: ClientMessage = {
        type: 'join',
        nickname: nickname.value,
        muted: muted.value,
        ...(passcode ? { passcode } : {}),
      };
      if (!send(payload)) rejectJoin('房间服务未连接，请稍后再试。');
    });
  }
  function scheduleReconnect() {
    if (disposed || reconnectTimer) return;
    reconnectTimer = setTimeout(
      () => {
        reconnectTimer = undefined;
        void connect().catch(() => {});
      },
      Math.min(1000 * 2 ** reconnectAttempt++, 10000),
    );
  }
  async function resumeMembership() {
    const ticket = operation;
    try {
      await requestMembership();
      if (ticket !== operation || !desiredMembership) return;
      phase.value = 'joined';
    } catch (reason) {
      if (ticket !== operation) return;
      desiredMembership = false;
      phase.value = 'idle';
      closePeers();
      releaseMedia();
      error.value = reason instanceof Error ? reason.message : '重新加入失败。';
      notify(error.value);
    }
  }
  function connect(): Promise<void> {
    if (disposed) return Promise.reject(new Error('页面已关闭。'));
    if (
      socket?.readyState === WebSocket.OPEN &&
      signalState.value === 'connected'
    )
      return Promise.resolve();
    if (ready) return ready;
    signalState.value = 'connecting';
    const url = new URL('/api/room', window.location.href);
    url.protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const current = new WebSocket(url);
    socket = current;
    const connecting = new Promise<void>((resolve, reject) => {
      rejectReady = reject;
      connectTimer = setTimeout(() => current.close(), 8000);
      current.onmessage = (event) => {
        if (current !== socket || disposed) return;
        let message: ServerMessage;
        try {
          message = JSON.parse(String(event.data)) as ServerMessage;
        } catch {
          return;
        }
        if (message.type === 'welcome') {
          clearTimeout(connectTimer);
          ready = null;
          rejectReady = undefined;
          signalState.value = 'connected';
          reconnectAttempt = 0;
          startKeepalive();
          passcodeRequired.value = Boolean(message.passcodeRequired);
          participants.value = message.room.members;
          screenShare.value = message.room.screenShare ?? null;
          if (Array.isArray(message.messages))
            chatMessages.value = message.messages.slice(-CHAT_HISTORY_LIMIT);
          resolve();
          if (desiredMembership) {
            closePeers();
            void resumeMembership();
          } else syncPeers();
        } else if (message.type === 'pong') {
          /* 应用层心跳回执，仅用于保持反向代理与弱网长连接活跃。 */
        } else if (message.type === 'room') applyRoom(message.room, true);
        else if (message.type === 'chat') {
          if (
            !chatMessages.value.some((item) => item.id === message.message.id)
          ) {
            const next = [...chatMessages.value, message.message];
            chatMessages.value =
              next.length > CHAT_HISTORY_LIMIT
                ? next.slice(-CHAT_HISTORY_LIMIT)
                : next;
          }
        } else if (message.type === 'joined') {
          // 旧会话或已取消的加入回执不能恢复麦克风或成员身份。
          if (!pendingJoin || !localStream) {
            send({ type: 'leave' });
            return;
          }
          closePeers();
          selfId.value = message.id;
          iceServers = message.iceServers;
          desiredMembership = true;
          speaking = false;
          if (Array.isArray(message.messages))
            chatMessages.value = message.messages.slice(-CHAT_HISTORY_LIMIT);
          scheduleIceRefresh(message.iceExpiresAt);
          const pending = pendingJoin;
          pendingJoin = null;
          clearTimeout(pending.timer);
          applyRoom(message.room);
          pending.resolve();
        } else if (message.type === 'ice-servers') {
          if (!desiredMembership || phase.value !== 'joined') return;
          iceServers = message.iceServers;
          const policy: RTCIceTransportPolicy = forceRelay.value
            ? 'relay'
            : 'all';
          for (const entry of peers.values())
            entry.peer.updateIceServers(message.iceServers, policy);
          scheduleIceRefresh(message.iceExpiresAt);
        } else if (message.type === 'signal') {
          const entry = peers.get(message.from);
          if (entry) void entry.peer.receive(message.data);
        } else if (message.type === 'error') {
          if (message.code === 'INVALID_PASSCODE') {
            activePasscode = '';
            savedPasscode.value = '';
            clearPasscode();
          } else if (message.code === 'SHARE_BUSY') {
            stopLocalScreenTracks();
            syncScreenSenders();
          }
          if (pendingJoin) rejectJoin(message.message);
          else if (message.code !== 'PEER_UNAVAILABLE') notify(message.message);
        }
      };
      current.onerror = () => {
        /* close 事件统一处理断线与重试。 */
      };
      current.onclose = () => {
        if (current !== socket || disposed) return;
        clearTimeout(connectTimer);
        stopKeepalive();
        ready = null;
        socket = null;
        signalState.value = 'disconnected';
        rejectReady?.(new Error('连接房间服务失败，请确认服务已启动。'));
        rejectReady = undefined;
        rejectJoin('与房间服务的连接中断，请重试。');
        if (!desiredMembership) {
          participants.value = [];
          screenShare.value = null;
          if (passcodeRequired.value) chatMessages.value = [];
        }
        scheduleReconnect();
      };
    });
    ready = connecting;
    return connecting;
  }
  function startMonitoring() {
    if (!localStream) return;
    const ticket = operation;
    let sampling = false;
    // 使用现有发送轨道的异步统计，避免为说话指示额外打开音频输出设备。
    activityTimer = setInterval(async () => {
      if (sampling) return;
      sampling = true;
      try {
        const entry = muted.value ? undefined : peers.values().next().value;
        const level = audioProcessor
          ? muted.value || !noiseGateOpen.value
            ? 0
            : localInputLevel.value
          : entry
            ? await entry.peer.localAudioLevel()
            : 0;
        if (ticket !== operation || phase.value !== 'joined') return;
        if (entry && ![...peers.values()].includes(entry)) return;
        if (!audioProcessor && previewLevel === null)
          localInputLevel.value = muted.value ? 0 : level;
        const threshold = audioProcessor ? 0.14 : 0.025;
        if (!muted.value && level > threshold) lastSoundAt = Date.now();
        const active =
          Boolean(entry) && !muted.value && Date.now() - lastSoundAt < 300;
        if (active !== speaking) {
          speaking = active;
          send({ type: 'state', muted: muted.value, speaking });
        }
      } finally {
        sampling = false;
      }
    }, 200);
    statsTimer = setInterval(() => {
      for (const [id, entry] of peers)
        void entry.peer.collectStats().then((stats) => {
          if (peers.get(id) === entry && peerStates.value[id])
            peerStates.value = {
              ...peerStates.value,
              [id]: {
                ...peerStates.value[id]!,
                state:
                  entry.peer.connectionState || peerStates.value[id]!.state,
                ...stats,
              },
            };
        });
    }, 3000);
  }
  function mediaError(reason: unknown) {
    const name = reason instanceof Error ? reason.name : '';
    if (name === 'NotAllowedError' || name === 'SecurityError')
      return '没有获得麦克风权限，请在浏览器中允许后重试。';
    if (name === 'NotFoundError') return '没有找到麦克风，请连接设备后重试。';
    if (name === 'NotReadableError')
      return '麦克风暂时无法使用，请检查是否被其他程序占用。';
    return reason instanceof Error ? reason.message : '加入语音失败，请重试。';
  }
  async function join(
    name: string,
    initiallyMuted: boolean,
    passcode = savedPasscode.value,
  ): Promise<boolean> {
    if (phase.value !== 'idle') return false;
    error.value = '';
    const trimmedName = name.trim();
    if (!trimmedName || trimmedName.length > 16) {
      error.value = '昵称需要 1–16 个字符。';
      return false;
    }
    const trimmedPasscode = passcode.trim();
    if (trimmedPasscode.length > PASSCODE_MAX_LENGTH) {
      error.value = `房间口令不能超过 ${PASSCODE_MAX_LENGTH} 个字符。`;
      return false;
    }
    if (!navigator.mediaDevices?.getUserMedia || !window.isSecureContext) {
      error.value = '麦克风需要安全连接，请使用 HTTPS 或本机 localhost 地址。';
      return false;
    }
    const ticket = ++operation;
    phase.value = 'joining';
    joinProgress.value = '正在连接房间…';
    nickname.value = trimmedName;
    muted.value = inputMode.value === 'ptt' ? true : initiallyMuted;
    pttActive.value = false;
    try {
      await connect();
      if (ticket !== operation) return false;
      if (passcodeRequired.value && !trimmedPasscode)
        throw new Error('请输入房间口令。');
      if (participants.value.length >= ROOM_CAPACITY)
        throw new Error(`房间已满，最多 ${ROOM_CAPACITY} 人。`);
      joinProgress.value = '正在等待麦克风…';
      const controller = new AbortController();
      microphoneRequest = controller;
      const stream = await requestMicrophone({
        signal: controller.signal,
        request: () =>
          navigator.mediaDevices.getUserMedia({
            audio: {
              ...(selectedMicId.value
                ? { deviceId: { ideal: selectedMicId.value } }
                : {}),
              echoCancellation: true,
              noiseSuppression: true,
              autoGainControl: autoGainControl.value,
            },
            video: false,
          }),
      });
      if (microphoneRequest === controller) microphoneRequest = null;
      if (ticket !== operation) {
        stream.getTracks().forEach((track) => track.stop());
        return false;
      }
      localStream = stream;
      for (const track of stream.getAudioTracks()) bindLocalTrack(track);
      void refreshAudioDevices();
      joinProgress.value = '正在加入房间…';
      activePasscode = trimmedPasscode;
      await requestMembership(trimmedPasscode);
      if (ticket !== operation) return false;
      phase.value = 'joined';
      savedNickname.value = nickname.value;
      saveNickname(nickname.value);
      if (passcodeRequired.value && trimmedPasscode) {
        savedPasscode.value = trimmedPasscode;
        savePasscode(trimmedPasscode);
      }
      startMonitoring();
      void syncAudioProcessing();
      notify(
        inputMode.value === 'ptt'
          ? `已加入语音房间（按键说话模式，按住 ${pttKeyLabel.value} 说话）。`
          : '已加入语音房间。',
      );
      return true;
    } catch (reason) {
      if (ticket !== operation) return false;
      desiredMembership = false;
      phase.value = 'idle';
      selfId.value = '';
      closePeers();
      releaseMedia();
      send({ type: 'leave' });
      error.value = mediaError(reason);
      return false;
    }
  }
  function cancelJoin() {
    if (phase.value !== 'joining') return;
    ++operation;
    rejectJoin('加入已取消。');
    desiredMembership = false;
    phase.value = 'idle';
    selfId.value = '';
    send({ type: 'leave' });
    closePeers();
    releaseMedia();
  }
  function leave() {
    ++operation;
    desiredMembership = false;
    rejectJoin('已离开语音。');
    send({ type: 'leave' });
    phase.value = 'idle';
    selfId.value = '';
    closePeers();
    releaseMedia();
    notify('已离开语音，随时回来。');
  }
  function toggleMute() {
    if (phase.value !== 'joined' || inputMode.value === 'ptt') return;
    muted.value = !muted.value;
    if (!muted.value && deafened.value) {
      deafened.value = false;
      applyAllAudioOutputs();
    }
    setMicTracksEnabled(!muted.value);
    if (muted.value) {
      speaking = false;
      localInputLevel.value = 0;
      localInputDb.value = -90;
    }
    send({ type: 'state', muted: muted.value, speaking });
  }
  function setInputMode(mode: VoiceInputMode) {
    if (inputMode.value === mode) return;
    clearPttReleaseTimer();
    pttActive.value = false;
    inputMode.value = mode;
    saveInputMode(mode);
    if (phase.value !== 'joined') return;
    if (mode === 'ptt') {
      muted.value = true;
      speaking = false;
      localInputLevel.value = 0;
      localInputDb.value = -90;
      setMicTracksEnabled(false);
      send({ type: 'state', muted: true, speaking: false });
      notify(`已切换为按键说话，按住 ${pttKeyLabel.value} 说话。`);
    } else {
      if (!deafened.value) {
        muted.value = false;
        setMicTracksEnabled(true);
        send({ type: 'state', muted: false, speaking: false });
      }
      notify('已切换为自由麦模式。');
    }
  }
  function setPttKey(code: string) {
    const trimmed = code.trim();
    if (!trimmed || trimmed === pttKey.value) return;
    releasePtt(true);
    pttKey.value = trimmed;
    savePttKey(trimmed);
    notify(`按键说话快捷键已设为 ${formatPttKeyLabel(trimmed)}。`);
  }
  function setSoundEffectsEnabled(enabled: boolean) {
    if (soundEffectsEnabled.value === enabled) return;
    soundEffectsEnabled.value = enabled;
    saveSoundEffectsEnabled(enabled);
    if (enabled) playRoomSound('join');
  }
  function setAiNoiseSuppression(enabled: boolean) {
    if (aiNoiseSuppression.value === enabled) return;
    aiNoiseSuppression.value = enabled;
    saveAiNoiseSuppression(enabled);
    if (phase.value === 'joined') {
      void syncAudioProcessing();
      notify(
        enabled ? '已开启 AI 智能降噪（RNNoise）。' : '已关闭 AI 智能降噪。',
      );
    }
  }
  function setNoiseGateEnabled(enabled: boolean) {
    if (noiseGateEnabled.value === enabled) return;
    noiseGateEnabled.value = enabled;
    saveNoiseGateEnabled(enabled);
    if (!enabled) noiseGateOpen.value = true;
    if (phase.value === 'joined') void syncAudioProcessing();
  }
  function setNoiseGateThresholdDb(db: number) {
    const clamped = clampNoiseGateDb(db);
    if (noiseGateThresholdDb.value === clamped) return;
    noiseGateThresholdDb.value = clamped;
    saveNoiseGateThresholdDb(clamped);
    if (phase.value === 'joined') void syncAudioProcessing();
  }
  async function recaptureMicrophone(
    deviceId: string,
    useExactDevice: boolean,
    successNotice?: string,
  ): Promise<boolean> {
    if (phase.value !== 'joined' || !localStream) return true;
    if (!navigator.mediaDevices?.getUserMedia) return false;
    const wasPreviewing = previewContext !== null;
    try {
      const nextStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          ...(deviceId
            ? {
                deviceId: useExactDevice
                  ? { exact: deviceId }
                  : { ideal: deviceId },
              }
            : {}),
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: autoGainControl.value,
        },
        video: false,
      });
      const nextTrack = nextStream.getAudioTracks()[0];
      if (!nextTrack) {
        nextStream.getTracks().forEach((track) => track.stop());
        notify('所选设备没有可用的音频轨道。');
        return false;
      }
      const previousStream = localStream;
      localStream = nextStream;
      bindLocalTrack(nextTrack);
      if (audioProcessor) {
        audioProcessor.replaceSourceStream(nextStream);
        audioProcessor.outputTrack.enabled = !muted.value;
      } else {
        const replacements = await Promise.all(
          [...peers.values()].map((entry) =>
            entry.peer.replaceAudioTrack(nextTrack),
          ),
        );
        if (replacements.some((ok) => !ok)) {
          closePeers();
          syncPeers();
        }
      }
      for (const track of previousStream.getTracks()) {
        track.onended = null;
        track.onmute = null;
        track.onunmute = null;
        track.stop();
      }
      if (wasPreviewing) startMicPreview();
      void refreshAudioDevices();
      if (successNotice) notify(successNotice);
      else
        notify(
          `已切换麦克风${nextTrack.label ? `：${nextTrack.label}` : ''}。`,
        );
      return true;
    } catch (reason) {
      notify(mediaError(reason));
      return false;
    }
  }
  async function setAutoGainControl(enabled: boolean): Promise<boolean> {
    if (autoGainControl.value === enabled) return true;
    autoGainControl.value = enabled;
    saveAutoGainControl(enabled);
    if (phase.value !== 'joined') return true;
    return recaptureMicrophone(
      selectedMicId.value,
      false,
      enabled
        ? '已开启自动增益（AGC）。'
        : '已关闭自动增益（AGC），可明显减少底噪与键盘声放大。',
    );
  }
  function pressPtt() {
    if (phase.value !== 'joined' || inputMode.value !== 'ptt') return;
    clearPttReleaseTimer();
    if (pttActive.value) return;
    pttActive.value = true;
    if (deafened.value) {
      deafened.value = false;
      applyAllAudioOutputs();
    }
    muted.value = false;
    setMicTracksEnabled(true);
    playCue('ptt-on');
    send({ type: 'state', muted: false, speaking });
  }
  function releasePtt(immediate = false) {
    if (!pttActive.value && !pttReleaseTimer) return;
    clearPttReleaseTimer();
    const finish = () => {
      pttReleaseTimer = undefined;
      if (!pttActive.value) return;
      pttActive.value = false;
      if (phase.value === 'joined' && inputMode.value === 'ptt') {
        muted.value = true;
        speaking = false;
        localInputLevel.value = 0;
        localInputDb.value = -90;
        setMicTracksEnabled(false);
        playCue('ptt-off');
        send({ type: 'state', muted: true, speaking: false });
      }
    };
    if (immediate) finish();
    else pttReleaseTimer = setTimeout(finish, 220);
  }
  function toggleDeafen() {
    if (phase.value !== 'joined') return;
    if (!deafened.value) {
      releasePtt(true);
      mutedBeforeDeafen = muted.value;
      deafened.value = true;
      applyAllAudioOutputs();
      if (!muted.value) {
        muted.value = true;
        speaking = false;
        localInputLevel.value = 0;
        localInputDb.value = -90;
        setMicTracksEnabled(false);
        send({ type: 'state', muted: true, speaking: false });
      }
      notify('已开启耳机静音，暂时不会听到房间声音。');
    } else {
      deafened.value = false;
      applyAllAudioOutputs();
      if (inputMode.value !== 'ptt' && !mutedBeforeDeafen && muted.value) {
        muted.value = false;
        setMicTracksEnabled(true);
        send({ type: 'state', muted: false, speaking: false });
      }
      notify('已恢复耳机声音。');
    }
  }
  function setPeerVolume(id: string, percent: number) {
    const member = participants.value.find((item) => item.id === id);
    if (!member || member.id === selfId.value) return;
    const clamped = Math.max(0, Math.min(100, Math.round(percent))) / 100;
    peerVolumes.value = { ...peerVolumes.value, [member.nickname]: clamped };
    savePeerVolumes(peerVolumes.value);
    if (clamped > 0 && locallyMutedPeers.value[id]) {
      const next = { ...locallyMutedPeers.value };
      delete next[id];
      locallyMutedPeers.value = next;
    }
    applyAudioOutput(id);
  }
  function togglePeerMute(id: string) {
    if (id === selfId.value) return;
    const currentlyMuted =
      Boolean(locallyMutedPeers.value[id]) || getPeerVolume(id) <= 0;
    if (currentlyMuted) {
      const next = { ...locallyMutedPeers.value };
      delete next[id];
      locallyMutedPeers.value = next;
      if (getPeerVolume(id) <= 0) setPeerVolume(id, 100);
      else applyAudioOutput(id);
    } else {
      locallyMutedPeers.value = { ...locallyMutedPeers.value, [id]: true };
      applyAudioOutput(id);
    }
  }
  async function selectMicrophone(deviceId: string): Promise<boolean> {
    const trimmed = deviceId.trim();
    selectedMicId.value = trimmed;
    saveMicDeviceId(trimmed);
    return recaptureMicrophone(trimmed, Boolean(trimmed));
  }
  function sendChatMessage(text: string): boolean {
    if (phase.value !== 'joined') {
      notify('先加入语音才能发送聊天消息。');
      return false;
    }
    const normalized = text.replace(/\r\n?/gu, '\n').trim();
    if (!normalized) return false;
    if (normalized.length > CHAT_MESSAGE_MAX_LENGTH) {
      notify(`单条消息最多 ${CHAT_MESSAGE_MAX_LENGTH} 个字符。`);
      return false;
    }
    if (!send({ type: 'chat', text: normalized })) {
      notify('当前连接已断开，消息未能发出。');
      return false;
    }
    return true;
  }
  async function startScreenShare(): Promise<boolean> {
    if (phase.value !== 'joined') return false;
    if (screenShare.value && screenShare.value.sharerId !== selfId.value) {
      notify(`${sharerName.value} 正在共享，一次只能有一位朋友共享。`);
      return false;
    }
    if (localScreenStream.value) return true;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      notify('当前浏览器不支持屏幕共享。');
      return false;
    }
    const ticket = operation;
    const preset = getScreenQualityPreset(screenQuality.value);
    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: preset.width, max: preset.width },
          height: { ideal: preset.height, max: preset.height },
          frameRate: { ideal: preset.frameRate, max: preset.frameRate },
        },
        audio: true,
      });
      if (
        ticket !== operation ||
        phase.value !== 'joined' ||
        (screenShare.value && screenShare.value.sharerId !== selfId.value)
      ) {
        stream.getTracks().forEach((track) => track.stop());
        if (screenShare.value && screenShare.value.sharerId !== selfId.value)
          notify(`${sharerName.value} 已经先一步开始共享了。`);
        return false;
      }
      const videoTrack = stream.getVideoTracks()[0];
      if (!videoTrack) {
        stream.getTracks().forEach((track) => track.stop());
        notify('没有获取到屏幕视频画面，请重试。');
        return false;
      }
      if ('contentHint' in videoTrack) {
        try {
          videoTrack.contentHint = screenContentMode.value;
        } catch {
          /* 忽略旧浏览器不支持设置 contentHint 的异常。 */
        }
      }
      localScreenStream.value = markRaw(stream);
      videoTrack.onended = () => {
        if (localScreenStream.value === stream) stopScreenShare();
      };
      const hasAudio = stream.getAudioTracks().length > 0;
      if (!send({ type: 'share-start', hasAudio })) {
        stopLocalScreenTracks();
        notify('连接未就绪，暂时无法开始屏幕共享。');
        return false;
      }
      notify(
        hasAudio
          ? '已开始屏幕共享（含画面声音），朋友点击观看即可看到。'
          : '已开始屏幕共享，朋友点击观看即可看到。',
      );
      return true;
    } catch (reason) {
      const name = reason instanceof Error ? reason.name : '';
      if (name === 'NotAllowedError' || name === 'AbortError') return false;
      notify('无法启动屏幕共享，请检查系统屏幕录制权限。');
      return false;
    }
  }
  async function setScreenQuality(id: ScreenShareQualityId) {
    const preset = getScreenQualityPreset(id);
    if (screenQuality.value === preset.id) return;
    screenQuality.value = preset.id;
    saveScreenQuality(preset.id);
    if (localScreenStream.value) {
      const videoTrack = localScreenStream.value.getVideoTracks()[0];
      if (videoTrack && typeof videoTrack.applyConstraints === 'function') {
        try {
          await videoTrack.applyConstraints({
            width: { ideal: preset.width, max: preset.width },
            height: { ideal: preset.height, max: preset.height },
            frameRate: { ideal: preset.frameRate, max: preset.frameRate },
          });
        } catch {
          /* 部分共享源不支持动态调整分辨率约束，仍应用新码率上限。 */
        }
      }
      for (const entry of peers.values())
        entry.peer.setScreenQuality(preset, screenContentMode.value);
      notify(`共享画质已切换为 ${preset.shortLabel}。`);
    }
  }
  function setScreenContentMode(mode: ScreenShareContentMode) {
    if (screenContentMode.value === mode) return;
    screenContentMode.value = mode;
    saveScreenContentMode(mode);
    if (localScreenStream.value) {
      const videoTrack = localScreenStream.value.getVideoTracks()[0];
      if (videoTrack && 'contentHint' in videoTrack) {
        try {
          videoTrack.contentHint = mode;
        } catch {
          /* 忽略旧浏览器不支持动态设置 contentHint 的异常。 */
        }
      }
      const preset = getScreenQualityPreset(screenQuality.value);
      for (const entry of peers.values())
        entry.peer.setScreenQuality(preset, mode);
      notify(
        mode === 'motion'
          ? '已切换为流畅优先（保帧率，适合游戏画面）。'
          : '已切换为清晰优先（保分辨率，适合看文字/PPT）。',
      );
    }
  }
  function stopScreenShare(silent = false) {
    const hadLocal = Boolean(localScreenStream.value);
    const wasSharer = screenShare.value?.sharerId === selfId.value;
    stopLocalScreenTracks();
    syncScreenSenders();
    if (wasSharer) {
      send({ type: 'share-stop' });
      if (!silent) notify('已停止屏幕共享，语音通话继续。');
    } else if (hadLocal && !silent) {
      notify('已停止屏幕共享。');
    }
  }
  function watchScreenShare() {
    if (
      phase.value !== 'joined' ||
      !screenShare.value ||
      screenShare.value.sharerId === selfId.value
    )
      return;
    watchingScreen.value = true;
    remoteScreenStream.value = null;
    send({ type: 'share-watch', watching: true });
  }
  function stopWatchingScreen() {
    if (!watchingScreen.value) return;
    clearRemoteScreen();
    send({ type: 'share-watch', watching: false });
  }
  function setForceRelay(enabled: boolean) {
    if (forceRelay.value === enabled) return;
    forceRelay.value = enabled;
    saveForceRelay(enabled);
    if (phase.value !== 'joined') return;
    const policy: RTCIceTransportPolicy = enabled ? 'relay' : 'all';
    if (
      enabled &&
      !iceServers.some((server) => server.urls.some((u) => /^turns?:/u.test(u)))
    ) {
      notify('当前服务端未配置 TURN 中继，强制中继可能无法建连。');
    } else {
      notify(
        enabled
          ? '已开启强制中继（TURN），正在重新协商语音路径…'
          : '已恢复自动选择（优先直连），正在重新协商语音路径…',
      );
    }
    let needsRebuild = false;
    for (const [id, entry] of peers) {
      if (!entry.peer.setTransportPolicy(policy)) {
        needsRebuild = true;
        break;
      }
      const currentState = entry.peer.connectionState;
      peerStates.value = {
        ...peerStates.value,
        [id]: {
          ...(peerStates.value[id] ?? emptyPeerState('connecting')),
          state: currentState === 'connected' ? 'connected' : 'connecting',
          route: 'unknown',
          rttMs: null,
        },
      };
    }
    if (needsRebuild) {
      closePeers();
      syncPeers();
    }
  }
  async function enablePlayback() {
    const results = await Promise.allSettled(
      [...peers.values()]
        .filter((entry) => entry.audio.srcObject)
        .map((entry) => entry.audio.play()),
    );
    playbackBlocked.value = results.some(
      (result) => result.status === 'rejected',
    );
    if (playbackBlocked.value)
      notify('声音仍未启用，请检查浏览器的自动播放设置。');
  }
  async function retry() {
    if (retrying.value) return;
    retrying.value = true;
    try {
      if (signalState.value !== 'connected') {
        clearTimeout(reconnectTimer);
        reconnectTimer = undefined;
        await connect();
      } else for (const entry of peers.values()) entry.peer.restart();
      await enablePlayback();
    } catch {
      notify('暂时还没连上，请稍后重试。');
    } finally {
      retrying.value = false;
    }
  }

  const connectionIssue = computed(
    () =>
      phase.value === 'joined' &&
      (signalState.value !== 'connected' ||
        Object.values(peerStates.value).some(
          (peer) => peer.state === 'failed' || peer.state === 'disconnected',
        )),
  );
  const statusText = computed(() => {
    const states = Object.values(peerStates.value);
    return !states.length
      ? '等待朋友加入'
      : states.some((peer) => peer.state === 'connected')
        ? '语音已连接'
        : '正在连接语音…';
  });
  const peerStateLabel = (state: RTCPeerConnectionState) => {
    if (state === 'connected') return '已连接';
    if (state === 'failed') return '连接失败';
    if (state === 'disconnected') return '连接中断';
    if (state === 'closed') return '已关闭';
    return '连接中';
  };
  const routeLabel = (route: PeerRoute) =>
    route === 'relay'
      ? 'TURN 中继'
      : route === 'direct'
        ? 'P2P 直连'
        : '探测中';

  const limitationLabel = (reason: VideoLimitationReason): string | null => {
    if (reason === 'bandwidth') return '带宽受限';
    if (reason === 'cpu') return 'CPU 受限';
    if (reason === 'none') return '正常';
    if (reason === 'other') return '受限';
    return null;
  };
  const buildVideoStats = (info: PeerState): VideoStatsSummary | null => {
    if (
      info.videoFps === null &&
      info.videoCodec === null &&
      info.videoWidth === null
    )
      return null;
    return {
      codec: info.videoCodec,
      width: info.videoWidth,
      height: info.videoHeight,
      fps: info.videoFps,
      encoder: info.videoEncoder,
      limitation: info.videoLimitation,
      limitationLabel: limitationLabel(info.videoLimitation),
    };
  };
  const isPeerVideoActive = (peerId: string): boolean => {
    const share = screenShare.value;
    if (!share) return false;
    if (share.sharerId === selfId.value) return share.watchers.includes(peerId);
    return share.sharerId === peerId && watchingScreen.value;
  };

  const connectionDetails = computed<PeerConnectionDetail[]>(() =>
    participants.value
      .filter((member) => member.id !== selfId.value)
      .map((member) => {
        const info =
          peerStates.value[member.id] ?? emptyPeerState('connecting');
        return {
          id: member.id,
          name: member.nickname,
          state: info.state,
          stateLabel: peerStateLabel(info.state),
          route: info.route,
          routeLabel: routeLabel(info.route),
          rttMs: info.rttMs,
          sendKbps: info.sendKbps,
          recvKbps: info.recvKbps,
          packetLossPercent: info.packetLossPercent,
          video: isPeerVideoActive(member.id) ? buildVideoStats(info) : null,
        };
      }),
  );
  const hasRelayConnection = computed(() =>
    connectionDetails.value.some(
      (detail) => detail.state === 'connected' && detail.route === 'relay',
    ),
  );
  const sharingState = computed<SharingState>(() => {
    if (!screenShare.value) return 'none';
    return screenShare.value.sharerId === selfId.value ? 'self' : 'friend';
  });
  const sharerName = computed(() => {
    const id = screenShare.value?.sharerId;
    if (!id) return '';
    return (
      participants.value.find((member) => member.id === id)?.nickname ?? '朋友'
    );
  });
  const screenWatcherCount = computed(
    () => screenShare.value?.watchers.length ?? 0,
  );
  const activeScreenStream = computed<MediaStream | null>(() => {
    if (sharingState.value === 'self') return localScreenStream.value;
    if (sharingState.value === 'friend' && watchingScreen.value)
      return remoteScreenStream.value;
    return null;
  });
  const activeScreenStats = computed<VideoStatsSummary | null>(() => {
    const share = screenShare.value;
    if (!share) return null;
    if (sharingState.value === 'friend' && watchingScreen.value) {
      const info = peerStates.value[share.sharerId];
      return info ? buildVideoStats(info) : null;
    }
    if (sharingState.value === 'self') {
      for (const watcherId of share.watchers) {
        const info = peerStates.value[watcherId];
        const summary = info ? buildVideoStats(info) : null;
        if (summary) return summary;
      }
    }
    return null;
  });
  const canScreenShare = computed(
    () =>
      typeof navigator !== 'undefined' &&
      typeof navigator.mediaDevices?.getDisplayMedia === 'function',
  );

  const colors = ['peach', 'violet', 'mint'] as const;
  const members = computed<RoomMember[]>(() =>
    participants.value.map((member, index) => {
      const self = member.id === selfId.value;
      const state = peerStates.value[member.id];
      let status = member.muted
        ? '麦克风已关闭'
        : member.speaking
          ? '正在说话'
          : '在线，一起玩';
      if (!self && phase.value === 'joined' && state?.state !== 'connected')
        status =
          state?.state === 'failed'
            ? '语音连接失败'
            : state?.state === 'disconnected'
              ? '语音连接中断'
              : '正在连接语音';
      let connectionBadge: string | undefined;
      if (!self && phase.value === 'joined' && state?.state === 'connected') {
        const base =
          state.route === 'relay'
            ? '中继'
            : state.route === 'direct'
              ? '直连'
              : '';
        if (base)
          connectionBadge =
            state.rttMs !== null ? `${base} · ${state.rttMs}ms` : base;
      }
      const volume = self ? 100 : Math.round(getPeerVolume(member.id) * 100);
      const locallyMuted = self
        ? false
        : Boolean(locallyMutedPeers.value[member.id]) || volume <= 0;
      return {
        id: member.id,
        name: member.nickname,
        initial: member.nickname.slice(0, 1),
        color: self ? 'self' : colors[index % colors.length]!,
        status: self && deafened.value ? '耳机已静音' : status,
        muted: member.muted,
        speaking: member.speaking && !member.muted,
        isSelf: self,
        sharing: screenShare.value?.sharerId === member.id,
        connectionState: self ? 'connected' : state?.state,
        connectionLabel: self
          ? undefined
          : state?.route === 'relay'
            ? '语音经过中继服务器'
            : state?.route === 'direct'
              ? '语音直连'
              : undefined,
        connectionBadge,
        isRelay: !self && state?.route === 'relay',
        volume,
        locallyMuted,
        deafened: self && deafened.value,
      };
    }),
  );
  onMounted(() => {
    void connect().catch(() => {});
    void refreshAudioDevices();
    navigator.mediaDevices?.addEventListener?.(
      'devicechange',
      handleDeviceChange,
    );
  });
  onBeforeUnmount(() => {
    disposed = true;
    desiredMembership = false;
    ++operation;
    navigator.mediaDevices?.removeEventListener?.(
      'devicechange',
      handleDeviceChange,
    );
    clearTimeout(reconnectTimer);
    stopKeepalive();
    clearTimeout(toastTimer);
    clearTimeout(connectTimer);
    clearIceRefreshTimers();
    rejectReady?.(new Error('页面已关闭。'));
    rejectJoin('页面已关闭。');
    closePeers();
    releaseMedia();
    disposeRoomSound();
    socket?.close();
  });
  return {
    phase,
    joinProgress,
    savedNickname,
    nickname,
    savedPasscode,
    passcodeRequired,
    forceRelay,
    muted,
    deafened,
    inputMode,
    pttKey,
    pttKeyLabel,
    pttActive,
    soundEffectsEnabled,
    aiNoiseSuppression,
    aiDenoiseActive,
    noiseGateEnabled,
    noiseGateThresholdDb,
    autoGainControl,
    localInputDb,
    noiseGateOpen,
    audioInputs,
    selectedMicId,
    activeMicLabel,
    micHardwareMuted,
    localInputLevel,
    error,
    toast,
    members,
    chatMessages,
    screenShare,
    screenQuality,
    screenContentMode,
    sharingState,
    sharerName,
    screenWatcherCount,
    watchingScreen,
    activeScreenStream,
    activeScreenStats,
    canScreenShare,
    selfId,
    signalState,
    connectionIssue,
    connectionDetails,
    hasRelayConnection,
    iceExpiresAt,
    retrying,
    playbackBlocked,
    statusText,
    notify,
    join,
    cancelJoin,
    leave,
    toggleMute,
    toggleDeafen,
    setInputMode,
    setPttKey,
    setSoundEffectsEnabled,
    setAiNoiseSuppression,
    setNoiseGateEnabled,
    setNoiseGateThresholdDb,
    setAutoGainControl,
    pressPtt,
    releasePtt,
    sendChatMessage,
    startScreenShare,
    setScreenQuality,
    setScreenContentMode,
    stopScreenShare,
    watchScreenShare,
    stopWatchingScreen,
    setPeerVolume,
    togglePeerMute,
    selectMicrophone,
    refreshAudioDevices,
    startMicPreview,
    stopMicPreview,
    setForceRelay,
    retry,
    enablePlayback,
  };
}
