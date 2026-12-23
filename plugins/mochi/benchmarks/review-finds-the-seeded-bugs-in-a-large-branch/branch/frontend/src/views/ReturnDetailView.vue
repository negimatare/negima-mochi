<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import ReturnStatusBadge from "../components/returns/ReturnStatusBadge.vue";
import { useReturnsStore } from "../stores/returns";
import { formatCents } from "../utils/money";

const props = defineProps<{ id: string }>();
const store = useReturnsStore();
const returnId = computed(() => Number(props.id));
const entry = computed(() => store.byId(returnId.value));
const missing = ref(false);
const cancelling = ref(false);
const error = ref<string | null>(null);

const EVENTS = {
  requested: "You asked for the return",
  approved: "We approved it",
  rejected: "We could not accept it",
  received: "Your parcel arrived",
  refunded: "We refunded you",
  cancelled: "You cancelled it",
} as const;
const timeFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" });

const refundTo = computed(() => (entry.value?.refund_method === "store_credit" ? "store credit" : "your card"));

onMounted(async () => {
  try {
    await store.fetchReturn(returnId.value);
  } catch {
    missing.value = true;
  }
});

async function cancel() {
  if (!window.confirm("Cancel this return? You can request a new one while the order can still be returned.")) return;
  cancelling.value = true;
  error.value = null;
  try {
    await store.cancel(returnId.value);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : String(caught);
  } finally {
    cancelling.value = false;
  }
}
</script>

<template>
  <article v-if="entry" class="return-detail">
    <header class="return-detail__header">
      <h1>Return #{{ entry.id }}</h1>
      <ReturnStatusBadge :status="entry.status" />
    </header>

    <p>From order #{{ entry.order_id }}, refunded to {{ refundTo }}.</p>

    <table>
      <thead>
        <tr><th scope="col">Item</th><th scope="col">Quantity</th><th scope="col">Price each</th></tr>
      </thead>
      <tbody>
        <tr v-for="item in entry.items" :key="item.order_item_id">
          <td>{{ item.name }}</td>
          <td>{{ item.quantity }}</td>
          <td>{{ formatCents(item.unit_price_cents) }}</td>
        </tr>
      </tbody>
    </table>

    <section v-if="entry.status === 'approved' && entry.label_url" class="return-detail__label">
      <h2>Send it back</h2>
      <p>Print the prepaid label, stick it on the parcel and drop it at any post office.</p>
      <a :href="entry.label_url" target="_blank" rel="noopener">Print the return label</a>
    </section>

    <p v-if="entry.status === 'refunded' && entry.refund_cents !== null">
      We refunded {{ formatCents(entry.refund_cents) }} to {{ refundTo }}.
    </p>
    <p v-if="entry.status === 'rejected'">We could not accept this return: {{ entry.rejection_reason }}</p>

    <section class="return-detail__timeline">
      <h2>What happened so far</h2>
      <ol>
        <li v-for="step in entry.timeline" :key="step.event">
          <time :datetime="step.at">{{ timeFormat.format(new Date(step.at)) }}</time>
          {{ EVENTS[step.event] }}
        </li>
      </ol>
    </section>

    <p v-if="error" role="alert">{{ error }}</p>
    <button v-if="entry.status === 'requested'" type="button" :disabled="cancelling" @click="cancel">Cancel the return</button>
  </article>
  <p v-else-if="missing">We could not find this return.</p>
</template>

<style scoped>
.return-detail {
  display: grid;
  gap: 1rem;
  max-width: 40rem;
}
.return-detail__header {
  align-items: center;
  display: flex;
  gap: 0.75rem;
}
.return-detail table {
  border-collapse: collapse;
  width: 100%;
}
.return-detail th,
.return-detail td {
  border-bottom: 1px solid #edebe9;
  padding: 0.375rem 0.5rem;
  text-align: left;
}
.return-detail__label {
  background: #deecf9;
  border-radius: 4px;
  padding: 0.75rem 1rem;
}
.return-detail__timeline ol {
  margin: 0;
  padding-left: 1.25rem;
}
.return-detail__timeline time {
  color: #605e5c;
  margin-right: 0.5rem;
}
</style>
