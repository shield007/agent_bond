# agent_bond

Plan → code and blind tests in parallel → review against the plan → fix loop, on herdr-core.

It is four `hc` templates and a launcher. No daemon, no state beyond git and `.bond/`.

| template   | does                                                             |
|------------|------------------------------------------------------------------|
| `lead`     | plans, writes specs, spawns the others, integrates, routes fixes |
| `coder`    | implements one task from its spec                                |
| `tester`   | writes that task's tests from the spec only                      |
| `reviewer` | one review per terminal: `spec`, `code`, `security` or a `/skill` |

## Install

```sh
ln -s "$PWD/templates" ~/.config/herdr-core/templates
ln -s "$PWD/bond" "$PWD/bond-tab" "$PWD/bond-board" "$PWD/bond-spawn" ~/.local/bin/
mkdir -p ~/.config/agent_bond && cp config.example ~/.config/agent_bond/config
```

Optional Herdr panel (who is doing what, live; click a row to go to that agent). `bond` opens
it beside the lead. Herdr reads
mods from its own config folder, on Windows that is the Windows home, so copy it there:

```sh
cp -r mods/bond ~/.config/herdr-app/mods/      # WSL: /mnt/c/Users/<you>/.config/herdr-app/mods/
```

## Use

In a Herdr pane, inside the repo to work on:

```sh
bond "Add rate limiting to the public API"
```

The lead opens as a tab in the same space, shows you a plan, and waits for approval.

## Who is doing what, where

- Herdr: every agent is a tab in the lead's space, titled by role and task: `lead · <repo>`,
  `coder · <task>`, `tester · <task>`, `reviewer <review> · <task>`.
- `hc ls`: live status of every terminal; labels `role=` and `task=`.
- `bond-board`, run in the repo: task, role, terminal, status, round, tab, worktree and branch
  for every live terminal, plus every review verdict. Derived from `hc` and git each time.
- `.bond/plan.md`, `.bond/specs/`, `.bond/reviews/`: the plan, the contracts, the findings.

Worktrees live in `.bond/wt/`, on branches `bond/<task>[-code|-test]`.

## Reviews and limits

`~/.config/agent_bond/config`, or `.bond/config` in a repo to override it:

```
reviews = spec code /review /their-review
risky_reviews = security
max_agents = 8
```

Every name in `reviews` runs on every task, each in its own agent; a name starting with `/` is
a Claude Code skill or command. A task merges only when all of them pass; findings from any of
them go back to the coder or tester. `max_agents` caps how many workers one lead has working
at once.

## Knobs

All in the `command:` line of each template: model (`--model`), permissions
(`--permission-mode`, `--allowedTools`). Agents run in Claude's `auto` mode; one that still
needs a person shows as `blocked` in its tab.

The `bash -ic` wrapper is there because herdr-core's own PATH may lack nvm and `~/.local/bin`.
