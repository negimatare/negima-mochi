import { defineStore } from "pinia";
import { getOrder, listOrders } from "../api/orders";
import type { Order } from "../types";

export const useOrdersStore = defineStore("orders", {
  state: () => ({
    orders: [] as Order[],
    page: 0,
    total: 0,
    loading: false,
    error: null as string | null,
  }),
  getters: {
    hasMore: (state) => state.orders.length < state.total,
    byId: (state) => (id: number) => state.orders.find((order) => order.id === id),
  },
  actions: {
    // Loads the next page and appends it. `page` is the last page loaded, so
    // the first call asks for page 1.
    async loadNextPage() {
      if (this.loading) return;
      this.loading = true;
      this.error = null;
      try {
        const { orders, meta } = await listOrders(this.page + 1);
        this.orders.push(...orders);
        this.page = meta.page;
        this.total = meta.total;
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error);
      } finally {
        this.loading = false;
      }
    },
    async fetchOrder(id: number) {
      const order = await getOrder(id);
      const at = this.orders.findIndex((entry) => entry.id === id);
      if (at === -1) this.orders.push(order);
      else this.orders[at] = order;
      return order;
    },
  },
});
