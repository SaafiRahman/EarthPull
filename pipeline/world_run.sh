#!/usr/bin/env bash
# World Data Run (vault/World Data Run.md): every region group in the brief's order, one after another.
# Resumable: every step caches, so rerunning this picks up where a stop left off (finished steps redo from cache).
# Progress: pipeline/data/logs/world_run.log (one line per country step), status.csv, <CC>.log.
#   bash pipeline/world_run.sh            all groups
#   bash pipeline/world_run.sh asia       from a group onwards
cd "$(dirname "$0")/.." || exit 1
groups=(europe oceania south-america asia africa antarctic)
start=${1:-europe}
go=0
for g in "${groups[@]}"; do
  [ "$g" = "$start" ] && go=1
  [ $go = 1 ] || continue
  # Hold: stop before the next group while pipeline/data/HOLD exists (e.g. to put a finished group into the game)
  if [ -f pipeline/data/HOLD ]; then
    echo "=== $(date '+%Y-%m-%d %H:%M') holding before group $g (pipeline/data/HOLD: $(cat pipeline/data/HOLD))" >> pipeline/data/logs/world_run.log
    exit 0
  fi
  echo "=== $(date '+%Y-%m-%d %H:%M') group $g" >> pipeline/data/logs/world_run.log
  PYTHONIOENCODING=utf-8 pipeline/.venv/Scripts/python -u pipeline/run.py "$g" --jobs 3 >> pipeline/data/logs/world_run.log 2>&1
  echo "=== $(date '+%Y-%m-%d %H:%M') group $g finished (exit $?)" >> pipeline/data/logs/world_run.log
done
