<p align="center">
  <img src="src/app/icon.svg" alt="RFP Manager icon" width="80" height="80">
</p>

<h1 align="center">RFP Manager</h1>

<p align="center">
  Your RFP pipeline on your own server: one verified knowledge base, strict requirement matching, fact-guarded multi-volume proposals, and every bid tracked from intake to award.
</p>

<p align="center">
  <a href="LICENSE"><img alt="License: ELv2" src="https://img.shields.io/badge/license-Elastic--2.0-blue"></a>
  <img alt="Next.js 16" src="https://img.shields.io/badge/Next.js-16-000000?logo=nextdotjs">
  <img alt="SQLite + FTS5" src="https://img.shields.io/badge/SQLite-FTS5-003B57?logo=sqlite&logoColor=white">
  <img alt="Docker" src="https://img.shields.io/badge/Docker-Compose-2496ED?logo=docker&logoColor=white">
</p>

RFP Manager keeps your company's verified capabilities, case studies, team bios, security controls, and pricing references in one Master Profile. For each solicitation, it extracts requirements from a URL or uploaded source package, scores fit strictly against your profile, and drafts structured proposal volumes that cite real fact codes while flagging missing proof as explicit `[GAP: ...]` items.

It runs for one team on a single container: SQLite (`WAL` + `FTS5`), uploaded PDFs on a local volume, optional password or reverse-proxy authentication, and your choice of model (Ollama, LM Studio, vLLM, OpenRouter, OpenAI, Anthropic, or Gemini).

