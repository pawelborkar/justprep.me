# Changelog

All notable changes to Prepin are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html) with [Conventional Commits](https://www.conventionalcommits.org/).

## [Unreleased]

### Added
- **UI redesign, glassmorphism theme & KPI insights** (`#12`):
  - Added dark glassmorphism design system (`src/lib/styles/glass-theme.css`), `appearance` store, `SettingsModal`, KPI insights analytics (`src/lib/analytics/kpiInsights.ts`), column sorting, custom row guides, and `questionGuide` data.
  - Added auto-enrollment of solved problems into FSRS with per-row `Due Today` / `Due <date>` badges, structured quick-insert note chips, and perceived difficulty rating.
  - Added `GLOSSARY.md`, `docs/analytics-kpis-and-posthog.md`, and `docs/adr/0001-analytics-identity-and-event-authority.md`.
- **Roadmap item timers & countdown mode** (`#11`):
  - Added per-item stopwatch/countdown store (`focus` protocol helpers and sync merge) with default countdown mode, auto-cap, and presets.
  - Added item stopwatches, category/section time rollups, and study time aggregation across dashboard tracks, categories, and taxonomy.
- **Vice City gamification & theme** (`#10`, `#12`):
  - Added Vice City gamification engine, catalog, `viceStore` (`os_vice_v1` backup merge), HUD overlay, GPS radar, duo squad/co-star mode, roaming companion stage, transparent WebP companion assets, and DSA-first catalog prioritization.
- **SEO & AI-SEO hardening** (`#9`):
  - Added `llms.txt`, `llms-full.txt` endpoint, `ai-catalog` manifest, `/about` methodology page, `LearningResource` schema, indexability gating, sitemap filtering (218 URLs), AI crawler rules, and `404` noindex metadata.
- **PostHog analytics** (`#7`):
  - Added PostHog client/server wrappers, `/ingest` reverse proxy, route classification, URL redaction, error hooks, tracing headers, and event tracking across stores, UI views, and Functions endpoints.
- **Legal pages & OAuth hardening** (`#8`):
  - Added Privacy Policy and Terms of Service pages with canonical `prepin.pawel.in` URLs, hardened Google OAuth for production, and added account deletion (`/api/auth/delete`).

### Changed
- **Cloudflare Workers migration & direct entrypoint** (`#8`, `#12`):
  - Migrated [wrangler.jsonc](wrangler.jsonc) from Cloudflare Pages (`pages_build_output_dir`) to Cloudflare Workers with Static Assets (`ASSETS` binding, `not_found_handling: "404-page"`, `run_worker_first` for `/api`, `/api/*`, `/ingest`, `/ingest/*`, `nodejs_compat`, `upload_source_maps`, and explicit `previews: {}`).
  - Added direct Worker entrypoint [functions/_entry.js](functions/_entry.js) replacing the generated `.wrangler/pages-functions/index.js` bundle and simplified `package.json` scripts (`build:cf`, `deploy:cf`, `cf:dev`).
  - Added [static/.assetsignore](static/.assetsignore) to exclude `.DS_Store`, `.git`, and `node_modules` from static asset uploads.
  - Enabled Workers `observability` with `redact_query_string: true`, full invocation logs, and 10% trace sampling.
- **Typography, theme parity & performance** (`#10`, `#12`):
  - Switched fonts from Bebas Neue and Inter to Chakra Petch and Google Sans Flex; completed dark, light, and Vice theme parity across dialogs, sheets, toasts, and charts.
  - Lazy-loaded modal dialogs in `AppShell` and layout, moved secondary navbar controls into the `More` popover, and consolidated GTA controls into a single modal toggle.
  - Cleared default PostHog key/host values from [.env.example](.env.example).

### Fixed
- **Wrangler secret binding conflict** (`feature/018-remove-unused-worker-var`):
  - Removed unused `vars.VITE_API_BASE_URL` from [wrangler.jsonc](wrangler.jsonc) so it does not conflict with the existing Cloudflare Dashboard secret of the same name (`VITE_API_BASE_URL` is only read at Vite build time in `src/`).
- **UI, accessibility & analytics fixes** (`#9`, `#10`, `#12`):
  - Demoted dialog titles from `h1` to `h2`, allowed `vice` theme values in PostHog trait/super-prop types, scoped footer topic overview by pathname, compacted header/cards, and bound route section headings.
- **Rate limiting & API hardening**:
  - Restored Wrangler `ratelimits` bindings (`RL_AUTH` at 15 req/60s, `RL_SYNC` at 60 req/60s) in [wrangler.jsonc](wrangler.jsonc).
  - Updated [functions/_middleware.js](functions/_middleware.js) to enforce `RL_AUTH` on `/api/accountability/pacts` and `/api/accountability/pacts/join`, `RL_SYNC` fallback across all other `/api/*` routes, and a `try/catch` error boundary returning structured JSON `500` responses with security headers.
  - Added/tightened per-user rate limits across [pacts.js](functions/api/accountability/pacts.js), [join.js](functions/api/accountability/pacts/join.js), [connect-intent.js](functions/api/notion/connect-intent.js), [disconnect.js](functions/api/notion/disconnect.js), [sync.js](functions/api/notion/sync.js), [target.js](functions/api/notion/target.js), and [targets.js](functions/api/notion/targets.js).
  - Upgraded `readJsonBodyWithLimit` in [functions/_lib/security.js](functions/_lib/security.js) to stream-read `request.body` and abort early above `maxBytes`, and added `X-Robots-Tag`, `Cross-Origin-Resource-Policy: same-origin`, and `Permissions-Policy` to `applyApiSecurityHeaders`.
  - Added `AbortSignal.timeout` guards to GitHub `/user` and Notion API fetches plus structured OAuth error logging in [functions/_lib/oauth.js](functions/_lib/oauth.js) and [functions/_lib/notion.js](functions/_lib/notion.js).

### Tests
- Added unit tests in [src/lib/security-hardening.test.ts](src/lib/security-hardening.test.ts) covering early-abort streaming body limits, middleware `RL_AUTH`/`RL_SYNC` enforcement, and unhandled error boundary headers.

---

## [1.0.0] - 2026-12-07

### Added
- **Two-way Notion Integration** (`#4`):
  - Added D1 schema migration (`0004_notion.sql`) for encrypted Notion workspace connections and note sync mappings.
  - Implemented AES-256-GCM at-rest token encryption, OAuth state/connect tickets, bidirectional Markdown ↔ Notion block conversion, and incremental sync engine (`functions/_lib/notion*.js`).
  - Added `/api/notion/*` endpoints (`connect-intent`, `connect`, `callback`, `status`, `targets`, `target`, `sync`, `disconnect`) with rate-limiting and JSON validation.
  - Integrated Notion connect flow, target page/database picker, and sync controls into the client UI (`notionStore`, `BackupSyncDialog`).
- **FSRS Modal Redesign, Notes Hub & UI Polish** (`#3`):
  - Redesigned FSRS review modal, sheet dialogs, and sidebar layout, plus added the `/notes` Notes Hub route and upgraded `NotesDrawer` / `NoteEditor`.
  - Added Amazon-style `StarRating` component, floating ClipBook-inspired capsule toolbar, hover `SectionInfoTip` popovers, and user avatar sync indicator.
  - Unified GitHub dark palette, `color-scheme`, chart tokens, and compact difficulty pills.
- **Pomodoro Focus Timer** (`feature/001-pomodoro-embed-timer`):
  - Added `focusSessions` Dexie schema, `pomodoro.in` embed protocol (`POMODORO_SET_CONFIG`), persistent `FocusTimerDock`, inline timer customizer, conflict modal, and live theme sync.
  - Wired focus triggers and time badges across study views, and updated SvelteKit/Tauri CSP `frame-src` for `pomodoro.in`.
- **Progress Dashboard, Gamification & Accountability** (`#1`):
  - Added `/dashboard` analytics view with Chart.js charts and goals store.
  - Added confidence calibration scoring, habit commitment store, repair quests, and backup merge support.
  - Added D1 schema and `/api/accountability/*` endpoints for opt-in cohort percentiles and cooperative Study Pacts.
- **Core App, Cloud Sync & Security Foundation** (`2026-12-04` – `2026-12-06`):
  - Initialized standalone Svelte 5 / SvelteKit (`@sveltejs/adapter-static`) + Tauri v2 (macOS & iOS) interview prep workbench with Dexie IndexedDB and `ts-fsrs` flashcards.
  - Added Cloudflare D1 delta sync (`/api/sync`), Google & GitHub OAuth (`oauth4webapi` + `jose` HS256 `HttpOnly` cookies), Tauri deep-link ticket exchange (`preppo://auth/callback`), and `ExportRestoreDialog`.
  - Added CSRF/Origin guards, bounded JSON parsing, markdown/export XSS sanitization, CSP headers, and daily automated D1 → R2 encrypted backups (`.github/workflows/backup-d1.yml`).

### Changed
- Updated `prepin-sync` D1 `database_id` in [wrangler.jsonc](wrangler.jsonc) (`6b64b07`) and added `just prod` deployment recipe (`ce4ecea`).
- Added repository Git conventions in [GEMINI.md](GEMINI.md) for numbered `feature/<nnn>-<short-description>` branches and Conventional Commits.

### Fixed
- Fixed heatmap tooltip clamping/scroll dismissal, difficulty badge wrapping/card overflow, `FocusTimerDock` render-time state mutation, and auth session JSON parsing guards.
