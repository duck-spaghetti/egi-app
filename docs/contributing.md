# Contributor conventions

These conventions apply to people and agents. Setup and runtime procedures remain
in the [retained setup guide](archive/app-readme-17998ff.md#setup-and-start) while the
later development-guide ticket consolidates them.

## Design principles

- Performance: measure changed paths and quote numbers; label estimates and their basis.
- DRY: keep one owner for each rule, mapping, query and text; reuse existing modules.
- Modularity: give components one responsibility behind narrow interfaces.
- Human maintainability: make behavior understandable and changeable by a person.
  A file exists for its responsibility; avoid wrappers without a responsibility.
- Documentation: update affected docstrings, module summaries and guides with behavior.

## Working with the existing toolchain

Read pyproject.toml, lockfiles, package.json and check configuration for declared
versions and dependencies. Runtime and build success require their own evidence.
The app uses FastAPI/Jinja2/Uvicorn, PostgreSQL and the configured Python/Node
verification tools. Existing ESLint and browser checks are part of the checkout;
this guide adopts no additional formatter, type checker or test framework.
Use the selected project environment and preserve component-specific conventions.
New tool or dependency choices require the assignment's explicit decision.

Use English for maintained technical/operational documentation, identifiers,
docstrings and commits. Preserve product translations and agreed domain terms.

## Python documentation

Each new or modified function, method and class has a concise responsibility
docstring. Add inputs, outputs, constraints, errors or effects when they clarify
the contract; explain non-obvious reasons. Keep style consistent within its module.
Maintain a short module summary of responsibilities; existing package initializers
explain package boundaries. Create packages for architecture, not solely for prose.
Keep detailed rationale near the code or in one maintained decision record.

Apply this to touched code; legacy gaps are separate work. Update affected guides
and verify relevant failure cases. Native backend claims need the selected backend.
A documentation-only change needs document/link/diff verification, not product suites.

For contribution stages, task boundaries and delivery authority, read the
[development cycle](agents/workflow.md).
