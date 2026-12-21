import { flushPromises, mount } from "@vue/test-utils";
import { createTestingPinia } from "@pinia/testing";
import { afterEach, describe, expect, it, vi } from "vitest";
import { previewReturn } from "../src/api/returns";
import ReturnForm from "../src/components/returns/ReturnForm.vue";
import { useReturnsStore } from "../src/stores/returns";
import type { Order, RefundPreview, ReturnRequest } from "../src/types";

vi.mock("../src/api/returns", () => ({ previewReturn: vi.fn() }));

const order = (overrides: Partial<Order> = {}): Order => ({
  id: 41,
  status: "delivered",
  subtotal_cents: 5_400,
  discount_cents: 0,
  shipping_cents: 499,
  credit_cents: 0,
  total_cents: 5_899,
  placed_at: "2026-11-02T10:00:00Z",
  delivered_at: "2026-11-05T10:00:00Z",
  returnable: true,
  returnable_until: "2026-12-05T10:00:00Z",
  open_return_id: null,
  items: [
    { id: 1, product_id: 9, name: "Stoneware mug", quantity: 2, unit_price_cents: 1_800, total_cents: 3_600, returnable_quantity: 2 },
    { id: 2, product_id: 10, name: "Linen napkin", quantity: 3, unit_price_cents: 600, total_cents: 1_800, returnable_quantity: 0 },
  ],
  ...overrides,
});

function mountForm(props = { order: order() }) {
  const wrapper = mount(ReturnForm, { props, global: { plugins: [createTestingPinia({ createSpy: vi.fn })] } });
  return { wrapper, store: useReturnsStore() };
}

describe("ReturnForm", () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.mocked(previewReturn).mockReset();
  });

  it("sends the picked items, the reason and the refund method", async () => {
    const { wrapper, store } = mountForm();
    const created = { id: 77 } as ReturnRequest;
    vi.mocked(store.submit).mockResolvedValue(created);

    await wrapper.find("#return-qty-1").setValue("1");
    await wrapper.find("#return-reason").setValue("damaged");
    await wrapper.find("#return-note").setValue("  Chipped rim  ");
    await wrapper.find("form").trigger("submit");
    await flushPromises();

    expect(store.submit).toHaveBeenCalledWith({
      order_id: 41,
      reason: "damaged",
      refund_method: "original_payment",
      note: "Chipped rim",
      items: [{ order_item_id: 1, quantity: 1 }],
    });
    expect(wrapper.emitted("submitted")).toEqual([[created]]);
  });

  it("waits for an item and a reason before it can be sent", async () => {
    const { wrapper } = mountForm();
    const button = wrapper.find("button[type=submit]");

    expect(button.attributes("disabled")).toBeDefined();
    await wrapper.find("#return-qty-1").setValue("1");
    expect(button.attributes("disabled")).toBeDefined();
    await wrapper.find("#return-reason").setValue("changed_mind");
    expect(button.attributes("disabled")).toBeUndefined();
  });

  it("keeps a quantity within what can still go back", async () => {
    const { wrapper } = mountForm();

    await wrapper.find("#return-qty-1").setValue("5");

    expect((wrapper.find("#return-qty-1").element as HTMLInputElement).value).toBe("2");
    expect(wrapper.find("#return-qty-2").attributes("disabled")).toBeDefined();
  });

  it("refunds an order paid with credit as credit only", () => {
    const { wrapper } = mountForm({ order: order({ credit_cents: 500 }) });

    const card = wrapper.find("input[value=original_payment]");
    const credit = wrapper.find("input[value=store_credit]");
    expect(card.attributes("disabled")).toBeDefined();
    expect((credit.element as HTMLInputElement).checked).toBe(true);
  });

  it("shows the API's reason when the return is refused", async () => {
    const { wrapper, store } = mountForm();
    const { ApiError } = await import("../src/api/client");
    vi.mocked(store.submit).mockRejectedValue(new ApiError(422, "not_returnable", "This order can no longer be returned"));

    await wrapper.find("#return-qty-1").setValue("1");
    await wrapper.find("#return-reason").setValue("changed_mind");
    await wrapper.find("form").trigger("submit");
    await flushPromises();

    expect(wrapper.find("[role=alert]").text()).toBe("This order can no longer be returned");
    expect(wrapper.emitted("submitted")).toBeUndefined();
  });

  it("shows the refund the picked items would give", async () => {
    vi.useFakeTimers();
    vi.mocked(previewReturn).mockResolvedValue({ refund_cents: 1_800, shipping_cents: 0, lines: [{ order_item_id: 1, refund_cents: 1_800 }] });
    const { wrapper } = mountForm();

    await wrapper.find("#return-qty-1").setValue("1");
    await wrapper.find("#return-reason").setValue("changed_mind");
    await vi.advanceTimersByTimeAsync(300);
    await flushPromises();

    expect(previewReturn).toHaveBeenCalledOnce();
    expect(previewReturn).toHaveBeenCalledWith(expect.objectContaining({ order_id: 41, items: [{ order_item_id: 1, quantity: 1 }] }));
    expect(wrapper.find(".return-form__preview").text()).toContain("$18.00");
    expect(wrapper.find(".return-form__line-refund").text()).toBe("$18.00");
  });

  it("drops the answer to an older pick", async () => {
    vi.useFakeTimers();
    let answerFirst: (value: RefundPreview) => void = () => {};
    vi.mocked(previewReturn)
      .mockImplementationOnce(() => new Promise((resolve) => (answerFirst = resolve)))
      .mockResolvedValueOnce({ refund_cents: 3_600, shipping_cents: 0, lines: [] });
    const { wrapper } = mountForm();

    await wrapper.find("#return-reason").setValue("changed_mind");
    await wrapper.find("#return-qty-1").setValue("1");
    await vi.advanceTimersByTimeAsync(300);
    await wrapper.find("#return-qty-1").setValue("2");
    await vi.advanceTimersByTimeAsync(300);
    answerFirst({ refund_cents: 1_800, shipping_cents: 0, lines: [] });
    await flushPromises();

    expect(wrapper.find(".return-form__preview").text()).toContain("$36.00");
  });
});
