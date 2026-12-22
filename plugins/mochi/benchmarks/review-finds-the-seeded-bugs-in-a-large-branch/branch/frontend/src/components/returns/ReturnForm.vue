<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { ApiError } from "../../api/client";
import { previewReturn } from "../../api/returns";
import { useReturnsStore } from "../../stores/returns";
import type { NewReturn, Order, OrderItem, RefundMethod, RefundPreview, ReturnReason, ReturnRequest } from "../../types";
import { formatCents } from "../../utils/money";

const props = defineProps<{ order: Order }>();
const emit = defineEmits<{ submitted: [ReturnRequest] }>();

const REASONS: { value: ReturnReason; label: string }[] = [
  { value: "damaged", label: "It arrived damaged" },
  { value: "wrong_item", label: "I got the wrong item" },
  { value: "not_as_described", label: "It is not as described" },
  { value: "changed_mind", label: "I changed my mind" },
];

const store = useReturnsStore();
// How many of each order item to send back, by order item ID.
const quantities = ref<Record<number, number>>({});
const reason = ref<ReturnReason | "">("");
// An order paid partly with credit can only be refunded as credit.
const creditOnly = computed(() => props.order.credit_cents > 0);
const refundMethod = ref<RefundMethod>(creditOnly.value ? "store_credit" : "original_payment");
const note = ref("");
const submitting = ref(false);
const error = ref<string | null>(null);
const preview = ref<RefundPreview | null>(null);

const picked = computed(() =>
  Object.entries(quantities.value)
    .filter(([, quantity]) => quantity > 0)
    .map(([id, quantity]) => ({ order_item_id: Number(id), quantity })),
);
const canSubmit = computed(() => picked.value.length > 0 && reason.value !== "" && !submitting.value);
const freeShippingBack = computed(() => reason.value === "damaged" || reason.value === "wrong_item");
const previewFor = (item: OrderItem) => preview.value?.lines.find((line) => line.order_item_id === item.id)?.refund_cents;

function setQuantity(item: OrderItem, value: number) {
  const clamped = Math.max(0, Math.min(item.returnable_quantity, Math.trunc(value) || 0));
  quantities.value = { ...quantities.value, [item.id]: clamped };
}

function returnAll() {
  quantities.value = Object.fromEntries(props.order.items.map((item) => [item.id, item.returnable_quantity]));
}

function draft(chosen: ReturnReason): NewReturn {
  return { order_id: props.order.id, reason: chosen, refund_method: refundMethod.value, note: note.value.trim(), items: picked.value };
}

// The running refund total. Each change waits 300 ms, and an answer to an
// older change is dropped, so the total always matches what is picked.
let timer: ReturnType<typeof setTimeout> | undefined;
let asked = 0;
watch([picked, reason, refundMethod], () => {
  clearTimeout(timer);
  preview.value = null;
  if (picked.value.length === 0 || reason.value === "") return;
  const chosen = reason.value;
  const ticket = ++asked;
  timer = setTimeout(async () => {
    try {
      const answer = await previewReturn(draft(chosen));
      if (ticket === asked) preview.value = answer;
    } catch {
      if (ticket === asked) preview.value = null;
    }
  }, 300);
});
onBeforeUnmount(() => clearTimeout(timer));

async function submit() {
  if (!canSubmit.value || reason.value === "") return;
  submitting.value = true;
  error.value = null;
  try {
    const created = await store.submit(draft(reason.value));
    emit("submitted", created);
  } catch (caught) {
    error.value = caught instanceof ApiError ? caught.message : "Something went wrong. Please try again.";
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <form class="return-form" @submit.prevent="submit">
    <fieldset class="return-form__items">
      <legend>Items to return</legend>
      <ul>
        <li v-for="item in order.items" :key="item.id" class="return-form__item">
          <label :for="`return-qty-${item.id}`">
            {{ item.name }}
            <small>{{ formatCents(item.unit_price_cents) }} each · {{ item.returnable_quantity }} of {{ item.quantity }} can go back</small>
          </label>
          <input
            :id="`return-qty-${item.id}`"
            type="number"
            min="0"
            :max="item.returnable_quantity"
            :disabled="item.returnable_quantity === 0"
            :value="quantities[item.id] ?? 0"
            @input="setQuantity(item, Number(($event.target as HTMLInputElement).value))"
          />
          <span v-if="previewFor(item) !== undefined" class="return-form__line-refund">{{ formatCents(previewFor(item)!) }}</span>
        </li>
      </ul>
      <button type="button" class="link" @click="returnAll">Return everything</button>
    </fieldset>

    <label for="return-reason">Why are you sending it back?</label>
    <select id="return-reason" v-model="reason" required>
      <option disabled value="">Choose a reason</option>
      <option v-for="option in REASONS" :key="option.value" :value="option.value">{{ option.label }}</option>
    </select>
    <p v-if="freeShippingBack" class="hint">We refund the shipping too if the whole order comes back.</p>

    <fieldset>
      <legend>How would you like your money back?</legend>
      <label>
        <input v-model="refundMethod" type="radio" value="original_payment" :disabled="creditOnly" />
        To my card
      </label>
      <label>
        <input v-model="refundMethod" type="radio" value="store_credit" />
        As store credit, valid for a year
      </label>
      <p v-if="creditOnly" class="hint">This order was paid partly with store credit, so it is refunded as store credit.</p>
    </fieldset>

    <label for="return-note">Anything we should know? (optional)</label>
    <textarea id="return-note" v-model="note" maxlength="1000" rows="3" />

    <p v-if="preview !== null" class="return-form__preview">
      You will get back <strong>{{ formatCents(preview.refund_cents) }}</strong> once the parcel arrives<template
        v-if="preview.shipping_cents > 0"
      >, with {{ formatCents(preview.shipping_cents) }} of shipping</template>.
    </p>
    <p v-if="error" role="alert">{{ error }}</p>
    <button type="submit" :disabled="!canSubmit">{{ submitting ? "Sending…" : "Request the return" }}</button>
  </form>
</template>

<style scoped>
.return-form {
  display: grid;
  gap: 0.75rem;
  max-width: 36rem;
}
.return-form__items ul {
  list-style: none;
  margin: 0;
  padding: 0;
}
.return-form__item {
  align-items: center;
  border-bottom: 1px solid #edebe9;
  display: flex;
  justify-content: space-between;
  padding: 0.5rem 0;
}
.return-form__item small {
  color: #605e5c;
  display: block;
}
.return-form__item input {
  width: 4.5rem;
}
.return-form__line-refund {
  color: #107c10;
  font-variant-numeric: tabular-nums;
  min-width: 5rem;
  text-align: right;
}
.return-form__preview {
  background: #f3f2f1;
  border-radius: 4px;
  padding: 0.5rem 0.75rem;
}
.hint {
  color: #605e5c;
  font-size: 0.875rem;
}
</style>
