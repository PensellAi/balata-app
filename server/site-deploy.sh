#!/bin/bash
cd ~ && rm -rf balata-app && git clone -q --depth 1 https://github.com/PensellAi/balata-app && cd balata-app/server/site && firebase deploy --only hosting,firestore:rules --project my-money-1a67e --non-interactive 2>&1 | tail -3; echo "==> SITE DEPLOYED"
