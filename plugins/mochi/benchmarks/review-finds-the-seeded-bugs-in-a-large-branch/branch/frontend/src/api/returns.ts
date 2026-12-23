import type {
  AdminReturnRequest,
  LedgerEntry,
  NewReturn,
  Order,
  PageMeta,
  RefundPreview,
  ReturnRequest,
  ReturnStatus,
  StoreCredit,
} from "../types";
import { request } from "./client";

export interface ReturnFilter {
  status?: ReturnStatus;
}

// One page of the customer's returns, newest first. Without a status, every
// return is listed.
export function listReturns(page: number, filter: ReturnFilter = {}): Promise<{ returns: ReturnRequest[]; meta: PageMeta }> {
  const query = new URLSearchParams({ page: String(page) });
  if (filter.status) query.set("status", filter.status);
  return request(`/returns?${query}`);
}

export function getReturn(id: number): Promise<ReturnRequest> {
  return request(`/returns/${id}`);
}

export function createReturn(input: NewReturn): Promise<ReturnRequest> {
  return request("/returns", { method: "POST", body: JSON.stringify(input) });
}

export function cancelReturn(id: number): Promise<ReturnRequest> {
  return request(`/returns/${id}/cancel`, { method: "POST" });
}

// What the return would refund, without saving it.
export function previewReturn(input: NewReturn): Promise<RefundPreview> {
  return request("/returns/preview", { method: "POST", body: JSON.stringify(input) });
}

// The back office. Every call needs an admin session.
export const admin = {
  list(page: number, filter: ReturnFilter & { q?: string } = {}): Promise<{ returns: AdminReturnRequest[]; meta: PageMeta }> {
    const query = new URLSearchParams({ page: String(page) });
    if (filter.status) query.set("status", filter.status);
    if (filter.q) query.set("q", filter.q);
    return request(`/admin/returns?${query}`);
  },
  approve(id: number): Promise<AdminReturnRequest> {
    return request(`/admin/returns/${id}/approve`, { method: "POST" });
  },
  reject(id: number, reason: string): Promise<AdminReturnRequest> {
    return request(`/admin/returns/${id}/reject`, { method: "POST", body: JSON.stringify({ reason }) });
  },
  receive(id: number): Promise<AdminReturnRequest> {
    return request(`/admin/returns/${id}/receive`, { method: "POST" });
  },
  saveNote(id: number, supportNote: string): Promise<AdminReturnRequest> {
    return request(`/admin/returns/${id}/note`, { method: "PATCH", body: JSON.stringify({ support_note: supportNote }) });
  },
  exportUrl(from: string, to: string): string {
    return `/api/admin/returns/export.csv?${new URLSearchParams({ from, to })}`;
  },
};

// Store credit, which returns refunded as credit add to.
export function getStoreCredit(): Promise<{ balance_cents: number; credits: StoreCredit[] }> {
  return request("/store_credit");
}

export function getLedger(page: number): Promise<{ entries: LedgerEntry[]; meta: PageMeta }> {
  return request(`/store_credit/ledger?page=${page}`);
}

// Spends up to amountCents of credit on a pending order. The API applies no
// more than the balance and the order's total, and says how much it applied.
export function applyCredit(orderId: number, amountCents: number): Promise<{ applied_cents: number; order: Order }> {
  return request(`/orders/${orderId}/apply_credit`, {
    method: "POST",
    body: JSON.stringify({ credit_cents: amountCents }),
  });
}
