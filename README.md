# Bantar Gebang Trash Tycoon (`slop-trash-maxxing`)

A vibrant semi-realistic Three.js web game about tackling Indonesia's colossal landfill crisis — starting bare-handed picking one clear PET bottle at a time in front of a 55-million-ton mountain, sorting by an **11-Tag × 23-Item** solid waste system, and upgrading into value-multiplying processing machines.

## Local Development

```bash
pnpm install
pnpm dev       # Start local Vite dev server
pnpm test      # Run Vitest simulation & adapter tests
pnpm lint      # Run ESLint (enforces pure headless src/sim/ boundary)
pnpm build     # Type-check & build production bundle into dist/
```

## Cloudflare Pages Deployment (Free-Tier First)

1. Create a Cloudflare Pages project named `slop-trash-maxxing` (or connect this GitHub repo directly in Cloudflare Dashboard → Workers & Pages → Create → Pages).
2. Add two GitHub Repository Secrets (`Settings → Secrets and variables → Actions`):
   - `CLOUDFLARE_API_TOKEN` (Cloudflare API token with **Cloudflare Pages: Edit** permission)
   - `CLOUDFLARE_ACCOUNT_ID` (your Cloudflare Account ID)
3. Every push to `main` automatically runs CI (`lint` + `test` + `build`) and deploys `dist/` to Cloudflare Pages.

## Docs

- Design Spec: `docs/superpowers/specs/2026-12-15-bantar-gebang-trash-tycoon-design.md`
- Phase 1 Plan: `docs/superpowers/plans/2026-12-15-phase1-core-prototype.md`
