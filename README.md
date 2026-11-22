# agent_bond

A team of Claude Code agents on herdr-core: a lead plans the work with
you, then coders and testers build each task in parallel from the same spec, reviewers check
the result, and findings go back to be fixed until every review passes.

It is four `hc` templates, a few shell scripts and an optional Herdr panel. There is no daemon
and no state beyond git and a `.bond/` folder in the repo being worked on.

| role       | does                                                                 |
|------------|----------------------------------------------------------------------|
| `lead`     | interviews you, writes the plan and specs, spawns and directs the rest |
| `coder`    | implements one task from its spec                                    |
| `tester`   | writes that task's tests from the spec only, never seeing the code   |
| `reviewer` | runs one review: `spec`, `code`, `security`, or a `/skill` of yours  |

## Requirements

- herdr-core (`hc`) and, for tabs and the panel, the Herdr desktop app. Neither is installed
  by the steps below; get them from https://herdr.dev (herdr-core comes with the app).
- Claude Code (`claude`) on the PATH of your interactive shell
- `git`, `jq`

## Install

From this repo:

```sh
mkdir -p ~/.config/herdr-core ~/.config/agent_bond ~/.local/bin
ln -s "$PWD/templates" ~/.config/herdr-core/templates
ln -s "$PWD/bond" "$PWD/bond-tab" "$PWD/bond-board" "$PWD/bond-spawn" "$PWD/bond-progress" "$PWD/bond-pause" "$PWD/bond-config" ~/.local/bin/
cp config.example ~/.config/agent_bond/config
```

Check it: `hc templates` lists `lead`, `coder`, `tester` and `reviewer`.

If `~/.config/herdr-core/templates` already exists, link the four files in `templates/` into
it instead.

The status panel is a separate, optional step: see [Herdr panel](#herdr-panel).

## Run

In a Herdr pane, inside the git repo to work on:

```sh
bond "Add rate limiting to the public API"
```

1. A lead opens in a tab named `lead · <repo>`. The first time in a repo, Claude asks whether
   you trust the folder; answer it in that tab and the task is delivered afterwards.
2. The lead interviews you. Answer its questions in its tab.
3. It writes `.bond/plan.md` and one spec per task, presents the plan and asks for approval.
   Type your approval, or what to change.
4. It builds: a coder and a tester per task, tasks of a wave side by side, each in its own
   worktree. Then one reviewer per configured review. Findings are fixed and re-reviewed
   without asking you, up to three rounds per task.
5. Finished tasks are merged into the base branch: the one you were on, unless you agree
   another with the lead. Nothing is pushed.

Later requests go to the same lead in its tab; each is a new round of the same loop.

To stop and come back later, pause: `bond-pause pause` stops the lead and every agent mid-turn,
`bond-pause pause <task>` only that task's agents, and `bond-pause resume [task]` tells them to
carry on. Nothing is lost. The panel has the same as buttons.

An agent that needs you shows as `blocked`. Open its tab and answer.

To pick up changed templates, stop the lead (`hc kill lead-<repo>; hc rm lead-<repo>`) and run
`bond` again. The plan, specs and reviews in `.bond/` carry over.

## Commands

| command | for | does |
|---|---|---|
| `bond "<what to build>"` | you | starts a lead for the repo you are in |
| `bond-board` | you | prints the checklist, the agents and the review verdicts |
| `bond-pause pause\|resume [task]` | you | stops or restarts the team, or one task |
| `bond-config <key>` | you | prints a setting as it currently applies |
| `bond-spawn`, `bond-tab`, `bond-progress` | the lead and the panel | start a worker, name its tab, compute the checklist |

## Configure

`~/.config/agent_bond/config` applies everywhere; `.bond/config` in a repo overrides it.

```
reviews = spec code /review /their-review
risky_reviews = security
max_agents = 8
model_lead = opus
model_coder = sonnet
model_tester = sonnet
model_reviewer = opus
effort_coder = default
```

- `reviews`: run on every task, each in its own agent. `spec`, `code` and `security` are built
  in. A name starting with `/` is a Claude Code skill or command, which must be installed where
  Claude Code finds it (your user skills, or the repo's `.claude/`). A task merges only when all
  of them pass; findings from any of them go back to the coder or tester.
- `risky_reviews`: added for tasks that touch input parsing, auth, secrets, files, network or
  shelling out.
- `max_agents`: the most coders, testers and reviewers one lead has working at once.
- `model_<role>` for `lead`, `coder`, `tester` and `reviewer`: a Claude Code alias (`fable`,
  `opus`, `sonnet`, `haiku`), a full model name, or `default` for whatever your Claude Code
  uses. The defaults above put the stronger model on planning and reviewing, which decide the
  outcome and are small, and the cheaper one on coding and test writing, which are most of
  the tokens.
- `effort_<role>`: `low`, `medium`, `high`, `xhigh`, `max`, or `default`.

`bond-config <key>` prints the value in force. A change applies to agents started after it.

Permissions are in the `command:` line of each file in `templates/`: `--permission-mode`,
`--allowedTools`. Agents run in Claude's `auto` mode by default.

To let workers run your tools without prompts, allow them in the target repo's
`.claude/settings.json`, for example `{ "permissions": { "allow": ["Bash(npm:*)"] } }`.

## See who is doing what

- Tabs: every agent is a tab in the lead's space: `lead · <repo>`, `coder · <task>`,
  `tester · <task>`, `reviewer <review> · <task>`.
- `bond-board`, run in the repo: the round's checklist (plan, implement, test, integrate,
  review, merge, each ticked once every task is through it), then task, role, terminal, status,
  review round, tab, worktree and branch of every live terminal, then every review verdict.
  Derived from `hc`, git and the findings files each time.
- `hc ls`: every live terminal with its status.
- Files: `.bond/plan.md`, `.bond/specs/`, `.bond/reviews/`. Worktrees are in `.bond/wt/`, on
  branches `bond/<task>`, `bond/<task>-code` and `bond/<task>-test`.

## Herdr panel

A live view of the same thing inside Herdr: each lead with its status and what it is doing, the
round's checklist with ticks and counts, each task with its agents, anything waiting on you, and
Pause/Resume buttons for the whole team or one task. Click a row to go to
that agent.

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
- `max_agents` is enforced by `bond-spawn`; a lead that started workers some other way would
  not be held to it.
- Model and effort are per role. All reviewers share one model, whichever review they run.
- The checklist reads the round from git: specs not yet committed are a plan awaiting approval,
  and the specs added by the latest such commit are the round being built. It follows the branch
  names `bond-spawn` creates, so a lead that names branches differently will not tick.
