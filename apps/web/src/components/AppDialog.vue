<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue';
import AppIcon from './AppIcon.vue';
defineProps<{ title: string; labelId: string }>();
const emit = defineEmits<{ close: [] }>();
const element = ref<HTMLDialogElement>();
onMounted(() => element.value?.showModal());
onBeforeUnmount(() => element.value?.close());
</script>
<template>
  <dialog
    ref="element"
    class="app-dialog"
    :aria-labelledby="labelId"
    @cancel.prevent="emit('close')"
  >
    <slot name="illustration" />
    <div class="dialog-heading">
      <h2 :id="labelId">{{ title }}</h2>
      <button class="icon-button" aria-label="关闭弹窗" @click="emit('close')">
        <AppIcon name="close" />
      </button>
    </div>
    <slot />
  </dialog>
</template>
