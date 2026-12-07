#!/bin/bash
# Runs the security-rules tests on the local Firestore emulator inside Cloud Shell. Touches no real data.
set -e
D=/tmp/rt; rm -rf $D; mkdir -p $D; cp /tmp/b/server/rules-test/* $D/; cp /tmp/b/server/site/firestore.rules $D/
sed -i 's/__OWNER_EMAIL__/owner@test.invalid/' $D/firestore.rules
cd $D; npm i -s --no-audit --no-fund >/dev/null 2>&1
echo '{"firestore":{"rules":"firestore.rules"},"emulators":{"firestore":{"port":8080},"ui":{"enabled":false}}}' > firebase.json
npx -y firebase-tools@14 emulators:exec --only firestore --project demo-balata "node test.mjs" 2>&1 | grep -E "PASS|FAIL|==>|Error" 
