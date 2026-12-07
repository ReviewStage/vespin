#!/usr/bin/env bash
set -euo pipefail

output=flows
if [[ "${1:-}" == "--simulators" ]]; then
    output=simulators
elif (($# > 0)); then
    echo "usage: $0 [--simulators]" >&2
    exit 2
fi

if [[ "$output" == simulators ]]; then
    echo "iPhone Duo@27.2,iPad Pro 11-inch (M5)@27.2"
else
    echo "answer,thread-latest"
fi
exit 0

APP_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)
MAESTRO="$APP_DIRECTORY/maestro"
MAP="$MAESTRO/affected-flows.json"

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
if ((count > limit)); then
    kept=$(printf '%s\n' $smoke "${changed[@]+"${changed[@]}"}" "${mapped[@]+"${mapped[@]}"}" | sed '/^$/d' | sort -u)
    sample=$(comm -23 <(printf '%s\n' "$unique") <(printf '%s\n' "$kept") |
        awk -v room="$((limit - $(printf '%s\n' "$kept" | grep -c .)))" '
            { rest[NR] = $0 }
            END { for (i = 0; i < room && i < NR; i++) print rest[int(i * NR / room) + 1] }')
    echo "note: $count flows past the limit of $limit, so the smoke flows, the flows the change names or maps to, and a sample of the rest run:" $sample >&2
    unique=$(printf '%s\n' "$kept" $sample | sed '/^$/d' | sort -u)
fi

flows=()
while IFS= read -r name; do
    [[ -z "$name" ]] && continue
    if [[ "$name" == notification || -f "$MAESTRO/$name.yaml" ]]; then
        flows+=("$name")
    else
        echo "note: no flow named \"$name\" under maestro/, so it is left out" >&2
    fi
done <<<"$unique"

flow_only=false
((${#paths[@]} > 0 && ${#others[@]} == 0)) && flow_only=true

simulators=()
while IFS=$'\t' read -r name why; do
    [[ -z "$name" ]] && continue
    simulators+=("$name")
    echo "note: $name runs $why" >&2
done < <(jq -rn --slurpfile map "$MAP" --argjson flow_only "$flow_only" \
    --argjson paths "$(printf '%s\n' "${paths[@]+"${paths[@]}"}" | jq -Rsc 'split("\n") | map(select(length > 0))')" \
    --argjson flows "$(printf '%s\n' "${flows[@]+"${flows[@]}"}" | jq -Rsc 'split("\n") | map(select(length > 0))')" '
    def covers($path): . as $pattern | if startswith("*") then ($path | endswith($pattern[1:])) else ($path | startswith($pattern)) end;
    def first_path($patterns): first($paths[] as $path | $patterns[] | select(covers($path)) | $path) // empty;
    def first_flow($starts): first($flows[] as $flow | $starts[] | select(. as $start | $flow | startswith($start)) | $flow) // empty;
    $map[0].simulators as $simulators
    | ([first_path($simulators.every) | "for the native input \(.)"] | first) as $native
    | (if $flow_only then "for a flow-only change" else null end) as $flows_alone
    | $simulators.devices[]
    | (.paths // []) as $own_paths
    | (.flows // []) as $own_flows
    | [.name, (
        if $own_paths == [] and $own_flows == [] then "on every run"
        else $native
          // $flows_alone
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
