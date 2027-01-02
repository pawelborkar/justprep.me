# Prepin Project Memory & Conventions

## Git Conventions
- Always create new feature branches from `main` using the numbered format: `feature/<number>-<short-description>` (e.g., `feature/001-pomodoro-embed-timer`, `feature/002-...`), incrementing `<number>` sequentially (zero-padded 3 digits).
- Use Conventional Commits (`feat(scope): ...`, `fix(scope): ...`, `refactor(scope): ...`, `test(scope): ...`, `docs(scope): ...`, `chore(scope): ...`).
- Keep commits atomic: each commit should represent a single logical change with a clear purpose, ordered by dependency so the repo stays buildable and coherent.
- Stage files explicitly by path (never blindly `git add -A` or `git add .`); review `git status` and avoid committing unused/dead files, secrets, or unrelated edits.
- Write concise, imperative commit subjects (≤ 72 chars) explaining *what* changed, with optional body lines explaining *why* when non-obvious.
- Run relevant verification (`bun run check` / `bun run test`) before concluding a commit series, and never bypass hooks (`--no-verify`) or force-push shared branches.
