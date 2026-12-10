#!/usr/bin/env bats

load helper

@test "defaults apply with no config file" {
  [ "$(bond-config max_agents)" = 8 ]
  [ "$(bond-config reviews)" = "spec code" ]
  [ "$(bond-config search)" = auto ]
  [ "$(bond-config search_min_files)" = 1000 ]
  [ "$(bond-config lead model)" = opus ]
  [ "$(bond-config researcher model)" = sonnet ]
  [ "$(bond-config polisher model)" = sonnet ]
}

@test "the global file overrides a default, key by key" {
  global_config <<'EOF'
max_agents = 3
EOF

  [ "$(bond-config max_agents)" = 3 ]
  [ "$(bond-config reviews)" = "spec code" ]
}

@test "the repo file wins over the global file, key by key" {
  global_config <<'EOF'
max_agents = 3
reviews = spec
EOF
  repo_config <<'EOF'
max_agents = 5
EOF

  [ "$(bond-config max_agents)" = 5 ]
  [ "$(bond-config reviews)" = spec ]
}

@test "comments and other sections are not read as the key" {
  repo_config <<'EOF'
# max_agents = 1
[agent:coder]
max_agents = 2
EOF

  [ "$(bond-config max_agents)" = 8 ]
}

@test "a role on pi gets a pi command" {
  repo_config <<'EOF'
[agent:tester]
agent = pi
provider = ollama
model = qwen3:14b
effort = low
EOF

  [ "$(bond-config command tester)" = "pi --provider ollama --model qwen3:14b --thinking low" ]
}

@test "a Claude Code role gets its model, effort and allow-list" {
  repo_config <<'EOF'
[agent:reviewer]
effort = high
EOF

  run bond-config command reviewer
  [[ $output == "claude --model opus --effort high --permission-mode auto --allowedTools "* ]]
  [[ $output == *'"Bash(git diff:*)"'* ]]
}

@test "default leaves model and effort to the agent program" {
  repo_config <<'EOF'
[agent:coder]
model = default
EOF

  run bond-config command coder
  [[ $output == "claude --permission-mode auto "* ]]
}

@test "search = grepai allows grepai for Claude Code roles" {
  repo_config <<'EOF'
search = grepai
EOF

  [[ $(bond-config command coder) == *'"Bash(grepai:*)"'* ]]
}

@test "an unknown agent program is refused" {
  repo_config <<'EOF'
[agent:lead]
agent = other
EOF

  run bond-config command lead
  [ "$status" -eq 1 ]
  [[ $output == *"must be claudecode or pi"* ]]
}
