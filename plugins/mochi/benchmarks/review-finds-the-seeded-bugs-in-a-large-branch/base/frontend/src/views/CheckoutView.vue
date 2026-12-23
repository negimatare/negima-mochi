<script setup lang="ts">
import { computed, onMounted, ref } from "vue";
import { payOrder } from "../api/orders";
import { useOrdersStore } from "../stores/orders";
import { formatCents } from "../utils/money";

const props = defineProps<{ id: string }>();
const store = useOrdersStore();
const orderId = computed(() => Number(props.id));
const order = computed(() => store.byId(orderId.value));
const paying = ref(false);
const error = ref<string | null>(null);

onMounted(() => store.fetchOrder(orderId.value));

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
      <dt>Shipping</dt>
      <dd>{{ formatCents(order.shipping_cents) }}</dd>
      <dt>Total</dt>
      <dd>{{ formatCents(order.total_cents) }}</dd>
    </dl>
    <p v-if="error" role="alert">{{ error }}</p>
    <button type="button" :disabled="paying || order.status !== 'pending'" @click="pay('tok_card')">Pay</button>
  </section>
</template>
