import { defineStore } from "pinia";
import { cancelReturn, createReturn, getReturn, listReturns } from "../api/returns";
import type { NewReturn, ReturnRequest, ReturnStatus } from "../types";

export const useReturnsStore = defineStore("returns", {
  state: () => ({
    returns: [] as ReturnRequest[],
    status: undefined as ReturnStatus | undefined,
    page: 1,
    total: 0,
    loaded: false,
    loading: false,
    error: null as string | null,
    // The latest load: an answer to an older one (a filter changed while it
    // was on its way) is dropped.
    ticket: 0,
  }),
  getters: {
    hasMore: (state) => state.returns.length < state.total,
    byId: (state) => (id: number) => state.returns.find((entry) => entry.id === id),
  },
  actions: {
    // Loads the next page of returns for the current filter and appends it.
    async loadMore() {
      if (this.loading) return;
      await this.load();
    },
    // Shows only the returns with a status (or all of them), from the first page.
    async filter(status: ReturnStatus | undefined) {
      this.status = status;
      this.returns = [];
      this.page = 1;
      this.total = 0;
      this.loaded = false;
      await this.load();
    },
    async load() {
      const ticket = ++this.ticket;
      this.loading = true;
      this.error = null;
      this.page += 1;
      try {
        const { returns, meta } = await listReturns(this.page, { status: this.status });
        if (ticket !== this.ticket) return;
        this.returns.push(...returns);
        this.total = meta.total;
        this.loaded = true;
      } catch (error) {
        if (ticket !== this.ticket) return;
        this.page -= 1;
        this.error = error instanceof Error ? error.message : String(error);
      } finally {
        if (ticket === this.ticket) this.loading = false;
      }
    },
    async fetchReturn(id: number) {
      const found = await getReturn(id);
      this.replace(found);
      return found;
    },
    async submit(input: NewReturn) {
      const created = await createReturn(input);
      if (!this.status || this.status === created.status) {
        this.returns.unshift(created);
        this.total += 1;
      }
      return created;
    },
    async cancel(id: number) {
      this.replace(await cancelReturn(id));
    },
    replace(updated: ReturnRequest) {
      const at = this.returns.findIndex((entry) => entry.id === updated.id);
      if (at === -1) this.returns.unshift(updated);
      else this.returns[at] = updated;
    },
  },
});
