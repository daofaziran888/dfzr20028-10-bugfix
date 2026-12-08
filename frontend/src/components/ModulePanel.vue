<template>
  <GrowthBasisPanel v-if="moduleKey === 'growth'" />
  <HazardBasisPanel v-else-if="moduleKey === 'hazard'" />
</template>

<script setup lang="ts">
import GrowthBasisPanel from './GrowthBasisPanel.vue'
import HazardBasisPanel from './HazardBasisPanel.vue'

defineProps<{ moduleKey: string }>()
</script>
