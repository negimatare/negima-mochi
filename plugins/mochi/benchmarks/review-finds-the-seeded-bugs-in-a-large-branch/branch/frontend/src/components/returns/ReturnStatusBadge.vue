<script setup lang="ts">
import { computed } from "vue";
import type { ReturnStatus } from "../../types";

const props = defineProps<{ status: ReturnStatus }>();

const LABELS: Record<ReturnStatus, string> = {
  requested: "Waiting for review",
  approved: "Approved: send the parcel",
  rejected: "Not accepted",
  refunded: "Refunded",
  cancelled: "Cancelled",
};

const label = computed(() => LABELS[props.status]);
</script>

<template>
  <span class="return-status" :class="`return-status--${status}`">{{ label }}</span>
</template>

<style scoped>
.return-status {
  border-radius: 999px;
  font-size: 0.8125rem;
  padding: 0.125rem 0.625rem;
}
.return-status--requested { background: #fff4ce; }
.return-status--approved { background: #deecf9; }
.return-status--rejected,
.return-status--cancelled { background: #f3f2f1; }
.return-status--refunded { background: #dff6dd; }
</style>
