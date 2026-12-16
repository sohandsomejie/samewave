<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from './components/AppIcon.vue';
import AppDialog from './components/AppDialog.vue';
import VoiceControls from './components/VoiceControls.vue';
import RoomStage from './components/RoomStage.vue';
import RoomChat from './components/RoomChat.vue';
import SettingsDialog from './components/SettingsDialog.vue';
import { ROOM_CAPACITY } from './features/room/config';
import { useVoiceRoom } from './features/room/useVoiceRoom';

const room = useVoiceRoom();
const chatVisible = ref(true);
const unreadChatCount = ref(0);
const modal = ref<'join' | 'leave' | 'stats' | null>('join');
const nickname = ref(room.savedNickname.value);
const passcode = ref(room.savedPasscode.value);
const startMuted = ref(false);
const nameError = ref('');
const passcodeError = ref('');
const joined = computed(() => room.phase.value === 'joined');
const joining = computed(() => room.phase.value === 'joining');

function requestJoin() {
  nickname.value = room.savedNickname.value;
  passcode.value = room.savedPasscode.value;
  nameError.value = '';
  passcodeError.value = '';
  room.error.value = '';
  modal.value = 'join';
}

async function confirmJoin() {
  if (joining.value) return;
  if (!nickname.value.trim()) {
    nameError.value = '给自己起个名字吧。';
    return;
  }
  if (room.passcodeRequired.value && !passcode.value.trim()) {
    passcodeError.value = '请输入房间口令。';
    return;
  }
  if (await room.join(nickname.value, startMuted.value, passcode.value)) {
    modal.value = null;
  } else if (room.passcodeRequired.value && !room.savedPasscode.value) {
    passcode.value = '';
  }
}

function closeJoin() {
  room.cancelJoin();
  modal.value = null;
}

function leave() {
  room.leave();
  modal.value = null;
}

async function copyRoomLink() {
  try {
    await navigator.clipboard.writeText(window.location.origin);
    room.notify('房间链接已复制，发给朋友就能进。');
  } catch {
    room.notify('暂时无法复制，可以直接复制浏览器地址栏链接。');
  }
}

function isEditableTarget(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(
    el &&
    (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) ||
      el.isContentEditable),
  );
}

function handleKeydown(event: KeyboardEvent) {
  if (!joined.value || modal.value !== null || event.repeat) return;
  if (isEditableTarget(event.target)) return;
  if (room.inputMode.value === 'ptt') {
    if (event.code === room.pttKey.value) {
      event.preventDefault();
      room.pressPtt();
    }
    return;
  }
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  if (event.key === 'm' || event.key === 'M') {
    event.preventDefault();
    room.toggleMute();
  }
}

function handleKeyup(event: KeyboardEvent) {
  if (room.inputMode.value !== 'ptt') return;
  if (event.code === room.pttKey.value) room.releasePtt();
}

function handleWindowBlur() {
  room.releasePtt(true);
}

function handleVisibilityChange() {
  if (document.visibilityState === 'hidden') room.releasePtt(true);
}

function toggleChatPanel() {
  chatVisible.value = !chatVisible.value;
  if (chatVisible.value) unreadChatCount.value = 0;
}

watch(
  () => room.chatMessages.value.length,
  (nextLen, prevLen) => {
    if (chatVisible.value || nextLen <= prevLen) return;
    const last = room.chatMessages.value[nextLen - 1];
    if (last && last.senderId !== room.selfId.value)
      unreadChatCount.value = Math.min(99, unreadChatCount.value + 1);
  },
);

onMounted(() => {
  window.addEventListener('keydown', handleKeydown);
  window.addEventListener('keyup', handleKeyup);
  window.addEventListener('blur', handleWindowBlur);
  document.addEventListener('visibilitychange', handleVisibilityChange);
});
onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown);
  window.removeEventListener('keyup', handleKeyup);
  window.removeEventListener('blur', handleWindowBlur);
  document.removeEventListener('visibilitychange', handleVisibilityChange);
});
</script>

