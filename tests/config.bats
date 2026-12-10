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

@test "a task kind's own section starts its workers" {
  repo_config <<'EOF2'
[agent:coder:refactor]
agent = pi
provider = ollama
model = inkling
effort = low
EOF2

  [ "$(bond-config command coder refactor)" = "pi --provider ollama --model inkling --thinking low" ]
  [ "$(bond-config command coder fix)" = "$(bond-config command coder)" ]
  [[ $(bond-config command tester refactor) == "claude --model sonnet "* ]]
}

@test "a kind section takes nothing from its role's section" {
  repo_config <<'EOF2'
[agent:coder]
effort = high

[agent:coder:fix]
agent = pi
model = inkling
EOF2

  [ "$(bond-config command coder fix)" = "pi --model inkling" ]
}

@test "a kind section in the global config applies to every repo" {
  global_config <<'EOF2'
[agent:coder:fix]
agent = pi
model = inkling
EOF2

  [ "$(bond-config command coder fix)" = "pi --model inkling" ]
}

@test "the kind comes from the worker's own terminal label" {
  repo_config <<'EOF2'
[agent:coder:refactor]
agent = pi
model = inkling
EOF2
  terminal t9 '{"state":"live","labels":{"role":"coder","kind":"refactor"}}'

  [ "$(HC_TERMINAL_ID=t9 bond-config command coder)" = "pi --model inkling" ]
  [[ $(bond-config command coder) == "claude --model sonnet "* ]]
}

@test "a kind section without an agent is refused" {
  repo_config <<'EOF2'
[agent:coder:fix]
model = inkling
EOF2

  run bond-config command coder fix
  [ "$status" -eq 1 ]
  [[ $output == *"agent in [agent:coder:fix] must be claudecode or pi"* ]]
}

@test "a kind section's time limit is ten minutes unless it says otherwise" {
  repo_config <<'EOF2'
[agent:coder:refactor]
agent = pi

[agent:coder:fix]
agent = pi
time_limit = 5

[agent:tester:fix]
agent = pi
time_limit = none
EOF2

  [ "$(bond-config limit coder refactor)" = 10 ]
  [ "$(bond-config limit coder fix)" = 5 ]
  [ -z "$(bond-config limit tester fix)" ]
  [ -z "$(bond-config limit coder feature)" ]
}

@test "a worker restarted after its time limit runs on the role's agent" {
  repo_config <<'EOF2'
[agent:coder:refactor]
agent = pi
model = inkling
EOF2
  terminal t9 '{"state":"live","labels":{"role":"coder","kind":"refactor","fallback":"role"}}'

  [[ $(HC_TERMINAL_ID=t9 bond-config command coder) == "claude --model sonnet "* ]]
}
