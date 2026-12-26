#!/usr/bin/env bash

set -e

# Change to the initial working directory
cd "$INIT_CWD" || { echo "Failed to change directory to $INIT_CWD"; exit 1; }

# Function to check if index.tsx exists and run barrelsby if it doesn't
run_barrelsby() {
    local dir="$1"
    shift  # Remove the first argument (dir) from the list
    if [ ! -f "$dir/index.tsx" ]; then
        barrelsby -d "$dir" "$@"
    fi
}

# Test files, shared test suites (`*.contract.ts`), and the testing helpers are never re-exported from a package's barrels
TEST_EXCLUDES=(-e '\.(test|contract)\.tsx?$' -e '(^.*\/testing\/.*$)')

# A module under `internal/` is imported by its own package only, never re-exported
run_barrelsby "$INIT_CWD/src" -D -l all -q -S -e '(^.*\/react\/.*$)' -e '(^.*\/internal\/.*$)' "${TEST_EXCLUDES[@]}"

if [ -d "$INIT_CWD/src/react" ]; then
    run_barrelsby "$INIT_CWD/src/react" -D -l all -q -S "${TEST_EXCLUDES[@]}"
fi