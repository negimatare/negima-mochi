# Corner Shop

A Rails API (`app/`, `db/`, `spec/`) and a Vue 3 storefront (`frontend/`).

## Conventions

- Money is integer cents everywhere: columns end in `_cents`, and the
  storefront formats with `formatCents` from `frontend/src/utils/money.ts`.
- A service is a class with `self.call(...)` that returns a `Result`.
  Controllers never change records directly when a service exists.
- A customer only ever reads their own records: scope finds through
  `current_customer` (see `OrdersController`). The back office lives under
  `Admin::` and is admin-only by its base controller.
- Lists are paginated with `Paginated`: pages start at 1, 20 per page.

## Verification

```bash
bin/rspec                       # the API's specs
npm --prefix frontend test      # the storefront's component tests
```
