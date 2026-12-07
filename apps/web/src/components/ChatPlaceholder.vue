<script setup lang="ts">
import AppIcon from './AppIcon.vue';
</script>

<template>
  <aside id="chat-panel" class="chat-panel" aria-labelledby="chat-title">
    <div class="chat-panel-head">
      <div class="chat-title-row">
        <AppIcon name="chat" :size="16" />
        <h2 id="chat-title">房间聊天</h2>
      </div>
      <span class="soon-badge">即将开放</span>
    </div>
    <div class="chat-empty">
      <div class="chat-illustration">
        <AppIcon name="chat" :size="26" />
        <span><AppIcon name="lock" :size="11" /></span>
      </div>
      <h3>先开麦，慢慢聊。</h3>
      <p>文字消息正在路上，<br />现在先用声音分享吧。</p>
    </div>
    <div class="chat-composer">
      <label for="chat-input" class="sr-only">消息（暂未开放）</label>
      <input id="chat-input" placeholder="文字聊天暂未开放" disabled />
      <AppIcon name="lock" :size="14" />
    </div>
  </aside>
</template>
