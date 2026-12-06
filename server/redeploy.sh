#!/bin/bash
# Re-deploy only the Balata AI server from Cloud Shell
P=my-money-1a67e;OWNER=$(gcloud config get-value account 2>/dev/null)
cd ~ && rm -rf balata-app && git clone -q --depth 1 https://github.com/PensellAi/balata-app && cd balata-app/server && echo "BALATA_OWNER=$OWNER" > functions/.env
gcloud functions deploy balataAI --gen2 --region europe-west1 --runtime nodejs22 --source functions --entry-point balataAI \
  --trigger-http --allow-unauthenticated --memory 256Mi --max-instances 10 --timeout 30s \
  --set-secrets GEMINI_KEY=GEMINI_KEY:latest --set-env-vars "BALATA_OWNER=$OWNER" --project "$P" -q 2>&1 | grep -E "state:|ERROR" ; echo "==> REDEPLOYED"
