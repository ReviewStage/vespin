#!/usr/bin/env bash
# affected-flows.sh -- name the Maestro flows a change runs, or the simulators it runs them on, from the paths it changed, comma-separated on one line.
#
# Usage: git diff --name-only origin/main... | apps/mobile/scripts/affected-flows.sh [--simulators]
#
# Reads the changed paths, relative to the repository's root, on standard
# input. A changed flow under maestro/ runs itself, a changed file under
# maestro/notification/ the notification flow, and a changed subflow every
# flow that runs it, through other subflows too. Every other path takes its
# flows from `maestro/affected-flows.json`, which says how it is matched; a
# path the map does not name runs the smoke flows, so a change no flow is
# known to cover still gets a few. A selection past the map's limit runs the
# smoke flows, every flow the change names or the map gives it, and a sample
# of the rest, the flows only a changed subflow reaches, up to the limit,
# since a per-PR run of every flow took hours, but a shared subflow reaches
# flows on every tab, which the smoke flows alone would leave unrun. The line is empty where nothing runs, and what was chosen and
# why is said on standard error.
#
# With --simulators, the line names the simulators those flows run on
# instead, as the map's `simulators` names them: the iPhone on every run,
# and the iPad and the Duo only where a changed path or a flow the change
# runs is theirs, or where a native input changed, which runs them all,
# since each simulator is a runner of its own and GitHub runs five at once.
set -euo pipefail

output=flows
if [[ "${1:-}" == "--simulators" ]]; then
    output=simulators
