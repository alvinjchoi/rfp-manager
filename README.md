# RFP Manager

A self-hosted workspace for tracking, evaluating, and drafting responses to Requests for Proposal (RFPs), loosely inspired by [Dossier](https://github.com/AienTech/dossier).

> **Status:** v0.1 architecture scaffold complete. Master Profile CRUD, LLM adapters, intake/scoring, and export pipelines are next.

## Concept

Instead of rebuilding every proposal from scratch or letting an LLM invent capabilities, RFP Manager keeps one structured knowledge profile and drafts tailored responses grounded strictly in verified facts:

- **Master Profile:** Capabilities, past performance / case studies, team bios, certifications, security posture, pricing references, and reusable boilerplate answers.
- **RFP Intake & Scoring:** Paste or upload an RFP to extract requirements, deadlines, mandatory eligibility criteria, and a match/gap breakdown before committing to a bid.
- **Fact-Guarded Drafting:** Draft executive summaries, requirement-matrix answers, and proposal sections using only facts in your profile, leaving gaps clearly marked (`[GAP: ...]`) for human review.
- **Pipeline Tracking:** Track every opportunity from Intake → Go/No-Go → Drafting → Review → Submitted → Won/Lost, with due dates and deliverables.
- **Export:** MVP targets Markdown, PDF, and CSV/Markdown requirement matrix (DOCX export planned for v0.2).
- **Self-Hosted & Model-Agnostic:** Run locally or on your own server via Docker with OpenAI-compatible endpoints (Ollama, LM Studio, vLLM, OpenRouter, OpenAI), Anthropic Claude, or Google Gemini.

## Architecture Decisions

- **Stack:** TypeScript full-stack with Next.js (App Router, Tailwind CSS) — single repo, single Docker container.
- **Database:** SQLite (`WAL` + `FTS5`) via `better-sqlite3` and `drizzle-orm`, with uploaded source files on a local data volume.
- **Auth:** Single workspace with optional local password login or trusted reverse-proxy header (`AUTH_MODE=none|local|proxy`).
- **Package Manager:** `pnpm` (pinned via `packageManager` in `package.json`).

## Repository Structure

```text
src/
  app/                 # Next.js App Router pages and API route handlers
    profile/           # Master Profile workspace
    rfps/              # RFP pipeline, intake, scoring, drafting, export
    settings/          # LLM provider and auth settings
    api/health/        # Database + FTS5 health endpoint
  components/          # Shared UI shell and components
  db/                  # Drizzle schema, SQLite (WAL + FTS5) handle, migrations
  lib/
    auth/              # Optional local password / reverse-proxy header auth
    llm/               # Provider-agnostic LLM config and client types
data/                  # Persistent SQLite DB and uploads (Docker volume)
Dockerfile             # Single-container standalone build
docker-compose.yml     # Self-hosted deployment template
```

## Quick Start

### Local Development

```bash
cp .env.example .env.local
pnpm install
pnpm db:migrate
pnpm dev
```

Open `http://localhost:3000` (health check: `http://localhost:3000/api/health`).

### Useful Scripts

```bash
pnpm typecheck    # TypeScript check
pnpm lint         # ESLint
pnpm test         # Vitest unit & SQLite/FTS5 tests
pnpm build        # Production standalone build
pnpm db:generate  # Generate Drizzle SQL migrations from src/db/schema.ts
pnpm db:migrate   # Apply SQL migrations and install FTS5 triggers
```

### Docker Compose

```bash
cp .env.example .env
docker compose up --build -d
```

Optional Tailscale private-tailnet sidecar (serves `https://rfp.<your-tailnet>.ts.net` on port 443 with automatic HTTPS):

```bash
docker compose --profile tailscale up -d
```

## Inspiration

Loosely inspired by [AienTech/dossier](https://github.com/AienTech/dossier), adapted from job applications to RFP workflows.

## License

[Elastic License 2.0 (ELv2)](LICENSE) — free to use, modify, and self-host, but you may not provide this software to third parties as a hosted or managed service.
