export type OrderStatus = "pending" | "paid" | "shipped" | "delivered" | "cancelled";

export interface OrderItem {
  id: number;
  product_id: number;
  name: string;
  quantity: number;
  unit_price_cents: number;
  total_cents: number;
}

export interface Order {
  id: number;
  status: OrderStatus;
  subtotal_cents: number;
  discount_cents: number;
  shipping_cents: number;
  total_cents: number;
  placed_at: string;
  delivered_at: string | null;
  items: OrderItem[];
}

export interface PageMeta {
  page: number;
  per_page: number;
  total: number;
}
