#!/bin/bash
# One-time database housekeeping (safe to run again):
#  - old error reports and voice-usage counters delete themselves (Firestore TTL on the "exp" field)
#  - a daily backup kept 7 days, next to the weekly one
P=my-money-1a67e
for g in errors u s; do gcloud firestore fields ttls update exp --collection-group=$g --enable-ttl --async --project $P --quiet >/dev/null 2>&1 && echo "TTL on $g: requested"; done
if gcloud firestore backups schedules list --database='(default)' --project $P --format='value(dailyRecurrence)' 2>/dev/null | grep -q .; then echo "daily backup: already on"
else gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=7d --project $P --quiet >/dev/null 2>&1 && echo "daily backup: turned on (kept 7 days)"; fi
gcloud firestore backups schedules list --database='(default)' --project $P --format='table(name.basename(),retention,dailyRecurrence,weeklyRecurrence.day)'
echo "==> OPS DONE"
