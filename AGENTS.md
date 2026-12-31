# RFP Manager

## On-demand validation

Run [the validation loop](docs/validation.md) only when the user explicitly asks for validation, e.g. “validation 해줘”, “RFP 검증 돌려줘”, or “다 고쳐졌는지 확인해”. Never schedule it or start it on version completion, build, commit, push or release alone. A question about the rules does not trigger a run.

For a full run, launch independent LLM reviewers in parallel, cover all 71 checks, then cross-check findings before reporting. Respect narrower requests and explicit limits on delegation. Validation alone authorizes inspection only. Keep private evidence and customer-specific reports outside tracked files.
