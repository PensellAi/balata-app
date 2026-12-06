#!/bin/bash
# the owner's email is not kept in the public repo: it is filled in here from the signed-in Cloud Shell account
ME=$(gcloud config get-value account 2>/dev/null)
cd ~ && rm -rf balata-app && git clone -q --depth 1 https://github.com/PensellAi/balata-app && cd balata-app/server/site || exit 1
grep -rl "__OWNER_EMAIL__" public firestore.rules | xargs -r sed -i "s/__OWNER_EMAIL__/$ME/g"
[ -n "$(grep -rl __OWNER_EMAIL__ public firestore.rules)" ] && { echo "PLACEHOLDER LEFT"; exit 1; }
firebase deploy --only hosting,firestore:rules --project my-money-1a67e --non-interactive 2>&1 | tail -3; echo "==> SITE DEPLOYED"
