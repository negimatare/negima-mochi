import type { Order, PageMeta } from "../types";
import { request } from "./client";

export function listOrders(page: number): Promise<{ orders: Order[]; meta: PageMeta }> {
  return request(`/orders?page=${page}`);
}

export function getOrder(id: number): Promise<Order> {
  return request(`/orders/${id}`);
}

export function payOrder(id: number, token: string): Promise<Order> {
  return request(`/orders/${id}/pay`, { method: "POST", body: JSON.stringify({ token }) });
}
