# agent_bond

Plan → code and blind tests in parallel → review against the plan → fix loop, on herdr-core.

It is four `hc` templates and a launcher. No daemon, no state beyond git and `.bond/`.

| template   | does                                                             |
|------------|------------------------------------------------------------------|
| `lead`     | plans, writes specs, spawns the others, integrates, routes fixes |
| `coder`    | implements one task from its spec                                |
| `tester`   | writes that task's tests from the spec only                      |
| `reviewer` | one lens per terminal: `spec`, `code` or `security`              |

## Install

```sh
ln -s "$PWD/templates" ~/.config/herdr-core/templates
ln -s "$PWD/bond" ~/.local/bin/bond
```

## Use

In a Herdr pane, inside the repo to work on:

```sh
bond "Add rate limiting to the public API"
```

The lead opens as a tab in the same space, shows you a plan, and waits for approval.

## Who is doing what, where

- Herdr: every worker is a tab in the lead's space, named `<task>-code`, `<task>-test`,
  `<task>-rev-<lens>`.
- `hc ls`: live status of every terminal; labels `role=` and `task=`.
- `.bond/board.md`: task, role, terminal, worktree, branch, status, review round.
- `.bond/plan.md`, `.bond/specs/`, `.bond/reviews/`: the plan, the contracts, the findings.

Worktrees live in `../<repo>.bond/`, on branches `bond/<task>[-code|-test]`.

## Knobs

All in the `command:` line of each template: model (`--model`), permissions
(`--permission-mode`, `--allowedTools`). Workers stop as `blocked` on anything not allowed,
e.g. your test runner; approve it once in their tab or add it to `--allowedTools`.

The `bash -ic` wrapper is there because herdr-core's own PATH may lack nvm and `~/.local/bin`.
