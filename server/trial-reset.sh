#!/bin/bash
# Gives every account that is not currently paid a fresh 14-day Balata Pro trial starting today.
# Never shortens a longer trial, never touches paid accounts, balances or any other data.
# Dry run by default; APPLY=1 writes.
P=my-money-1a67e; T=$(gcloud auth print-access-token)
T=$T P=$P APPLY=${APPLY:-0} python3 - <<'PY'
import json,os,urllib.request,datetime as dt
T=os.environ['T'];P=os.environ['P'];AP=os.environ['APPLY']=='1'
base=f'https://firestore.googleapis.com/v1/projects/{P}/databases/(default)/documents'
def req(u,m='GET',b=None):
  r=urllib.request.Request(u,method=m,data=json.dumps(b).encode() if b else None,headers={'Authorization':'Bearer '+T,'Content-Type':'application/json'})
  return json.load(urllib.request.urlopen(r))
now=dt.datetime.now(dt.timezone.utc);new=now+dt.timedelta(days=14)
ts=lambda f:dt.datetime.fromisoformat(f['timestampValue'].replace('Z','+00:00')) if f and 'timestampValue' in f else None
docs=[];tok=''
while True:
  r=req(base+'/accounts?pageSize=300'+('&pageToken='+tok if tok else ''));docs+=r.get('documents',[]);tok=r.get('nextPageToken')
  if not tok:break
paid=skip=todo=0
for d in docs:
  f=d.get('fields',{});pu=ts(f.get('paidUntil'));te=ts(f.get('trialEnds'))
  if pu and pu>now: paid+=1;continue
  if te and te>=new: skip+=1;continue
  todo+=1
  if AP: req('https://firestore.googleapis.com/v1/'+d['name']+'?updateMask.fieldPaths=trialEnds','PATCH',{'fields':{'trialEnds':{'timestampValue':new.strftime('%Y-%m-%dT%H:%M:%SZ')}}})
print(f'accounts {len(docs)} | paid (unchanged) {paid} | already longer (unchanged) {skip} | {"UPDATED" if AP else "would update"} {todo} -> Pro until {new:%Y-%m-%d}')
PY
echo "==> TRIAL RESET $([ "$APPLY" = 1 ] && echo APPLIED || echo DRY RUN)"
