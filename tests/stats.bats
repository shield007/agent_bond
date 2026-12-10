#!/usr/bin/env bats

load helper

log() { echo "$HOME/.local/state/agent_bond/tasks.jsonl"; }

# event <json>: a record written an hour ago on feature/login of this repo
event() {
  mkdir -p "$(dirname "$(log)")"
  jq -nc --arg r "$ROOT" --argjson x "$1" \
    '{at: (now - 3600 | floor), repo: $r, branch: "feature/login", task: "login"} + $x' >>"$(log)"
}

claude_session() {
  local dir
  dir=$CLAUDE_CONFIG_DIR/projects/$(echo "$ROOT/.bond/wt/$1" | sed 's/[^A-Za-z0-9]/-/g')
  mkdir -p "$dir"
  echo '{"message":{"id":"'"$1"'","usage":{"input_tokens":1000,"output_tokens":500,"cache_read_input_tokens":9}}}' \
    >"$dir/session.jsonl"
}

pi_session() {
  local dir
  dir=$PI_CODING_AGENT_SESSION_DIR/--$(echo "$ROOT/.bond/wt/$1" | sed 's|^/||; s|[/:]|-|g')--
  mkdir -p "$dir"
  echo '{"type":"message","id":"p1","message":{"usage":{"input":3000,"output":1000,"cacheRead":0}}}' \
    >"$dir/2026-11-25T10-00-00_abc.jsonl"
}

@test "each worker is logged with the agent that runs it" {
  git switch -q -c feature/login
  mkdir -p .bond/specs
  printf 'Kind: refactor\n' >.bond/specs/login.md
  repo_config <<'EOF2'
[agent:coder:refactor]
agent = pi
model = inkling
time_limit = none
EOF2

  bond-spawn coder login >/dev/null
  bond-spawn tester login >/dev/null

  run jq -c '[.event, .branch, .task, .role, .agent, .model, .fallback]' "$(log)"
  [ "${lines[0]}" = '["spawn","feature/login","login","coder","pi","inkling","0"]' ]
  [ "${lines[1]}" = '["spawn","feature/login","login","tester","claudecode","sonnet","0"]' ]
}

@test "each test run is logged" {
  git switch -q -c feature/login
  mkdir -p .bond/wt/login

  bond-test login true >/dev/null
  [ "$(jq -r '.event + " " + .task' "$(log)")" = "test login" ]
}

@test "a restart after the time limit is logged" {
  git switch -q -c feature/login
  rm -f .bond/specs/login.md

  bond-spawn --watch 1 login-code lead coder login
  [ "$(jq -r '.event + " " + .name' "$(log)")" = "timeout login-code" ]
}

@test "a finished task is recorded with its time, runs, restarts, workers and tokens" {
  git switch -q -c feature/login
  mkdir -p .bond/specs
  printf 'Kind: fix\n' >.bond/specs/login.md
  event '{"event":"spawn","role":"coder","agent":"pi","model":"inkling","fallback":"0"}'
  event '{"event":"spawn","role":"tester","agent":"claudecode","model":"sonnet","fallback":"0"}'
  event '{"event":"timeout","name":"login-code"}'
  event '{"event":"spawn","role":"coder","agent":"claudecode","model":"sonnet","fallback":"1"}'
  event '{"event":"test"}'
  event '{"event":"test"}'
  event '{"event":"spawn","task":"other","role":"coder","agent":"pi","model":"x","fallback":"0"}'
  pi_session login-code
  claude_session login-code
  claude_session login-test

  bond-stats finish login

  run jq -c 'select(.event == "finish") | [.kind, .minutes, .test_runs, .restarts, (.workers | map(.role + ":" + .agent + (if .fallback then "!" else "" end))), .tokens]' "$(log)"
  [ "$output" = '["fix",60,2,1,["coder:pi","tester:claudecode","coder:claudecode!"],{"claude":{"in":2000,"out":1000,"cached":18},"pi":{"in":3000,"out":1000,"cached":0}}]' ]
}

@test "a task with no worker on this branch is not recorded" {
  git switch -q -c feature/login

  run bond-stats finish login
  [ "$status" -eq 1 ]
  [[ $output == *"no worker of login was started on feature/login"* ]]
}

@test "the report groups finished tasks by kind and coder agent" {
  mkdir -p "$(dirname "$(log)")"
  for r in 'fix pi inkling 4 1 0 0 8000' 'fix pi inkling 10 3 1 30000 9000' 'fix pi inkling 6 1 0 0 6000' \
    'feature claudecode sonnet 20 2 0 50000 0'; do
    # shellcheck disable=SC2086 # one word per field
    set -- $r
    jq -nc --arg k "$1" --arg a "$2" --arg m "$3" --argjson min "$4" --argjson runs "$5" \
      --argjson re "$6" --argjson c "$7" --argjson p "$8" '{event: "finish", kind: $k, minutes: $min,
        test_runs: $runs, restarts: $re, workers: [{role: "coder", agent: $a, model: $m}],
        tokens: {claude: {in: $c, out: 0}, pi: {in: $p, out: 0}}}' >>"$(log)"
  done

  run bond-stats
  [ "$(echo "${lines[0]}" | tr -s ' ')" = "kind coder tasks minutes test-runs one-run restarts claude-k local-k" ]
  [ "$(echo "${lines[1]}" | tr -s ' ')" = "feature claudecode/sonnet 1 20 2 0% 0 50 0" ]
  [ "$(echo "${lines[2]}" | tr -s ' ')" = "fix pi/inkling 3 6 1.7 67% 1 10 8" ]
}
