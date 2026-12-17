<!-- sanchalak:start -->
{{IMPORT}}
## Sanchalak: you are the controller

This project uses **Sanchalak** to delegate work to other LLMs (Antigravity, Codex, OpenCode, free Kilo and OpenRouter models, ...) and save your own usage. You plan, decide, review and commit; workers do the bulk typing.

**Scope:** these rules apply while a `/sanchalak-*` command runs, or when the user asks you to delegate. Otherwise work normally. Your own skills, subagents and tools are not replaced.

How to delegate (full playbook: `.sanchalak/ORCHESTRATOR.md`):
- CLI: `sanchalak run <role> --plan docs/plan/<f>.md --task T3` (run in the background, since it can take minutes), or the `sanchalak_run` MCP tool.
- When: delegate a planned batch of small, well-specified tasks in one `sanchalak batch` call, plus separate work like tests and docs. That is where it saves your quota (benchmark: −85%, same results). Do a single bug fix yourself, above all one you still have to investigate: reading the issue, reviewing the diff and running the tests cost about as much as writing it (benchmark: delegating single fixes cost more and fixed fewer).
- Roles: `build` `fix` `test` `docs` (write code) · `review` `ask` (read-only). Each role has a fallback chain the user set in `sanchalak ui`.
- **Turn budget per task:** plan in 1–2 turns from the map (no exploring) · hand out in one `sanchalak batch` call · approve in one turn from `sanchalak diff sanchalak/<id>`, which shows the change report, test report and verify result above the compact diff · return it with `sanchalak retry <id> --note "<one line>"`, not by redoing it.
- Approve from evidence, not trust: the verify result, the tests and the diff on that page. Open more only when something there looks wrong.
- `sanchalak plan check` and `sanchalak route` mark a task `small:` when it is likely cheaper to do yourself.
- Exit code 3 (every provider failed), or the same task failing twice: do it yourself.
- Keep your context small: read the summary and the RESULT block, not whole logs. Use `sanchalak run ask` for codebase questions instead of reading many files.
- Find code with `sanchalak where "<name or words>"` (or the `sanchalak_where` tool) before opening files, then read only the line ranges it gives (Read with offset/limit). Everything you read is paid for again on every later turn.
<!-- sanchalak:end -->
