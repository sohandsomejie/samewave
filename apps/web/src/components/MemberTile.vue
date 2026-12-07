<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
import type { RoomMember } from '../features/room/types';

const props = defineProps<{
  member: RoomMember;
  joined: boolean;
  inputLevel?: number;
}>();

const emit = defineEmits<{
  setVolume: [id: string, percent: number];
  toggleMutePeer: [id: string];
}>();

const routePill = computed(() => {
  if (props.member.isSelf) {
    if (props.member.deafened) return { text: '耳机静音', tone: 'danger' };
    if (props.member.muted) return { text: '已闭麦', tone: 'muted' };
    return { text: '本机', tone: 'self' };
  }
  if (!props.joined) return null;
  if (props.member.connectionBadge) {
    return {
      text: props.member.connectionBadge,
      tone: props.member.isRelay ? 'relay' : 'direct',
    };
  }
  if (props.member.connectionState === 'failed')
    return { text: '连接失败', tone: 'danger' };
  if (props.member.connectionState === 'disconnected')
    return { text: '连接中断', tone: 'warning' };
  if (props.member.connectionState === 'connected')
    return { text: '已连接', tone: 'direct' };
  return { text: '连接中…', tone: 'connecting' };
});

const volumeValue = computed(() =>
  props.member.locallyMuted ? 0 : (props.member.volume ?? 100),
);

const levelPercent = computed(() =>
  props.member.muted
    ? 0
    : Math.min(100, Math.round((props.inputLevel ?? 0) * 100)),
);

function onVolumeInput(event: Event) {
  const value = Number((event.target as HTMLInputElement).value);
  emit('setVolume', props.member.id, value);
}
</script>

<template>
  <article
    class="member-tile"
    :class="{
      'is-speaking': member.speaking,
      'is-self': member.isSelf,
      'is-muted': member.muted,
      'is-issue':
        !member.isSelf &&
        joined &&
        (member.connectionState === 'failed' ||
          member.connectionState === 'disconnected'),
    }"
  >
    <div class="tile-top">
      <span
        v-if="routePill"
        class="tile-pill"
        :class="`is-${routePill.tone}`"
        :title="member.connectionLabel"
      >
        <span class="tile-pill-dot" />{{ routePill.text }}
      </span>
      <span v-else />
      <span class="tile-mic-indicator" :class="{ 'is-muted': member.muted }">
        <AppIcon
          :name="
            member.deafened
              ? 'headphones-off'
              : member.muted
                ? 'mic-off'
                : member.speaking
                  ? 'wave'
                  : 'mic'
          "
          :size="15"
        />
      </span>
    </div>

    <div class="tile-center">
      <div class="tile-avatar-wrap" :class="{ 'is-speaking': member.speaking }">
        <span class="avatar tile-avatar" :class="`avatar-${member.color}`">
          {{ member.initial }}
        </span>
        <span
          v-if="member.deafened || member.muted"
          class="tile-avatar-badge"
          :title="member.deafened ? '耳机已静音' : '麦克风已关闭'"
        >
          <AppIcon
            :name="member.deafened ? 'headphones-off' : 'mic-off'"
            :size="12"
          />
        </span>
      </div>

      <div class="tile-identity">
        <div class="tile-name-row">
          <strong class="tile-name" :title="member.name">{{
            member.name
          }}</strong>
          <span v-if="member.isSelf" class="you-badge">你</span>
        </div>
        <span
          class="tile-status"
          :class="{
            'text-success': member.speaking,
            'text-warning':
              !member.isSelf &&
              joined &&
              (member.connectionState === 'failed' ||
                member.connectionState === 'disconnected'),
          }"
        >
          {{ member.status }}
        </span>
      </div>
    </div>

    <div class="tile-footer">
      <div
        v-if="!member.isSelf && joined"
        class="tile-volume"
        :class="{ 'is-local-muted': member.locallyMuted }"
      >
        <button
          type="button"
          class="tile-volume-toggle"
          :aria-label="
            member.locallyMuted
              ? `取消屏蔽 ${member.name}`
              : `在本地静音 ${member.name}`
          "
          :title="member.locallyMuted ? '恢复 TA 的声音' : '仅在本地静音 TA'"
          @click="emit('toggleMutePeer', member.id)"
        >
          <AppIcon
            :name="member.locallyMuted ? 'volume-off' : 'volume'"
            :size="15"
          />
        </button>
        <input
          class="tile-volume-slider"
          type="range"
          min="0"
          max="100"
          step="5"
          :value="volumeValue"
          :aria-label="`调整 ${member.name} 的音量`"
          @input="onVolumeInput"
        />
        <span class="tile-volume-value">{{ volumeValue }}%</span>
      </div>

      <div
        v-else-if="member.isSelf && joined"
        class="tile-self-meter"
        aria-hidden="true"
      >
        <div class="tile-meter-track">
          <span
            class="tile-meter-fill"
            :style="{ width: `${levelPercent}%` }"
          />
        </div>
      </div>

      <div v-else class="tile-footer-placeholder">
        <span>等待加入语音</span>
      </div>
    </div>
  </article>
</template>
