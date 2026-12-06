#!/bin/bash
# One-time setup from Google Cloud Shell: Gemini key (free tier, separate project) + Balata AI server + website.
# The key never prints: it goes straight from Google into Secret Manager.
P=my-money-1a67e
REG=europe-west1
say(){ echo; echo "==> $*"; }
OWNER=$(gcloud config get-value account 2>/dev/null)
cd ~ && rm -rf balata-app && git clone -q --depth 1 https://github.com/PensellAi/balata-app && cd balata-app/server || exit 1
echo "BALATA_OWNER=$OWNER" > functions/.env

say "1/5 Gemini project (no billing = free tier)"
AI=balata-ai-$(echo -n "$P" | md5sum | cut -c1-6)
gcloud projects describe "$AI" >/dev/null 2>&1 || gcloud projects create "$AI" --name="balata-ai" -q || exit 1
gcloud services enable generativelanguage.googleapis.com apikeys.googleapis.com --project "$AI" -q || exit 1

say "2/5 Gemini key -> Secret Manager"
gcloud services enable secretmanager.googleapis.com --project "$P" -q
KN=$(gcloud services api-keys list --project "$AI" --filter='displayName=balata-gemini' --format='value(name)' 2>/dev/null | head -1)
if [ -z "$KN" ]; then
  gcloud services api-keys create --project "$AI" --display-name=balata-gemini --api-target=service=generativelanguage.googleapis.com -q >/dev/null 2>&1
  sleep 5
  KN=$(gcloud services api-keys list --project "$AI" --filter='displayName=balata-gemini' --format='value(name)' | head -1)
fi
[ -z "$KN" ] && { echo "KEY FAILED"; exit 1; }
if ! gcloud secrets describe GEMINI_KEY --project "$P" >/dev/null 2>&1; then
  gcloud services api-keys get-key-string "$KN" --format='value(keyString)' | tr -d '\n' | gcloud secrets create GEMINI_KEY --project "$P" --replication-policy=automatic --data-file=- -q >/dev/null || exit 1
fi
echo "key stored (not shown)"

say "3/5 server APIs"
gcloud services enable cloudfunctions.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com run.googleapis.com eventarc.googleapis.com pubsub.googleapis.com logging.googleapis.com --project "$P" -q || exit 1
PN=$(gcloud projects describe "$P" --format='value(projectNumber)')
gcloud secrets add-iam-policy-binding GEMINI_KEY --project "$P" --member="serviceAccount:$PN-compute@developer.gserviceaccount.com" --role=roles/secretmanager.secretAccessor -q >/dev/null

say "4/5 deploy balataAI"
gcloud functions deploy balataAI --gen2 --region "$REG" --runtime nodejs22 --source functions --entry-point balataAI \
  --trigger-http --allow-unauthenticated --memory 256Mi --max-instances 10 --timeout 30s \
  --set-secrets GEMINI_KEY=GEMINI_KEY:latest --set-env-vars "BALATA_OWNER=$OWNER" --project "$P" -q 2>&1 | tail -4

say "5/5 website + rules"
cd site && if firebase projects:list >/dev/null 2>&1; then firebase deploy --only hosting,firestore:rules --project "$P" --non-interactive 2>&1 | tail -4; else echo "FIREBASE_LOGIN_NEEDED"; fi
cd ..
URL="https://$REG-$P.cloudfunctions.net/balataAI"
echo; echo "check: $(curl -s -o /dev/null -w '%{http_code}' -X POST "$URL")  (401 = server up, needs login)"
say "DONE"
