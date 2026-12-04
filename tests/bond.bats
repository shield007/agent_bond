load helper

@test "a lead whose agent has exited is replaced" {
  terminal lead-repo '{"state":"live","pid":9,"foreground":{"pid":9,"name":"bash"}}'

  run bond "build it"

  [ "$status" -eq 0 ]
  [ "$(cat "$HC_STATE/calls.log")" = "kill lead-repo
rm lead-repo" ]
  grep -q -- "--name lead-repo" "$HC_STATE/run.log"
}

@test "a working lead is left alone" {
  terminal lead-repo '{"state":"live","pid":9,"foreground":{"pid":9,"name":"claude"}}'

  run bond "build it"

  [ ! -e "$HC_STATE/calls.log" ]
}

@test "specs from before rounds were recorded are not shown as a plan" {
  spec old

  bond "build it"

  [ "$(bond-progress)" = "plan 0" ]
}

@test "an option is not taken as a task" {
  run bond --help

  [ "$status" -eq 2 ]
  [ ! -e "$HC_STATE/run.log" ]
}
