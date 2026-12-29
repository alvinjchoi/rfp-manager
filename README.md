# RFP Manager

A self-hosted workspace for tracking, evaluating, and drafting responses to Requests for Proposal (RFPs), loosely inspired by [Dossier](https://github.com/AienTech/dossier).

> **Status:** Early planning and scaffolding.

## Concept

Instead of rebuilding every proposal from scratch or letting an LLM invent capabilities, RFP Manager keeps one structured knowledge profile and drafts tailored responses grounded strictly in verified facts:

- **Master Profile:** Capabilities, past performance / case studies, team bios, certifications, security posture, pricing references, and reusable boilerplate answers.
- **RFP Intake & Scoring:** Paste or upload an RFP to extract requirements, deadlines, mandatory eligibility criteria, and a match/gap breakdown before committing to a bid.
- **Fact-Guarded Drafting:** Draft executive summaries, requirement-matrix answers, and proposal sections using only facts in your profile, leaving gaps clearly marked for human review.
- **Pipeline Tracking:** Track every opportunity from Intake → Go/No-Go → Drafting → Review → Submitted → Won/Lost, with due dates and deliverables.
- **Export:** Produce clean PDF, Word, or Markdown proposal packages.
- **Self-Hosted & Model-Agnostic:** Run locally or on your own server with either local models (e.g., Ollama / LM Studio) or bring-your-own API keys.

## Planned Repository Structure

To be decided during architecture design (stack, storage, auth, and export pipeline).

## Inspiration

Loosely inspired by [AienTech/dossier](https://github.com/AienTech/dossier), adapted from job applications to RFP workflows.

## License

[Elastic License 2.0 (ELv2)](LICENSE) — free to use, modify, and self-host, but you may not provide this software to third parties as a hosted or managed service.
