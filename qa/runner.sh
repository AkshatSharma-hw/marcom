#!/bin/bash
# MarComm QA runner for the MacBook: leave it running. Every 10 minutes it pulls the
# qa-tools branch, runs each new or changed person script in qa/people/, and pushes the
# results (qa/runs/people/<id>/) back to qa-tools. Needs the preview server on 4173.
# Usage: bash qa/runner.sh        Stop with Ctrl-C.
cd "$(dirname "$0")/.."
while true; do
  git pull -q --rebase origin qa-tools
  for f in qa/people/[A-Z]*.mjs; do
    [ -e "$f" ] || continue
    id=$(basename "$f" | cut -d- -f1-2)
    sum=$(shasum "$f" | cut -c1-12)
    mark="qa/runs/people/$id/ran-$sum"
    [ -e "$mark" ] && continue
    echo "== $(date '+%H:%M') running $f"
    node "$f" | tail -40
    mkdir -p "qa/runs/people/$id" && touch "$mark"
    git add -f "qa/runs/people/$id" && git commit -qm "QA run $id" && git push -q origin qa-tools || echo "push failed, will retry"
  done
  sleep 600
done
