#!/usr/bin/env bats

load helper
bats_require_minimum_version 1.5.0

# A refactor task whose coder runs on its kind's own agent.
refactor_task() {
  git switch -q -c feature/login
  mkdir -p .bond/specs
  printf 'Kind: refactor\n# login\n' >.bond/specs/login.md
  repo_config <<'EOF2'
[agent:coder:refactor]
agent = pi
model = inkling
EOF2
}

# wait_until <command...>: until the background watcher makes the command succeed, at most 5 s.
wait_until() {
  for _ in $(seq 50); do
    "$@" && return
    sleep 0.1
  done
  return 1
}

called() { grep -q "$1" "$HC_STATE/calls.log" 2>/dev/null; }

@test "a worker on its kind's own agent is watched" {
  refactor_task
  echo '{"ended":true,"reason":"status","status":"done","turn":1}' >"$HC_STATE/wait.json"

  bond-spawn coder login >/dev/null
  wait_until called "^wait login-code"
}

@test "a worker on its role's agent is not watched" {
  git switch -q -c feature/login
  spec login

  bond-spawn coder login >/dev/null
  sleep 0.5
  run ! called "^wait"
}

@test "a worker that finishes in time is left alone" {
  refactor_task
  echo '{"ended":true,"reason":"status","status":"done","turn":1}' >"$HC_STATE/wait.json"

  bond-spawn --watch 60 login-code lead coder login
  run ! called "^kill"
  [ ! -e "$HC_STATE/run.log" ]
}

@test "past its time limit a worker is stopped and its task restarted on the role's agent" {
  refactor_task
  git worktree add -q .bond/wt/login-code -b bond/login-code

  bond-spawn --watch 1 login-code lead coder login "Mind the rate limit."
  called "^kill login-code"
  called "^rm login-code"
  run cat "$HC_STATE/run.log"
  [[ $output == *"--name login-code"* ]]
  [[ $output == *"--label fallback=role"* ]]
  [[ $output == *"Mind the rate limit. A worker on another agent ran out of time on this task"* ]]
  grep -q "^send lead bond: login-code was still working .* restarted the task on the coder's own agent" \
    "$HC_STATE/calls.log"
}

@test "a worker idle before its task arrives is not taken as finished" {
  refactor_task
  echo '{"ended":true,"reason":"status","status":"idle","turn":0}' >"$HC_STATE/wait.json"

  bond-spawn --watch 1 login-code lead coder login
  called "^kill login-code"
}

@test "the lead hears when the restart fails" {
  refactor_task
  rm .bond/specs/login.md

  bond-spawn --watch 1 login-code lead coder login
  grep -q "^send lead bond: login-code .* could not restart it: bond-spawn: no spec" "$HC_STATE/calls.log"
}

@test "a coder's watcher restarts it with its own note and nothing else" {
  refactor_task
  sed -i.bak 's/^model = inkling$/model = inkling\ntime_limit = 1/' .bond/config

  bond-spawn coder login "Mind the rate limit." >/dev/null
  wait_until called "^wait login-code"
  run pgrep -f -- "--watch 60 login-code lead coder login Mind the rate limit.$"
  echo '{"ended":true,"reason":"exit","turn":1}' >"$HC_STATE/wait.json"
  [ "$status" -eq 0 ]
}
