#!/bin/bash
# shows the latest SMS that reached the app (time, sender, status, start of text)
P=my-money-1a67e; T=$(gcloud auth print-access-token)
curl -s -X POST -H "Authorization: Bearer $T" -H "Content-Type: application/json" \
 "https://firestore.googleapis.com/v1/projects/$P/databases/(default)/documents:runQuery" \
 -d '{"structuredQuery":{"from":[{"collectionId":"inbox","allDescendants":true}],"limit":500}}' > /tmp/inbox.json
ME=$(gcloud config get-value account 2>/dev/null) T=$T P=$P python3 - <<'PY'
import json,os,urllib.request
ME=os.environ['ME'].lower();T=os.environ['T'];P=os.environ['P']
def mine(w):
  try:
    q=urllib.request.Request(f'https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents/accounts/{w}',headers={'Authorization':'Bearer '+T});f=json.load(urllib.request.urlopen(q)).get('fields',{})
    m=[v.get('stringValue','').lower() for v in f.get('members',{}).get('arrayValue',{}).get('values',[])]
    return ME in m
  except Exception: return False
r=[x['document'] for x in json.load(open('/tmp/inbox.json')) if 'document' in x]
r.sort(key=lambda d:d['createTime'])
print('total',len(r))
acc={}
for d in r:
  w=d['name'].split('/documents/')[1].split('/')[1];acc.setdefault(w,[]).append(d)
for w,L in acc.items(): print('ACCOUNT',w[:6],'(YOU)' if mine(w) else '','msgs',len(L),'last',L[-1]['createTime'][:16])
for d in r[-25:]:
  f=d.get('fields',{});g=lambda k:list(f.get(k,{}).values())[0] if k in f else ''
  print(d['name'].split('/documents/')[1].split('/')[1][:6],d['createTime'][:16],'|',str(g('from'))[:20],'|',g('status'),'|',str(g('text'))[:45].replace('\n',' '))
PY
echo "==> INBOX CHECKED"
