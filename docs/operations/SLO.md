# HomeFlow service-level objectives

Status: **targets only** until production telemetry exists.

When measured, track:
- user-facing availability;
- p95/p99 page/API latency;
- authentication failure rate;
- Atlas delivery success/failure/divergence;
- outbox age and retry depth;
- webhook success/replay failure;
- privacy/contract gate failures.

Do not invent reliability percentages before a representative baseline exists. Once targets are adopted, use error budgets to prioritize reliability work.
