<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { admin } from "../../api/returns";
import ReturnStatusBadge from "../../components/returns/ReturnStatusBadge.vue";
import type { AdminReturnRequest, ReturnStatus } from "../../types";
import { formatCents } from "../../utils/money";

// Support's queue: find a return, decide it, and scan parcels in.
const returns = ref<AdminReturnRequest[]>([]);
const total = ref(0);
const page = ref(0);
const status = ref<ReturnStatus | "">("requested");
const query = ref("");
const loading = ref(false);
const error = ref<string | null>(null);
const busy = ref<number | null>(null);
const rejecting = ref<AdminReturnRequest | null>(null);
const rejectReason = ref("");
const notes = ref<Record<number, string>>({});
const savingNote = ref<number | null>(null);
const exportFrom = ref("");
const exportTo = ref("");

const hasMore = computed(() => returns.value.length < total.value);
const exportHref = computed(() => (exportFrom.value && exportTo.value ? admin.exportUrl(exportFrom.value, exportTo.value) : null));
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });

async function load(next: number) {
  loading.value = true;
  error.value = null;
  try {
    const result = await admin.list(next, { status: status.value || undefined, q: query.value.trim() || undefined });
    returns.value = next === 1 ? result.returns : [...returns.value, ...result.returns];
    page.value = result.meta.page;
    total.value = result.meta.total;
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : String(caught);
  } finally {
    loading.value = false;
  }
}

function search() {
  load(1);
}

async function act(entry: AdminReturnRequest, step: (id: number) => Promise<AdminReturnRequest>) {
  busy.value = entry.id;
  error.value = null;
  try {
    const updated = await step(entry.id);
    returns.value = returns.value.map((item) => (item.id === updated.id ? updated : item));
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : String(caught);
  } finally {
    busy.value = null;
  }
}

async function saveNote(entry: AdminReturnRequest) {
  savingNote.value = entry.id;
  error.value = null;
  try {
    const updated = await admin.saveNote(entry.id, notes.value[entry.id] ?? entry.support_note ?? "");
    returns.value = returns.value.map((item) => (item.id === updated.id ? updated : item));
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : String(caught);
  } finally {
    savingNote.value = null;
  }
}

function startReject(entry: AdminReturnRequest) {
  rejecting.value = entry;
  rejectReason.value = "";
}

async function confirmReject() {
  const entry = rejecting.value;
  if (!entry || rejectReason.value.trim() === "") return;
  await act(entry, (id) => admin.reject(id, rejectReason.value.trim()));
  rejecting.value = null;
}

onMounted(() => load(1));
</script>

<template>
  <section class="admin-returns">
    <h1>Returns</h1>

    <form class="admin-returns__search" @submit.prevent="search">
      <label for="admin-q">Order number or email</label>
      <input id="admin-q" v-model="query" type="search" placeholder="#1042 or robin@" />
      <label for="admin-status">Status</label>
      <select id="admin-status" v-model="status" @change="search">
        <option value="">Any</option>
        <option value="requested">Waiting for a decision</option>
        <option value="approved">Approved, parcel on its way</option>
        <option value="refunded">Refunded</option>
        <option value="rejected">Rejected</option>
        <option value="cancelled">Cancelled</option>
      </select>
      <button type="submit">Search</button>
    </form>

    <p v-if="error" role="alert">{{ error }}</p>

    <table class="admin-returns__table">
      <thead>
        <tr>
          <th scope="col">Return</th>
          <th scope="col">Customer</th>
          <th scope="col">Requested</th>
          <th scope="col">Items</th>
          <th scope="col">Status</th>
          <th scope="col"><span class="visually-hidden">Actions</span></th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="entry in returns" :key="entry.id">
          <td>#{{ entry.id }} · order #{{ entry.order_id }}</td>
          <td>{{ entry.customer.email }}</td>
          <td>{{ dateFormat.format(new Date(entry.requested_at)) }}</td>
          <td>
            <span v-for="item in entry.items" :key="item.order_item_id" class="admin-returns__item">{{ item.quantity }} × {{ item.name }}</span>
            <small v-if="entry.note">“{{ entry.note }}”</small>
            <details class="admin-returns__note">
              <summary>Support note{{ entry.support_note ? "" : " (none)" }}</summary>
              <textarea
                :value="notes[entry.id] ?? entry.support_note ?? ''"
                rows="2"
                maxlength="2000"
                :aria-label="`Support note for return ${entry.id}`"
                @input="notes[entry.id] = ($event.target as HTMLTextAreaElement).value"
              />
              <button type="button" :disabled="savingNote === entry.id" @click="saveNote(entry)">Save note</button>
            </details>
            <small v-if="entry.decided_by">Decided by {{ entry.decided_by }}</small>
          </td>
          <td>
            <ReturnStatusBadge :status="entry.status" />
            <small v-if="entry.refund_cents !== null">{{ formatCents(entry.refund_cents) }}</small>
          </td>
          <td class="admin-returns__actions">
            <template v-if="entry.status === 'requested'">
              <button type="button" :disabled="busy === entry.id" @click="act(entry, admin.approve)">Approve</button>
              <button type="button" :disabled="busy === entry.id" @click="startReject(entry)">Reject</button>
            </template>
            <button v-else-if="entry.status === 'approved'" type="button" :disabled="busy === entry.id" @click="act(entry, admin.receive)">
              Parcel received
            </button>
          </td>
        </tr>
      </tbody>
    </table>
    <p v-if="!loading && returns.length === 0">No returns match.</p>
    <button v-if="hasMore" type="button" :disabled="loading" @click="load(page + 1)">Show more</button>

    <dialog v-if="rejecting" open class="admin-returns__dialog" aria-labelledby="reject-title">
      <h2 id="reject-title">Reject return #{{ rejecting.id }}</h2>
      <label for="reject-reason">Reason (the customer reads it)</label>
      <textarea id="reject-reason" v-model="rejectReason" rows="3" />
      <button type="button" :disabled="rejectReason.trim() === ''" @click="confirmReject">Reject</button>
      <button type="button" @click="rejecting = null">Keep it</button>
    </dialog>

    <section class="admin-returns__export">
      <h2>Refunds for accounting</h2>
      <label for="export-from">From</label>
      <input id="export-from" v-model="exportFrom" type="date" />
      <label for="export-to">To</label>
      <input id="export-to" v-model="exportTo" type="date" />
      <a v-if="exportHref" :href="exportHref" download>Download CSV</a>
    </section>
  </section>
</template>

<style scoped>
.admin-returns {
  display: grid;
  gap: 1rem;
}
.admin-returns__search,
.admin-returns__export {
  align-items: center;
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem;
}
.admin-returns__table {
  border-collapse: collapse;
  width: 100%;
}
.admin-returns__table th,
.admin-returns__table td {
  border-bottom: 1px solid #edebe9;
  padding: 0.375rem 0.5rem;
  text-align: left;
  vertical-align: top;
}
.admin-returns__item {
  display: block;
}
.admin-returns__note textarea {
  display: block;
  width: 100%;
}
.admin-returns__actions {
  white-space: nowrap;
}
.admin-returns__dialog {
  border: 1px solid #c8c6c4;
  border-radius: 4px;
  display: grid;
  gap: 0.5rem;
  max-width: 28rem;
}
.visually-hidden {
  clip: rect(0 0 0 0);
  height: 1px;
  overflow: hidden;
  position: absolute;
  width: 1px;
}
</style>
