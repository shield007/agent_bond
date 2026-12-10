#!/usr/bin/env bats

load helper

# status <name> <state>: the one terminal hc lists
status() {
  echo "{\"terminals\":[{\"name\":\"$1\",\"status\":\"$2\"}]}" >"$HC_STATE/ls.json"
}

# approve [task...]: approve the round on a feature branch, by default with every spec. Files
# written before it are dated back, so the ones written after are newer whatever the clock's grain.
approve() {
  [ "$(git branch --show-current)" != main ] || git switch -q -c feature/round
  find .bond -name '*.md' -exec touch -t 202001010000 {} +
  # shellcheck disable=SC2046 # task ids are kebab-case words
  [ $# -gt 0 ] || set -- $(find .bond/specs -name '*.md' | sed 's|.*/||; s|\.md$||')
  bond-approve "$@" >/dev/null
}

@test "a repo without specs has no round" {
  run bond-progress
  [ "$output" = "plan 0" ]
}

@test "specs with no approval yet are a plan awaiting approval" {
  spec login
  spec signup

  run bond-progress
  [ "${lines[0]}" = "plan 0" ]
  [[ $output == *"task login 0 0 0 0 2 0"* ]]
  [[ $output == *"task signup 0 0 0 0 2 0"* ]]
}

# lead_started <seconds ago>: the repo's live lead, started that long ago
lead_started() {
  echo "{\"terminals\":[{\"address\":\"t5\",\"template\":\"lead\",\"state\":\"live\",\"cwd\":\"$ROOT\"}]}" \
    >"$HC_STATE/ls.json"
  terminal t5 "{\"created_ms\":$((($(date +%s) - $1) * 1000))}"
}

@test "specs an earlier lead left unapproved are not the current lead's plan" {
  spec stale
  touch -t 202001010000 .bond/specs/stale.md
  lead_started 60
  spec login

  run bond-progress
  [ "${lines[0]}" = "plan 0" ]
  [[ ${lines[1]} == "task login "* ]]
  [[ $output != *"task stale "* ]]
}

@test "with no live lead every unapproved spec is the plan" {
  spec stale
  touch -t 202001010000 .bond/specs/stale.md
  spec login

  run bond-progress
  [[ $output == *"task stale "* ]]
  [[ $output == *"task login "* ]]
}

@test "a lead in another repo does not hide this one's plan" {
  spec stale
  touch -t 202001010000 .bond/specs/stale.md
  lead_started 60
  sed -i.bak "s|$ROOT|/elsewhere|" "$HC_STATE/ls.json"

  run bond-progress
  [[ $output == *"task stale "* ]]
}

@test "an approved plan with no branches yet is over, or not started" {
  spec login
  approve

  run bond-progress
  [ "$output" = "plan 0" ]
}

@test "a worker's commits count once its agent has stopped" {
  spec login
  approve
  branch_with_commit bond/login-code
  status login-code working

  run bond-progress
  [ "${lines[1]}" = "task login 0 0 0 0 2 0" ]

  echo "# login, clarified" >.bond/specs/login.md
  run bond-progress
  [ "${lines[0]}" = "plan 1" ]

  status login-code idle
  run bond-progress
  [ "${lines[0]}" = "plan 1" ]
  [ "${lines[1]}" = "task login 1 0 0 0 2 0" ]
}

@test "integrated, reviewed and merged are read from git and the findings files" {
  spec login
  approve
  branch_with_commit bond/login-code
  branch_with_commit bond/login-test
  git branch bond/login
  git worktree add -q "$BATS_TEST_TMPDIR/int" bond/login
  git -C "$BATS_TEST_TMPDIR/int" merge -q --no-edit bond/login-code bond/login-test

  run bond-progress
  [ "${lines[1]}" = "task login 1 1 1 0 2 0" ]

  mkdir -p .bond/reviews
  echo PASS >.bond/reviews/login-spec.md
  printf 'FAIL\nfinding\n' >.bond/reviews/login-code.md
  run bond-progress
  [ "${lines[1]}" = "task login 1 1 1 1 2 0" ]

  git merge -q --no-edit bond/login
  run bond-progress
  [ "${lines[1]}" = "task login 1 1 1 1 2 1" ]
}

@test "a risky review counts once its findings file exists" {
  spec login
  approve
  mkdir -p .bond/reviews
  echo PASS >.bond/reviews/login-security.md
  branch_with_commit bond/login-code

  run bond-progress
  [ "${lines[1]}" = "task login 1 0 0 1 3 0" ]
}

@test "the next round's specs are a new plan, and the last approval is the round" {
  spec login
  approve
  branch_with_commit bond/login-code

  spec signup
  run bond-progress
  [ "${lines[0]}" = "plan 0" ]
  [ "${lines[1]}" = "task signup 0 0 0 0 2 0" ]
  [[ $output != *login* ]]

  approve signup
  branch_with_commit bond/signup-code
  run bond-progress
  [ "${lines[0]}" = "plan 1" ]
  [ "${lines[1]}" = "task signup 1 0 0 0 2 0" ]
  [ "${#lines[@]}" -eq 3 ]
}

@test "a spike is open while its branch exists or its findings are newer than the last approval" {
  git branch bond/cache-spike

  run bond-progress
  [ "${lines[1]}" = "spike cache 0" ]

  mkdir -p .bond/spikes
  echo "Use an LRU." >.bond/spikes/cache.md
  run bond-progress
  [ "${lines[1]}" = "spike cache 1" ]

  git branch -D -q bond/cache-spike
  run bond-progress
  [ "${lines[1]}" = "spike cache 1" ]

  spec cache-layer
  approve
  run bond-progress
  [ "$output" = "plan 0" ]
}

@test "the round's polish starts with its nits file and is done when the file says so" {
  git switch -q -c feature/login
  spec login
  approve
  branch_with_commit bond/login-code

  run bond-progress
  [ "${lines[2]}" = "polish polish-feature-login 0 0" ]

  mkdir -p .bond/reviews
  printf 'OPEN\n- a.go:1 rename x\n' >.bond/reviews/polish-feature-login.md
  run bond-progress
  [ "${lines[2]}" = "polish polish-feature-login 1 0" ]

  sed -i.bak '1s/OPEN/DONE/' .bond/reviews/polish-feature-login.md
  run bond-progress
  [ "${lines[2]}" = "polish polish-feature-login 1 1" ]
}

@test "the polish id matches bond-spawn's: lower case, at most 32 characters" {
  git switch -q -c feature/OL-2709-graph-gap-3-and-more-besides
  spec login
  approve
  branch_with_commit bond/login-code

  run bond-progress
  [ "${lines[2]}" = "polish polish-feature-ol-2709-graph-gap 0 0" ]
}
