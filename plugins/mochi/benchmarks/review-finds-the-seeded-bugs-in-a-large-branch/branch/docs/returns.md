# Returns and store credit

Customers can send items back from the Returns page or from an order in
their order list. This page is the source of truth for support and for the
code in `app/services/returns/` and `app/services/credits/`.

## Who can return what

- A delivered order can be returned for 30 days after its delivery
  (`return_window_days` in `config/shop.yml`). This includes every order
  delivered before returns launched: support has promised the 30 days to
  customers since the shop opened, and handled them by email until now.
- A customer picks the items and how many of each. Across all of an order's
  returns, no more of an item can go back than was bought. A rejected or
  cancelled return frees its items again.
- An order that is not delivered yet cannot be returned: support cancels it
  instead.

## The steps

1. **Requested.** The customer sends the request with a reason. They can
   cancel it until we decide.
2. **Approved** or **rejected** by support in the back office. A rejection
   always says why; the customer sees the reason.
3. When approved, the customer prints the prepaid label from the return's
   page and sends the parcel. The label shows their name and address, so
   only they can see it.
4. **Refunded** when the warehouse scans the parcel in. The refund is paid
   at that moment, once: a second scan pays nothing.

## What you get back

- Each returned item refunds what the customer paid for it: its price, less
  its share of the order's coupon. The coupon is spread over the order's
  lines in proportion to their totals, to the nearest cent. Returning one of
  two mugs refunds half of what the mug line cost.
- Shipping is refunded only when the shop was at fault (damaged, wrong item)
  and the whole order has come back.
- The customer chooses a refund to their card or store credit. An order that
  used store credit is refunded as store credit only, so a card refund never
  pays back more than the card was charged.

## For support

- `GET /api/admin/returns?status=requested` lists what needs a decision.
- Approve, reject (with a reason) and receive are `POST`s on
  `/api/admin/returns/:id/approve`, `/reject` and `/receive`.
- A card refund that fails leaves the return approved; scan it in again
  when the processor is back. The refund's reference is the return's ID, so
  a retry never refunds twice.

### Questions support gets

- **"Where is my refund?"** Look at the return's timeline in the back
  office. Until the parcel is scanned in, nothing is paid. A card refund
  takes the card issuer 3 to 5 working days after `refunded_at`.
- **"Can I return just one of the two?"** Yes: the form takes a quantity per
  item, and the refund is that part of what the line cost.
- **"I lost the label."** The customer can print it again from the return's
  page for as long as the return is approved.
- **"The parcel got lost on the way back."** Keep the return approved, add a
  support note with the carrier's answer, and receive it once the carrier
  confirms the loss: the refund goes out as usual.
- **A return you cannot decide yet.** Leave it requested and write a support
  note; the customer only sees the status.

## Store credit

Store credit is money a customer can spend at checkout. It comes from a
return refunded as credit, or back from a cancelled order that had credit
applied.

### Balance and expiry

- Each credit is valid for 365 days from the day it was issued
  (`store_credit_valid_days` in `config/shop.yml`).
- The balance is the sum of what is left on the credits that have not
  expired. Checkout spends the credit that expires first.
- Every night `script/expire-store-credit.sh` sets what is left of expired
  credit to zero. Cron runs it on the app host at 02:15 UTC; it is safe to
  run again by hand.

### The ledger

Every change to a credit writes a ledger entry with the balance after it:
`issue` (positive), `redeem` and `expire` (negative). Entries are never
changed. To answer "where did my credit go?", read the customer's entries
in order: they add up to the balance.

### At checkout

The customer ticks "Use my store credit" and enters how much to use, in
dollars. The storefront sends the amount in cents to
`POST /api/orders/:order_id/apply_credit`, and the API applies no more than
the balance and the order's total, so a stale page can never overspend.
Credit can pay the whole order; then no card is charged.

Applied credit stays on the order. If support cancels the order, the credit
comes back as a new credit, valid for another 365 days.
