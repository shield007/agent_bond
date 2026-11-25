#!/usr/bin/env bats

load helper

bats_require_minimum_version 1.5.0

grepai_on() {
  repo_config <<'EOF'
search = grepai
EOF
  mkdir -p .grepai
  echo "version: 1" >.grepai/config.yaml
}

@test "search is off by default" {
  run bond-search .
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [ ! -e "$GREPAI_STATE/calls.log" ]
}

@test "search on without an index says how to make one" {
  repo_config <<'EOF'
search = grepai
EOF

  run --separate-stderr bond-search .
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  # shellcheck disable=SC2154 # set by run --separate-stderr
  [[ $stderr == *"Run 'grepai init' there once"* ]]
}

@test "the root is watched, once" {
  grepai_on

  run bond-search .
  [[ $output == "Code search: grepai"* ]]
  bond-search . >/dev/null

  [ "$(grep -c 'watch --background' "$GREPAI_STATE/calls.log")" -eq 1 ]
}

@test "a worktree gets the root's config and stays out of git" {
  grepai_on
  git worktree add -q .bond/wt/login-code -b bond/login-code

  run bond-search .bond/wt/login-code
  [[ $output == "Code search: grepai"* ]]
  cmp .grepai/config.yaml .bond/wt/login-code/.grepai/config.yaml
  grep -qx '.grepai/' .git/info/exclude
  [ -z "$(git -C .bond/wt/login-code status --porcelain)" ]
}
