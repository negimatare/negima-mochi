<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { payOrder } from "../api/orders";
import CheckoutCreditToggle from "../components/checkout/CheckoutCreditToggle.vue";
import { useOrdersStore } from "../stores/orders";
import { useStoreCreditStore } from "../stores/storeCredit";
import type { Order } from "../types";
import { formatCents } from "../utils/money";

const props = defineProps<{ id: string }>();
const store = useOrdersStore();
const credit = useStoreCreditStore();
const orderId = computed(() => Number(props.id));
const order = computed(() => store.byId(orderId.value));
const paying = ref(false);
const error = ref<string | null>(null);

onMounted(() => {
  store.fetchOrder(orderId.value);
  credit.load();
});

function creditApplied(updated: Order) {
  const at = store.orders.findIndex((entry) => entry.id === updated.id);
  if (at !== -1) store.orders[at] = updated;
}

async function pay(token: string) {
  paying.value = true;
  error.value = null;
  try {
    await payOrder(orderId.value, token);
    await store.fetchOrder(orderId.value);
  } catch (caught) {
    error.value = caught instanceof Error ? caught.message : String(caught);
  } finally {
    paying.value = false;
  }
}
</script>

<template>
  <section v-if="order">
    <h1>Checkout</h1>
    <dl class="totals">
      <dt>Subtotal</dt>
      <dd>{{ formatCents(order.subtotal_cents) }}</dd>
      <dt>Discount</dt>
      <dd>−{{ formatCents(order.discount_cents) }}</dd>
      <template v-if="order.credit_cents > 0">
        <dt>Store credit</dt>
        <dd>−{{ formatCents(order.credit_cents) }}</dd>
      </template>
      <dt>Shipping</dt>
      <dd>{{ formatCents(order.shipping_cents) }}</dd>
      <dt>Total</dt>
      <dd>{{ formatCents(order.total_cents) }}</dd>
    </dl>
    <CheckoutCreditToggle v-if="order.status === 'pending' && order.total_cents > 0" :order="order" @applied="creditApplied" />
    <p v-if="error" role="alert">{{ error }}</p>
    <button type="button" :disabled="paying || order.status !== 'pending'" @click="pay('tok_card')">Pay</button>
  </section>
</template>
