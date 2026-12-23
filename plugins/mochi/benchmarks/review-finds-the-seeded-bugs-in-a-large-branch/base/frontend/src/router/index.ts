import { createRouter, createWebHistory } from "vue-router";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", redirect: "/orders" },
    { path: "/orders", component: () => import("../views/OrdersView.vue") },
    { path: "/orders/:id/checkout", component: () => import("../views/CheckoutView.vue"), props: true },
  ],
});
