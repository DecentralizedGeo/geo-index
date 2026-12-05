#!/usr/bin/env bash
# Posts the api-swagger epic and its six sub-issues from issue-bodies/ (built from issue-draft.md).
# Run from this folder: bash post-issues.sh
set -euo pipefail
cd "$(dirname "$0")/issue-bodies"
R=DecentralizedGeo/geo-index
num() { basename "$1"; }

epic_url=$(gh issue create -R $R --title "$(cat epic.title)" --label enhancement --label needs-triage --body-file epic.md)
E=$(num "$epic_url"); echo "epic #$E $epic_url"

declare -A N
for i in 1 2 3 4 5 6; do
  label=enhancement; [ $i = 5 ] && label=bug
  body=$(sed -e "s/#E\b/#$E/g" -e "s/#1\b/#${N[1]:-1}/g" -e "s/#3\b/#${N[3]:-3}/g" s$i.md)
  url=$(gh issue create -R $R --title "$(cat s$i.title)" --label $label --label needs-triage --body "$body")
  N[$i]=$(num "$url"); echo "sub $i #${N[$i]} $(cat s$i.title)"
  id=$(gh api repos/$R/issues/${N[$i]} --jq .id)
  gh api --method POST repos/$R/issues/$E/sub_issues -F sub_issue_id=$id >/dev/null
done

# Native dependencies: 2 blocked by 1, 4 blocked by 3.
for pair in "2 1" "4 3"; do
  set -- $pair
  bid=$(gh api repos/$R/issues/${N[$2]} --jq .id)
  gh api --method POST repos/$R/issues/${N[$1]}/dependencies/blocked_by -F issue_id=$bid >/dev/null
done

# Fill the real numbers into the epic's checklist.
body=$(cat epic.md)
for i in 1 2 3 4 5 6; do
  t=$(cat s$i.title)
  body=$(printf '%s' "$body" | python3 -I -c 'import sys;b=sys.stdin.read();t,n=sys.argv[1],sys.argv[2];print(b.replace("- [ ] "+t,"- [ ] #"+n+" "+t,1),end="")' "$t" "${N[$i]}")
done
gh issue edit -R $R $E --body "$body" >/dev/null
echo "done: epic #$E, subs ${N[1]} ${N[2]} ${N[3]} ${N[4]} ${N[5]} ${N[6]}"
