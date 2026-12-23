import { createRouter, createWebHistory } from "vue-router";

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", redirect: "/orders" },
    { path: "/orders", component: () => import("../views/OrdersView.vue") },
    { path: "/orders/:id/checkout", component: () => import("../views/CheckoutView.vue"), props: true },
    { path: "/orders/:id/return", component: () => import("../views/NewReturnView.vue"), props: true },
    { path: "/returns", component: () => import("../views/ReturnsView.vue") },
    { path: "/returns/:id", component: () => import("../views/ReturnDetailView.vue"), props: true },
    { path: "/admin/returns", component: () => import("../views/admin/AdminReturnsView.vue") },
  ],
});
