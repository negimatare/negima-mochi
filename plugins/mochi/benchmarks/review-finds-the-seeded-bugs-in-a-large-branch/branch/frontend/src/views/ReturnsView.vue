<script setup lang="ts">
import { onMounted, ref } from "vue";
import { RouterLink } from "vue-router";
import ReturnStatusBadge from "../components/returns/ReturnStatusBadge.vue";
import { useReturnsStore } from "../stores/returns";
import { useStoreCreditStore } from "../stores/storeCredit";
import type { LedgerEntry, ReturnRequest, ReturnStatus } from "../types";
import { formatCents } from "../utils/money";

const store = useReturnsStore();
const credit = useStoreCreditStore();
const showHistory = ref(false);
const historyError = ref<string | null>(null);

const FILTERS: { label: string; status: ReturnStatus | undefined }[] = [
  { label: "All", status: undefined },
  { label: "Waiting", status: "requested" },
  { label: "To send", status: "approved" },
  { label: "Refunded", status: "refunded" },
];
const LEDGER_KINDS: Record<LedgerEntry["kind"], string> = {
  issue: "Credit added",
  redeem: "Spent at checkout",
  expire: "Expired",
};
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

onMounted(() => {
  if (!store.loaded) store.filter(undefined);
  if (!credit.loaded) credit.load();
});

function itemSummary(entry: ReturnRequest): string {
  const count = entry.items.reduce((sum, item) => sum + item.quantity, 0);
  const first = entry.items[0]?.name ?? "";
  return count > 1 ? `${first} and ${count - 1} more` : first;
}

async function loadHistory() {
  historyError.value = null;
  try {
    await credit.loadLedgerPage();
  } catch (caught) {
    historyError.value = caught instanceof Error ? caught.message : String(caught);
  }
}

async function toggleHistory() {
  showHistory.value = !showHistory.value;
  if (showHistory.value && credit.ledgerPage === 0) await loadHistory();
}
</script>

<template>
  <section class="returns">
    <h1>Your returns</h1>

    <aside v-if="credit.loaded" class="returns__credit" aria-live="polite">
      <p>Store credit: <strong>{{ formatCents(credit.balanceCents) }}</strong></p>
      <p v-if="credit.nextToExpire" class="hint">
        {{ formatCents(credit.nextToExpire.remaining_cents) }} expires on
        {{ dateFormat.format(new Date(credit.nextToExpire.expires_at)) }}.
      </p>
      <button type="button" class="link" :aria-expanded="showHistory" @click="toggleHistory">
        {{ showHistory ? "Hide" : "Show" }} the credit history
      </button>
      <template v-if="showHistory">
        <p v-if="historyError" role="alert">We could not load the history: {{ historyError }}</p>
        <table v-else class="returns__ledger">
          <tbody>
            <tr v-for="entry in credit.ledger" :key="entry.id">
              <td>{{ dateFormat.format(new Date(entry.at)) }}</td>
              <td>{{ LEDGER_KINDS[entry.kind] }}<template v-if="entry.order_id"> (order #{{ entry.order_id }})</template></td>
              <td class="amount">{{ entry.amount_cents > 0 ? "+" : "−" }}{{ formatCents(Math.abs(entry.amount_cents)) }}</td>
            </tr>
          </tbody>
        </table>
        <button v-if="credit.hasMoreLedger" type="button" class="link" @click="loadHistory">Older</button>
      </template>
    </aside>
    <p v-else-if="credit.error" role="alert">We could not load your store credit.</p>

    <nav class="returns__filters" aria-label="Filter returns">
      <button
        v-for="option in FILTERS"
        :key="option.label"
        type="button"
        :aria-pressed="store.status === option.status"
        @click="store.filter(option.status)"
      >
        {{ option.label }}
      </button>
    </nav>

    <p v-if="store.error" role="alert">We could not load your returns: {{ store.error }}</p>
    <p v-else-if="store.loaded && store.returns.length === 0">You have no returns.</p>
    <ul v-else class="returns__list">
      <li v-for="entry in store.returns" :key="entry.id" class="returns__row">
        <RouterLink :to="`/returns/${entry.id}`">Return #{{ entry.id }}</RouterLink>
        <span>{{ itemSummary(entry) }}</span>
        <span>{{ dateFormat.format(new Date(entry.requested_at)) }}</span>
        <ReturnStatusBadge :status="entry.status" />
        <span v-if="entry.refund_cents !== null" class="amount">{{ formatCents(entry.refund_cents) }}</span>
      </li>
    </ul>
    <button v-if="store.hasMore" type="button" :disabled="store.loading" @click="store.loadMore()">Show more</button>
  </section>
</template>

<style scoped>
.returns {
  display: grid;
  gap: 1rem;
}
.returns__credit {
  background: #f3f2f1;
  border-radius: 4px;
  padding: 0.75rem 1rem;
}
.returns__ledger td {
  padding: 0.25rem 0.5rem;
}
.returns__filters {
  display: flex;
  gap: 0.5rem;
}
.returns__filters button[aria-pressed="true"] {
  font-weight: 600;
  text-decoration: underline;
}
.returns__list {
  list-style: none;
  margin: 0;
  padding: 0;
}
.returns__row {
  align-items: center;
  border-bottom: 1px solid #edebe9;
  display: grid;
  gap: 0.75rem;
  grid-template-columns: 8rem 1fr 8rem 12rem 6rem;
  padding: 0.5rem 0;
}
.amount {
  font-variant-numeric: tabular-nums;
  text-align: right;
}
.hint {
  color: #605e5c;
  font-size: 0.875rem;
}
</style>
