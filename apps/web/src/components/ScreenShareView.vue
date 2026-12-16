<script setup lang="ts">
import { computed, onBeforeUnmount, ref, toRaw, watch } from 'vue';
import { SCREEN_SHARE_QUALITY_PRESETS } from '../features/room/screenShareQuality';
import type {
  ScreenShareContentMode,
  ScreenShareQualityId,
} from '../features/room/screenShareQuality';
import type { VideoStatsSummary } from '../features/room/types';
import AppIcon from './AppIcon.vue';

const props = defineProps<{
  stream: MediaStream | null;
  sharerName: string;
  isSelf: boolean;
  hasAudio: boolean;
  watcherCount: number;
  deafened: boolean;
  screenQuality: ScreenShareQualityId;
  screenContentMode: ScreenShareContentMode;
  videoStats: VideoStatsSummary | null;
}>();

const emit = defineEmits<{
  stopSharing: [];
  stopWatching: [];
  setQuality: [id: ScreenShareQualityId];
  setContentMode: [mode: ScreenShareContentMode];
}>();

const containerEl = ref<HTMLElement | null>(null);
const videoEl = ref<HTMLVideoElement | null>(null);
const videoMuted = ref(false);
const videoVolume = ref(80);
let boundVideoTrack: MediaStreamTrack | null = null;

const effectiveMuted = computed(
  () =>
    props.isSelf ||
    !props.hasAudio ||
    props.deafened ||
    videoMuted.value ||
    videoVolume.value <= 0,
);

const videoStatsText = computed(() => {
  const stats = props.videoStats;
  if (!stats) return '';
  const parts: string[] = [];
  if (stats.height) parts.push(`${stats.height}p`);
  if (stats.fps !== null) parts.push(`${stats.fps} fps`);
  if (stats.codec) parts.push(stats.codec);
  return parts.join(' · ');
});

const showLimitationWarning = computed(
  () =>
    props.videoStats?.limitation === 'bandwidth' ||
    props.videoStats?.limitation === 'cpu',
);

function handleTrackUnmute() {
  syncVideoElement();
}

function unbindTrack() {
  if (!boundVideoTrack) return;
  boundVideoTrack.removeEventListener('unmute', handleTrackUnmute);
  boundVideoTrack = null;
}

function syncVideoElement() {
  const el = videoEl.value;
  if (!el) return;
  const rawStream = props.stream ? toRaw(props.stream) : null;
  el.muted = effectiveMuted.value;
  el.volume = Math.max(0, Math.min(1, videoVolume.value / 100));
  if (el.srcObject !== rawStream) el.srcObject = rawStream;
  const nextVideoTrack = rawStream?.getVideoTracks()[0] ?? null;
  if (nextVideoTrack !== boundVideoTrack) {
    unbindTrack();
    if (nextVideoTrack) {
      boundVideoTrack = nextVideoTrack;
      nextVideoTrack.addEventListener('unmute', handleTrackUnmute);
    }
  }
  if (rawStream) {
    void el.play().catch(() => {
      if (!el.muted) {
        videoMuted.value = true;
        el.muted = true;
        void el.play().catch(() => {});
      }
    });
  }
}

watch(
  [() => props.stream, videoEl, effectiveMuted, videoVolume],
  () => syncVideoElement(),
  { immediate: true, flush: 'post' },
);

function onVolumeInput(event: Event) {
  const value = Number((event.target as HTMLInputElement).value);
  videoVolume.value = value;
  if (value > 0 && videoMuted.value) videoMuted.value = false;
}

function toggleFullscreen() {
  const target = containerEl.value ?? videoEl.value;
  if (!target) return;
  if (document.fullscreenElement) {
    void document.exitFullscreen?.().catch(() => {});
  } else {
    void target.requestFullscreen?.().catch(() => {});
  }
}

onBeforeUnmount(() => {
  unbindTrack();
  if (videoEl.value) videoEl.value.srcObject = null;
});
</script>

