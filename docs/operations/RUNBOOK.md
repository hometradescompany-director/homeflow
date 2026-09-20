# HomeFlow operational runbook

## Severity
- SEV-1: private data exposure, destructive corruption, auth failure, or broad outage.
- SEV-2: major workflow/integration failure with bounded impact.
- SEV-3: degraded non-critical behavior with workaround.

## First response
1. Stop further exposure or writes if integrity is uncertain.
2. Identify release/commit and affected tenant/property scope.
3. Preserve logs and evidence without copying sensitive payloads into public channels.
4. Disable the affected integration or roll back when safer than live repair.
5. Verify recovery using the same contract/privacy tests that protect the boundary.

Until a formal on-call rotation exists, repository ownership is the escalation path. That is a staffing constraint, not redundant coverage.
