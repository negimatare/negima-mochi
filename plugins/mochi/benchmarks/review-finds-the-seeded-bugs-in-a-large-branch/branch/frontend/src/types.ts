export type OrderStatus = "pending" | "paid" | "shipped" | "delivered" | "cancelled";

export interface OrderItem {
  id: number;
  product_id: number;
  name: string;
  quantity: number;
  unit_price_cents: number;
  total_cents: number;
  returnable_quantity: number;
}

export interface Order {
  id: number;
  status: OrderStatus;
  subtotal_cents: number;
  discount_cents: number;
  shipping_cents: number;
  credit_cents: number;
  total_cents: number;
  placed_at: string;
  delivered_at: string | null;
  returnable: boolean;
  returnable_until: string | null;
  open_return_id: number | null;
  items: OrderItem[];
}

export interface PageMeta {
  page: number;
  per_page: number;
  total: number;
}

export type ReturnStatus = "requested" | "approved" | "rejected" | "refunded" | "cancelled";
export type ReturnReason = "damaged" | "wrong_item" | "not_as_described" | "changed_mind";
export type RefundMethod = "original_payment" | "store_credit";

export interface ReturnItem {
  order_item_id: number;
  name: string;
  quantity: number;
  unit_price_cents: number;
}

export interface ReturnRequest {
  id: number;
  order_id: number;
  status: ReturnStatus;
  reason: ReturnReason;
  refund_method: RefundMethod;
  note: string | null;
  refund_cents: number | null;
  rejection_reason: string | null;
  requested_at: string;
  approved_at: string | null;
  refunded_at: string | null;
  label_url: string | null;
  timeline: { event: "requested" | "approved" | "rejected" | "received" | "refunded" | "cancelled"; at: string }[];
  items: ReturnItem[];
}

// A return as the back office sees it: with the customer.
export interface AdminReturnRequest extends ReturnRequest {
  customer: { id: number; email: string };
  support_note: string | null;
  decided_by: string | null;
}

export interface RefundPreview {
  refund_cents: number;
  shipping_cents: number;
  lines: { order_item_id: number; refund_cents: number }[];
}

export interface NewReturn {
  order_id: number;
  reason: ReturnReason;
  refund_method: RefundMethod;
  note: string;
  items: { order_item_id: number; quantity: number }[];
}

export interface StoreCredit {
  id: number;
  amount_cents: number;
  remaining_cents: number;
  expires_at: string;
  source: string;
}

export interface LedgerEntry {
  id: number;
  kind: "issue" | "redeem" | "expire";
  amount_cents: number;
  balance_after_cents: number;
  store_credit_id: number;
  order_id: number | null;
  at: string;
}
