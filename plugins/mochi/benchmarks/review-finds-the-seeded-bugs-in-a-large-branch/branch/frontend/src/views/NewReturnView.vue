<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useRouter } from "vue-router";
import ReturnForm from "../components/returns/ReturnForm.vue";
import { useOrdersStore } from "../stores/orders";
import type { ReturnRequest } from "../types";

const props = defineProps<{ id: string }>();
const router = useRouter();
const orders = useOrdersStore();
const orderId = computed(() => Number(props.id));
const order = computed(() => orders.byId(orderId.value));
const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "long" });

onMounted(() => orders.fetchOrder(orderId.value));

function submitted(created: ReturnRequest) {
  router.push(`/returns/${created.id}`);
}
</script>

<template>
  <section v-if="order">
    <h1>Return items from order #{{ order.id }}</h1>
    <template v-if="order.returnable">
      <p v-if="order.returnable_until">You can return items until {{ dateFormat.format(new Date(order.returnable_until)) }}.</p>
      <ReturnForm :order="order" @submitted="submitted" />
    </template>
    <p v-else>This order can no longer be returned. Contact us if something is wrong with it.</p>
  </section>
</template>

<style scoped>
section {
  display: grid;
  gap: 0.75rem;
}
section > p:first-of-type {
  color: #605e5c;
}
</style>
