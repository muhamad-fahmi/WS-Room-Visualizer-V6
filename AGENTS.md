## Git Workflow

- Use `main` as the primary development branch.
- Perform all implementation, refactoring, bug fixes,
  and testing directly on `main`.
- Do not create feature branches, worktrees, or pull
  requests unless explicitly requested by the user.
- Preserve existing uncommitted user changes.
- Use incremental commits with descriptive messages.
- Run regression tests before committing.
- Never force push or discard user changes.
- Do not commit API secrets, private datasets,
  customer photographs, or model checkpoints.