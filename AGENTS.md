# EGI application instructions

Read the selected checkout's [development guide](README.md) and
[Map environment checks](docs/map-environment-checks.md) for check and preview
operations. Workspace instructions apply when the workspace is available.
The [workspace index](../AGENTS.md) is a reference outside this component checkout.
Keep this component in the `project_egi` workspace so these pointers resolve.

This directory contains the implemented read-only Helpinet/transport preview,
using the user-selected FastAPI/Jinja2/Uvicorn subset. Read [README.md](README.md)
for environment, startup, test commands, runtime files and data limits.

Before task execution, read the approved specification and mapped GitHub issue in
[Project EGI](https://github.com/users/duck-spaghetti/projects/2). Follow the local
[tracker guide](docs/agents/issue-tracker.md), including in isolated Map worktrees.
The explicit 2026-12-18 tracker decision supersedes older operational Linear
references: make no further Linear writes and use the off-Linear history archive.
Earlier efforts are indexed by that tracker guide,
and post-handoff work is in [the P0–P5 plan](../.scratch/post-handoff/plan.md).
Development happens on `dev` of origin `duck-spaghetti/egi-app` (public), following the
workspace development cycle; `main` receives only authorized promotions.

The original clone at `../../personal_projects/egi-app` remains a reference; its
draft `origin/wip` and remote do not identify this app's branch or delivery target.
The preview reads source evidence, not the canonical public directory. Canonical
editorial integration, old CRUD consumers, production deployment and adoption of
other draft dependencies require their own approved scope.

## Commit attribution

No AI attribution in commits, pull requests or issues (no `Co-Authored-By` trailer for
Claude, Codex or another assistant, no "Generated with …" line); see the workspace
[AGENTS.md](../AGENTS.md#commit-attribution).

## Current navigation

Use [workflow](docs/agents/workflow.md) for execution boundaries and
[capability routing](docs/agents/capability-routing.md) for tool selection.
The private workspace checkpoint records the current agreement and evidence.
A documentation worktree is a reference until its changes are integrated.
