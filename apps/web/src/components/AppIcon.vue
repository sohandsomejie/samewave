<script setup lang="ts">
withDefaults(defineProps<{ name: string; size?: number }>(), { size: 20 });
const paths: Record<string, string[]> = {
  wave: ['M3 10v4', 'M7 6v12', 'M12 3v18', 'M17 6v12', 'M21 10v4'],
  mic: [
    'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3Z',
    'M5 10v2a7 7 0 0 0 14 0v-2',
    'M12 19v3',
    'M8 22h8',
  ],
  'mic-off': [
    'm3 3 18 18',
    'M9 9v3a3 3 0 0 0 5.1 2.1',
    'M9 5a3 3 0 0 1 6 1v6',
    'M5 10v2a7 7 0 0 0 12 4.9',
    'M19 10v2a7 7 0 0 1-.3 2',
    'M12 19v3',
    'M8 22h8',
  ],
  headphones: [
    'M3 14v-3a9 9 0 0 1 18 0v3',
    'M3 13h3v8H4a1 1 0 0 1-1-1v-7Z',
    'M21 13h-3v8h2a1 1 0 0 0 1-1v-7Z',
  ],
  'headphones-off': [
    'm3 3 18 18',
    'M21 14v-3a9 9 0 0 0-12.5-8.3',
    'M5.3 5.3A9 9 0 0 0 3 11v3',
    'M3 13h3v8H4a1 1 0 0 1-1-1v-7Z',
    'M21 13h-3v3',
    'M18 21h2a1 1 0 0 0 1-1v-1',
  ],
  volume: [
    'M11 5 6 9H3v6h3l5 4V5Z',
    'M15.5 8.5a5 5 0 0 1 0 7',
    'M18.8 5.8a9 9 0 0 1 0 12.4',
  ],
  'volume-off': [
    'm3 3 18 18',
    'M11 5 6 9H3v6h3l5 4v-5',
    'M15.5 9.5a5 5 0 0 1 .9 1.6',
  ],
  sliders: ['M4 7h10', 'M18 7h2', 'M14 5v4', 'M4 17h4', 'M12 17h8', 'M8 15v4'],
  plus: ['M12 5v14', 'M5 12h14'],
  refresh: [
    'M20 11a8 8 0 0 0-14.5-4.6L4 8',
    'M4 4v4h4',
    'M4 13a8 8 0 0 0 14.5 4.6L20 16',
    'M20 20v-4h-4',
  ],
  monitor: [
    'M4 4h16a1 1 0 0 1 1 1v11a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z',
    'M12 17v4',
    'M8 21h8',
  ],
  window: [
    'M4 4h16a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1Z',
    'M3 9h18',
    'M7 6.5h.01',
    'M10 6.5h.01',
  ],
  chat: [
    'M21 11.5a8.5 8.5 0 0 1-8.5 8.5H4l-2 2V11.5a9.5 9.5 0 0 1 19 0Z',
    'M7 10h10',
    'M7 14h6',
  ],
  link: [
    'M10 13a5 5 0 0 0 7 .1l3-3a5 5 0 0 0-7-7l-2 2',
    'M14 11a5 5 0 0 0-7-.1l-3 3a5 5 0 0 0 7 7l2-2',
  ],
  chevron: ['m7 10 5 5 5-5'],
  check: ['m5 12 4 4L19 6'],
  close: ['m6 6 12 12', 'M18 6 6 18'],
  leave: ['M9 4H4v16h5', 'M9 12h12', 'm17 8 4 4-4 4'],
  'phone-end': [
    'M3 15a13 13 0 0 1 18 0',
    'm3 15 2 4 4-2v-4',
    'm21 15-2 4-4-2v-4',
  ],
  info: ['M12 8h.01', 'M12 11v6', 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0Z'],
  signal: ['M4 20v-3', 'M9 20v-7', 'M14 20V9', 'M19 20V4', 'm3 3 18 18'],
  'signal-ok': ['M4 20v-3', 'M9 20v-7', 'M14 20V9', 'M19 20V4'],
  lock: ['M5 10h14v11H5Z', 'M8 10V6a4 4 0 0 1 8 0v4', 'M12 14v3'],
  play: ['m9 5 11 7-11 7V5Z'],
  users: [
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    'M13 7a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
    'M22 21v-2a4 4 0 0 0-3-3.9',
    'M17 3a4 4 0 0 1 0 8',
  ],
  sparkle: ['m12 3 2.5 6.5L21 12l-6.5 2.5L12 21l-2.5-6.5L3 12l6.5-2.5L12 3Z'],
  send: ['M22 2 11 13', 'M22 2 15 22l-4-9-9-4Z'],
  copy: [
    'M9 9h10a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2Z',
    'M5 15H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v1',
  ],
  maximize: [
    'M8 3H5a2 2 0 0 0-2 2v3',
    'M21 8V5a2 2 0 0 0-2-2h-3',
    'M3 16v3a2 2 0 0 0 2 2h3',
    'M16 21h3a2 2 0 0 0 2-2v-3',
  ],
};
</script>
<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.7"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
    class="app-icon"
  >
    <path
      v-for="(path, index) in paths[name] ?? paths.wave"
      :key="index"
      :d="path"
    />
  </svg>
</template>
