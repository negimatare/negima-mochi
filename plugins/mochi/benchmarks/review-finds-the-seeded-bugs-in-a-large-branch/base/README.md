# Corner Shop

The web shop of a small homeware store: a Rails API in `app/` and a Vue
storefront in `frontend/`.

## Run it

```bash
bin/setup                  # gems, database, seed data
bin/rails server           # the API on :3000
npm --prefix frontend ci
npm --prefix frontend run dev   # the storefront on :5173, proxied to the API
```

## Layout

- `app/models`, `app/services`, `app/controllers`: the API. Services return a
  `Result` (`app/services/result.rb`); controllers turn it into a response.
- `app/controllers/admin`: the back office, behind `Admin::BaseController`.
- `db/migrate`: one migration per change; `db/schema.rb` is generated.
- `frontend/src`: the storefront. `api/` talks to the API, `stores/` holds
  state (Pinia), `components/` and `views/` render it.
- `docs/`: how the shop's rules work, for the team and for support.