elif (($# > 0)); then
    echo "usage: $0 [--simulators]" >&2
    exit 2
fi

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
MAESTRO="$APP_DIRECTORY/maestro"
MAP="$MAESTRO/affected-flows.json"

# Prints the subflows under maestro/subflows/ that run any subflow named on
# standard input, by file name, and those named, until none is added.
subflows_running() {
    local found name file added
    found=$(cat)
    added=1
    while ((added)); do
        added=0
        for file in "$MAESTRO"/subflows/*.yaml; do
            grep -Fxq "$(basename "$file")" <<<"$found" && continue
            while IFS= read -r name; do
                if grep -Eq "(file|runFlow): *(subflows/)?$name\$" "$file"; then
                    found+=$'\n'$(basename "$file")
                    added=1
                    break
                fi
            done <<<"$found"
        done
    done
    printf '%s\n' "$found"
}

# Prints the flows that run any subflow named on standard input: the flows
# under maestro/ by name, and `notification` where one of its steps does.
flows_running() {
    local name file
    local names=()
    while IFS= read -r name; do names+=("$name"); done
    ((${#names[@]} > 0)) || return 0
    for file in "$MAESTRO"/*.yaml "$MAESTRO"/notification/*.yaml; do
        for name in "${names[@]}"; do
            if grep -Eq "(file|runFlow): *subflows/$name\$" "$file"; then
                if [[ "$file" == "$MAESTRO"/notification/* ]]; then
                    echo notification
                else
                    basename "$file" .yaml
                fi
                break
            fi
        done
    done
}

paths=()
changed=()
others=()
subflows=()
while IFS= read -r path; do
    [[ -z "$path" ]] && continue
    paths+=("$path")
    case "$path" in
    apps/mobile/maestro/config.yaml) others+=("$path") ;;
    apps/mobile/maestro/notification/*) changed+=(notification) ;;
    apps/mobile/maestro/subflows/*.yaml) subflows+=("$(basename "$path")") ;;
    apps/mobile/maestro/*/*) others+=("$path") ;;
    apps/mobile/maestro/*.yaml)
        # Note that a deleted flow runs nothing.
        [[ -f "$APP_DIRECTORY/../../$path" ]] && changed+=("$(basename "$path" .yaml)")
        ;;
    *) others+=("$path") ;;
    esac
done

selected=("${changed[@]+"${changed[@]}"}")
mapped=()
if ((${#subflows[@]} > 0)); then
    while IFS= read -r name; do
        [[ -n "$name" ]] && selected+=("$name")
    done < <(printf '%s\n' "${subflows[@]}" | subflows_running | flows_running)
fi

# Each other path's flows, those of the longest pattern it matches, or the
# smoke flows where none does.
if ((${#others[@]} > 0)); then
    while IFS= read -r name; do
        [[ -n "$name" ]] && mapped+=("$name")
    done < <(printf '%s\n' "${others[@]}" | jq -R . | jq -rs --slurpfile map "$MAP" '
        $map[0] as $map
        | def covers($path): . as $pattern | if startswith("*") then ($path | endswith($pattern[1:])) else ($path | startswith($pattern)) end;
        .[] as $path
        | [$map.areas[] | . as $area | .paths[] | select(covers($path)) | {suffix: startswith("*"), length: length, flows: $area.flows}]
        | if length == 0 then
            ("note: \($path) is in no area, so it runs the smoke flows\n" | stderr | empty), $map.smoke[]
          else max_by([.suffix, .length]).flows[] end')
    selected+=("${mapped[@]+"${mapped[@]}"}")
fi

smoke=$(jq -r '.smoke[]' "$MAP")
limit=$(jq -r '.limit' "$MAP")
unique=$(printf '%s\n' "${selected[@]+"${selected[@]}"}" | sed '/^$/d' | sort -u)
count=$(printf '%s' "$unique" | grep -c . || true)
# Note that the sample is spread evenly over the rest by name, so it is the
# same on every push, and takes flows from across the app, since flows of
# one place share the start of their names (`settings-`, `tasks-`). Note too
# that every flow the change names or the map gives it is kept whatever the
# limit, because a change to the map itself also ran the smoke flows, which
# pushed a pull request past the limit and sampled away the one flow it
# existed to fix (thread-latest, STAG-8529); only the flows a changed subflow
# alone reaches are sampled.
if ((count > limit)); then
    kept=$(printf '%s\n' $smoke "${changed[@]+"${changed[@]}"}" "${mapped[@]+"${mapped[@]}"}" | sed '/^$/d' | sort -u)
    sample=$(comm -23 <(printf '%s\n' "$unique") <(printf '%s\n' "$kept") |
        awk -v room="$((limit - $(printf '%s\n' "$kept" | grep -c .)))" '
            { rest[NR] = $0 }
            END { for (i = 0; i < room && i < NR; i++) print rest[int(i * NR / room) + 1] }')
    echo "note: $count flows past the limit of $limit, so the smoke flows, the flows the change names or maps to, and a sample of the rest run:" $sample >&2
    unique=$(printf '%s\n' "$kept" $sample | sed '/^$/d' | sort -u)
fi

# Note that a name the map holds with no flow beside it, such as one another
# branch adds, is left out rather than failing the run.
flows=()
while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    if [[ "$name" == notification || -f "$MAESTRO/$name.yaml" ]]; then
        flows+=("$name")
    else
        echo "note: no flow named \"$name\" under maestro/, so it is left out" >&2
    fi
done <<<"$unique"

# Each simulator the flows run on, with why, a tab between. Note that a
# path matches a simulator's patterns as an area's paths match, and a flow
# its flows by how the flow's name starts.
simulators=()
while IFS=$'\t' read -r name why; do
    [[ -z "$name" ]] && continue
    simulators+=("$name")
    echo "note: $name runs $why" >&2
done < <(jq -rn --slurpfile map "$MAP" \
    --argjson paths "$(printf '%s\n' "${paths[@]+"${paths[@]}"}" | jq -Rsc 'split("\n") | map(select(length > 0))')" \
    --argjson flows "$(printf '%s\n' "${flows[@]+"${flows[@]}"}" | jq -Rsc 'split("\n") | map(select(length > 0))')" '
    def covers($path): . as $pattern | if startswith("*") then ($path | endswith($pattern[1:])) else ($path | startswith($pattern)) end;
    def first_path($patterns): first($paths[] as $path | $patterns[] | select(covers($path)) | $path) // empty;
    def first_flow($starts): first($flows[] as $flow | $starts[] | select(. as $start | $flow | startswith($start)) | $flow) // empty;
    $map[0].simulators as $simulators
    | ([first_path($simulators.every) | "for the native input \(.)"] | first) as $native
    | $simulators.devices[]
    | (.paths // []) as $own_paths
    | (.flows // []) as $own_flows
    | [.name, (
        if $own_paths == [] and $own_flows == [] then "on every run"
        else $native
          // (first_path($own_paths) | "for \(.)")
          // (first_flow($own_flows) | "for the flow \(.)")
          // empty
        end)]
    | select(length == 2)
    | @tsv')

echo "flows: ${flows[*]:-none}" >&2
if [[ "$output" == simulators ]]; then
    line=("${simulators[@]+"${simulators[@]}"}")
else
    line=("${flows[@]+"${flows[@]}"}")
fi
(
    IFS=,
    echo "${line[*]+"${line[*]}"}"
)
