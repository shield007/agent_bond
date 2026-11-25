#!/usr/bin/env bats

load helper

claude_session() {
  local dir
  dir=$CLAUDE_CONFIG_DIR/projects/$(echo "$ROOT/.bond/wt/$1" | sed 's/[^A-Za-z0-9]/-/g')
  mkdir -p "$dir"
  cat >"$dir/session.jsonl"
}

pi_session() {
  local dir
  dir=$PI_CODING_AGENT_SESSION_DIR/--$(echo "$ROOT/.bond/wt/$1" | sed 's|^/||; s|[/:]|-|g')--
  mkdir -p "$dir"
  cat >"$dir/2026-11-25T10-00-00_abc.jsonl"
}

@test "a task adds up every agent that ran in its worktrees" {
  claude_session login-code <<'EOF'
{"message":{"id":"m1","usage":{"input_tokens":10,"cache_creation_input_tokens":5,"output_tokens":3,"cache_read_input_tokens":100}}}
{"message":{"id":"m2","usage":{"input_tokens":1,"output_tokens":2,"cache_read_input_tokens":50}}}
EOF
  pi_session login-test <<'EOF'
{"type":"message","id":"p1","message":{"usage":{"input":20,"output":4,"cacheRead":30,"cacheWrite":6}}}
EOF

  run bond-tokens login
  [ "$output" = "task login 42 9 180" ]
}

@test "Claude Code's repeated usage lines count once per message" {
  claude_session login-code <<'EOF'
{"message":{"id":"m1","usage":{"input_tokens":10,"output_tokens":3}}}
{"message":{"id":"m1","usage":{"input_tokens":10,"output_tokens":3}}}
EOF

  run bond-tokens login
  [ "$output" = "task login 10 3 0" ]
}

@test "an open spike is counted by default" {
  git branch bond/cache-spike
  claude_session cache-spike <<'EOF'
{"message":{"id":"m1","usage":{"input_tokens":7,"output_tokens":1}}}
EOF

  run bond-tokens
  [ "$output" = "spike cache 7 1 0" ]
}
