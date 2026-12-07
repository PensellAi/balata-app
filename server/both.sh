#!/bin/bash
# deploys exactly the commit that was checked out (the deploy command pins it), never a fresh download
bash /tmp/b/server/redeploy.sh
bash /tmp/b/server/site-deploy.sh
