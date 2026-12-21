import { RouterLinkStub, mount } from "@vue/test-utils";
import { describe, expect, it } from "vitest";
import OrderList from "../src/components/orders/OrderList.vue";
import type { Order } from "../src/types";

const order = (id: number, total: number, overrides: Partial<Order> = {}): Order => ({
  id,
  status: "paid",
  subtotal_cents: total,
  discount_cents: 0,
  shipping_cents: 0,
  credit_cents: 0,
  total_cents: total,
  placed_at: "2026-11-02T10:00:00Z",
  delivered_at: null,
  returnable: false,
  returnable_until: null,
  open_return_id: null,
  items: [],
  ...overrides,
});

const mountList = (orders: Order[]) => mount(OrderList, { props: { orders }, global: { stubs: { RouterLink: RouterLinkStub } } });

describe("OrderList", () => {
  it("shows each order with its total", () => {
    const wrapper = mountList([order(7, 1234), order(8, 500)]);

    const rows = wrapper.findAll("li");
    expect(rows).toHaveLength(2);
    expect(rows[0].text()).toContain("Order #7");
    expect(rows[0].text()).toContain("$12.34");
  });

  it("says so when there are no orders", () => {
    const wrapper = mountList([]);

    expect(wrapper.text()).toContain("You have no orders yet.");
    expect(wrapper.find("ul").exists()).toBe(false);
  });

  it("offers a return for an order that can still be returned", () => {
    const wrapper = mountList([order(7, 1234, { status: "delivered", returnable: true })]);

    expect(wrapper.findComponent(RouterLinkStub).props("to")).toBe("/orders/7/return");
    expect(wrapper.text()).toContain("Return items");
  });

  it("links to the open return instead of offering another", () => {
    const wrapper = mountList([order(7, 1234, { status: "delivered", returnable: true, open_return_id: 31 })]);

    const links = wrapper.findAllComponents(RouterLinkStub);
    expect(links).toHaveLength(1);
    expect(links[0].props("to")).toBe("/returns/31");
    expect(wrapper.text()).toContain("Return in progress");
  });

  it("offers nothing for an order past its window", () => {
    const wrapper = mountList([order(7, 1234, { status: "delivered", returnable: false })]);

    expect(wrapper.findAllComponents(RouterLinkStub)).toHaveLength(0);
    expect(wrapper.text()).toContain("Order #7");
  });
});