<template>
  <div class="app-frame">
    <header class="app-header">
      <a class="brand" href="/" aria-label="同频首页">
        <span class="brand-symbol"><AppIcon name="wave" :size="20" /></span>
        <span class="brand-name">同频<span>SAMEWAVE</span></span>
      </a>

      <div class="header-presence">
        <span
          class="status-dot"
          :class="{
            'is-neutral':
              room.signalState.value !== 'connected' ||
              room.members.value.length === 0,
          }"
        />
        <span>{{ room.members.value.length }} / {{ ROOM_CAPACITY }} 在线</span>
      </div>

      <div class="header-actions">
        <button
          type="button"
          class="button button-quiet header-btn stats-trigger"
          :class="{
            'is-relay': room.forceRelay.value || room.hasRelayConnection.value,
          }"
          @click="modal = 'stats'"
        >
          <AppIcon name="signal-ok" :size="16" />
          <span>{{
            room.forceRelay.value
              ? '强制中继'
              : room.hasRelayConnection.value
                ? '中继通话中'
                : '音频与网络'
          }}</span>
        </button>

        <button
          type="button"
          class="button button-quiet header-btn copy-link"
          @click="copyRoomLink"
        >
          <AppIcon name="link" :size="16" />
          <span>复制链接</span>
        </button>

        <button
          type="button"
          class="icon-button chat-toggle"
          aria-label="切换聊天面板"
          :aria-expanded="chatVisible"
          aria-controls="chat-panel"
          :class="{ 'is-active': chatVisible }"
          @click="toggleChatPanel"
        >
          <AppIcon name="chat" :size="18" />
          <span
            v-if="!chatVisible && unreadChatCount > 0"
            class="chat-unread-badge"
          >
            {{ unreadChatCount > 9 ? '9+' : unreadChatCount }}
          </span>
        </button>
      </div>
    </header>

    <main class="workspace" :class="{ 'without-chat': !chatVisible }">
      <div class="room-main">
        <div
          v-if="room.connectionIssue.value"
          class="connection-alert"
          role="status"
        >
          <AppIcon name="signal" :size="18" />
          <div>
            <strong>连接暂时中断了</strong>
            <p>先别走，正在尝试自动恢复语音连接。</p>
          </div>
          <button
            type="button"
            class="button button-small"
            :disabled="room.retrying.value"
            @click="room.retry"
          >
            {{ room.retrying.value ? '正在重连…' : '立即重连' }}
          </button>
        </div>

        <div
          v-if="room.playbackBlocked.value"
          class="connection-alert is-playback"
          role="status"
        >
          <AppIcon name="headphones" :size="18" />
          <div>
            <strong>点击一下，听见朋友的声音</strong>
            <p>浏览器拦截了自动播放，点右侧按钮即可恢复。</p>
          </div>
          <button
            type="button"
            class="button button-primary button-small"
            @click="room.enablePlayback"
          >
            启用声音
          </button>
        </div>

        <RoomStage
          :members="room.members.value"
          :joined="joined"
          :joining="joining"
          :deafened="room.deafened.value"
          :passcode-required="room.passcodeRequired.value"
          :connection-issue="room.connectionIssue.value"
          :local-input-level="room.localInputLevel.value"
          :screen-share="room.screenShare.value"
          :screen-quality="room.screenQuality.value"
          :screen-content-mode="room.screenContentMode.value"
          :sharing-state="room.sharingState.value"
          :sharer-name="room.sharerName.value"
          :screen-watcher-count="room.screenWatcherCount.value"
          :watching-screen="room.watchingScreen.value"
          :active-screen-stream="room.activeScreenStream.value"
          :active-screen-stats="room.activeScreenStats.value"
          @join="requestJoin"
          @copy-link="copyRoomLink"
          @set-peer-volume="room.setPeerVolume"
          @toggle-peer-mute="room.togglePeerMute"
          @watch-screen="room.watchScreenShare"
          @stop-watching="room.stopWatchingScreen"
          @stop-sharing="room.stopScreenShare"
          @set-screen-quality="room.setScreenQuality"
          @set-screen-content-mode="room.setScreenContentMode"
        />

        <VoiceControls
          :phase="room.phase.value"
          :joining-text="room.joinProgress.value"
          :nickname="room.nickname.value"
          :muted="room.muted.value"
          :deafened="room.deafened.value"
          :input-mode="room.inputMode.value"
          :ptt-key-label="room.pttKeyLabel.value"
          :ptt-active="room.pttActive.value"
          :sharing="room.sharingState.value"
          :sharer-name="room.sharerName.value"
          :sharing-available="room.canScreenShare.value"
          :status-text="room.statusText.value"
          :connection-issue="room.connectionIssue.value"
          :force-relay="room.forceRelay.value"
          :has-relay-connection="room.hasRelayConnection.value"
          :local-input-level="room.localInputLevel.value"
          :member-count="room.members.value.length"
          @join="requestJoin"
          @toggle-mute="room.toggleMute"
          @press-ptt="room.pressPtt"
          @release-ptt="room.releasePtt()"
          @toggle-deafen="room.toggleDeafen"
          @start-share="room.startScreenShare"
          @stop-share="room.stopScreenShare"
          @open-settings="modal = 'stats'"
          @leave="modal = 'leave'"
        />
      </div>

      <RoomChat
        v-if="chatVisible"
        :messages="room.chatMessages.value"
        :joined="joined"
        :passcode-required="room.passcodeRequired.value"
        :self-id="room.selfId.value"
        @send="room.sendChatMessage"
        @notify="room.notify"
      />
    </main>

    <Transition name="toast">
      <div v-if="room.toast.value" class="toast-message" role="status">
        <AppIcon name="check" :size="17" />{{ room.toast.value }}
      </div>
    </Transition>

    <AppDialog
      v-if="modal === 'join'"
      class="join-dialog"
      title="现在，加入同频。"
      label-id="join-title"
      @close="closeJoin"
    >
      <template #illustration>
        <div class="join-welcome">
          <span class="join-emblem"><AppIcon name="wave" :size="30" /></span>
        </div>
      </template>
      <p class="dialog-description">起个朋友认得的名字，进来一起聊。</p>
      <div class="join-presence">
        <AppIcon name="users" :size="15" />
        <span>{{
          room.signalState.value !== 'connected'
            ? room.signalState.value === 'connecting'
              ? '正在连接房间服务…'
              : '暂时连不上房间，请稍后重试'
            : room.passcodeRequired.value && !joined
              ? '此房间已开启口令保护，输入口令即可加入'
              : room.members.value.length
                ? `${room.members.value.length} 位朋友已经在房间里`
                : '房间已经准备好，等你第一个来'
        }}</span>
      </div>
      <form @submit.prevent="confirmJoin">
        <label class="form-field" for="nickname">你的昵称</label>
        <input
          id="nickname"
          v-model="nickname"
          :disabled="joining"
          class="text-input"
          maxlength="16"
          placeholder="朋友们怎么称呼你？"
          autocomplete="nickname"
          autofocus
          :aria-invalid="Boolean(nameError)"
          :aria-describedby="nameError ? 'nickname-error' : undefined"
          @input="nameError = ''"
        />
        <p
          v-if="nameError"
          id="nickname-error"
          class="field-error"
          role="alert"
        >
          {{ nameError }}
        </p>

        <template v-if="room.passcodeRequired.value">
          <label class="form-field passcode-field" for="passcode"
            >房间口令</label
          >
          <input
            id="passcode"
            v-model="passcode"
            type="password"
            :disabled="joining"
            class="text-input"
            maxlength="64"
            placeholder="输入朋友分享的房间口令"
            autocomplete="current-password"
            :aria-invalid="Boolean(passcodeError)"
            :aria-describedby="passcodeError ? 'passcode-error' : undefined"
            @input="passcodeError = ''"
          />
          <p
            v-if="passcodeError"
            id="passcode-error"
            class="field-error"
            role="alert"
          >
            {{ passcodeError }}
          </p>
        </template>

        <label class="checkbox-field">
          <input v-model="startMuted" type="checkbox" :disabled="joining" />
          <span>加入时先关闭麦克风</span>
        </label>

        <div class="dialog-preview-note" role="status" aria-live="polite">
          <AppIcon name="info" :size="16" />
          <span>{{
            joining && room.joinProgress.value === '正在等待麦克风…'
              ? '正在等待麦克风权限或设备响应，请查看地址栏的授权提示；也可以取消后重试。'
              : '点击加入后会请求麦克风权限，建议佩戴耳机避免回声。'
          }}</span>
        </div>
        <p v-if="room.error.value" class="join-error" role="alert">
          {{ room.error.value }}
        </p>
        <button
          class="button button-primary dialog-submit"
          type="submit"
          :disabled="joining"
        >
          <AppIcon name="headphones" />{{
            joining ? room.joinProgress.value : '加入语音'
          }}
        </button>
      </form>
      <button type="button" class="join-peek" @click="closeJoin">
        {{ joining ? '取消加入' : '先看看房间' }}
      </button>
    </AppDialog>

    <SettingsDialog
      v-if="modal === 'stats'"
      :joined="joined"
      :muted="room.muted.value"
      :input-mode="room.inputMode.value"
      :ptt-key-label="room.pttKeyLabel.value"
      :sound-effects-enabled="room.soundEffectsEnabled.value"
      :ai-noise-suppression="room.aiNoiseSuppression.value"
      :ai-denoise-active="room.aiDenoiseActive.value"
      :noise-gate-enabled="room.noiseGateEnabled.value"
      :noise-gate-threshold-db="room.noiseGateThresholdDb.value"
      :auto-gain-control="room.autoGainControl.value"
      :local-input-db="room.localInputDb.value"
      :noise-gate-open="room.noiseGateOpen.value"
      :audio-inputs="room.audioInputs.value"
      :selected-mic-id="room.selectedMicId.value"
      :active-mic-label="room.activeMicLabel.value"
      :mic-hardware-muted="room.micHardwareMuted.value"
      :local-input-level="room.localInputLevel.value"
      :screen-quality="room.screenQuality.value"
      :screen-content-mode="room.screenContentMode.value"
      :force-relay="room.forceRelay.value"
      :has-relay-connection="room.hasRelayConnection.value"
      :connection-details="room.connectionDetails.value"
      :ice-expires-at="room.iceExpiresAt.value"
      @close="modal = null"
      @select-mic="room.selectMicrophone"
      @refresh-devices="room.refreshAudioDevices"
      @set-input-mode="room.setInputMode"
      @set-ptt-key="room.setPttKey"
      @set-sound-effects="room.setSoundEffectsEnabled"
      @set-ai-noise-suppression="room.setAiNoiseSuppression"
      @set-noise-gate-enabled="room.setNoiseGateEnabled"
      @set-noise-gate-threshold-db="room.setNoiseGateThresholdDb"
      @set-auto-gain-control="room.setAutoGainControl"
      @set-screen-quality="room.setScreenQuality"
      @set-screen-content-mode="room.setScreenContentMode"
      @set-force-relay="room.setForceRelay"
      @start-preview="room.startMicPreview"
      @stop-preview="room.stopMicPreview"
    />

    <AppDialog
      v-if="modal === 'leave'"
      title="先走一步？"
      label-id="leave-title"
      @close="modal = null"
    >
      <p class="dialog-description">
        离开后会退出语音并关闭麦克风。房间一直在，随时回来。
      </p>
      <div class="dialog-actions">
        <button type="button" class="button" @click="modal = null">
          再待一会儿
        </button>
        <button type="button" class="button button-danger" @click="leave">
          离开语音
        </button>
      </div>
    </AppDialog>
  </div>
</template>
