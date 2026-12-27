#!/usr/bin/env bash
token_file="${HOME:-}/.config/vespin/github-token"
if [ -z "${GH_TOKEN:-}" ] && [ -z "${GITHUB_TOKEN:-}" ] && [ -n "${VESPIN_GIT_CREDENTIAL_URL:-}" ] && [ -n "${VESPIN_GIT_CREDENTIAL_TOKEN:-}" ]; then
  ask=$'protocol=https\nhost=github.com\n'
  if remote="$(git config --get remote.origin.url 2>/dev/null)"; then
    case "$remote" in
      https://github.com/*)
        repo_path="${remote#https://github.com/}"
        repo_path="${repo_path%/}"
        repo_path="${repo_path%.git}.git"
        ask="${ask}path=${repo_path}"$'\n'
        ;;
    esac
  fi
  token="${VESPIN_GIT_CREDENTIAL_TOKEN//\\/\\\\}"
  token="${token//\"/\\\"}"
  token="${token//$'\n'/}"
  token="${token//$'\r'/}"
  if answer="$(printf 'header = "Authorization: Bearer %s"\n' "$token" | curl -q --fail --silent --max-time 10 -X POST --data-raw "$ask" -K - "$VESPIN_GIT_CREDENTIAL_URL")"; then
    while IFS= read -r line || [ -n "$line" ]; do
      case "$line" in
        password=*)
          pw="${line#password=}"
          if [ -n "$pw" ]; then
            GH_TOKEN="$pw"
            export GH_TOKEN
          fi
          break
          ;;
      esac
    done <<< "$answer"
  fi
elif [ -z "${GH_TOKEN:-}" ] && [ -r "$token_file" ]; then
  GH_TOKEN="$(cat "$token_file")"
  export GH_TOKEN
fi
if [ -n "${GH_TOKEN:-}${GITHUB_TOKEN:-}" ] && [ "${GIT_CONFIG_COUNT:-0}" -gt 0 ] 2>/dev/null; then
  shopt -s nocasematch
  kept=0
  dropped=""
  for ((at = 0; at < GIT_CONFIG_COUNT; at++)); do
    key_name="GIT_CONFIG_KEY_$at"
    value_name="GIT_CONFIG_VALUE_$at"
    key="${!key_name-}"
    value="${!value_name-}"
    unset "$key_name" "$value_name"
    if [[ "$key" == url.*.insteadof ]] && [[ "$value" == https://github.com || "$value" == https://github.com/ ]]; then
      dropped=1
      continue
    fi
    export "GIT_CONFIG_KEY_$kept=$key" "GIT_CONFIG_VALUE_$kept=$value"
    kept=$((kept + 1))
  done
  shopt -u nocasematch
  if [ -n "${dropped:-}" ] && [ -n "${repo_path:-}" ]; then
    for scope in "https://github.com/${repo_path}" "https://github.com/${repo_path%.git}"; do
      export "GIT_CONFIG_KEY_$kept=credential.$scope.helper" "GIT_CONFIG_VALUE_$kept="
      kept=$((kept + 1))
      export "GIT_CONFIG_KEY_$kept=credential.$scope.helper" "GIT_CONFIG_VALUE_$kept=!gh auth git-credential"
      kept=$((kept + 1))
    done
  fi
  export GIT_CONFIG_COUNT="$kept"
fi
if [ "${1:-}" = stack ]; then shift; exec /usr/local/lib/gh-stack/gh-stack "$@"; fi
exec /usr/bin/gh "$@"
