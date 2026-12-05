#!/usr/bin/env bash
# Posts the docs-tightening epic and two sub-issues from issue-bodies/. Run: bash post-issues.sh
set -euo pipefail
cd "$(dirname "$0")/issue-bodies"
R=DecentralizedGeo/geo-index
num() { basename "$1"; }
for l in needs-info ready-for-human; do :; done  # labels for sub-issue 2's work are created by that issue, not here
epic_url=$(gh issue create -R $R --title "$(cat epic.title)" --label enhancement --label needs-triage --body-file epic.md)
E=$(num "$epic_url"); echo "epic #$E $epic_url"
declare -A N
for i in 1 2; do
  body=$(sed -e "s/#E\b/#$E/g" s$i.md)
  url=$(gh issue create -R $R --title "$(cat s$i.title)" --label enhancement --label needs-triage --body "$body")
  N[$i]=$(num "$url"); echo "sub $i #${N[$i]}"
  id=$(gh api repos/$R/issues/${N[$i]} --jq .id)
  gh api --method POST repos/$R/issues/$E/sub_issues -F sub_issue_id=$id >/dev/null
done
for blocker in 44 45; do
  bid=$(gh api repos/$R/issues/$blocker --jq .id)
  gh api --method POST repos/$R/issues/${N[1]}/dependencies/blocked_by -F issue_id=$bid >/dev/null
done
body=$(cat epic.md)
for i in 1 2; do t=$(cat s$i.title); body=$(printf '%s' "$body" | python3 -I -c 'import sys;b=sys.stdin.read();t,n=sys.argv[1],sys.argv[2];print(b.replace("- [ ] "+t,"- [ ] #"+n+" "+t,1),end="")' "$t" "${N[$i]}"); done
gh issue edit -R $R $E --body "$body" >/dev/null
echo "done: epic #$E, subs ${N[1]} ${N[2]}"
