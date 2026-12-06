#!/bin/bash
# 1) mark the owner's Google email as verified (admin rules need it)  2) register the Android signing key for Google sign-in
# 3) redeploy the AI server  4) deploy the website
P=my-money-1a67e; ME=$(gcloud config get-value account 2>/dev/null); T=$(gcloud auth print-access-token)
H=(-H "Authorization: Bearer $T" -H "x-goog-user-project: $P" -H "content-type: application/json")
echo "==> 1/4 verify owner email"
UID_=$(curl -s "${H[@]}" -X POST "https://identitytoolkit.googleapis.com/v1/projects/$P/accounts:lookup" -d "{\"email\":[\"$ME\"]}" | python3 -c "import sys,json;d=json.load(sys.stdin);u=(d.get('users') or [{}])[0];print(u.get('localId',''),u.get('emailVerified',False))")
echo "before: verified=${UID_#* }"; ID=${UID_%% *}
[ -n "$ID" ] && curl -s "${H[@]}" -X POST "https://identitytoolkit.googleapis.com/v1/projects/$P/accounts:update" -d "{\"localId\":\"$ID\",\"emailVerified\":true}" | python3 -c "import sys,json;print('after: verified=',json.load(sys.stdin).get('emailVerified'))"
echo "==> 2/4 Android SHA fingerprints"
APP=$(firebase apps:list ANDROID --project $P --json 2>/dev/null | python3 -c "import sys,json;r=json.load(sys.stdin).get('result',[]);print(next((a['appId'] for a in r if a.get('namespace')=='com.abosanad.balata'),''))")
echo "app: $APP"
for S in 13:28:CA:6B:8E:2C:8F:BF:BA:43:5A:45:2E:B5:6B:7B:48:E5:6C:ED 1B:27:6B:CD:C1:B9:71:AC:D9:76:16:62:B7:E5:02:BD:AC:A1:88:83:57:44:3A:D4:C2:9B:EF:A4:04:A6:61:E5; do
  firebase apps:android:sha:create "$APP" "$S" --project $P 2>&1 | tail -1; done
firebase apps:android:sha:list "$APP" --project $P 2>&1 | tail -6
echo "==> 3/4 AI server"
cd ~ && rm -rf balata-app && git clone -q --depth 1 https://github.com/PensellAi/balata-app && cd balata-app/server && echo "BALATA_OWNER=$ME" > functions/.env
gcloud functions deploy balataAI --gen2 --region europe-west1 --runtime nodejs22 --source functions --entry-point balataAI --trigger-http --allow-unauthenticated --memory 256Mi --max-instances 10 --timeout 30s --set-secrets GEMINI_KEY=GEMINI_KEY:latest --set-env-vars "BALATA_OWNER=$ME" --project "$P" -q 2>&1 | grep -E "^state:|ERROR"
echo "==> 4/4 website"
cd site && firebase deploy --only hosting,firestore:rules --project $P --non-interactive 2>&1 | tail -2
echo "==> ALL DONE"
