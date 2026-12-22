<script setup lang="ts">
import { RouterLink, RouterView } from "vue-router";
</script>

<template>
  <header class="shop-header">
    <RouterLink to="/" class="shop-header__brand">Corner Shop</RouterLink>
    <nav aria-label="Account">
      <RouterLink to="/orders">Orders</RouterLink>
      <RouterLink to="/returns">Returns</RouterLink>
    </nav>
  </header>
  <main class="shop-main">
    <RouterView />
  </main>
</template>
