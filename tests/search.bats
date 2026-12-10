#!/usr/bin/env bats

load helper

# A held index that outlives a failed test would keep bats waiting.
teardown() { rm -f "$GREPAI_STATE/hold-index"; }

bats_require_minimum_version 1.5.0

grepai_on() {
  repo_config <<'EOF'
search = grepai
EOF
  mkdir -p .grepai
  echo "version: 1" >.grepai/config.yaml
}

# auto with every repo counting as large, and Ollama serving the embedder.
auto_large() {
  repo_config <<'EOF'
search = auto
search_min_files = 1
EOF
  echo '{"models":[{"name":"nomic-embed-text:latest"}]}' >"$GREPAI_STATE/ollama-tags"
  echo "node_modules/" >.gitignore
  git add .gitignore .bond/config && git commit -q -m files
}

# wait_until <command...>: until a background build makes the command succeed, at most 5 s.
wait_until() {
  for _ in $(seq 50); do
    "$@" && return
    sleep 0.1
  done
  return 1
}

indexed_twice() { [ "$(grep -c '^index in' "$GREPAI_STATE/calls.log" 2>/dev/null)" -eq 2 ]; }

# without_grepai: a PATH with the hc stub but no grepai.
without_grepai() {
  mkdir -p "$BATS_TEST_TMPDIR/bin"
  ln -sf "$BATS_TEST_DIRNAME/stubs/hc" "$BATS_TEST_TMPDIR/bin/hc"
  PATH=$BATS_TEST_TMPDIR/bin:$BATS_TEST_DIRNAME/..:/usr/bin:/bin
}

@test "auto leaves search off in a small repo" {
  run bond-search .
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [ ! -e "$GREPAI_STATE/calls.log" ]
}

@test "search = none leaves search off" {
  repo_config <<'EOF'
search = none
search_min_files = 1
EOF

  run bond-search .
  [ -z "$output" ]
  [ ! -e "$GREPAI_STATE/calls.log" ]
}

@test "auto stays quiet without grepai installed" {
  auto_large
  without_grepai

  run --separate-stderr bond-search .
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  # shellcheck disable=SC2154 # set by run --separate-stderr
  [ -z "$stderr" ]
}

@test "search = grepai without grepai installed says so" {
  grepai_on
  without_grepai

  run --separate-stderr bond-search .
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [[ $stderr == *"grepai is not installed"* ]]
}

@test "auto makes no index without Ollama's embedder" {
  auto_large
  rm "$GREPAI_STATE/ollama-tags"

  run bond-search .
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [ ! -e .grepai ]
}

@test "auto builds a large repo's index in the background, and offers search once it is done" {
  auto_large
  touch "$GREPAI_STATE/hold-index"

  run bond-search .
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [ -f .grepai/config.yaml ]
  [ "$(cat .gitignore)" = "node_modules/" ]
  grep -qx '.grepai/' .git/info/exclude

  run bond-search .
  [ -z "$output" ]

  rm "$GREPAI_STATE/hold-index"
  wait_until test ! -e .grepai/bond-building
  run bond-search .
  [[ $output == "Code search: grepai"* ]]
  [ -f .grepai/index.gob ]
  [ -f "$GREPAI_STATE/watching" ]
  [ -z "$(git status --porcelain)" ]
}

@test "auto removes a failed index, so the next agent tries again" {
  auto_large
  touch "$GREPAI_STATE/fail-index"

  bond-search .
  wait_until test ! -e .grepai
}

@test "search = grepai without an index says how to make one" {
  repo_config <<'EOF'
search = grepai
EOF

  run --separate-stderr bond-search .
  [ "$status" -eq 0 ]
  [ -z "$output" ]
  [[ $stderr == *"Run 'grepai init' there once"* ]]
}

@test "the root is watched, once" {
  grepai_on

  run bond-search .
  [[ $output == "Code search: grepai"* ]]
  bond-search . >/dev/null

  [ "$(grep -c 'watch --background' "$GREPAI_STATE/calls.log")" -eq 1 ]
}

@test "a worktree starts from a copy of the root's index and stays out of git" {
  grepai_on
  echo "root index" >.grepai/index.gob
  git worktree add -q .bond/wt/login-code -b bond/login-code

  run bond-search .bond/wt/login-code
  [[ $output == "Code search: grepai"* ]]
  cmp .grepai/config.yaml .bond/wt/login-code/.grepai/config.yaml
  [ "$(cat .bond/wt/login-code/.grepai/index.gob)" = "root index" ]
  wait_until grep -q "^index in $ROOT/.bond/wt/login-code$" "$GREPAI_STATE/calls.log"
  grep -qx '.grepai/' .git/info/exclude
  [ -z "$(git -C .bond/wt/login-code status --porcelain)" ]
}

@test "a worktree's search returns while its index is still updating" {
  grepai_on
  git worktree add -q .bond/wt/login-code -b bond/login-code
  touch "$GREPAI_STATE/hold-index"

  # As bond-spawn reads it: through a pipe, which waits for every process that holds it.
  (hint=$(bond-search .bond/wt/login-code) && echo "$hint" >"$BATS_TEST_TMPDIR/out") &
  wait_until [ -s "$BATS_TEST_TMPDIR/out" ]
  rm "$GREPAI_STATE/hold-index"
  [[ $(cat "$BATS_TEST_TMPDIR/out") == "Code search: grepai"* ]]
}

@test "a worker's search keeps the root's index watched" {
  grepai_on
  git worktree add -q .bond/wt/login-code -b bond/login-code

  bond-search .bond/wt/login-code >/dev/null
  grep -qx "watch --background in $ROOT" "$GREPAI_STATE/calls.log"
}

@test "a worktree whose copied index fails to update is indexed afresh" {
  grepai_on
  echo "root index" >.grepai/index.gob
  touch "$GREPAI_STATE/fail-index"
  git worktree add -q .bond/wt/login-code -b bond/login-code

  bond-search .bond/wt/login-code >/dev/null
  wait_until indexed_twice
  [ ! -e .bond/wt/login-code/.grepai/index.gob ]
}

@test "agents may run grepai unless search is none" {
  run bond-config command coder
  [[ $output == *'"Bash(grepai:*)"'* ]]

  repo_config <<'EOF'
search = none
EOF
  run bond-config command coder
  [[ $output != *grepai* ]]
}
