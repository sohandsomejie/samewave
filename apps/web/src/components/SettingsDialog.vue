<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted } from 'vue';
import AppDialog from './AppDialog.vue';
import AppIcon from './AppIcon.vue';
import { SCREEN_SHARE_QUALITY_PRESETS } from '../features/room/screenShareQuality';
import type { ScreenShareQualityId } from '../features/room/screenShareQuality';
import type {
  AudioDeviceOption,
  PeerConnectionDetail,
} from '../features/room/types';

const props = defineProps<{
  joined: boolean;
  muted: boolean;
  audioInputs: AudioDeviceOption[];
  selectedMicId: string;
  activeMicLabel: string;
  micHardwareMuted: boolean;
  localInputLevel: number;
  screenQuality: ScreenShareQualityId;
  forceRelay: boolean;
  hasRelayConnection: boolean;
  connectionDetails: PeerConnectionDetail[];
  iceExpiresAt: number | null;
}>();

const emit = defineEmits<{
  close: [];
  selectMic: [deviceId: string];
  refreshDevices: [];
  setScreenQuality: [id: ScreenShareQualityId];
  setForceRelay: [enabled: boolean];
  startPreview: [];
  stopPreview: [];
}>();

const formatMetric = (value: number | null, unit: string) =>
  value === null ? '—' : `${value} ${unit}`;

const meterPercent = computed(() =>
  props.muted ? 0 : Math.min(100, Math.round(props.localInputLevel * 100)),
);

onMounted(() => {
  emit('refreshDevices');
  if (props.joined) emit('startPreview');
});

onBeforeUnmount(() => {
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
          <span>实时收音测试</span>
          <span :class="{ 'text-warning': muted || micHardwareMuted }">
            {{
              muted
                ? '已闭麦'
                : micHardwareMuted
                  ? '设备静音中'
                  : meterPercent > 4
                    ? '收音正常'
                    : '说话试试'
            }}
          </span>
        </div>
        <div class="mic-meter-bar" aria-hidden="true">
          <span class="mic-meter-fill" :style="{ width: `${meterPercent}%` }" />
        </div>
        <p v-if="micHardwareMuted" class="mic-warning-note">
          检测到当前麦克风处于系统静音或被其他程序占用，请检查设备开关或切换其他麦克风。
        </p>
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
      <p class="mic-active-caption">
        默认 1080p 30 帧；共享中也可直接切换，多人观看或走中继时可降到 720p
        省流量。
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
