#!/usr/bin/env bash
set -euo pipefail

repo="${1:-$(gh repo view --json nameWithOwner -q .nameWithOwner)}"
root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ruleset_file="$root/rulesets/protect-main-develop.json"
ruleset_name="$(python3 -c 'import json,sys;print(json.load(open(sys.argv[1]))["name"])' "$ruleset_file")"

gh api -X PATCH "repos/$repo" --input - >/dev/null <<'JSON'
{
  "security_and_analysis": {
    "secret_scanning": { "status": "enabled" },
    "secret_scanning_push_protection": { "status": "enabled" }
  }
}
JSON
echo "secret scanning and push protection enabled on $repo"

existing="$(gh api "repos/$repo/rulesets" --jq ".[] | select(.name==\"$ruleset_name\") | .id")"
if [[ -n "$existing" ]]; then
  gh api -X PUT "repos/$repo/rulesets/$existing" --input "$ruleset_file" >/dev/null
  echo "ruleset $ruleset_name updated (id $existing)"
else
  gh api -X POST "repos/$repo/rulesets" --input "$ruleset_file" >/dev/null
  echo "ruleset $ruleset_name created"
fi
