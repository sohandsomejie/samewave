<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import AppDialog from './AppDialog.vue';
import AppIcon from './AppIcon.vue';
import {
  MAX_NOISE_GATE_DB,
  MIN_NOISE_GATE_DB,
} from '../features/profile/audioStorage';
import type { VoiceInputMode } from '../features/profile/audioStorage';
import { SCREEN_SHARE_QUALITY_PRESETS } from '../features/room/screenShareQuality';
import type {
  ScreenShareContentMode,
  ScreenShareQualityId,
} from '../features/room/screenShareQuality';
import type {
  AudioDeviceOption,
  PeerConnectionDetail,
} from '../features/room/types';

const props = defineProps<{
  joined: boolean;
  muted: boolean;
  inputMode: VoiceInputMode;
  pttKeyLabel: string;
  soundEffectsEnabled: boolean;
  aiNoiseSuppression: boolean;
  aiDenoiseActive: boolean;
  noiseGateEnabled: boolean;
  noiseGateThresholdDb: number;
  autoGainControl: boolean;
  localInputDb: number;
  noiseGateOpen: boolean;
  audioInputs: AudioDeviceOption[];
  selectedMicId: string;
  activeMicLabel: string;
  micHardwareMuted: boolean;
  localInputLevel: number;
  screenQuality: ScreenShareQualityId;
  screenContentMode: ScreenShareContentMode;
  forceRelay: boolean;
  hasRelayConnection: boolean;
  connectionDetails: PeerConnectionDetail[];
  iceExpiresAt: number | null;
}>();

const emit = defineEmits<{
  close: [];
  selectMic: [deviceId: string];
  refreshDevices: [];
  setInputMode: [mode: VoiceInputMode];
  setPttKey: [code: string];
  setSoundEffects: [enabled: boolean];
  setAiNoiseSuppression: [enabled: boolean];
  setNoiseGateEnabled: [enabled: boolean];
  setNoiseGateThresholdDb: [db: number];
  setAutoGainControl: [enabled: boolean];
  setScreenQuality: [id: ScreenShareQualityId];
  setScreenContentMode: [mode: ScreenShareContentMode];
  setForceRelay: [enabled: boolean];
  startPreview: [];
  stopPreview: [];
}>();

const recordingKey = ref(false);

function stopRecordingKey() {
  if (!recordingKey.value) return;
  recordingKey.value = false;
  window.removeEventListener('keydown', onRecordKeydown, true);
}

function onRecordKeydown(event: KeyboardEvent) {
  event.preventDefault();
  event.stopPropagation();
  if (event.key === 'Escape') {
    stopRecordingKey();
    return;
  }
  if (!event.code || event.code === 'Unidentified') return;
  emit('setPttKey', event.code);
  stopRecordingKey();
}

function startRecordingKey() {
  if (recordingKey.value) {
    stopRecordingKey();
    return;
  }
  recordingKey.value = true;
  window.addEventListener('keydown', onRecordKeydown, true);
}

const formatMetric = (value: number | null, unit: string) =>
  value === null ? '—' : `${value} ${unit}`;

const meterPercent = computed(() =>
  props.muted ? 0 : Math.min(100, Math.round(props.localInputLevel * 100)),
);

const gateMarkerPercent = computed(() =>
  Math.max(0, Math.min(100, ((props.noiseGateThresholdDb + 80) / 70) * 100)),
);

const gateBlocked = computed(
  () =>
    props.joined &&
    !props.muted &&
    props.noiseGateEnabled &&
    !props.noiseGateOpen,
);

const formattedDb = computed(() =>
  props.muted || props.localInputDb <= -85
    ? '静音'
    : `${Math.round(props.localInputDb)} dB`,
);

onMounted(() => {
  emit('refreshDevices');
  if (props.joined) emit('startPreview');
});

onBeforeUnmount(() => {
  stopRecordingKey();
  emit('stopPreview');
});
</script>

