#!/usr/bin/env bats

load helper

integrated() {
  git worktree add -q .bond/wt/login -b bond/login
  mkdir -p .bond/reviews
  SLOTS=$BATS_TEST_TMPDIR/slots
  OUT=$PWD/.bond/reviews/login-tests.txt
}

@test "it needs a command and an integrated worktree" {
  run bond-test login
  [ "$status" -eq 2 ]
  [[ $output == *"set test_command"* ]]

  run bond-test login 'go test ./...'
  [ "$status" -eq 1 ]
  [[ $output == *"integrate first"* ]]
}

@test "it starts the run in its own terminal on the task's worktree" {
  integrated
  repo_config <<'EOF2'
test_command = make test
test_runs = 2
EOF2

  run bond-test login
  [ "$status" -eq 0 ]

  run cat "$HC_STATE/run.log"
  [[ $output == *"--name login-tests --cwd $PWD/.bond/wt/login --label task=login"* ]]
  [[ $output == *"--run $OUT $ROOT/.git/bond-test-slots 2 make test"* ]]
}

@test "a run writes its commit, output and exit code, and frees its slot" {
  integrated
  cd .bond/wt/login

  run bond-test --run "$OUT" "$SLOTS" 1 'echo hello; exit 3'
  [ "$status" -eq 3 ]
  [ "$(head -n 1 "$OUT")" = "commit $(git rev-parse HEAD)" ]
  grep -qx hello "$OUT"
  [ "$(tail -n 1 "$OUT")" = "exit 3" ]
  [ -z "$(ls "$SLOTS")" ]
}

@test "a run waits while every slot is held, and takes one whose runner died" {
  integrated
  cd .bond/wt/login
  mkdir -p "$SLOTS/1"
  sleep 30 &
  echo $! >"$SLOTS/1/pid"

  bond-test --run "$OUT" "$SLOTS" 1 'echo ran' 3>&- &
  sleep 2
  [ ! -e "$OUT" ]

  kill %1
  wait %2
  grep -qx ran "$OUT"
}

@test "a run gets its own state and data dirs, removed after" {
  integrated
  cd .bond/wt/login
  export XDG_STATE_HOME=$BATS_TEST_TMPDIR/real-state

  # shellcheck disable=SC2016 # expanded by the run's shell
  run bond-test --run "$OUT" "$SLOTS" 1 'echo "state=$XDG_STATE_HOME"; echo "data=$XDG_DATA_HOME"; touch "$XDG_STATE_HOME/x"'
  [ "$status" -eq 0 ]
  state=$(sed -n 's/^state=//p' "$OUT")
  data=$(sed -n 's/^data=//p' "$OUT")
  [[ $state == */bond-test.*/state ]]
  [[ $data == */bond-test.*/data ]]
  [ ! -e "$state" ]
  [ ! -e "$BATS_TEST_TMPDIR/real-state" ]
}
