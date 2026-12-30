# Benchmark: pilot (2026-11-13) and B2 (2026-11-15)

**Not a general claim yet:** the pilot is one small Node library, six tasks, one run per condition; [B2](#b2-bigger-tasks-2026-11-15) is five bigger tasks, three runs per condition. The full benchmark (three repos, three stacks, three runs each) is still to come. The raw data is in [`bench/results/`](../bench/results/), and anyone can rerun it with [`bench/run.mjs`](../bench/run.mjs).

## Setup

- **Tasks:** [`bench/pilot/plan.md`](../bench/pilot/plan.md). Six tasks in a small ES-module library: slugify, a duration parser, an LRU cache, a pagination bug fix, and two tasks that build on earlier ones. Four are independent and two depend on earlier tasks.
- **Scoring:** hidden tests that neither Claude nor the workers see, written before the run (`node bench/run.mjs check` proves each fails on the starting code and passes with the reference solution).
- **A, Claude alone:** Claude Code does each task itself, one call per task.
- **C, Claude + Sanchalak:** Claude Code is the controller and runs `/sanchalak-run` on the same fixed plan. Workers do the tasks in parallel worktrees, and Claude reviews, merges and runs the final verify.
- **Measured** with `claude -p --output-format json`, which reports tokens and an equivalent cost per call.
- **Versions:** Claude Code 2.1.317 (Sonnet); workers Antigravity CLI 1.5.8 and OpenCode 2.0.32 (free model); Sanchalak at this commit.

## Results

| Claude (Sonnet) | A: Claude alone | C: Claude + Sanchalak | Change |
|---|---|---|---|
| Equivalent cost | $0.625 | **$0.272** | **−56%** |
| Output tokens | 9,932 | **2,060** | **−79%** |
| Cache read | 1,276,765 | **352,365** | **−72%** |
| Cache write | 99,529 | **5,645** | **−94%** |
| Wall-clock | **107 s** | 623 s | 5.8× slower |
| Hidden tests passed | 6/6 | 6/6 | same |
| Human interventions | 0 | 0 | |

**In C, the workers did the coding:**
- **Antigravity:** T1, T3 and T4.
- **OpenCode (free):** T2, T5 and T6. Antigravity hit its quota on T5, and Sanchalak moved the task to OpenCode on its own.

Five of six tasks were accepted on the first try. Worker tokens totalled 669k, on plans that cost nothing extra here. The final independent review found no free reviewer available (two timeouts, one 503), so Claude reviewed the diffs itself.

## After the speed fixes (same day, same plan)

The first C run spent its time in two places: **agy took up to 299 s on a small task** that OpenCode's free model did in 35 s, and **185 s went to dead free reviewers** (two timeouts and a 503). Four changes followed:
1. **Speed-aware routing:** for small tasks, Sanchalak's measured run times now order the workers: fastest *and* reliable first. In this history, OpenCode ~38 s vs agy ~253 s on `build`. Big tasks keep the order you chose.
2. **Batch spreads a wave** by expected finish time, with at most 2 tasks per provider.
3. **`/sanchalak-run` skips the extra end-of-plan review** when every task passed its checks the first time (risky work is still reviewed per task).
4. **A free route that times out twice cools down,** so the next call doesn't wait on it again.

| C: Claude + Sanchalak | First run | After the fixes | **Codex back** | A: Claude alone |
|---|---|---|---|---|
| Wall-clock | 623 s | 137 s | **151 s** | 107 s |
| Claude cost | $0.272 | $0.276 | **$0.293** | $0.625 |
| Hidden tests | 6/6 | 6/6 | **6/6** | 6/6 |
| Workers | agy ×3, OpenCode ×3 (+ agy quota hit) | OpenCode ×6 | **OpenCode ×3, Codex ×3** (agy quota hit, Codex took over) | — |

**Read with care:**
- **"After the fixes"** ran with agy and Codex both out of quota, so OpenCode did everything.
- **"Codex back"** ran after the cold-start fix, with Codex on a fresh account. Codex had no history yet, so it counted as average, got real work (three tasks in 26–47 s), and the wave was split between two fast providers.
- **The speed gain held either way:** 137–151 s against 623 s.
- **The Claude saving held at 53–56%,** with 6/6 every time.
- **On tasks this small, Claude alone is still about 1.4× faster.**
- **Not measured in these runs:** Codex and OpenCode token counts weren't captured yet, so the workers' share is known only for agy. Sanchalak now reads them (Codex `--json` events, OpenCode `session export`), so the next run will include them.

## What it means

- **Claude quota: the claim holds on this pilot.** Claude spent 56% less (72% fewer tokens), and the result was equally correct. Most of the saving is Claude Code's fixed overhead: each call reads about 150–235k tokens of its own context, and A made six calls where C made one.
- **Time: close, after the speed fixes.** The first run was 5.8× slower than Claude alone. After routing small tasks to the fastest reliable worker and skipping dead reviewers, it was 1.3–1.4× slower (137–151 s vs 107 s) in two runs with different workers available. On small tasks, expect Sanchalak to save quota, not minutes.
- **Quality held,** and the work was checked rather than assumed: every task passed verify, and Sanchalak proved each regression test against the original code.

## B2: bigger tasks (2026-11-15)

The second suite ([`bench/b2`](../bench/b2/)): five multi-file tasks on a bookshop library: a cart with stock rules, a discount engine, a CSV import with an error report, an order state machine, and checkout totals that need the cart and the discounts. The hidden tests were written from the plan before any run, and `node bench/run.mjs check --suite b2` proves each task fails on the starting code and passes with the reference solution.

**Three runs of each condition, alternating A and C.** Claude Code 2.1.317 (Sonnet). C runs `/sanchalak-run`, which makes one `sanchalak batch --all` call with priority `speed`. Workers: Codex CLI 0.166.0, Antigravity CLI 1.5.9 and OpenCode (free model); NVIDIA NIM and OpenRouter (free) were enabled too.

| B2, median of 3 | A: Claude alone | C: Claude + Sanchalak | Change |
|---|---|---|---|
| Wall-clock | 150 s (147, 150, 150) | **131 s** (122, 131, 145) | **13% faster** |
| Claude cost (equivalent) | $0.753 | **$0.091** | **−88%** |
| Claude output tokens | 20,711 | **413** | −98% |
| Claude cache read | 1,045,039 | **152,134** | −85% |
| Hidden tests passed | 14/15 (T3 missed once) | **15/15** | |
| Worker tokens | — | 703k–908k per run | free and subscription routes |

**Who did the work in C:**
- Each task started as a race between two workers: Codex against Antigravity (T1, T2, T5) or OpenCode (T4); T3 went straight to Codex.
- **Codex won all 15 tasks.** The other attempt was stopped 1–2 s later each time (e.g. agy 68 s against Codex 67 s).
- NVIDIA and OpenRouter weren't started: their recent work had failed verify or timed out, so routing ranked them after the reliable workers.
- So these numbers measure Codex with Sanchalak around it. With another set of workers they will differ.

**Read with care:**
- **Time:** C was faster in every run, but by 5–28 s. Claude alone spends only 19–40 s per task here, so the gain comes from running tasks in parallel, not from faster workers.
- **Claude quota:** the saving is larger than in the pilot (−88% against −56%) because the controller makes one call: it reads the plan, starts the batch, and reads one summary. Most of A's cost is Claude Code's own context, read again on each of its five calls.
- **Quality:** A's one miss was T3 (the CSV import) in its second run. In C, every task passed verify, its acceptance checks and verify on the merged code before it was merged.
- **Three runs per condition** on one machine and one day. The spread is shown; it is not a general claim.

**How B2 got here.** The first B2 run (2026-11-14, before these changes) was 1.9× slower than Claude alone (285 s against 149 s) and passed 4/5: a rule in our plan contradicted another, and Sanchalak reported that task done. The fixes that followed are in the [changelog](../CHANGELOG.md):
- `plan check` warns about contradicting rules;
- workers are held to the Design notes' exact values and edge cases;
- Sanchalak merges, runs the whole plan by its dependencies (`batch --all`), and marks tasks done;
- slow tasks get a second attempt on the fastest idle worker;
- reviews run off the critical path;
- routing counts work that fails verify as a failure.

Raw data: `bench/results/2026-11-15T09-*-b2-*.json`.

## Not yet shown

- Tasks big enough that Claude alone takes minutes each (B2's took 19–40 s).
- A run where several worker models win tasks, not only Codex.
- Other stacks (Python, PHP).
- Condition B (Sanchalak one task at a time).

## How the run went

Two earlier attempts at C stopped because of the harness, not Sanchalak:
- The temporary repository had no git identity, so every merge failed. Claude asked instead of guessing, which was correct. The harness now sets an identity, as any real project has.
- The second attempt is the one that showed what was going on: the harness now records any tool call Claude was refused.

Both are excluded. A dry run before the pilot also found and fixed a Sanchalak bug: the export check held a task to other tasks' exports.

## B2 again, with the workers' cost (2026-12-14)

Same suite, three runs of each condition. Claude Code 2.1.316 (Sonnet), `--priority speed`. New this time: the workers' cost at list prices, so the total can be compared, not only Claude's share. Codex is priced at $1.25 / $10 per million tokens, and its cached input (82–85% of its input here) at $0.125.

| B2, median of 3 | A: Claude alone | C: Claude + Sanchalak | Change |
|---|---|---|---|
| Claude cost | $0.712 (0.838, 0.708, 0.712) | **$0.110** (0.110, 0.112, 0.110) | **−85%** |
| Workers at list prices | — | $0.382 (0.450, 0.355, 0.382) | |
| **Total** | $0.712 | **$0.492** (0.560, 0.467, 0.492) | **−31%** |
| Wall-clock | **126 s** (131, 122, 126) | 134 s (129, 142, 134) | 6% slower |
| Hidden tests passed | 15/15 | 15/15 | same |
| Worker tasks accepted on the first pass | — | 11 of 15 | |

**Read with care:**
- **Codex did the work again** (all 15 tasks). Antigravity, OpenCode and free models raced some tasks and were stopped; free routes cost nothing, and the stopped Antigravity attempts reported no tokens, so they aren't in the worker cost.
- **List prices, not what you pay:** on a ChatGPT or Claude subscription, both sides come out of plan limits instead.
- **Without the cached rate,** Codex's tokens priced as full input came to $1.05–1.27 per run, more than Claude alone. Sanchalak's ledger now prices cached input separately.
- **Three earlier C runs that day were invalid** and aren't counted: after the rename, the benchmark still asked for the old `/conduct-run` command, so Claude did the work itself. The runner is fixed.

## B2 with every worker counted (2026-12-17)

Three C runs, `--priority balanced`, after Sanchalak started counting Antigravity's cached input and logging review calls. A is the 2026-12-14 Claude-alone runs (not rerun).

| B2, median of 3 | A: Claude alone | C: Claude + Sanchalak | Change |
|---|---|---|---|
| Claude cost | $0.712 | **$0.109** (0.109, 0.110, 0.109) | **−85%** |
| Workers at list prices, reviews included | — | $0.590 (0.590, 0.568, 0.618) | |
| **Total** | $0.712 | **$0.699** (0.699, 0.678, 0.727) | **−2%, about even** |
| Wall-clock | **126 s** | 214 s (213, 232, 214) | 70% slower |
| Hidden tests passed | 15/15 | 15/15 | same |

**Read with care:**
- **The −31% of 2026-12-14 understated the cost:** Antigravity's attempts and the review calls weren't counted then. Counted, Antigravity is about 65% of worker cost here (builds $0.25–0.30, reviews $0.11–0.13 per run); Codex about $0.20; OpenCode is free.
- **Balanced priority races Antigravity on tasks Codex would have finished alone**, and a risky-looking file name (`checkout`) sent T5 to review. Both add cost without changing the result on this suite.
- **So on list prices the team saves Claude's quota, not money,** on this suite and setup. On subscriptions (ChatGPT for Codex, Google for Antigravity) the workers' share comes out of those plans instead.
- One small suite on one repo: a check on the claim, not proof of it.

## Real-repo fixes: zod and es-toolkit (2026-12-14/15)

Seven merged pull requests from [zod](https://github.com/colinhacks/zod) and [es-toolkit](https://github.com/toss/es-toolkit), each given to Claude Code (Sonnet) as its issue text, and scored by the pull request's own tests (`bench/oss`). One run per setup, so each pass or fail is a single sample.

| 7 single-issue fixes | Claude alone | Claude + Sanchalak (its rules decide) | Claude + Sanchalak (delegation required) |
|---|---|---|---|
| Passed | **4/7** | **4/7** | 2/7 |
| Claude cost | **$1.55** | $1.64 | $2.20 |
| Workers at list prices | — | $0 (nothing delegated) | $3.73 |
| Total | **$1.55** | $1.64 | $5.93 |

**What it shows:**
- **On single fixes in a large repo, delegating loses.** Claude still has to read the issue, review the diff and run the tests, which costs about as much as writing the fix. Workers needed second attempts on 3 of 6 tasks and missed parts of 2 fixes Claude alone got right.
- **Sanchalak's own rules made the right call:** left to choose, Claude kept all 7 fixes and matched Claude alone, at 5% more Claude usage.
- So the B2 saving comes from a planned batch of tasks, where one controller turn covers many worker tasks. A single fix has nothing to spread the controller's cost over.

**Read with care:**
- The machine was heavily loaded during the delegated run (load average up to 27), and two tasks timed out.
- Sanchalak's verify command for these repos (`pnpm run lint && pnpm run test`) couldn't run because `pnpm` isn't installed here, so workers worked without a passing check, and Claude ran the tests itself.
- Antigravity is priced at Codex's list price; its real price may differ. The raw data is local (`bench/local/oss/`).

## Packet on vs off, workers alone (2026-12-17)

`node bench/oss/run.mjs W --provider codex-cli --setting packet=true|false`: no controller. Codex gets the issue text and the source files the real fix changed (what a plan would name), so the packet has files to pack: 1.3k–7.9k characters of code on top of a 5.8k–9.7k prompt. Seven real-repo fixes (es-toolkit, zod), two rounds per arm, scored by the hidden tests.

| Codex alone, 14 runs per arm | Packet on | Packet off |
|---|---|---|
| Hidden tests passed | **2 of 14** | **6 of 14** |
| Worker cost, list price, per round of 7 | $0.51 and $0.67 (one more run of $1.90 left out) | $0.75 and $0.84 |
| Median time per task | 60 s | 99 s |

**Read with care:**
- **With the packet, Codex stopped sooner and fixed less.** It never passed a task the packet-off arm failed in both rounds: on es-toolkit-2180, -2201, zod-6660 and -6738, off passed once and on never did. zod-6738 with the packet broke 49 of 111 existing tests, both rounds.
- About 26% cheaper per run, but more than twice as expensive per passing fix.
- The packet text tells the worker to start from it and open other code "only when it isn't enough"; on a real repo that reads as "you have what you need".
- 14 runs per arm is small (2 vs 6 is not significant on its own), but every task went the same way or tied. Codex marked every run PARTIAL, because its sandbox couldn't run these repos' tests.

**Reworded, and retested side by side (same afternoon).** The packet heading now says it is "a head start, not the whole picture" and asks for callers, related code and tests as usual. Both arms reran together, two rounds each, two Codex runs at a time:

| Codex alone, 14 runs per arm | Packet on, new wording | Packet off, rerun |
|---|---|---|
| Hidden tests passed | **1 of 14** | **3 of 14** |
| Worker cost per round of 7 | $0.67 and $0.64 | $0.59 and $0.89 |

- **All four arms together: packet on 3 of 28, packet off 9 of 28.** The new wording didn't help (1 vs 2 of 14 before).
- Packet off also varied between morning and afternoon (6, then 3 of 14), so single arms are noisy; the gap held in both pairs.
- es-toolkit-2180 "timeout" is the worker's code hanging the tests (0 of 23 existing tests finished), not the machine: it happened in both packet-on rounds and once with the packet off.

## B2 after the cost-aware spread (2026-12-17, evening)

Three C runs, `--priority balanced`, after a batch started sending overflow to a cheap reliable route (deb062e). A is the 2026-12-14 Claude-alone runs.

| B2 | Run 1 | Run 2 | Run 3 | A: Claude alone |
|---|---|---|---|---|
| Claude cost | $0.208 | $0.112 | $0.121 | $0.712 |
| Workers at list prices | $0.582 | $0.488 | $0.387 | — |
| Total | $0.790 | $0.600 | $0.508 | $0.712 |
| Wall-clock | 230 s | 246 s | 365 s | 126 s |
| Hidden tests | 5/5 | 5/5 | 4/5 | 15/15 (3 runs) |
| Workers | Codex 3, Antigravity 1, OpenCode 1 | Codex 2, Antigravity 2, OpenCode 1 | OpenCode 3, Antigravity 2 | — |

**What it shows:**
- **The change didn't move T3 off Antigravity.** OpenCode (free) passes only 3 of 8 large build tasks in the usage history, so it isn't counted as reliable, and the cheap set was empty. The spread can only save when a cheap route is also reliable.
- **Codex's ChatGPT quota ran out during run 2.** T5 fell back to Antigravity, and in run 3 OpenCode and AgentRouter took over; T2 on OpenCode failed a hidden test. The cheaper totals in runs 2–3 come from free workers, not from a better choice, and run 3 lost quality.
- **So the binding limits are the workers' own:** one reliable cheap worker (Codex), with a plan quota, and no reliable free worker for larger tasks. Routing can't save more than that allows.

## B2 without Codex (2026-12-17, night)

Codex's quota was on cooldown, so the batch used OpenCode (free), Antigravity and AgentRouter. Three C runs, `--priority balanced`, with the waiting spread (364aa76). A is the 2026-12-14 Claude-alone runs.

| B2 | Run 1 | Run 2 | Run 3 | Median | A: Claude alone |
|---|---|---|---|---|---|
| Claude cost | $0.200 | $0.111 | $0.118 | **$0.118 (−83%)** | $0.712 |
| Workers at list prices | $0.430 | $0.383 | $0.484 | $0.430 | — |
| Total | $0.630 | $0.494 | $0.602 | **$0.602 (−15%)** | $0.712 |
| Wall-clock | 359 s | 334 s | 349 s | 349 s (2.8× slower) | 126 s |
| Hidden tests | 5/5 | 5/5 | 5/5 | **15/15** | 15/15 |

Every run: OpenCode did T1, T2 and T4, Antigravity T3 and T5. AgentRouter failed T2 first in two runs and OpenCode took it over.

**Read with care:**
- **The cheapest B2 so far with no quality loss,** because OpenCode's free models carried three of five tasks. Earlier today, in a run where Codex ran out mid-way, OpenCode failed a hidden test on T2, so this is three good runs, not proof.
- **Slower:** Antigravity takes one task at a time, and the free models are slower than Codex.
- **T5's review never ran:** every reviewer failed in all three runs (Codex on cooldown; the others failed). Its cost isn't in these totals, and T5 (checkout) merged on its tests alone.

## B2 after the review fix (2026-12-24)

Codex still on cooldown and AgentRouter turned off. Three C runs, `--priority balanced`, after b76b39e (dead reviewers last, 3 tries, an unknown-family free route as a last resort). Another project was using Sanchalak on this machine at the same time, which shared the workers' quotas: Antigravity hit its quota in run 1.

| B2 | Run 1 | Run 2 | Run 3 | A: Claude alone |
|---|---|---|---|---|
| Claude cost | $0.217 | $0.121 | $0.316 | $0.712 |
| Workers | $0 (all free) | $0 | $0 | — |
| Total | $0.217 | $0.121 | $0.316 | $0.712 |
| Wall-clock | 552 s | 489 s | 168 s | 126 s |
| Hidden tests | 5/5 | 5/5 | 4/5 | 15/15 (3 runs) |
| Who built | OpenCode 5 | OpenCode 5 | OpenCode 2, Claude 3 | — |
| T5 review | every reviewer failed | **ran (Kilo, unknown family): 2 findings** | none (Claude built T5) | — |

**What it shows:**
- **The review fix works when a free reviewer answers:** in run 2 Kilo reviewed T5 as the last resort and raised two low-confidence findings (one a real gap in the plan). In run 1 Kilo timed out and OpenRouter's key was refused (401, as on every call since 2026-11-17), so T5 again merged unreviewed.
- **With only free workers left, the team is cheap but unsteady:** OpenCode built 12 of 15 tasks at no cost. In run 3 every worker was rate-limited or returning 503, so Claude wrote T3–T5 itself, and its T3 failed a hidden test.
- **Reliability, not routing, is now the limit:** Codex is out until 2027-01-07, Antigravity shares its quota with your other work, and the free reviewers fail often.

## B2 with the reviewer retry (2026-12-24, six runs)

Codex still on cooldown, AgentRouter and OpenRouter turned off. Three C runs before d0872b5 (a reviewer that hit a one-off 503 or timeout gets one more try) and three after it, `--priority balanced`. Nothing else was using Sanchalak on this machine. A is the 2026-12-14 Claude-alone runs.

| B2 | Before the retry (3 runs) | After the retry (3 runs) | Median of 6 | A: Claude alone |
|---|---|---|---|---|
| Claude cost | $0.201, 0.113, 0.111 | $0.200, 0.113, 0.125 | **$0.119 (−83%)** | $0.712 |
| Workers at list prices | $0.288, 0.310, 0.279 | $0.287, 0.334, 0.270 | $0.288 | — |
| Total | $0.489, 0.423, 0.390 | $0.487, 0.447, 0.395 | **$0.435 (−39%)** | $0.712 |
| Wall-clock | 525, 525, 520 s | 245, 512, 484 s | 516 s (4.1× slower) | 126 s |
| Hidden tests | 15/15 | 15/15 | **30/30** | 15/15 |
| T5 reviewed | 2 of 3 | 3 of 3 | 5 of 6 | — |

Every run: OpenCode (free) did T1, T2 and T4, Antigravity T3 and T5.

**What it shows:**
- **Cheapest steady result so far:** 30 of 30 hidden tests and about 39% less in total, because free OpenCode carried three tasks. Antigravity's two tasks are the whole worker cost.
- **Reviews now land:** freemodel or Kilo reviewed T5 in 5 of 6 runs. The one miss (freemodel timed out, then Kilo returned 503) is the case the retry covers; the retry itself never fired in the three runs after it, so it is untested live.
- **Kilo's reviews are weak:** it picks a different free model each time, approved with 0 findings three times, and twice flagged the plan's own free-shipping rule as a bug.
- **Slow:** about 4× Claude alone. Antigravity takes one task at a time, and freemodel's review often times out (2 of 3 runs after the retry) before Kilo takes over.

## B2 after the reviewer reorder (2026-12-29)

Three C runs, `--priority balanced`, after 5249edc: a reviewer that failed most of its recent reviews (freemodel, 1 of 15) goes after the others, so its 300 s hangs no longer hold up T5. Codex still on cooldown. A is the 2026-12-14 Claude-alone runs.

| B2 | Run 1 | Run 2 | Run 3 | Median | A: Claude alone |
|---|---|---|---|---|---|
| Claude cost | $0.202 | $0.118 | $0.112 | **$0.118 (−83%)** | $0.712 |
| Workers at list prices | $0.131 | $0.125 | $0.111 | $0.125 | — |
| Total | $0.333 | $0.243 | $0.223 | **$0.243 (−66%)** | $0.712 |
| Wall-clock | 342 s | 214 s | 225 s | **225 s (1.8× slower)** | 126 s |
| Hidden tests | 5/5 | 5/5 | 5/5 | **15/15** | 15/15 |
| T5 review | Kilo, first try | Kilo, first try | Kilo, first try | | — |

Every run: OpenCode (free) built four tasks, Antigravity one.

**What it shows:**
- **The slowdown was the review:** with freemodel last, Kilo answered in about 20 s each time and the median fell from 516 s to 225 s.
- **Cheapest B2 so far,** but partly luck: OpenCode took four tasks this time (three before), so Antigravity's share fell. Expect the total to move between these runs and the six before them (−39%).
- **Kilo's reviews are still shallow:** three approvals with 0 findings. Run 1's extra time was one OpenCode task that took 256 s.
