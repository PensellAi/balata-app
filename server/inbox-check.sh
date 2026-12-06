#!/bin/bash
# shows the latest SMS that reached the app (time, sender, status, start of text)
P=my-money-1a67e; T=$(gcloud auth print-access-token)
curl -s -X POST -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
 "https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents:runQuery" \
 -d '{"structuredQuery":{"from":[{"collectionId":"inbox","allDescendants":true}],"limit":500}}' > /tmp/inbox.json
python3 - <<'PY'
import json
r=[x['document'] for x in json.load(open('/tmp/inbox.json')) if 'document' in x]
r.sort(key=lambda d:d['createTime'])
print('total',len(r))
acc={}
for d in r:
  w=d['name'].split('/documents/')[1].split('/')[1];acc.setdefault(w,[]).append(d)
for w,L in acc.items(): print('ACCOUNT',w[:6],'msgs',len(L),'last',L[-1]['createTime'][:16])
for d in r[-25:]:
  f=d.get('fields',{});g=lambda k:list(f.get(k,{}).values())[0] if k in f else ''
  print(d['name'].split('/documents/')[1].split('/')[1][:6],d['createTime'][:16],'|',str(g('from'))[:20],'|',g('status'),'|',str(g('text'))[:45].replace('\n',' '))
PY
echo "==> INBOX CHECKED"
