# Orders

## Life of an order

An order starts `pending` when the customer places it, and becomes `paid`
when the card charge succeeds. The warehouse marks it `shipped`, and the
carrier's delivery scan marks it `delivered` with `delivered_at`. Support can
cancel a `pending` or `paid` order from the back office.

## Totals

All amounts are integer cents.

- `subtotal_cents`: the sum of the items, each at the price when it was
  ordered. It is never zero: an order has at least one paid item. Free gifts
  ship separately and are not orders.
- `discount_cents`: a coupon's amount, at most the subtotal.
- `shipping_cents`: 4.99, or free from 50.00 of subtotal.
- The total is `subtotal - discount + shipping`, and it is what the card is
  charged.

## The API

Every list endpoint is paginated: `?page=1` is the first page, 20 records a
page, newest first. A missing, zero or bad page number gives page 1. The
response has `meta: { page, per_page, total }`.

A customer only sees their own orders. An order ID of another customer is a
404, the same as an ID that does not exist.
