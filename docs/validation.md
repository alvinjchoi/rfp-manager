# RFP Manager validation

Start only on explicit request as described in [AGENTS.md](../AGENTS.md). Use the requested version or the current workspace by default.

## Parallel review and recheck

1. Capture local HEAD, uncommitted changes, remote HEAD and the running build or observable behavior separately. Identify the bid and reference documents in scope. Create a private, unique run directory under the ignored `data/validation/` directory. Never put client content in a public issue, source file or outside model request.
2. Launch three independent LLM reviewers concurrently for **A** (1–16), **B** (17–26 and 50–57), **C** (27–48). The coordinator owns **D** (49 and 58–71), runs `pnpm test`, `pnpm typecheck`, `pnpm lint`, and compares actual UI, PDF and stored data against reviewer claims. Give each reviewer the scope, this checklist, the same revision and a separate results file. If concurrency is unavailable disclose the gap. Respect the user's scope for targeted runs.
3. Use read-only evidence, in-memory fixtures, mocked providers and print dry runs. Do not edit live records, change credentials, incur charges, print, submit, publish, deploy or push as part of validation. Verify actual claims against solicitation text, addenda and confirmed facts. A passing build alone cannot prove output quality.
4. Exchange ambiguous, contradictory and high-impact findings between reviewers for independent reproduction in parallel. Recheck the affected items and their dependencies after any separately authorized fixes. Stop when results agree or a pass yields no new evidence. Keep unresolved items open and explain the blocker. If the version changes, invalidate affected results.
5. Write one headerless TSV row per check: ID, short label, verdict, evidence with a concrete observation and limitation. Use **확인** (verified), **부분** (incomplete evidence or partial implementation), **미해결** (reproduced failure), **미검증** (no adequate verification). Record the exact artifact, test, measurement or code reference. Never treat missing access, a prior claim, or a skipped check as a pass.
6. Merge the final decisions once per ID. For full runs use `node scripts/validation.mjs "$run"/*.tsv > "$run/report.md"`. Exit 2 means invalid coverage, 1 means open findings, 0 means all verified. For targeted runs report the subset explicitly. Report highest risks first, verdict totals, evidence per number, skipped checks and a private report link. Distinguish application readiness from the actual proposal's readiness. Never declare a submission ready with missing proof, unverified claims, unresolved prices, incomplete responses or unmet instructions.

## A · Proposal and PDF

1. Compare structure and styling to previous approved submissions.
2. Read each answer against the solicitation and amendments. Flag boilerplate, missing commitments, contradicted instructions and unsupported claims.
3. Exercise a hundreds-of-pages fixture with evidence appendices. Check omissions, ordering and truncation.
4. Compare response depth, pricing and coverage with reference bids and the actual scoring rubric.
5. Exercise small, medium and large generation. Regenerate large to small and check stored sections for leftovers.
6. Compare inferred size and actual PDF lengths to the source, including any volume-specific caps and exclusions.
7. Distinguish target length from explicit limits, including unspecified limits.
8. Assess whether preliminary designs support scored criteria. Report unknown impact honestly.
9. Inspect every rendered page, including tables, diagrams, headings, whitespace, clipping and Markdown. Check draft versus submission, price placeholders, internal directions and final export blocking.
10. Compare the standalone cover to a professional reference.
11. Verify configured logo loads in the editor and rendered PDF.
12. Separate the cover from the opening narrative.
13. Compare cover hierarchy to the selected prior technical proposal.
14. Exclude duplicate contents from the cover.
15. Compare current web and exported covers, including stale-version behavior.
16. Compare every printed contents number with its heading destination. Check that internal gap counts never appear in contents.

## B · Intake and matching

17. Follow a single link through creation into the draft editor.
18. Compare extracted bid deadlines, times and time zones with originals.
19. Distinguish unprocessed, failed, empty and poor matches.
20. Count matches and verify the supporting profile facts.
21. Test single bids, directory pages, long sources, amendments and conditional requirements.
22. Distinguish real model assessments from fallback or keyword matches.
23. Check blocked sources, browser fallback and failure reporting.
24. Read the actual requirement titles, explanations and evidence in What they ask for.
25. Compare extraction to Dossier on equivalent input where available.
26. Check completeness and freshness across previously imported opportunities.

## C · Workspace and documents

27. Compare sidebar structure and navigation to Dossier.
28. Verify two-line title and subtitle on long list entries.
29. Check the progress ring numerator and denominator against records.
30. Inspect next steps for brevity and actionability.
31. Open list rows and board cards into the full workspace.
32. Check Fit visibility and access at desktop and mobile widths.
33. Verify Proposal and Notes have separate functions.
34. Confirm the internal notes label is unambiguous.
35. Verify inline requirement management with no redundant tab.
36. Compare paper editor and controls against Dossier.
37. Check edit, regenerate, ask without mutation, omit, reorder and undo using isolated fixtures.
38. Reload to check section order and exclusions.
39. Check stage menu, selected value, keyboard dismissal and outside click.
40. Check independent scrolling of analysis and document panes.
41. Expand and collapse the sidebar on a detail route.
42. Check board lanes, collapse, drag, stage persistence and within-lane ordering after reload.
43. Open the first migrated submitted proposal and its original PDF.
44. Compare stored files against confirmed Drive submissions by bytes or checksum, checking all volumes.
45. Repeat recovery checks for the second submitted proposal.
46. Open the archived original PDF inside the application.
47. Check editable paper view by default and compare completeness to the original pages.
48. Test original, review and final downloads and rejection of incomplete submissions.

## D · Archive

49. Verify the old tracker title, archive parent and preservation of source records.

## B · Model settings

50. Verify supported models and current provider compatibility.
51. Check connection success and failure with the configured provider within authorized scope.
52. Check available credit and project usage only with authorized billing evidence.
53. Distinguish quota, budget and transient rate limits with actionable messages.
54. Change provider and test stale model names, including delayed fetch responses.
55. Check model fetching, completeness and manual fallback.
56. Verify searchable model picker and keyboard behavior.
57. Distinguish stored and tested credentials. Invalidate stale success after configuration changes.

## D · Operations and printing

58. Verify Docker services and requested browser profile.
59. Verify private network scope and local bindings.
60. Verify the intended private hostname and HTTPS response.
61. Inspect the three-letter favicon at pinned-tab size.
62. Check Git history, tracked assets, authentication and credential destination binding without exposing secrets.
63. Compare local and published repository state for the intended changes.
64. Check README flow, links and animated demo.
65. Inspect every demo frame for sensitive information.
66. Verify editor and board changes on the intended remote branch.
67. Confirm printer and two-pass workflow with dry runs.
68. Verify whole-stack refeed instructions and blank padding.
69. Check book-style back-page orientation.
70. Simulate odd and even page sequences, including single-page and multi-sheet documents.
71. Verify the saved procedure and double-sided default in the relevant agent environment.
