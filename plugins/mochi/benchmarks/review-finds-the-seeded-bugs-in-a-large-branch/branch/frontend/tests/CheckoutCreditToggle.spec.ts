import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { describe, expect, it, vi } from "vitest";
import CheckoutCreditToggle from "../src/components/checkout/CheckoutCreditToggle.vue";
import { useStoreCreditStore } from "../src/stores/storeCredit";
import type { Order } from "../src/types";

const order = { id: 42, status: "pending", total_cents: 4_099, credit_cents: 0 } as Order;

function mountToggle(balanceCents: number) {
  const pinia = createTestingPinia({ createSpy: vi.fn, initialState: { storeCredit: { balanceCents, loaded: true } } });
  const wrapper = mount(CheckoutCreditToggle, { props: { order }, global: { plugins: [pinia] } });
  return { wrapper, store: useStoreCreditStore() };
}

describe("CheckoutCreditToggle", () => {
  it("is hidden without store credit", () => {
    const { wrapper } = mountToggle(0);

    expect(wrapper.find(".credit-toggle").exists()).toBe(false);
  });

  it("starts at the most that can be used", async () => {
    const { wrapper } = mountToggle(2_500);

    await wrapper.find("input[type=checkbox]").setValue(true);

    expect((wrapper.find("#credit-amount").element as HTMLInputElement).value).toBe("25");
  });

  it("applies the credit and passes the updated order on", async () => {
    const { wrapper, store } = mountToggle(2_500);
    const updated = { ...order, credit_cents: 2_500, total_cents: 1_599 };
    vi.mocked(store.apply).mockResolvedValue(updated);

    await wrapper.find("input[type=checkbox]").setValue(true);
    await wrapper.find(".credit-toggle__amount button").trigger("click");
    await flushPromises();

    expect(store.apply).toHaveBeenCalledOnce();
    expect(wrapper.emitted("applied")).toEqual([[updated]]);
  });

  it("refuses more than the balance", async () => {
    const { wrapper } = mountToggle(1_000);

    await wrapper.find("input[type=checkbox]").setValue(true);
    await wrapper.find("#credit-amount").setValue("15");

    expect(wrapper.find(".credit-toggle__amount button").attributes("disabled")).toBeDefined();
    expect(wrapper.find(".hint").text()).toBe("Enter up to $10.00.");
  });

  it("says how much credit the order already has", () => {
    const pinia = createTestingPinia({ createSpy: vi.fn, initialState: { storeCredit: { balanceCents: 500, loaded: true } } });
    const wrapper = mount(CheckoutCreditToggle, { props: { order: { ...order, credit_cents: 1_500 } }, global: { plugins: [pinia] } });

    expect(wrapper.text()).toContain("$15.00 of store credit is applied to this order.");
  });

  it("shows the API's error and stays open when applying fails", async () => {
    const { wrapper, store } = mountToggle(2_500);
    vi.mocked(store.apply).mockRejectedValue(new Error("This order is already paid"));

    await wrapper.find("input[type=checkbox]").setValue(true);
    await wrapper.find(".credit-toggle__amount button").trigger("click");
    await flushPromises();

    expect(wrapper.find("[role=alert]").text()).toBe("This order is already paid");
    expect(wrapper.find("#credit-amount").exists()).toBe(true);
    expect(wrapper.emitted("applied")).toBeUndefined();
  });
});
