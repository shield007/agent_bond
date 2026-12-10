#!/usr/bin/env bats

load helper

@test "a worker is refused when the caller is not a lead" {
  git switch -q -c feature/login
  spec login
  terminal t11 '{"state":"live","labels":{"herdr.space":"other"}}'

  HC_TERMINAL_ID=t11 run bond-spawn coder login
  [ "$status" -eq 1 ]
  [[ $output == *"terminal t11 is not a lead"* ]]
  [ ! -e "$HC_STATE/run.log" ]
  [ ! -d .bond/wt/login-code ]
}

@test "a task's workers are labelled with the kind its spec gives" {
  git switch -q -c feature/login
  mkdir -p .bond/specs
  printf 'Kind: refactor\n# login\n' >.bond/specs/login.md
  spec signup

  bond-spawn coder login >/dev/null
  bond-spawn tester signup >/dev/null

  run cat "$HC_STATE/run.log"
  [[ ${lines[0]} == *"--label kind=refactor"* ]]
  [[ ${lines[1]} == *"--label kind=feature"* ]]
}

@test "an unknown task kind is refused before any worktree is made" {
  git switch -q -c feature/login
  mkdir -p .bond/specs
  printf 'Kind: rewrite\n' >.bond/specs/login.md

  run bond-spawn coder login
  [ "$status" -eq 1 ]
  [[ $output == *"Kind: rewrite. Use feature, fix or refactor."* ]]
  [ ! -e "$HC_STATE/run.log" ]
  [ ! -d .bond/wt/login-code ]
}

@test "workers are refused on the default branch" {
  run bond-spawn coder login
  [ "$status" -eq 1 ]
  [[ $output == *"on main, its default branch"* ]]
  [ ! -e "$HC_STATE/run.log" ]
}

@test "the default branch is read from origin/HEAD" {
  git switch -q -c trunk
  git update-ref refs/remotes/origin/trunk HEAD
  git symbolic-ref refs/remotes/origin/HEAD refs/remotes/origin/trunk

  run bond-spawn tester login
  [ "$status" -eq 1 ]
  [[ $output == *"on trunk, its default branch"* ]]
}

@test "a coder gets its own worktree and branch, labelled with its task" {
  git switch -q -c feature/login
  spec login

  run bond-spawn coder login "Mind the rate limit."
  [ "$status" -eq 0 ]
  [ -d .bond/wt/login-code ]
  [ "$(git -C .bond/wt/login-code branch --show-current)" = bond/login-code ]

  run cat "$HC_STATE/run.log"
  [[ $output == *"--name login-code"* ]]
  [[ $output == *"--label role=coder --label task=login --label doing=Building login from its spec"* ]]
  [[ $output == *"Spec: $PWD/.bond/specs/login.md. Lead: lead. Mind the rate limit."* ]]
}

@test "a researcher may start on the default branch and is labelled with its spike" {
  run bond-spawn researcher cache "Which cache fits?"
  [ "$status" -eq 0 ]
  [ -d .bond/wt/cache-spike ]
  [ -d .bond/spikes ]

  run cat "$HC_STATE/run.log"
  [[ $output == *"--label role=researcher --label spike=cache --label doing=Researching: Which cache fits?"* ]]
  [[ $output == *"--label question=Which cache fits?"* ]]
  [[ $output == *"Question: Which cache fits?. Findings file: $PWD/.bond/spikes/cache.md"* ]]
}

@test "a reviewer needs the integrated worktree" {
  git switch -q -c feature/login

  run bond-spawn reviewer login spec
  [ "$status" -eq 1 ]
  [[ $output == *"integrate first"* ]]
}

@test "a skill review needs a Claude Code reviewer" {
  git switch -q -c feature/login
  mkdir -p .bond/wt/login
  repo_config <<'EOF'
[agent:reviewer]
agent = pi
EOF

  run bond-spawn reviewer login /review
  [ "$status" -eq 1 ]
  [[ $output == *"is a Claude Code skill"* ]]
}

@test "max_agents holds the lead back with exit 75" {
  git switch -q -c feature/login
  repo_config <<'EOF'
max_agents = 1
EOF
  echo '{"terminals":[{"address":"t1"}]}' >"$HC_STATE/ls.json"
  terminal t1 '{"parent":"lead","labels":{"role":"researcher"},"status":{"state":"working"}}'
  spec login

  run bond-spawn coder login
  [ "$status" -eq 75 ]

  terminal t1 '{"parent":"lead","labels":{"role":"researcher"},"status":{"state":"idle"}}'
  run bond-spawn coder login
  [ "$status" -eq 0 ]
}

