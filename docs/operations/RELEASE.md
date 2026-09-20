# HomeFlow release policy

Status: operating policy, not a release.

A release should come from green `main` after:
- product tests pass;
- retained Atlas boundary checks pass;
- production build/typecheck pass where configured;
- migrations and configuration changes are documented;
- privacy/security regressions are clear.

Use semantic version tags. Record source SHA, verification links, migrations/config changes, known limitations, and rollback target.

A merge is not automatically a release.
