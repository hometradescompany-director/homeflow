# Contributing to HomeFlow

Keep HomeFlow a product, not a second Atlas.

- HomeFlow owns its local product/domain state.
- Atlas-facing changes must use the existing adapters/contracts.
- Do not leak raw identity or private property data across the boundary.
- Keep observation, evidence, consent, authority, and execution semantically separate.
- Prefer small PRs with focused regression tests.
- Run the retained contract boundary workflow and relevant product tests before merge.
- A passing local assumption is not evidence that Atlas accepts the wire shape; use the vendored/current contract tests.

Normal changes should arrive by pull request, not direct main pushes.