@test "a reviewer waits for the lead's test run of the integrated commit" {
  git switch -q -c feature/login
  git worktree add -q .bond/wt/login -b bond/login
  mkdir -p .bond/reviews
  head=$(git -C .bond/wt/login rev-parse HEAD)

  run bond-spawn reviewer login spec
  [ "$status" -eq 1 ]
  [[ $output == *"run the tests on .bond/wt/login first"*"first line: commit $head"* ]]

  git -C .bond/wt/login commit -q --allow-empty -m newer
  printf 'commit %s\nok\n' "$head" >.bond/reviews/login-tests.txt
  run bond-spawn reviewer login spec
  [ "$status" -eq 1 ]

  printf 'commit %s\nok\n' "$(git -C .bond/wt/login rev-parse --short HEAD)" >.bond/reviews/login-tests.txt
  run bond-spawn reviewer login spec
  [ "$status" -eq 0 ]

  run cat "$HC_STATE/run.log"
  [[ $output == *"--label lens=spec"* ]]
  [[ $output == *"Test run: $PWD/.bond/reviews/login-tests.txt"* ]]
}

@test "the polisher needs the nits file, then works on its own branch from the round's" {
  git switch -q -c feature/login

  run bond-spawn polisher
  [ "$status" -eq 1 ]
  [[ $output == *"write the round's nits to $PWD/.bond/reviews/polish-feature-login.md first"* ]]

  mkdir -p .bond/reviews
  echo OPEN >.bond/reviews/polish-feature-login.md
  run bond-spawn polisher
  [ "$status" -eq 0 ]
  [ "$(git -C .bond/wt/polish-feature-login branch --show-current)" = bond/polish-feature-login ]

  run cat "$HC_STATE/run.log"
  [[ $output == *"--label role=polisher --label polish=polish-feature-login"* ]]
  [[ $output == *"Nits file: $PWD/.bond/reviews/polish-feature-login.md"* ]]
}

@test "a polisher's id is lower case and short enough for hc" {
  git switch -q -c feature/OL-2709-graph-gap-3-and-more-besides
  mkdir -p .bond/reviews
  echo OPEN >.bond/reviews/polish-feature-ol-2709-graph-gap.md

  run bond-spawn polisher
  [ "$status" -eq 0 ]
  [[ $(cat "$HC_STATE/run.log") == *"--name polish-feature-ol-2709-graph-gap "* ]]
}

@test "a task whose reviewers' names would exceed hc's 32 is refused before any worktree" {
  git switch -q -c feature/graph
  spec activity-guests-graph

  run bond-spawn coder activity-guests-graph
  [ "$status" -eq 1 ]
  [[ $output == *"activity-guests-graph-rev-security is 34 characters"*"at most 19 characters"* ]]
  [ ! -d .bond/wt/activity-guests-graph-code ]
  [ ! -e "$HC_STATE/run.log" ]
}

tested() {
  git switch -q -c feature/login
  git worktree add -q .bond/wt/login -b bond/login
  mkdir -p .bond/reviews
  printf 'commit %s\nok\n' "$(git -C .bond/wt/login rev-parse HEAD)" >.bond/reviews/login-tests.txt
}

@test "several reviews in one word each get a reviewer, with the note" {
  tested

  run bond-spawn reviewer login "spec /review,security" "Mind the cache."
  [ "$status" -eq 0 ]

  run cat "$HC_STATE/run.log"
  [ "${#lines[@]}" -eq 3 ]
  [[ ${lines[0]} == *"--name login-rev-spec "*"Mind the cache."* ]]
  [[ ${lines[1]} == *"--name login-rev-review "*"--label lens=/review"*"Mind the cache."* ]]
  [[ ${lines[2]} == *"--name login-rev-security "* ]]
}

@test "several reviews start all together or not at all" {
  tested
  repo_config <<'EOF2'
max_agents = 2
EOF2
  echo '{"terminals":[{"address":"t1"}]}' >"$HC_STATE/ls.json"
  terminal t1 '{"parent":"lead","labels":{"role":"coder"},"status":{"state":"working"}}'

  run bond-spawn reviewer login "spec code"
  [ "$status" -eq 75 ]
  [[ $output == *"2 reviews to start"* ]]
  [ ! -e "$HC_STATE/run.log" ]
}

@test "workers get their spec and plan by absolute path, and need a spec" {
  tested

  run bond-spawn coder login
  [ "$status" -eq 1 ]
  [[ $output == *"no spec at $PWD/.bond/specs/login.md"* ]]
  [ ! -d .bond/wt/login-code ]

  spec login
  bond-spawn tester login >/dev/null
  bond-spawn reviewer login spec >/dev/null

  run cat "$HC_STATE/run.log"
  [[ ${lines[0]} == *"Spec: $PWD/.bond/specs/login.md."* ]]
  [[ ${lines[1]} == *"Spec: $PWD/.bond/specs/login.md. Plan: $PWD/.bond/plan.md."* ]]
}
