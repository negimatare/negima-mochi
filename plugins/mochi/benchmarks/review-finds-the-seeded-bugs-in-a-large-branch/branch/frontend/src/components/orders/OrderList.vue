<script setup lang="ts">
import { RouterLink } from "vue-router";
import type { Order } from "../../types";
import { formatCents } from "../../utils/money";

defineProps<{ orders: Order[] }>();

const dateFormat = new Intl.DateTimeFormat("en-US", { dateStyle: "medium" });
</script>

<template>
  <p v-if="orders.length === 0">You have no orders yet.</p>
  <ul v-else class="order-list">
    <li v-for="order in orders" :key="order.id" class="order-list__row">
      <span>Order #{{ order.id }}</span>
      <span>{{ dateFormat.format(new Date(order.placed_at)) }}</span>
      <span>{{ order.status }}</span>
      <span>{{ formatCents(order.total_cents) }}</span>
      <RouterLink v-if="order.open_return_id" :to="`/returns/${order.open_return_id}`">Return in progress</RouterLink>
      <RouterLink v-else-if="order.returnable" :to="`/orders/${order.id}/return`">Return items</RouterLink>
    </li>
  </ul>
</template>
