#!/usr/bin/env bash
# Posts the offchain-onboarding epic and its seven sub-issues from issue-bodies/ (built from issue-draft.md).
# Run from anywhere: bash docs/research/issue-38/offchain-onboarding/post-issues.sh
# Placeholders in the bodies: #@@E@@ = the epic, #@@Sn@@ = sub-issue n.
set -euo pipefail
cd "$(dirname "$0")/issue-bodies"
R=DecentralizedGeo/geo-index
UP_R=DecentralizedGeo/location-protocol-dart; UP_N=18
num() { basename "$1"; }
declare -A N

# Replaces placeholders: known numbers become #n, unknown ones a readable "sub-issue n".
fill() {
  python3 -I -c '
import re,sys,json
b=open(sys.argv[1]).read(); n=json.loads(sys.argv[2])
b=re.sub(r"#@@S(\d)@@", lambda m: "#"+n[m.group(1)] if m.group(1) in n else "sub-issue "+m.group(1), b)
b=b.replace("#@@E@@", "#"+n["E"]) if "E" in n else b.replace("#@@E@@","the epic")
print(b,end="")' "$1" "$2"
}
nums() { local j="{"; for k in "${!N[@]}"; do j+="\"$k\":\"${N[$k]}\","; done; echo "${j%,}}"; }

epic_url=$(gh issue create -R $R --title "$(cat epic.title)" --label enhancement --label needs-triage --body "$(fill epic.md '{}')")
N[E]=$(num "$epic_url"); echo "epic #${N[E]} $epic_url"

for i in 1 2 3 4 5 6 7; do
  url=$(gh issue create -R $R --title "$(cat s$i.title)" --label enhancement --label needs-triage --body "$(fill s$i.md "$(nums)")")
  N[$i]=$(num "$url"); echo "sub $i #${N[$i]} $(cat s$i.title)"
  id=$(gh api repos/$R/issues/${N[$i]} --jq .id)
  gh api --method POST repos/$R/issues/${N[E]}/sub_issues -F sub_issue_id=$id >/dev/null
done

# Second pass: every body now gets every real number.
J=$(nums)
gh issue edit -R $R ${N[E]} --body "$(fill epic.md "$J")" >/dev/null
for i in 1 2 3 4 5 6 7; do gh issue edit -R $R ${N[$i]} --body "$(fill s$i.md "$J")" >/dev/null; done

# Fill the sub-issue numbers into the epic's checklist.
body=$(fill epic.md "$J")
for i in 1 2 3 4 5 6 7; do
  t=$(cat s$i.title)
  body=$(printf '%s' "$body" | python3 -I -c 'import sys;b=sys.stdin.read();t,n=sys.argv[1],sys.argv[2];print(b.replace("- [ ] "+t,"- [ ] #"+n+" "+t,1),end="")' "$t" "${N[$i]}")
done
gh issue edit -R $R ${N[E]} --body "$body" >/dev/null

# Native blocked_by edges: "sub blocker" pairs (blocker sN or a plain issue number in this repo).
block() { local bid; bid=$(gh api repos/$R/issues/$2 --jq .id); gh api --method POST repos/$R/issues/$1/dependencies/blocked_by -F issue_id=$bid >/dev/null; }
for pair in "2 1" "3 1" "3 2" "4 1" "4 2" "4 3" "4 7"; do set -- $pair; block ${N[$1]} ${N[$2]}; done
for s in 4 5; do block ${N[$s]} 46; block ${N[$s]} 47; done

# Cross-repo edge: sub 2 blocked by the upstream issue; the text link stays if the API refuses.
up_id=$(gh api repos/$UP_R/issues/$UP_N --jq .id)
if gh api --method POST repos/$R/issues/${N[2]}/dependencies/blocked_by -F issue_id=$up_id >/dev/null 2>&1; then
  echo "cross-repo edge: sub 2 blocked by $UP_R#$UP_N"
else
  echo "cross-repo edge refused; sub 2 keeps the URL in its body"
fi
echo "done: epic #${N[E]}, subs ${N[1]} ${N[2]} ${N[3]} ${N[4]} ${N[5]} ${N[6]} ${N[7]}"
