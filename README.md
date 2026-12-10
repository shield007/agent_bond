# agent_bond

A team of coding agents on herdr-core, Claude Code by default: a lead plans the work with
you, then coders and testers build each task in parallel from the same spec, reviewers check
the result, and findings go back to be fixed until every review passes.

It is six `hc` templates, a few shell scripts and an optional Herdr panel. There is no daemon
and no state beyond git and a `.bond/` folder in the repo being worked on.

| role       | does                                                                 |
|------------|----------------------------------------------------------------------|
| `lead`     | interviews you, writes the plan and specs, spawns and directs the rest |
| `coder`    | implements one task from its spec                                    |
| `tester`   | writes that task's tests from the spec only, never seeing the code   |
| `reviewer` | runs one review: `spec`, `code`, `security`, or a `/skill` of yours  |
| `researcher` | answers one open question for the plan; may prototype, nothing is merged |
| `polisher` | fixes the reviews' nits in one pass once every task of the round is merged |

## Requirements

- herdr-core (`hc`) and, for tabs and the panel, the Herdr desktop app. Neither is installed
  by the steps below; get them from https://herdr.dev (herdr-core comes with the app).
- Claude Code (`claude`) on the PATH of your interactive shell
- Optionally pi (`pi`), to run a role on another provider or a local model
- `git`, `jq`

## Install

From this repo:

```sh
mkdir -p ~/.config/herdr-core ~/.config/agent_bond ~/.local/bin
ln -s "$PWD/templates" ~/.config/herdr-core/templates
ln -s "$PWD/bond" "$PWD/bond-tab" "$PWD/bond-board" "$PWD/bond-approve" "$PWD/bond-spawn" "$PWD/bond-test" "$PWD/bond-progress" "$PWD/bond-pause" "$PWD/bond-config" "$PWD/bond-tokens" "$PWD/bond-search" "$PWD/bond-stats" ~/.local/bin/
cp config.example ~/.config/agent_bond/config
```

Check it: `hc templates` lists `lead`, `coder`, `tester`, `reviewer`, `researcher` and
`polisher`.

If `~/.config/herdr-core/templates` already exists, link the six files in `templates/` into
it instead.

The status panel is a separate, optional step: see [Herdr panel](#herdr-panel).

## Run

In a Herdr pane, inside the git repo to work on:

```sh
bond "Add rate limiting to the public API"
```

1. A lead opens in a tab named `lead · <repo>`. The first time in a repo, Claude asks whether
   you trust the folder; answer it in that tab and the task is delivered afterwards.
2. The lead interviews you. Answer its questions in its tab. Questions that need trying
   things out go to researchers, each in its own throwaway worktree; their findings land in
   `.bond/spikes/` and shape the plan. A bug with an unknown cause, such as a flaky test, is
   always researched first: reproduced on the default branch and this one, with failure rates
   and evidence for the cause, before a fix is planned.
3. It writes `.bond/plan.md` and one spec per task, presents the plan and asks for approval.
   Type your approval, or what to change.
4. It builds: a coder and a tester per task, tasks of a wave side by side, each in its own
   worktree. Then one reviewer per configured review. Blocking findings are fixed and
   re-reviewed without asking you, up to three rounds per task. Nits wait: once every task is
   merged, one polisher fixes them all on the round's branch.
5. On approval the lead puts the round on its own branch, `feature/<name>` or `bugfix/<name>`,
   unless you started it on a branch other than the default one. Finished tasks merge into that
   branch, never into `main`; `bond-spawn` refuses to start workers while the repo is on its
   default branch. When the round is done the lead says the branch is ready for a merge
   request. Nothing is pushed, and no merge request is opened, unless you ask.
6. `.bond/` stays out of git: `bond` lists it in `.git/info/exclude`, so the plan, specs and
   reviews never reach a merge request. A repo that already tracks it gets a warning with the
   command to untrack it.

Later requests go to the same lead in its tab; each is a new round of the same loop.

To stop and come back later, pause: `bond-pause pause` stops the lead and every agent mid-turn,
`bond-pause pause <task>` only that task's agents (or a spike's researcher), and `bond-pause resume [task]` tells them to
carry on. Nothing is lost. The panel has the same as buttons.

An agent that needs you shows as `blocked`. Open its tab and answer.

To pick up changed templates, stop the lead (`hc kill lead-<repo>; hc rm lead-<repo>`) and run
`bond` again. The plan, specs and reviews in `.bond/` carry over.

## Commands

