# Bantar Gebang Trash Tycoon (`slop-trash-maxxing`)

A vibrant semi-realistic Three.js web game about tackling Indonesia's colossal landfill crisis — starting bare-handed picking one clear PET bottle at a time in front of a 55-million-ton mountain, sorting by an **11-Tag × 23-Item** solid waste system, and upgrading into value-multiplying processing machines.

- **Live URL:** https://slop-trash-maxxing.ahmadfariz11.workers.dev

## Local Development

```bash
pnpm install
pnpm dev       # Start local Vite dev server
pnpm test      # Run Vitest simulation & adapter tests
pnpm lint      # Run ESLint (enforces pure headless src/sim/ boundary)
pnpm build     # Type-check & build production bundle into dist/
```

## Deployment (Cloudflare Workers with Static Assets)

- Configured via `wrangler.jsonc` (`assets.directory = "./dist"`, SPA routing, Workers Logs & Traces enabled).
- Connected natively to **Cloudflare Workers Builds** on branch `main` (`pnpm run build` → `npx wrangler deploy`). Every push to `main` runs GitHub Actions CI (`lint` + `test` + `build`) and automatically deploys live to Cloudflare.

## Docs

- Design Spec: `docs/superpowers/specs/2026-12-15-bantar-gebang-trash-tycoon-design.md`
- Phase 1 Plan: `docs/superpowers/plans/2026-12-15-phase1-core-prototype.md`
