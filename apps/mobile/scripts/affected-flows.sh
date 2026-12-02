#!/usr/bin/env bash
# affected-flows.sh -- name the Maestro flows a change runs, from the paths it changed, comma-separated on one line.
#
# Usage: git diff --name-only origin/main... | apps/mobile/scripts/affected-flows.sh
#
# Reads the changed paths, relative to the repository's root, on standard
# input. A changed flow under maestro/ runs itself, a changed file under
# maestro/notification/ the notification flow, and a changed subflow every
# flow that runs it, through other subflows too. Every other path takes its
# flows from `maestro/affected-flows.json`, which says how it is matched; a
# path the map does not name runs the smoke flows, so a change no flow is
# known to cover still gets a few. A selection past the map's limit runs the
# smoke flows and the changed flows alone, since a per-PR run of every flow
# took hours. The line is empty where nothing runs, and what was chosen and
# why is said on standard error.
set -euo pipefail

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

changed=()
others=()
subflows=()
while IFS= read -r path; do
    [[ -z "$path" ]] && continue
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
if ((${#subflows[@]} > 0)); then
    while IFS= read -r name; do
        [[ -n "$name" ]] && selected+=("$name")
    done < <(printf '%s\n' "${subflows[@]}" | subflows_running | flows_running)
fi

# Each other path's flows, those of the longest pattern it matches, or the
# smoke flows where none does.
if ((${#others[@]} > 0)); then
    while IFS= read -r name; do
        [[ -n "$name" ]] && selected+=("$name")
    done < <(printf '%s\n' "${others[@]}" | jq -R . | jq -rs --slurpfile map "$MAP" '
        $map[0] as $map
        | def covers($path): . as $pattern | if startswith("*") then ($path | endswith($pattern[1:])) else ($path | startswith($pattern)) end;
        .[] as $path
        | [$map.areas[] | . as $area | .paths[] | select(covers($path)) | {suffix: startswith("*"), length: length, flows: $area.flows}]
        | if length == 0 then
            ("note: \($path) is in no area, so it runs the smoke flows\n" | stderr | empty), $map.smoke[]
          else max_by([.suffix, .length]).flows[] end')
fi

smoke=$(jq -r '.smoke[]' "$MAP")
limit=$(jq -r '.limit' "$MAP")
unique=$(printf '%s\n' "${selected[@]+"${selected[@]}"}" | sed '/^$/d' | sort -u)
count=$(printf '%s' "$unique" | grep -c . || true)
if ((count > limit)); then
    echo "note: $count flows past the limit of $limit, so only the smoke flows and the changed flows run" >&2
    unique=$(printf '%s\n' $smoke "${changed[@]+"${changed[@]}"}" | sed '/^$/d' | sort -u)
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

echo "flows: ${flows[*]:-none}" >&2
(
    IFS=,
    echo "${flows[*]+"${flows[*]}"}"
)
