# ACE Stores storefront — React Router 8 (framework mode), Tailwind 4, Cloudflare Workers.

## Run

```bash
bun install
bun run dev        # http://localhost:5173 — start ace-backend on :8787 first
bun run typecheck  # react-router typegen && tsc
bun run lint
bun run build
```

The backend is a separate repo (`../ace-backend`, `bun run dev` on :8787). SSR
loaders reach it through the `API` Worker service binding in production; locally
they call `VITE_API_BASE_URL`.

## Environment

Copy `.env.example` to `.env` for local dev. `.env.production` is baked into
production builds and holds public URLs only:

- `VITE_API_BASE_URL` — API origin (`http://localhost:8787`, prod `https://api.ace-stores.com`)
- `VITE_SITE_URL` — canonical site origin (`http://localhost:5173`, prod `https://ace-stores.com`)
- `VITE_ENABLE_GOOGLE_LOGIN` — `"true"` only when Google OAuth is configured on the API

Secrets belong in the backend's `.dev.vars` / Worker secrets, never in `VITE_*`.

## Deploy

```bash
bun run build
bun run deploy   # wrangler deploy -c build/server/wrangler.json
```

The deploy must use `-c build/server/wrangler.json` (the root `wrangler.jsonc`
has no assets entry). Custom domains are `ace-stores.com` and `www.ace-stores.com`.
See `DESIGN.md`, `PRODUCT.md`, and `docs/admin-frontend-handoff.md` for the UI
contract; keep `../.agents/skills/impeccable/scripts/impeccable detect app/` at
zero findings.
