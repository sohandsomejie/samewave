<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { CHAT_MESSAGE_MAX_LENGTH } from '@samewave/shared';
import type { ChatMessage } from '@samewave/shared';
import AppIcon from './AppIcon.vue';

interface TextSegment {
  kind: 'text' | 'link';
  value: string;
}

const props = defineProps<{
  messages: ChatMessage[];
  joined: boolean;
  passcodeRequired: boolean;
  selfId: string;
}>();

const emit = defineEmits<{
  send: [text: string];
  notify: [message: string];
}>();

const draft = ref('');
const listEl = ref<HTMLElement | null>(null);
const composerEl = ref<HTMLTextAreaElement | null>(null);
const copiedId = ref('');
let copyTimer: ReturnType<typeof setTimeout> | undefined;

const canSend = computed(
  () =>
    props.joined &&
    draft.value.trim().length > 0 &&
    draft.value.trim().length <= CHAT_MESSAGE_MAX_LENGTH,
);

const showCounter = computed(() => draft.value.length > 380);

function parseSegments(text: string): TextSegment[] {
  const urlPattern = /https?:\/\/[^\s<>"']+/gu;
  const segments: TextSegment[] = [];
  let cursor = 0;
  for (const match of text.matchAll(urlPattern)) {
    const start = match.index ?? 0;
    let rawUrl = match[0];
    const trimmedUrl = rawUrl.replace(/[.,!?;:)\]}。，！？；：）》】]+$/u, '');
    if (trimmedUrl.length > 8) rawUrl = trimmedUrl;
    if (start > cursor)
      segments.push({ kind: 'text', value: text.slice(cursor, start) });
    segments.push({ kind: 'link', value: rawUrl });
    cursor = start + rawUrl.length;
  }
  if (cursor < text.length)
    segments.push({ kind: 'text', value: text.slice(cursor) });
  return segments.length ? segments : [{ kind: 'text', value: text }];
}

function formatTime(timestamp: number): string {
  const date = new Date(timestamp);
  const hh = String(date.getHours()).padStart(2, '0');
  const mm = String(date.getMinutes()).padStart(2, '0');
  return `${hh}:${mm}`;
}

function isGrouped(index: number): boolean {
  if (index <= 0) return false;
  const prev = props.messages[index - 1]!;
  const curr = props.messages[index]!;
  return (
    prev.senderId === curr.senderId && curr.sentAt - prev.sentAt < 2 * 60_000
  );
}

function isNearBottom(): boolean {
  const el = listEl.value;
  if (!el) return true;
  return el.scrollHeight - el.scrollTop - el.clientHeight < 96;
}

function scrollToBottom() {
  const el = listEl.value;
  if (!el) return;
  el.scrollTop = el.scrollHeight;
}

function autoResize() {
  const el = composerEl.value;
  if (!el) return;
  el.style.height = 'auto';
  el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
}

function submit() {
  if (!canSend.value) return;
  emit('send', draft.value);
  draft.value = '';
  void nextTick(() => {
    autoResize();
    scrollToBottom();
  });
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    submit();
  }
}

async function copyMessage(item: ChatMessage) {
  try {
    await navigator.clipboard.writeText(item.text);
    copiedId.value = item.id;
    clearTimeout(copyTimer);
    copyTimer = setTimeout(() => {
      if (copiedId.value === item.id) copiedId.value = '';
    }, 1800);
    emit('notify', '消息已复制。');
  } catch {
    emit('notify', '无法复制到剪贴板，请手动选中复制。');
  }
}

watch(
  () => props.messages.length,
  (nextLen, prevLen) => {
    if (nextLen <= prevLen) return;
    const last = props.messages[nextLen - 1];
    const shouldStick = isNearBottom() || last?.senderId === props.selfId;
    if (shouldStick) void nextTick(scrollToBottom);
  },
);

onMounted(() => {
  void nextTick(scrollToBottom);
});
</script>

<template>
  <aside id="chat-panel" class="chat-panel" aria-labelledby="chat-title">
    <div class="chat-panel-head">
      <div class="chat-title-row">
        <AppIcon name="chat" :size="16" />
        <h2 id="chat-title">房间聊天</h2>
      </div>
      <span
        class="chat-ephemeral-badge"
        title="消息仅保存在服务端内存，重启清空"
      >
        {{ messages.length ? `${messages.length} 条` : '临时会话' }}
      </span>
    </div>

    <div v-if="passcodeRequired && !joined" class="chat-empty">
      <div class="chat-illustration">
        <AppIcon name="lock" :size="24" />
      </div>
      <h3>口令保护中</h3>
      <p>输入口令加入语音后，<br />即可查看和发送房间消息。</p>
    </div>

    <div v-else-if="!messages.length" class="chat-empty">
      <div class="chat-illustration">
        <AppIcon name="chat" :size="25" />
      </div>
      <h3>房间里还很安静</h3>
      <p>发个游戏房间号、联机码或链接，<br />大家都能直接一键复制。</p>
    </div>

    <div
      v-else
      ref="listEl"
      class="chat-messages"
      role="log"
      aria-live="polite"
      aria-relevant="additions"
    >
      <div
        v-for="(item, index) in messages"
        :key="item.id"
        class="chat-item"
        :class="{
          'is-self': item.senderId === selfId,
          'is-grouped': isGrouped(index),
        }"
      >
        <div v-if="!isGrouped(index)" class="chat-item-meta">
          <strong class="chat-sender">{{ item.senderName }}</strong>
          <span v-if="item.senderId === selfId" class="chat-self-tag">你</span>
          <time class="chat-time">{{ formatTime(item.sentAt) }}</time>
        </div>
        <div class="chat-bubble-row">
          <p class="chat-bubble">
            <template
              v-for="(seg, segIdx) in parseSegments(item.text)"
              :key="segIdx"
            >
              <a
                v-if="seg.kind === 'link'"
                class="chat-link"
                :href="seg.value"
                target="_blank"
                rel="noopener noreferrer"
                >{{ seg.value }}</a
              >
              <template v-else>{{ seg.value }}</template>
            </template>
          </p>
          <button
            type="button"
            class="chat-copy-btn"
            :aria-label="`复制 ${item.senderName} 的消息`"
            :title="copiedId === item.id ? '已复制' : '复制内容'"
            @click="copyMessage(item)"
          >
            <AppIcon
              :name="copiedId === item.id ? 'check' : 'copy'"
              :size="13"
            />
          </button>
        </div>
      </div>
    </div>

    <form class="chat-form" @submit.prevent="submit">
      <div class="chat-composer" :class="{ 'is-disabled': !joined }">
        <label for="chat-input" class="sr-only">发送房间消息</label>
        <textarea
          id="chat-input"
          ref="composerEl"
          v-model="draft"
          rows="1"
          :maxlength="CHAT_MESSAGE_MAX_LENGTH"
          :disabled="!joined"
          :placeholder="
            joined
              ? '发消息、房间号或链接… (Enter 发送)'
              : '加入语音后即可发送消息'
          "
          @input="autoResize"
          @keydown="onKeydown"
        />
        <button
          type="submit"
          class="chat-send-btn"
          :disabled="!canSend"
          aria-label="发送消息"
          title="发送 (Enter)"
        >
          <AppIcon name="send" :size="15" />
        </button>
      </div>
      <div v-if="showCounter" class="chat-counter">
        {{ draft.length }} / {{ CHAT_MESSAGE_MAX_LENGTH }}
      </div>
    </form>
  </aside>
</template>
