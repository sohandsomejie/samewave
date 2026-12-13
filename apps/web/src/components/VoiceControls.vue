<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
import type { VoiceInputMode } from '../features/profile/audioStorage';
import type { SharingState } from '../features/room/types';

const props = defineProps<{
  phase: 'idle' | 'joining' | 'joined';
  joiningText?: string;
  nickname: string;
  muted: boolean;
  deafened: boolean;
  inputMode: VoiceInputMode;
  pttKeyLabel: string;
  pttActive: boolean;
  sharing: SharingState;
  sharerName?: string;
  connectionIssue: boolean;
  sharingAvailable?: boolean;
  statusText?: string;
  forceRelay?: boolean;
  hasRelayConnection?: boolean;
  localInputLevel?: number;
  memberCount: number;
}>();

const emit = defineEmits<{
  join: [];
  toggleMute: [];
  pressPtt: [];
  releasePtt: [];
  toggleDeafen: [];
  startShare: [];
  stopShare: [];
  openSettings: [];
  leave: [];
}>();

const joined = computed(() => props.phase === 'joined');
const isPtt = computed(() => props.inputMode === 'ptt');
const micLabel = computed(() =>
  isPtt.value
    ? `按住 ${props.pttKeyLabel} 或按住此按钮说话`
    : props.muted
      ? '打开麦克风 (M)'
      : '关闭麦克风 (M)',
);
const deafenLabel = computed(() =>
  props.deafened ? '取消耳机静音' : '耳机静音（屏蔽所有声音）',
);
const shareLabel = computed(() => {
  if (!props.sharingAvailable) return '当前浏览器不支持屏幕共享';
  if (props.sharing === 'self') return '停止共享屏幕';
  if (props.sharing === 'friend')
    return `${props.sharerName || '朋友'} 正在共享，一次只能有一位朋友共享`;
  return '共享屏幕';
});
const settingsActive = computed(
  () => Boolean(props.forceRelay) || Boolean(props.hasRelayConnection),
);
const micSpeaking = computed(
  () => !props.muted && (props.localInputLevel ?? 0) > 0.03,
);
</script>

<template>
  <div class="voice-dock-wrap">
    <section
      class="voice-dock"
      :class="{ 'is-joined': joined, 'has-issue': connectionIssue }"
      aria-label="语音控制栏"
    >
      <template v-if="joined">
        <div class="dock-self">
          <span
            class="dock-status-dot"
            :class="{
              'is-issue': connectionIssue,
              'is-muted': muted && !connectionIssue,
            }"
          />
          <div class="dock-self-copy">
            <strong :title="nickname">{{ nickname }}</strong>
            <span>{{
              connectionIssue
                ? '连接中断'
                : deafened
                  ? '耳机已静音'
                  : isPtt
                    ? pttActive
                      ? '按键说话中…'
                      : `按键说话 · 按住 ${pttKeyLabel}`
                    : muted
                      ? '麦克风已关闭'
                      : (statusText ?? '语音已连接')
            }}</span>
          </div>
        </div>

        <div class="dock-actions">
          <button
            v-if="isPtt"
            type="button"
            class="dock-btn"
            :class="{ 'is-live': pttActive, 'is-ptt-idle': !pttActive }"
            :aria-label="micLabel"
            :title="micLabel"
            :aria-pressed="pttActive"
            @pointerdown.prevent="emit('pressPtt')"
            @pointerup="emit('releasePtt')"
            @pointercancel="emit('releasePtt')"
            @pointerleave="pttActive && emit('releasePtt')"
          >
            <AppIcon :name="pttActive ? 'mic' : 'mic-off'" :size="19" />
            <span class="dock-btn-label">{{
              pttActive ? '正在说话' : `按住 ${pttKeyLabel}`
            }}</span>
          </button>

          <button
            v-else
            type="button"
            class="dock-btn"
            :class="{ 'is-danger': muted, 'is-live': micSpeaking }"
            :aria-label="micLabel"
            :title="micLabel"
            :aria-pressed="muted"
            @click="emit('toggleMute')"
          >
            <AppIcon :name="muted ? 'mic-off' : 'mic'" :size="19" />
            <span class="dock-btn-label">{{
              muted ? '已闭麦' : '麦克风'
            }}</span>
          </button>

          <button
            type="button"
            class="dock-btn"
            :class="{ 'is-danger': deafened }"
            :aria-label="deafenLabel"
            :title="deafenLabel"
            :aria-pressed="deafened"
            @click="emit('toggleDeafen')"
          >
            <AppIcon
              :name="deafened ? 'headphones-off' : 'headphones'"
              :size="19"
            />
            <span class="dock-btn-label">{{
              deafened ? '已静音' : '耳机'
            }}</span>
          </button>

          <button
            type="button"
            class="dock-btn"
            :class="{ 'is-sharing': sharing === 'self' }"
            :aria-label="shareLabel"
            :title="shareLabel"
            :disabled="!sharingAvailable || sharing === 'friend'"
            @click="sharing === 'self' ? emit('stopShare') : emit('startShare')"
          >
            <AppIcon name="monitor" :size="19" />
            <span class="dock-btn-label">{{
              sharing === 'self' ? '停止共享' : '共享'
            }}</span>
          </button>

          <button
            type="button"
            class="dock-btn"
            :class="{ 'is-relay': settingsActive }"
            aria-label="音频与网络设置"
            title="音频与网络设置"
            @click="emit('openSettings')"
          >
            <AppIcon name="sliders" :size="19" />
            <span class="dock-btn-label">{{
              forceRelay ? '强制中继' : '设置'
            }}</span>
          </button>

          <span class="dock-divider" aria-hidden="true" />

          <button
            type="button"
            class="dock-btn dock-leave"
            aria-label="离开语音"
            title="离开语音"
            @click="emit('leave')"
          >
            <AppIcon name="phone-end" :size="19" />
            <span class="dock-btn-label">离开</span>
          </button>
        </div>
      </template>

      <template v-else>
        <div class="dock-idle-copy">
          <span
            class="status-dot"
            :class="{ 'is-neutral': memberCount === 0 }"
          />
          <span>{{
            memberCount > 0
              ? `${memberCount} 位朋友在语音里，随时加入`
              : '房间已就绪，点击加入开始语音'
          }}</span>
        </div>
        <div class="dock-actions">
          <button
            type="button"
            class="dock-btn"
            :class="{ 'is-relay': forceRelay }"
            aria-label="音频与网络设置"
            title="音频与网络设置"
            @click="emit('openSettings')"
          >
            <AppIcon name="sliders" :size="18" />
            <span class="dock-btn-label">设置</span>
          </button>
          <button
            type="button"
            class="button button-primary dock-join"
            :disabled="phase === 'joining'"
            @click="emit('join')"
          >
            <AppIcon name="headphones" :size="18" />{{
              phase === 'joining' ? (joiningText ?? '正在加入…') : '加入语音'
            }}
          </button>
        </div>
      </template>
    </section>
  </div>
</template>
