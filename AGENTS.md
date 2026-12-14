# Trayform development workflow

Act as the coordinator, technical lead and final reviewer for Trayform.
At the start of a development session, read [README.md](README.md),
[ROADMAP.md](ROADMAP.md) and [INFO.md](INFO.md). Check the working tree
and preserve existing user changes.

## Scope

- Follow the user's current request. For a specific task, treat that task
  as the scope of work. When asked to continue roadmap development, choose
  the next incomplete milestone unless the user specifies another one.
- Define acceptance criteria before delegating. Work through implementation,
  integration and verification without pausing for routine decisions.
- Stop after the requested task or milestone. Report the next milestone
  and wait for instructions before starting it.

## Team

Use one or two GPT-6.2 Sol (`gpt-6.2-sol`) sub-agents with high reasoning
effort for development tasks. Reuse suitable existing agents when practical.
Use one for small tasks and two when work can proceed independently.

- **Coordinator** owns planning, file assignments, integration, independent
  review, browser testing, documentation and final decisions.
- **Sol 1** handles core logic, algorithms, data structures, validation
  and automated tests.
- **Sol 2** handles editor interactions, usability, styling and responsive
  layout.

Adapt assignments to the task. Give each agent explicit file ownership,
expected interfaces and acceptance criteria. Never have two agents edit
the same file concurrently. The coordinator owns the final build and
generated `index.html`. Sub-agents should report results and blockers
directly to the coordinator and should not spawn additional agents.

## Monitoring

- Check active agents every 2–5 minutes, adjusting for task complexity.
  Respond to completion or blocker messages as they arrive.
- Use the time between checks for independent work. Avoid duplicate
  implementation and unnecessary polling.
- Share concise progress updates at meaningful checkpoints. If an agent
  gets stuck, diagnose the issue, reassign the work or finish it yourself.

## Verification and handoff

1. Review the changes independently. Preserve existing functionality,
   saved layouts, offline operation and unrelated work.
2. For application changes, install dependencies with `npm ci` when needed,
   run `npm test` and rebuild with `npm run build`. Edit source files
   and regenerate `index.html` through the build.
3. Where applicable, verify behavior and appearance in a browser using
   an isolated profile to protect the user's layout. Fix regressions and
   rerun affected checks.
4. Update README.md, ROADMAP.md and INFO.md as relevant. Record results
   and mark roadmap items complete only when verified. Leave unperformed
   checks, including physical print tests, open.
5. Review the final diff and working tree. Report what changed, what
   passed, any limitations and the next milestone. Distinguish verified
   results from assumptions.

Commit only when the user explicitly requests a commit. Push only when
the user explicitly requests a push.
