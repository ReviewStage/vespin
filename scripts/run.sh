#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIRECTORY=$(CDPATH= cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
# shellcheck source=scripts/lib/workspace.sh
source "$SCRIPT_DIRECTORY/lib/workspace.sh"

app_require_macos
app_require_node
app_ensure_dependencies

replace_running_app=true
use_preview=false
preview_address=
preview_address_given=false
instance=
remaining_arguments=$#
while ((remaining_arguments-- > 0)); do
    argument=$1
    shift
    if [[ $argument == --keep-running ]]; then
        replace_running_app=false
        continue
    fi
    if [[ $argument == --preview ]]; then
        use_preview=true
        if ((remaining_arguments > 0)) && [[ $1 == https://* ]]; then
            preview_address=$1
            preview_address_given=true
            shift
            ((remaining_arguments--))
        fi
        continue
    fi
    if [[ $argument == --instance ]]; then
        if ((remaining_arguments == 0)) || ! app_is_instance_name "$1"; then
            printf 'error: --instance takes a name of lower-case letters, digits, and single hyphens, at most %s long\n' \
                "$APP_INSTANCE_NAME_MAX_LENGTH" >&2
            exit 2
        fi
        instance=$1
        shift
        ((remaining_arguments--))
        continue
    fi
    set -- "$@" "$argument"
done

if [[ $use_preview == true ]]; then
    if [[ -z $preview_address ]]; then
        app_require_command gh
        app_require_command curl
        app_require_command jq
        preview_address=$("$SCRIPT_DIRECTORY/preview-address.sh")
    fi
    export APP_ACCOUNT_BASE_URL="${preview_address%/}/api/auth"
    if [[ -z $instance ]]; then
        preview_branch=
        if [[ $preview_address_given == false ]]; then
            preview_branch=$(git -C "$APP_REPO_ROOT" symbolic-ref --quiet --short HEAD || true)
        fi
        instance=$(app_preview_instance "$preview_address" "$preview_branch")
    fi
    printf 'preview: launching against %s\n' "$preview_address" >&2
fi

if [[ -n $instance ]]; then
    export APP_INSTANCE=$instance
    printf 'instance: launching as "%s", beside the plain Vespin Dev\n' "$(app_instance_app_name "$instance")" >&2
else
    unset APP_INSTANCE
fi

if [[ $replace_running_app == true ]]; then
    app_stop_running_app "$instance"
fi

cd "$APP_REPO_ROOT"
exec pnpm start -- "$@"
