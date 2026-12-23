<script setup lang="ts">
import { onMounted } from "vue";
import OrderList from "../components/orders/OrderList.vue";
import { useOrdersStore } from "../stores/orders";

const store = useOrdersStore();

onMounted(() => {
  if (store.page === 0) store.loadNextPage();
});
</script>

<template>
  <section>
    <h1>Your orders</h1>
    <p v-if="store.error" role="alert">We could not load your orders: {{ store.error }}</p>
    <OrderList :orders="store.orders" />
    <button v-if="store.hasMore" type="button" :disabled="store.loading" @click="store.loadNextPage()">
      Show more
    </button>
  </section>
</template>
