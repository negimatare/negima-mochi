import { mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrderList from "../src/components/orders/OrderList.vue";
import type { Order } from "../src/types";

const order = (id: number, total: number): Order => ({
  id,
  status: "paid",
  subtotal_cents: total,
  discount_cents: 0,
  shipping_cents: 0,
  total_cents: total,
  placed_at: "2026-11-02T10:00:00Z",
  delivered_at: null,
  items: [],
});

describe("OrderList", () => {
  it("shows each order with its total", () => {
    const wrapper = mount(OrderList, { props: { orders: [order(7, 1234), order(8, 500)] } });

    const rows = wrapper.findAll("li");
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("Order #7");
    expect(rows[0].text()).toContain("$12.34");
  });

  it("says so when there are no orders", () => {
    const wrapper = mount(OrderList, { props: { orders: [] } });

    expect(wrapper.text()).toContain("You have no orders yet.");
    expect(wrapper.find("ul").exists()).toBe(false);
  });
});
