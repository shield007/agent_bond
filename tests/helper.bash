# Each test runs against its own home, config, hc state and git repo, with hc and grepai stubbed.

setup() {
  # Run from a git hook, git's own variables (GIT_INDEX_FILE, ...) would point at this repo.
  # shellcheck disable=SC2046 # one variable name per word
  unset $(git rev-parse --local-env-vars)

  export HOME=$BATS_TEST_TMPDIR/home
  export XDG_CONFIG_HOME=$HOME/.config
  export HC_STATE=$BATS_TEST_TMPDIR/hc
  export GREPAI_STATE=$BATS_TEST_TMPDIR/grepai
  export CLAUDE_CONFIG_DIR=$BATS_TEST_TMPDIR/claude
  export PI_CODING_AGENT_SESSION_DIR=$BATS_TEST_TMPDIR/pi
  export HC_TERMINAL_ID=lead
  export PATH=$BATS_TEST_DIRNAME/stubs:$BATS_TEST_DIRNAME/..:$PATH
  export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.com
  export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.com
  mkdir -p "$HOME" "$HC_STATE" "$GREPAI_STATE"
  echo '{"state":"live","labels":{"role":"lead"}}' >"$HC_STATE/lead.json"

  git init -q -b main "$BATS_TEST_TMPDIR/repo"
  cd "$BATS_TEST_TMPDIR/repo" || return 1
  git commit -q --allow-empty -m init
  # shellcheck disable=SC2034 # read by the tests
  ROOT=$(pwd -P)
}

global_config() {
  mkdir -p "$XDG_CONFIG_HOME/agent_bond"
  cat >"$XDG_CONFIG_HOME/agent_bond/config"
}

repo_config() {
  mkdir -p .bond
  cat >.bond/config
}

spec() {
  mkdir -p .bond/specs
  echo "# $1" >".bond/specs/$1.md"
}

# branch_with_commit <branch> [from]
branch_with_commit() {
  git branch "$1" "${2:-HEAD}"
  git worktree add -q "$BATS_TEST_TMPDIR/wt-$1" "$1"
  git -C "$BATS_TEST_TMPDIR/wt-$1" commit -q --allow-empty -m "$1"
  git worktree remove "$BATS_TEST_TMPDIR/wt-$1"
}

# terminal <address> <json>: what hc get returns for it
terminal() {
  echo "$2" >"$HC_STATE/$1.json"
}
