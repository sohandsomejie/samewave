<script setup lang="ts">
import { computed } from 'vue';
import AppIcon from './AppIcon.vue';
import MemberTile from './MemberTile.vue';
import { ROOM_CAPACITY } from '../features/room/config';
import type { RoomMember } from '../features/room/types';

const props = defineProps<{
  members: RoomMember[];
  joined: boolean;
  joining: boolean;
  passcodeRequired: boolean;
  connectionIssue: boolean;
  localInputLevel: number;
}>();

const emit = defineEmits<{
  join: [];
  copyLink: [];
  setPeerVolume: [id: string, percent: number];
  togglePeerMute: [id: string];
}>();

const showInviteSlot = computed(
  () =>
    props.joined &&
    props.members.length > 0 &&
    props.members.length < ROOM_CAPACITY &&
    props.members.length <= 3,
);

const totalCards = computed(
  () => props.members.length + (showInviteSlot.value ? 1 : 0),
);

const gridLayoutClass = computed(() => {
  if (totalCards.value <= 1) return 'layout-single';
  if (totalCards.value === 2) return 'layout-pair';
  if (totalCards.value <= 4) return 'layout-quad';
  return 'layout-five';
});
</script>

<template>
  <section class="voice-stage" aria-labelledby="stage-title">
    <div class="stage-bar">
      <div class="stage-title-group">
        <span class="stage-channel-icon"
          ><AppIcon name="headphones" :size="16"
        /></span>
        <h1 id="stage-title">游戏房间</h1>
        <span class="stage-subtitle">固定语音频道</span>
      </div>
      <div class="stage-bar-right">
        <span class="soon-badge stage-share-pill">
          <AppIcon name="monitor" :size="13" />屏幕共享即将开放
        </span>
      </div>
    </div>

    <div v-if="members.length" class="stage-grid-wrap">
      <div class="stage-grid" :class="gridLayoutClass">
        <MemberTile
          v-for="member in members"
          :key="member.id"
          :member="member"
          :joined="joined"
          :input-level="member.isSelf ? localInputLevel : undefined"
          @set-volume="(id, percent) => emit('setPeerVolume', id, percent)"
          @toggle-mute-peer="(id) => emit('togglePeerMute', id)"
        />
        <button
          v-if="showInviteSlot"
          type="button"
          class="invite-tile"
          @click="emit('copyLink')"
        >
          <span class="invite-tile-icon"
            ><AppIcon name="plus" :size="22"
          /></span>
          <strong>等朋友来坐</strong>
          <span
            >点击复制房间链接（还可进
            {{ ROOM_CAPACITY - members.length }} 人）</span
          >
        </button>
      </div>
    </div>

    <div v-else class="stage-empty">
      <div class="orbital-mark" aria-hidden="true">
        <span class="orbit orbit-one" />
        <span class="orbit orbit-two" />
        <span class="wave-core"><AppIcon name="wave" :size="42" /></span>
        <span class="orbit-spark" />
        <span class="orbit-spark second" />
      </div>
      <span class="eyebrow">PLAY TOGETHER · STAY TOGETHER</span>
      <h2>
        {{
          passcodeRequired && !joined
            ? '房间已开启口令保护'
            : '来都来了，一起开一局。'
        }}
      </h2>
      <p>
        {{
          passcodeRequired && !joined
            ? '输入朋友分享的房间口令加入语音，即可看到房间里的大家。'
            : '一个固定房间，打开即聊，声音先连上，游戏慢慢选。'
        }}
      </p>
      <button
        v-if="!joined"
        type="button"
        class="button button-primary stage-cta"
        :disabled="joining"
        @click="emit('join')"
      >
        <AppIcon name="headphones" />{{ joining ? '正在加入…' : '加入语音' }}
      </button>
      <span class="stage-footnote">
        {{
          connectionIssue
            ? '语音连接正在恢复，可以点击上方重新连接。'
            : `最多支持 ${ROOM_CAPACITY} 人同时语音 · 默认优先直连、TURN 兜底`
        }}
      </span>
    </div>
  </section>
</template>