**Get started:** [run it on your computer](#run-it-on-your-computer) in a few minutes, or [self-host it](#self-hosting) with optional Tailscale HTTPS and headless Chromium.

## Demo

![RFP Manager in use: opportunities pipeline, formal RFP workspace with cover block and table of contents, status pill dropdown, inline section toolbar, requirements traceability matrix, notes, source upload, and evidence attachments library](.github/images/demo.gif)

<sub>Recorded with fictional demo data (Northstar Civic Systems and Metro Parks District are made up).</sub>

## Features

- **Master Profile:** Store verified company overview, capabilities, case studies, team bios, certifications, security posture, pricing baselines, and boilerplate answers with `FTS5` search and unique fact codes (`CO-001`, `SEC-001`, `CS-001`).
- **Evidence & Attachments Library:** Upload signed supporting PDFs once (Security Plan, SOC 2 / ISO audit reports, VPAT / accessibility conformance, DR/BC plan, insurance COI, resumes, case studies). Checked PDFs automatically merge behind exported proposal PDFs via `pdf-lib`.
- **Intake from URL or full source package:** Paste a solicitation link (with optional supporting URL and optional SSRF-safe Chromium sidecar fallback), or upload full RFP documents (`PDF`, `DOCX`, `XLSX`, `CSV`, `TXT`, `MD`). Long documents are parsed in overlapping chunks with no 10-item requirement cap and preserve original reference numbers.
- **Strict fit scoring:** Separates mandatory eligibility gates from technical/functional requirements, evaluates each line against verified facts, and surfaces concise evidence notes (`Meets`, `Partial`, `Gap`, `Verify`).
- **Never invents credentials:** Drafts cite exact Master Profile codes (`[SEC-001]`) on factual claims. Anything unsupported—certifications, audit reports, SLAs, insurance limits, client references, or pricing—remains an explicit `[GAP: ...]` marker instead of fabricated prose.
- **Formal RFP drafting:** Generates multi-volume responses modeled on public-sector proposals: Executive Summary, Corporate Overview & Qualifications, Technical Approach & Solution Architecture, Implementation Plan & Operations, Commercial Approach & Pricing Assumptions, per-requirement RTM responses, and an Attachment B submission readiness checklist. Retries transient `429`/`503` errors and batches requirement drafting.
- **Inline editing and themes:** Edit sections directly on the paper canvas with a floating section toolbar (`Edit`, `Details`, `Regenerate`, `Ask AI`, `Leave out`, move up/down), persisted section order and exclusions in SQLite, `Undo`, Markdown tables, and three themes (`Government RFP`, `Classic serif`, `Technical`).
- **Ask / Change assistant:** Grounded bottom composer for asking questions about requirements/gaps or rewriting the active section with citations preserved.
- **PDF and matrix exports:** Download Chromium-rendered PDFs (cover page, dotted-leader table of contents, running headers with page numbers, Attachment A Requirements Traceability Matrix, plus auto-merged library PDFs), standalone Markdown, or CSV/Markdown matrices with formula-injection protection.
- **Proposal review and submission:** Use **Review issues** to locate missing answers, verify evidence and check the requirements matrix. The editor preserves the original working text. Review PDFs are marked Draft and replace instructions with “Pending review.” Use `draft=1` for review copies. Submission PDF and print requests (including `clean=1`) return HTTP 422 for incomplete proposals, even for a single volume. The renderer resolves the contents from actual PDF destinations and checks the page numbers again before download. Review prices, claims and attachments manually before sending.
- **Submitted PDF archive:** Store finalized portal-submitted PDFs per opportunity and access them from the **Source** tab or header menu without replacing the editable proposal workspace.
- **Pipeline tracking:** List and board views across `Intake`, `Go / No-Go`, `Drafting`, `Review`, `Submitted`, `Won`, and `Lost`, with fit rings, due dates, next-step notes, and a Dossier-style stage pill dropdown.

## Screenshots

<table>
  <tr>
    <td><img src=".github/images/pipeline.png" alt="Opportunities list showing stage filters, fit rings, due dates, and next-step buttons"><br>Opportunities pipeline with stage counts, fit rings, and quick URL intake</td>
    <td><img src=".github/images/workspace.png" alt="Proposal workspace showing fit rail, Government RFP cover block, table of contents, and Ask/Change composer"><br>Proposal workspace with strict fit rail, cover metadata, and table of contents</td>
  </tr>
  <tr>
    <td><img src=".github/images/rtm.png" alt="Attachment A Requirements Traceability Matrix showing mandatory flags, compliance badges, method, and fact citations"><br>Attachment A: Requirements Traceability Matrix with compliance and method columns</td>
    <td><img src=".github/images/profile.png" alt="Master Profile facts above the Evidence and Attachments Library showing auto-merged PDF page count"><br>Master Profile facts and Evidence &amp; Attachments Library for PDF merging</td>
  </tr>
</table>

<sub>The screenshots show fictional demo data (Northstar Civic Systems is made up).</sub>

## Run it on your computer

### Option 1: Docker Compose (recommended)

You need [Docker Desktop](https://docs.docker.com/desktop/) (macOS/Windows) or Docker Engine with Compose (Linux).

```bash
git clone https://github.com/alvinjchoi/rfp-manager.git
cd rfp-manager
cp .env.example .env
docker compose up --build -d
```

Open [http://localhost:3000](http://localhost:3000) and configure your model in **Settings**.

To enable the optional headless Chromium sidecar (used for JavaScript-heavy solicitation fallback fetching and server-side PDF rendering), add `BROWSER_FETCH_URL=http://browser:3001` to `.env` and start with the `browser` profile:

```bash
docker compose --profile browser up --build -d
```

### Option 2: Local Node.js (`pnpm`)

Requires Node.js 22+ and `pnpm`.

```bash
git clone https://github.com/alvinjchoi/rfp-manager.git
cd rfp-manager
cp .env.example .env.local
pnpm install
pnpm db:migrate
pnpm dev
```

Health check: [http://localhost:3000/api/health](http://localhost:3000/api/health).

## Self-hosting

RFP Manager binds to `127.0.0.1:3000` by default so it stays behind your reverse proxy or private network.

- **Auth modes:** Set `AUTH_MODE` in `.env` to `none` (local only), `local` (with `AUTH_ADMIN_PASSWORD` and `AUTH_SESSION_SECRET`), or `proxy` (trusts `AUTH_PROXY_USER_HEADER`, e.g., `Remote-User` from Authelia/Authentik/Caddy).
- **Private Tailscale HTTPS (optional):** Configure `TS_AUTHKEY` in `.env` and `./deploy/tailscale-serve.json`, then run:

```bash
docker compose --profile tailscale --profile browser up --build -d
```

- **Backups:** All state lives in `/app/data` (`rfp-manager.db` plus `uploads/`). Back up that Docker volume regularly.

## Scripts

```bash
pnpm typecheck    # TypeScript check
pnpm lint         # ESLint
pnpm test         # Vitest unit, DB/FTS5, parser, and PDF merge tests
pnpm build        # Production standalone Next.js build
pnpm db:generate  # Generate Drizzle SQL migrations from src/db/schema.ts
pnpm db:migrate   # Apply SQL migrations and FTS5 triggers
```

## Repository structure

```text
src/
  app/
    profile/           # Master Profile facts + Evidence & Attachments Library
    rfps/              # Pipeline list/board and per-RFP proposal workspace
    settings/          # LLM provider and workspace configuration
    api/               # Route handlers (RFPs, source upload, drafting, export, attachments, auth)
  components/          # App shell, stage pill dropdown, workspace editor, attachment library
  db/                  # Drizzle schema, SQLite (WAL + FTS5) handle, migrations
  lib/
    attachments/       # PDF library storage, page counting, and pdf-lib merging
    auth/              # Optional local password and reverse-proxy header auth
    drafting/          # Multi-volume generator, citation validator, retry/batching
    export/            # Markdown, CSV/MD matrix, themed HTML, and Chromium PDF export
    intake/            # URL fetcher, PDF/DOCX/XLSX parser, chunked requirement extractor
    llm/               # Provider-agnostic LLM adapters (OpenAI-compatible, Anthropic, Gemini)
    scoring/           # Strict fact-grounded requirement matcher
deploy/
  browser-fetcher/     # Optional SSRF-guarded Playwright sidecar (/fetch and /pdf)
  tailscale-serve.json # Optional Tailscale HTTPS serve config
```

## Draft and submission safeguards

- **Regeneration** preserves manual edits and imported sections. Sections outside the new outline remain available as excluded items. A failed generation leaves the previous draft intact.
- **Original PDFs** stay separate from the editable text. A new text-based PDF can populate an empty draft. Check the original for layout, tables and images.
- **Review** open issues before submitting. The server checks the final PDF against the recorded page limit, counting all pages in the requested file. Confirm any volume exemptions with the issuer.
- **Model settings** reuse a stored key only for the same provider and base URL. Changing endpoints requires supplying the intended credentials.
- **Board order** within a lane is stored in the current browser. Stage changes are shared through the database.

## Known limitations

- **Desktop-first:** Designed for laptop and desktop screens rather than phones.
- **Single workspace:** Built for one team sharing one Master Profile and one password or proxy identity.
- **English interface:** UI copy and default templates are in English.
- **Single instance per database:** Run one app container per SQLite file.
- **Login-gated portals:** Automated URL fetching refuses to bypass logins, CAPTCHAs, or anti-bot walls; upload the downloaded solicitation PDF/DOCX/XLSX in the **Source** tab instead.

## Inspiration

Loosely inspired by [AienTech/dossier](https://github.com/AienTech/dossier), adapted from job applications to RFP qualification, traceability matrices, and multi-volume proposal drafting.

## License

[Elastic License 2.0 (ELv2)](LICENSE) — free to use, modify, and self-host, but you may not provide this software to third parties as a hosted or managed service.