<template>
  <AppDialog
    class="settings-dialog"
    title="音频与网络设置"
    label-id="settings-title"
    @close="emit('close')"
  >
    <section class="settings-section">
      <div class="settings-section-head">
        <h3>麦克风输入</h3>
        <button
          type="button"
          class="settings-refresh"
          title="重新扫描麦克风设备"
          @click="emit('refreshDevices')"
        >
          <AppIcon name="refresh" :size="14" />刷新设备
        </button>
      </div>

      <div class="mic-select-wrap">
        <select
          id="mic-device-select"
          class="select-input"
          :value="selectedMicId"
          aria-label="选择麦克风设备"
          @change="
            emit('selectMic', ($event.target as HTMLSelectElement).value)
          "
        >
          <option value="">跟随浏览器默认麦克风</option>
          <option
            v-for="device in audioInputs"
            :key="device.deviceId"
            :value="device.deviceId"
          >
            {{ device.label }}
          </option>
        </select>
        <AppIcon class="select-chevron" name="chevron" :size="16" />
      </div>

      <p v-if="joined && activeMicLabel" class="mic-active-caption">
        当前正在采集：<strong>{{ activeMicLabel }}</strong>
      </p>

      <div v-if="joined" class="mic-meter-card">
        <div class="mic-meter-head">
          <span>实时收音与门限</span>
          <span
            :class="{
              'text-warning': muted || micHardwareMuted,
              'text-success':
                !muted && !micHardwareMuted && !gateBlocked && meterPercent > 4,
            }"
          >
            {{
              muted
                ? '已闭麦'
                : micHardwareMuted
                  ? '设备静音中'
                  : gateBlocked
                    ? `已拦截底噪 (${formattedDb})`
                    : meterPercent > 4
                      ? `人声通过 (${formattedDb})`
                      : '说话或敲键盘测试'
            }}
          </span>
        </div>
        <div class="mic-meter-bar" aria-hidden="true">
          <span
            class="mic-meter-fill"
            :class="{ 'is-gated': gateBlocked }"
            :style="{ width: `${meterPercent}%` }"
          />
          <span
            v-if="noiseGateEnabled"
            class="mic-gate-marker"
            :style="{ left: `${gateMarkerPercent}%` }"
          />
        </div>
        <p v-if="micHardwareMuted" class="mic-warning-note">
          检测到当前麦克风处于系统静音或被其他程序占用，请检查设备开关或切换其他麦克风。
        </p>
      </div>

      <div class="denoise-card">
        <div class="denoise-row">
          <label class="checkbox-field denoise-toggle">
            <input
              type="checkbox"
              :checked="aiNoiseSuppression"
              @change="
                emit(
                  'setAiNoiseSuppression',
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            <span>AI 智能降噪（RNNoise）</span>
          </label>
          <span v-if="joined && aiDenoiseActive" class="ai-active-pill">
            AI 运行中
          </span>
        </div>
        <p class="denoise-desc">
          神经网络实时过滤机械键盘、鼠标点击与风扇环境音，纯本地运算不增加延迟。
        </p>

        <div class="denoise-divider" />

        <div class="denoise-row">
          <label class="checkbox-field denoise-toggle">
            <input
              type="checkbox"
              :checked="noiseGateEnabled"
              @change="
                emit(
                  'setNoiseGateEnabled',
                  ($event.target as HTMLInputElement).checked,
                )
              "
            />
            <span>输入灵敏度门限（Noise Gate）</span>
          </label>
          <span v-if="noiseGateEnabled" class="gate-db-pill">
            {{ noiseGateThresholdDb }} dB
          </span>
        </div>

        <div v-if="noiseGateEnabled" class="gate-slider-box">
          <input
            class="tile-volume-slider gate-slider"
            type="range"
            :min="MIN_NOISE_GATE_DB"
            :max="MAX_NOISE_GATE_DB"
            step="1"
            :value="noiseGateThresholdDb"
            aria-label="调整输入灵敏度门限"
            @input="
              emit(
                'setNoiseGateThresholdDb',
                Number(($event.target as HTMLInputElement).value),
              )
            "
          />
          <div class="gate-slider-labels">
            <span>更灵敏 (-75 dB)</span>
            <span>更严格 (-20 dB)</span>
          </div>
          <p class="denoise-desc">
            敲两下键盘观察上方白线：将门限调至键盘声右侧、说话声左侧即可屏蔽空麦噪音。
          </p>
        </div>

        <div class="denoise-divider" />

        <label class="checkbox-field denoise-toggle">
          <input
            type="checkbox"
            :checked="autoGainControl"
            @change="
              emit(
                'setAutoGainControl',
                ($event.target as HTMLInputElement).checked,
              )
            "
          />
          <span>浏览器自动增益（AGC）</span>
        </label>
        <p class="denoise-desc">
          高灵敏度桌面麦或安静时自动放大键盘声，建议关闭此项。
        </p>
      </div>

      <div class="input-mode-box">
        <div class="segmented-control" role="radiogroup" aria-label="发言模式">
          <button
            type="button"
            class="segmented-btn"
            :class="{ 'is-active': inputMode === 'voice' }"
            role="radio"
            :aria-checked="inputMode === 'voice'"
            @click="emit('setInputMode', 'voice')"
          >
            自由麦（默认）
          </button>
          <button
            type="button"
            class="segmented-btn"
            :class="{ 'is-active': inputMode === 'ptt' }"
            role="radio"
            :aria-checked="inputMode === 'ptt'"
            @click="emit('setInputMode', 'ptt')"
          >
            按键说话（PTT）
          </button>
        </div>

        <div v-if="inputMode === 'ptt'" class="ptt-key-row">
          <span>说话快捷键</span>
          <button
            type="button"
            class="ptt-key-btn"
            :class="{ 'is-recording': recordingKey }"
            @click="startRecordingKey"
          >
            {{
              recordingKey
                ? '请按下任意按键（Esc 取消）…'
                : `${pttKeyLabel} · 点击修改`
            }}
          </button>
        </div>

        <label class="checkbox-field sound-toggle-label">
          <input
            type="checkbox"
            :checked="soundEffectsEnabled"
            @change="
              emit(
                'setSoundEffects',
                ($event.target as HTMLInputElement).checked,
              )
            "
          />
          <span>开启进出房间与按键说话提示音</span>
        </label>
      </div>
    </section>

    <section class="settings-section">
      <div class="settings-section-head">
        <h3>屏幕共享画质</h3>
      </div>

      <div class="mic-select-wrap">
        <select
          id="screen-quality-select"
          class="select-input"
          :value="screenQuality"
          aria-label="选择屏幕共享分辨率与帧率"
          @change="
            emit(
              'setScreenQuality',
              ($event.target as HTMLSelectElement)
                .value as ScreenShareQualityId,
            )
          "
        >
          <option
            v-for="preset in SCREEN_SHARE_QUALITY_PRESETS"
            :key="preset.id"
            :value="preset.id"
          >
            {{ preset.label }}
          </option>
        </select>
        <AppIcon class="select-chevron" name="chevron" :size="16" />
      </div>
      <div
        class="segmented-control screen-mode-control"
        role="radiogroup"
        aria-label="屏幕共享优化策略"
      >
        <button
          type="button"
          class="segmented-btn"
          :class="{ 'is-active': screenContentMode === 'motion' }"
          role="radio"
          :aria-checked="screenContentMode === 'motion'"
          @click="emit('setScreenContentMode', 'motion')"
        >
          流畅优先（游戏，保帧率）
        </button>
        <button
          type="button"
          class="segmented-btn"
          :class="{ 'is-active': screenContentMode === 'detail' }"
          role="radio"
          :aria-checked="screenContentMode === 'detail'"
          @click="emit('setScreenContentMode', 'detail')"
        >
          清晰优先（文字/PPT）
        </button>
      </div>
      <p class="screen-quality-note">
        默认 1080p 30 帧 + 流畅优先，并优先协商 H.264
        硬件编码；异地带宽波动时优先保帧率，多人看画面或走中继可降到 720p。
      </p>
    </section>

    <section class="settings-section">
      <div class="settings-section-head">
        <h3>语音传输与中继</h3>
      </div>

      <div class="relay-setting-card">
        <label class="checkbox-field relay-toggle-label">
          <input
            type="checkbox"
            :checked="forceRelay"
            @change="
              emit('setForceRelay', ($event.target as HTMLInputElement).checked)
            "
          />
          <span>强制使用中继服务器（TURN）</span>
        </label>
        <p class="relay-setting-desc">
          直连卡顿、单通或连不上朋友时开启；开启后全部语音经中继转发，无需退出房间自动重连。
        </p>
      </div>

      <div v-if="hasRelayConnection" class="stats-relay-note" role="status">
        <AppIcon name="info" :size="16" />
        <span>当前有语音经过 TURN 中继服务器。</span>
      </div>

      <ul v-if="connectionDetails.length" class="stats-list">
        <li v-for="item in connectionDetails" :key="item.id" class="stats-item">
          <div class="stats-item-head">
            <strong>{{ item.name }}</strong>
            <span
              class="stats-route-pill"
              :class="{
                'is-relay': item.route === 'relay',
                'is-direct': item.route === 'direct',
              }"
            >
              {{
                item.state === 'connected' ? item.routeLabel : item.stateLabel
              }}
            </span>
          </div>
          <div class="stats-metrics">
            <span>延迟 {{ formatMetric(item.rttMs, 'ms') }}</span>
            <span>发送 {{ formatMetric(item.sendKbps, 'kbps') }}</span>
            <span>接收 {{ formatMetric(item.recvKbps, 'kbps') }}</span>
            <span>丢包 {{ formatMetric(item.packetLossPercent, '%') }}</span>
          </div>
          <div v-if="item.video" class="stats-video-row">
            <span class="stats-video-label">共享画面</span>
            <span v-if="item.video.width && item.video.height">
              {{ item.video.width }}×{{ item.video.height }}
            </span>
            <span v-if="item.video.fps !== null">{{ item.video.fps }} fps</span>
            <span
              v-if="item.video.codec"
              :title="
                item.video.encoder ? `编解码：${item.video.encoder}` : undefined
              "
            >
              {{ item.video.codec }}
            </span>
            <span
              v-if="item.video.limitationLabel"
              class="stats-video-limit"
              :class="{
                'is-warn':
                  item.video.limitation === 'bandwidth' ||
                  item.video.limitation === 'cpu',
              }"
            >
              {{ item.video.limitationLabel }}
            </span>
          </div>
        </li>
      </ul>
      <div v-else class="stats-empty">
        <p>等待朋友加入，建立语音连接后会显示每条链路的延迟、码率与丢包。</p>
      </div>

      <p v-if="iceExpiresAt" class="stats-turn-hint">
        TURN 临时凭证已启用，系统会在到期前自动无感续期。
      </p>
    </section>

    <div class="dialog-actions">
      <button type="button" class="button" @click="emit('close')">完成</button>
    </div>
  </AppDialog>
</template>
