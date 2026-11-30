#!/usr/bin/env bats

load helper

@test "the round is approved on its own branch, never the default one" {
  spec login

  run bond-approve login
  [ "$status" -eq 1 ]
  [[ $output == *"on main, its default branch"* ]]
  [ ! -e .bond/rounds ]
}

@test "every task needs its spec and a name hc can hold for each reviewer" {
  git switch -q -c feature/graph
  spec activity-guests-graph

  run bond-approve login
  [ "$status" -eq 1 ]
  [[ $output == *"no spec at $PWD/.bond/specs/login.md"* ]]

  run bond-approve activity-guests-graph
  [ "$status" -eq 1 ]
  [[ $output == *"at most 19 characters"* ]]
  [ ! -e .bond/rounds ]
}

@test "approval appends the round and keeps .bond out of git" {
  git switch -q -c feature/login
  spec login
  spec signup

  run bond-approve login signup
  [ "$status" -eq 0 ]
  [ "$(cat .bond/rounds)" = "feature/login login signup" ]
  [ "$(git status --porcelain)" = "" ]

  bond-approve login >/dev/null
  [ "$(tail -n 1 .bond/rounds)" = "feature/login login" ]
  [ "$(grep -c /.bond/ .git/info/exclude)" -eq 1 ]
}