| command | for | does |
|---|---|---|
| `bond "<what to build>"` | you | starts a lead for the repo you are in |
| `bond-board` | you | prints the checklist, the agents, the tokens used and the review verdicts |
| `bond-tokens [task...]` | you and the panel | prints the tokens used per live agent, task and open spike |
| `bond-stats` | you | how finished tasks went, by kind and coder agent: see [Task stats](#task-stats) |
| `bond-pause pause\|resume [task]` | you | stops or restarts the team, or one task |
| `bond-config <key>`, `bond-config <role> <key>`, `bond-config command <role>` | you | prints a setting, or a role's launch command, as it currently applies |
| `bond-approve`, `bond-spawn`, `bond-test`, `bond-tab`, `bond-progress`, `bond-search` | the lead and the panel | record the approved round, start a worker, run a task's tests, name its tab, compute the checklist, ready code search |

## Configure

`~/.config/agent_bond/config` applies everywhere; `.bond/config` in a repo overrides it.

```
reviews = spec code /review /their-review
risky_reviews = security
max_agents = 8
test_runs = 1
test_command = make test

[agent:lead]
agent = claudecode
model = opus

[agent:tester]
agent = pi
provider = ollama
model = qwen3:14b
```

- `reviews`: run on every task, each in its own agent. `spec`, `code` and `security` are built
  in. A name starting with `/` is a Claude Code skill or command, which must be installed where
  Claude Code finds it (your user skills, or the repo's `.claude/`). A task merges only when all
  of them pass; findings from any of them go back to the coder or tester. A review fails only on
  a blocking finding: nits alone pass and cost no recheck; they are fixed in the round's polish
  pass. Reviewers read the
  lead's test run from `.bond/reviews/<task>-tests.txt` rather than each running the suite;
  `bond-spawn` starts no reviewer until that file names the integrated commit. A task's reviews
  start together or, past `max_agents`, not at all.
- `risky_reviews`: added for tasks that touch input parsing, auth, secrets, files, network or
  shelling out.
- `max_agents`: the most coders, testers, reviewers, researchers and polishers one lead has
  working at once.
- `test_runs`: how many task test suites run at once, per repo. The lead runs them with
  `bond-test`, which queues the rest. Suites side by side compete for CPU, ports and databases,
  which makes timing-sensitive tests fail; raise it for suites that keep to themselves.
  Each run gets its own empty `XDG_STATE_HOME` and `XDG_DATA_HOME`, so a test that falls back
  to the default dirs cannot write over a running app's real state. `HOME`, config and caches
  are left alone, which toolchains need; tests that write there must isolate themselves.
- `test_command`: the command `bond-test` runs in a task's integrated worktree when the lead
  gives none. Empty by default: the lead works it out from the repo.
- `search`: code search by meaning for every agent. `auto` (the default) turns it on for repos
  of at least `search_min_files` tracked files (default 1000); `grepai` always; `none` never.
  See [Code search with grepai](#code-search-with-grepai).
- `[agent:<role>]` for `lead`, `coder`, `tester`, `reviewer`, `researcher` and `polisher`. Leave
  out a section or a key to keep its default (`claudecode`, with `opus` for lead and reviewer and
  `sonnet` for coder, tester, researcher and polisher: the stronger model where judgement decides the
  outcome, the cheaper one where most of the tokens go).
  - `agent`: `claudecode` or `pi`.
  - `model`: for Claude Code an alias (`fable`, `opus`, `sonnet`, `haiku`) or a full name; for
    pi a model id from `pi --list-models`.
  - `provider`: pi only, the provider that model belongs to, such as `ollama`.
  - `effort`: `low`, `medium`, `high`, `xhigh`, `max`; pi also takes `off` and `minimal`.
  - `default` as a model or effort leaves the choice to the agent program.
- `[agent:<role>:<kind>]` for a coder, tester or reviewer of a task of one kind, such as
  `[agent:coder:refactor]`. The lead gives each spec a first line `Kind: feature`, `fix` or
  `refactor` (none means `feature`), and `bond-spawn` labels the task's workers with it. A kind
  section is the whole definition of that worker: give it `agent` and what that agent needs,
  since keys it leaves out are not taken from the role's section. Without one, the role's
  section applies. A worker started from a kind section may work for its `time_limit` minutes
  (default 10; `none` for no limit). Still working then, it is stopped and its task restarted,
  in the same worktree with its partial work, on the role's own agent, and the lead is told.
  Small, checkable jobs suit a local model: in a trial, a 26B model on a Mac
  fixed three real bugs that had failing tests and did an exact 59-place rename, each in a few
  minutes, while new features and reviews still needed Claude.

Reviews named `/something` are Claude Code skills, so they need a `claudecode` reviewer;
`bond-spawn` refuses otherwise.

`bond-config <key>`, `bond-config <role> <key>` and `bond-config command <role> [kind]` print what
is in force. A change applies to agents started after it.

Claude Code agents run in `auto` permission mode with a short allow-list per role, both set in
`bond-config`. pi runs its tools without asking.

To let Claude Code workers run your tools without prompts, allow them in the target repo's
`.claude/settings.json`, for example `{ "permissions": { "allow": ["Bash(npm:*)"] } }`.

## Task stats

`bond-stats` shows which agents suit which kinds of task, from every task finished in any repo:

```text
kind      coder               tasks  minutes  test-runs  one-run  restarts  claude-k  local-k
feature   claudecode/sonnet   1      20       2          0%       0         50        0
fix       pi/inkling          3      6        1.7        67%      1         10        8
```

Per kind and the agent its coder started on: the median minutes from the first worker to
`bond-stats finish`; the mean test runs (the lead reruns the tests after every fix, so a task
that passed its tests and reviews at once has one); the share with one run; the time-limit
restarts; and the mean thousands of input and output tokens on Claude and on local agents.

`bond-spawn`, `bond-test` and the time-limit watcher log as they go, and the lead runs
`bond-stats finish <task>` before it merges a task. The log is
`~/.local/state/agent_bond/tasks.jsonl`, one JSON object a line, for your own queries.

## Local models with pi

Some roles may not need a frontier model. Any role can run on pi instead of Claude Code, and pi
can use a model served on your own machine.

1. Install pi and check it runs:

   ```sh
   npm install -g @earendil-works/pi-coding-agent
   pi --version
   ```

2. Tell pi about your local models in `~/.pi/agent/models.json`. For Ollama:

   ```json
   {
     "providers": {
       "ollama": {
         "baseUrl": "http://localhost:11434/v1",
         "api": "openai-completions",
         "apiKey": "ollama",
         "models": [
           { "id": "qwen3:14b", "contextWindow": 32768 }
         ]
       }
     }
   }
   ```

   The key is required but ignored by Ollama. Use models that support tool calling
   (`ollama show <model>` lists `tools`), and set `contextWindow` to the context your server
   really gives the model (`ollama ps` shows it once loaded). If pi believes in more context
   than the server allocates, long sessions are silently cut short.

3. Check pi sees the model and can use it (the first call loads the model, which can take a
   minute or more):

   ```sh
   pi --list-models | grep ollama
   pi -p --provider ollama --model qwen3:14b "Reply with only the word ok."
   ```

4. Give a role to it, in `.bond/config` of one repo to try it there, or in the global file:

   ```
   [agent:tester]
   agent = pi
   provider = ollama
   model = qwen3:14b
   ```

5. Check the result with `bond-config command tester`, which should print
   `pi --provider ollama --model qwen3:14b`. Agents started from then on use it.

The tester is the safest role to start with: it works from the spec alone and reviewers check
what it writes. Keep the lead on Claude Code. Agent context is the usual limit for local
models; raise the server's context as far as your memory allows.

## Code search with grepai

[grepai](https://github.com/yoanbernabeu/grepai) finds code by what it does rather than by
name, and traces who calls what. In a large repo it cuts the tokens agents read by about a third
for the same answers; in a small one grep finds the code as fast and grepai only adds steps.

It needs grepai installed and Ollama running with `nomic-embed-text` (`ollama pull
nomic-embed-text`). Without them bond works as usual with no code search.

With the default `search = auto`, a repo of at least `search_min_files` tracked files gets an
index on its first lead or worker: bond runs `grepai init` in the repo root (leaving `.gitignore`
as it was) and builds the index in the background, which takes minutes for a large repo, once.
Agents are told about search once the index is complete. `search = grepai` instead uses an index
you made with `grepai init --yes` in the repo root, for a repo of any size.

Then `bond` keeps a grepai watcher on the repo root for the lead, `bond-spawn` gives each
worker's worktree a copy of the root's index and updates it for the files that differ, in
seconds, and each agent's first message says how to search. Claude Code agents are allowed `grepai` commands. A tester's index holds only its own
worktree, so search cannot show it the implementation. If grepai is missing or the repo has no
index, agents start as usual and `bond-search` says why.

The root watcher keeps running after the lead stops: `grepai watch --stop` in the repo ends it.

## See who is doing what

- Tabs: every agent is a tab in the lead's space: `lead · <repo>`, `coder · <task>`,
  `tester · <task>`, `reviewer <review> · <task>`, `researcher · <spike>`, `polisher · <branch>`.
- `bond-board`, run in the repo: the round's checklist (plan, implement, test, integrate,
  review, merge, polish, each ticked once every task is through it), then task, role, terminal, status,
  review round, tab, worktree and branch of every live terminal, then open spikes, the tokens
  used and every review verdict. Derived from `hc`, git, the findings files and the agents' session files each
  time.
- `bond-tokens`: tokens used by each live agent, and by each task of the round with its finished
  agents included. `in` is input sent fresh, `out` what the model wrote, `cached` input read
  back from the cache, which is most of the volume and the cheapest.
- `hc ls`: every live terminal with its status.
- Files: `.bond/plan.md`, `.bond/specs/`, `.bond/spikes/`, `.bond/reviews/`. Worktrees are in
  `.bond/wt/`, on branches `bond/<task>`, `bond/<task>-code`, `bond/<task>-test` and
  `bond/<spike>-spike` and `bond/polish-<branch>`. `.bond/rounds` has a line per approved
  round: its branch and tasks. A spike is open while its branch exists or its findings are newer
  than the last approval. The round's nits, and what became of each, are in
  `.bond/reviews/polish-<branch>.md`.

## Herdr panel

A live view of the same thing inside Herdr: each lead with its status and what it is doing, the
round's checklist with ticks and counts (plan, implement, test, integrate, review, merge,
polish), each open spike with its researcher and whether its
findings are written, each task with its agents, the tokens each agent and
task has used (input plus output; the total adds cached), anything waiting on you, and
Pause/Resume buttons for the whole team, one task or one spike. Click a row to go to
that agent.

- Leads with nothing working and nothing waiting on you fold to one line under Idle; Show
  opens one.
- Hover over anything for what it is doing: an agent's tooltip is its `doing` label (set by
  `bond-spawn`, then kept up to date by the agent), a task's says where it stands, a step's
  lists which tasks are through it.
- Hover over a task for a Spec button, or over a spike with findings for a Findings button.
  Either opens the file in a new tab, rendered as Markdown.

Herdr loads mods from its own config folder, so copy the mod there. Under WSL that folder is in
the Windows home:

```sh
cp -r mods/bond ~/.config/herdr-app/mods/                  # Linux, macOS
cp -r mods/bond /mnt/c/Users/<you>/.config/herdr-app/mods/ # WSL
herdr-app check ~/.config/herdr-app/mods/bond              # the bond folder itself; prints "check passed"
```

Under WSL, give `herdr-app.exe check` the Windows path, `C:\Users\<you>\.config\herdr-app\mods\bond`.

Once installed, `bond` opens the panel to the right of each lead it starts. To open it beside
any pane yourself:

```sh
herdr-app do pane.split --direction right --mod bond
```

The panel belongs to the Herdr app, not to herdr-core: install it on every computer whose Herdr
window should show it, including one that only connects to this machine over SSH. Everything
else in Install goes on the machine where the agents run.

Repeat the copy after updating this repo; Herdr reloads the mod when its files change. Under
WSL, `bond` finds `herdr-app.exe` in `AppData/Local/Programs/herdr-app`; elsewhere `herdr-app`
must be on the PATH.

## Notes

- Templates start Claude through `bash -ic`, because herdr-core's own PATH may lack what your
  shell adds (nvm, `~/.local/bin`).
- The tester's isolation is a separate worktree plus instructions, not a sandbox.
- hc caps terminal names at 32 characters, so task ids are at most 19 (room for
  `-rev-security`); `bond-spawn` refuses a longer one before its coder starts.
- `max_agents` is enforced by `bond-spawn`; a lead that started workers some other way would
  not be held to it.
- Agent, model and effort are per role. All reviewers share them, whichever review they run.
- pi has no permission prompts: a role on pi runs whatever commands its model decides to.
- Token counts are read from the session files Claude Code and pi keep under `~/.claude` and
  `~/.pi/agent`, on the machine the agents run on. Neither format is a documented interface. pi
  does not say which session a process writes, so a pi agent is matched by folder and start
  time: reviewers on pi started together in one task may swap counts. Task totals are exact.
- The checklist reads the round from the last line of `.bond/rounds`, which the lead writes
  with `bond-approve`; specs written since and in no round are a plan awaiting approval. It
  follows the branch names `bond-spawn` creates, so a lead that names branches differently will
  not tick. A round whose branches are all gone counts as over: the checklist is empty until the
  next plan.

## Development

The scripts are POSIX `sh` and must work with both GNU and BSD tools (Linux, WSL, macOS).

- Lint and test with [pre-commit](https://pre-commit.com): `pre-commit install` once, and the
  hooks run on every commit; `pre-commit run --all-files` runs them all. They check the scripts
  with ShellCheck, the panel with ESLint, and run the tests.
- The script tests use [bats](https://github.com/bats-core/bats-core) and need `jq`
  (`brew install bats-core jq`, or `apt install bats jq`). Run them alone with `bats tests`.
  `hc` and `grepai` are stubbed in `tests/stubs`, so neither Herdr nor Ollama is needed.
- The panel tests run under Node 22's test runner, with Herdr's `gpui-kit`, `gpui-base` and
  `herdr` modules stubbed in `tests/panel/stubs`:
  `node --import ./tests/panel/register.mjs --test 'tests/panel/*.test.mjs'`. Where Herdr is
  installed, a hook also loads the panel in it with `herdr-app check`.
- CI runs the same hooks on Ubuntu and macOS for every push to `main` and every pull request.

## License

[MIT](LICENSE)
