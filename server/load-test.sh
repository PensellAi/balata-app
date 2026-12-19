#!/bin/bash
# 1000 fake users against a local Firestore emulator inside Cloud Shell. Touches no real data, costs nothing.
D=/tmp/lt; rm -rf $D; mkdir -p $D; cp /tmp/b/server/loadtest/* $D/; cd $D; npm i -s --no-audit --no-fund >/dev/null 2>&1
echo '{"emulators":{"firestore":{"port":8085},"ui":{"enabled":false}}}' > firebase.json
npx -y firebase-tools@14 emulators:exec --only firestore --project demo-balata "node load.js" 2>&1 | grep -E "==|ok |Refusing|Error"
echo "==> LOAD TEST DONE"
