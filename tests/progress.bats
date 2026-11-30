#!/usr/bin/env bats

load helper

idle() {
  terminal "$1" '{"status":{"state":"idle"}}'
}

approve() {
  git add .bond && git commit -q -m plan
}

@test "a repo without specs has no round" {
  run bond-progress
  [ "$output" = "plan 0" ]
}

@test "uncommitted specs are a plan awaiting approval" {
  spec login
  spec signup

  run bond-progress
  [ "${lines[0]}" = "plan 0" ]
  [[ $output == *"task login 0 0 0 0 2 0"* ]]
  [[ $output == *"task signup 0 0 0 0 2 0"* ]]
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

  run bond-progress
  [ "${lines[1]}" = "task login 0 0 0 0 2 0" ]

  idle login-code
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
  [ "${lines[1]}" = "task login 0 0 0 1 3 0" ]
}

@test "a spike is open while its branch exists or its findings are uncommitted" {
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

  git add .bond && git commit -q -m findings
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
