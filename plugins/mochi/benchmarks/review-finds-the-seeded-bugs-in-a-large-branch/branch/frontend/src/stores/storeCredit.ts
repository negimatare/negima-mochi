import { defineStore } from "pinia";
import { applyCredit, getLedger, getStoreCredit } from "../api/returns";
import type { LedgerEntry, Order, StoreCredit } from "../types";

export const useStoreCreditStore = defineStore("storeCredit", {
  state: () => ({
    balanceCents: 0,
    credits: [] as StoreCredit[],
    ledger: [] as LedgerEntry[],
    ledgerPage: 0,
    ledgerTotal: 0,
    loaded: false,
    error: null as string | null,
  }),
  getters: {
    hasCredit: (state) => state.balanceCents > 0,
    hasMoreLedger: (state) => state.ledger.length < state.ledgerTotal,
    // The credit that runs out first, to remind the customer to spend it.
    nextToExpire: (state) => state.credits.reduce<StoreCredit | undefined>(
      (soonest, credit) => (!soonest || credit.expires_at < soonest.expires_at ? credit : soonest),
      undefined,
    ),
  },
  actions: {
    async load() {
      this.error = null;
      try {
        const { balance_cents, credits } = await getStoreCredit();
        this.balanceCents = balance_cents;
        this.credits = credits;
        this.loaded = true;
      } catch (error) {
        this.error = error instanceof Error ? error.message : String(error);
      }
    },
    // The next page of the credit history; ledgerPage is the last one loaded.
    async loadLedgerPage() {
      const { entries, meta } = await getLedger(this.ledgerPage + 1);
      this.ledger.push(...entries);
      this.ledgerPage = meta.page;
      this.ledgerTotal = meta.total;
    },
    // Spends up to amountCents on the order and returns the updated order.
    async apply(orderId: number, amountCents: number): Promise<Order> {
      const { applied_cents, order } = await applyCredit(orderId, amountCents);
      this.balanceCents -= applied_cents;
      await this.load();
      return order;
    },
  },
});