<template>
  <div ref="containerEl" class="screen-theater">
    <div class="screen-theater-bar">
      <div class="screen-theater-info">
        <span class="screen-live-pill">
          <span class="screen-live-dot" />LIVE
        </span>
        <strong>{{
          isSelf ? '你正在共享屏幕' : `${sharerName} 的共享画面`
        }}</strong>
        <span class="screen-meta-pill">
          {{ watcherCount }} 人观看中{{ hasAudio ? ' · 含声音' : '' }}
        </span>
        <span
          v-if="videoStatsText"
          class="screen-stats-pill"
          :title="
            videoStats?.encoder
              ? `${isSelf ? '编码器' : '解码器'}：${videoStats.encoder}`
              : '实时视频流统计'
          "
        >
          {{ videoStatsText }}
        </span>
        <span
          v-if="showLimitationWarning && videoStats?.limitationLabel"
          class="screen-limit-pill"
          title="WebRTC 检测到当前上行带宽或编码负载受限，正在自动降级"
        >
          {{ videoStats.limitationLabel }}
        </span>
      </div>

      <div class="screen-theater-actions">
        <button
          v-if="isSelf"
          type="button"
          class="screen-mode-btn"
          :class="{ 'is-motion': screenContentMode === 'motion' }"
          :title="
            screenContentMode === 'motion'
              ? '当前流畅优先（保帧率，适合游戏）；点击切为清晰优先'
              : '当前清晰优先（保分辨率，适合文字/PPT）；点击切为流畅优先'
          "
          @click="
            emit(
              'setContentMode',
              screenContentMode === 'motion' ? 'detail' : 'motion',
            )
          "
        >
          {{ screenContentMode === 'motion' ? '流畅优先' : '清晰优先' }}
        </button>

        <div v-if="isSelf" class="screen-quality-wrap">
          <select
            class="screen-quality-select"
            :value="screenQuality"
            aria-label="选择屏幕共享分辨率与帧率"
            @change="
              emit(
                'setQuality',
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
              {{ preset.shortLabel }}
            </option>
          </select>
          <AppIcon class="screen-quality-chevron" name="chevron" :size="14" />
        </div>

        <div
          v-if="!isSelf && hasAudio"
          class="screen-audio-ctrl"
          :class="{ 'is-muted': effectiveMuted }"
        >
          <button
            type="button"
            class="tile-volume-toggle"
            :aria-label="effectiveMuted ? '取消静音共享声音' : '静音共享声音'"
            :title="effectiveMuted ? '恢复共享画面声音' : '静音共享画面声音'"
            @click="videoMuted = !videoMuted"
          >
            <AppIcon
              :name="effectiveMuted ? 'volume-off' : 'volume'"
              :size="15"
            />
          </button>
          <input
            class="tile-volume-slider screen-volume-slider"
            type="range"
            min="0"
            max="100"
            step="5"
            :value="effectiveMuted ? 0 : videoVolume"
            aria-label="共享画面音量"
            @input="onVolumeInput"
          />
        </div>

        <button
          type="button"
          class="button button-quiet button-small"
          title="全屏查看"
          @click="toggleFullscreen"
        >
          <AppIcon name="maximize" :size="14" />全屏
        </button>

        <button
          v-if="isSelf"
          type="button"
          class="button button-danger button-small"
          @click="emit('stopSharing')"
        >
          停止共享
        </button>
        <button
          v-else
          type="button"
          class="button button-small"
          @click="emit('stopWatching')"
        >
          停止观看
        </button>
      </div>
    </div>

    <div class="screen-video-frame">
      <video
        v-show="stream"
        ref="videoEl"
        class="screen-video"
        :muted="effectiveMuted"
        autoplay
        playsinline
      />
      <div v-if="!stream" class="screen-loading">
        <AppIcon name="monitor" :size="28" />
        <p>正在接收 {{ sharerName }} 的共享画面…</p>
      </div>
    </div>
  </div>
</template>
