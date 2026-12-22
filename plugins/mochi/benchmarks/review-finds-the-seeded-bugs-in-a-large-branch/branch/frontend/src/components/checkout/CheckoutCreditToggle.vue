<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useStoreCreditStore } from "../../stores/storeCredit";
import type { Order } from "../../types";
import { formatCents } from "../../utils/money";

// Lets the customer spend store credit on a pending order. The amount is
// typed in dollars and starts at the most that can be used.
const props = defineProps<{ order: Order }>();
const emit = defineEmits<{ applied: [Order] }>();

const store = useStoreCreditStore();
const useCredit = ref(false);
const amount = ref(0);
const applying = ref(false);
const error = ref<string | null>(null);

const maxCents = computed(() => Math.min(store.balanceCents, props.order.total_cents));
const maxDollars = computed(() => maxCents.value / 100);
const valid = computed(() => amount.value > 0 && amount.value <= maxDollars.value);

watch(maxDollars, (max) => (amount.value = max), { immediate: true });

async function apply() {
  if (!valid.value) return;
  applying.value = true;
  error.value = null;
  try {
    const order = await store.apply(props.order.id, amount.value);
    useCredit.value = false;
    emit("applied", order);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : String(caught);
  } finally {
    applying.value = false;
  }
}
</script>

<template>
  <section v-if="store.hasCredit" class="credit-toggle">
    <p v-if="order.credit_cents > 0">{{ formatCents(order.credit_cents) }} of store credit is applied to this order.</p>
    <label>
      <input v-model="useCredit" type="checkbox" />
      Use my store credit ({{ formatCents(store.balanceCents) }} available)
    </label>
    <div v-if="useCredit" class="credit-toggle__amount">
      <label for="credit-amount">Amount to use, in dollars</label>
      <input id="credit-amount" v-model.number="amount" type="number" min="0.01" step="0.01" :max="maxDollars" />
      <button type="button" :disabled="!valid || applying" @click="apply">Apply</button>
      <p v-if="!valid" class="hint">Enter up to {{ formatCents(maxCents) }}.</p>
    </div>
    <p v-if="error" role="alert">{{ error }}</p>
  </section>
</template>

<style scoped>
.credit-toggle {
  border: 1px solid #edebe9;
  border-radius: 4px;
  display: grid;
  gap: 0.5rem;
  margin: 1rem 0;
  padding: 0.75rem 1rem;
}
.credit-toggle__amount {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.credit-toggle__amount input {
  width: 7rem;
}
.hint {
  color: #605e5c;
  flex-basis: 100%;
  font-size: 0.875rem;
}
</style>
