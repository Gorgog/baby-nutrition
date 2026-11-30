<script setup lang="ts">
// Иконки линией (как на холсте дизайна). Декоративные — aria-hidden.
defineProps<{ name: 'back' | 'bottle' | 'drop' | 'diaper' | 'bell' | 'clock' | 'chart' | 'sliders' | 'check'; size?: number }>();
</script>

<template>
  <svg
    :width="size ?? 22"
    :height="size ?? 22"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="1.9"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <path v-if="name === 'back'" d="M15 6l-6 6 6 6" />
    <template v-else-if="name === 'bottle'">
      <path d="M10 2h4M10 2v3M14 2v3" />
      <path d="M8 8a2 2 0 0 1 2-3h4a2 2 0 0 1 2 3v12a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z" />
      <path d="M8 12h8M8 16h8" />
    </template>
    <path v-else-if="name === 'drop'" d="M12 3s6 6.5 6 11a6 6 0 0 1-12 0c0-4.5 6-11 6-11z" />
    <template v-else-if="name === 'diaper'">
      <path d="M3 7h18v3a9 9 0 0 1-18 0z" />
      <path d="M8 7v3M16 7v3" />
    </template>
    <template v-else-if="name === 'bell'">
      <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
      <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
    </template>
    <template v-else-if="name === 'clock'">
      <circle cx="12" cy="12" r="9" />
      <path d="M12 7v5l3 2" />
    </template>
    <path v-else-if="name === 'chart'" d="M3 20h18M6 16v-5M11 16V6M16 16v-8" />
    <template v-else-if="name === 'sliders'">
      <path d="M4 7h10M18 7h2M4 17h4M12 17h8" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="10" cy="17" r="2" />
    </template>
    <path v-else-if="name === 'check'" d="M5 12l5 5 9-10" />
  </svg>
</template>
