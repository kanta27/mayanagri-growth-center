"""Convert the supplied Attendee Dataset.xlsx into a compact, deduplicated JSON for the Growth Center.
Dedup rules (from the dataset Read me): identical repeated stable IDs are import copies and count once.
Timestamps are IST wall-clock, exported as 'YYYY-MM-DDTHH:MM:SS' strings (lexicographically comparable)."""
import json, sys, openpyxl, os
SRC = sys.argv[1] if len(sys.argv) > 1 else 'Datasets/Attendee Dataset.xlsx'
OUT = sys.argv[2] if len(sys.argv) > 2 else 'site/data/attendee.json'
wb = openpyxl.load_workbook(SRC, data_only=True)
def rows(n):
    it = wb[n].iter_rows(values_only=True); h = next(it)
    return [dict(zip(h, r)) for r in it if any(v is not None for v in r)]
def ts(v): return v.strftime('%Y-%m-%dT%H:%M:%S') if v else None
def dedup(rs, key):
    seen = {}
    for r in rs: seen.setdefault(r[key], r)
    return list(seen.values()), len(rs) - len(seen)
dupes = {}
ev = rows('Event')[0]
out = {
  'event': {'name': ev['event_name'], 'history_start': ts(ev['history_start'])[:10], 'history_end': ts(ev['history_end'])[:10],
            'starts_at': ts(ev['event_starts_at']), 'ends_at': ts(ev['event_ends_at']), 'currency': ev['currency']},
  'targets': [{'effective_at': ts(t['effective_at']), 'people_goal': t['identified_external_people_goal'], 'registration_goal': t['registration_goal'],
               'visitor_goal': t['unique_external_visitors_goal'], 'budget_inr': t['marketing_budget_inr'], 'version': t['target_version']} for t in rows('Targets')],
  'campaigns': [{'id': c['campaign_id'], 'name': c['campaign_name'], 'channel': c['channel'], 'audience': c['target_audience'], 'objective': c['objective'],
                 'owner': c['owner_name'], 'owner_id': c['owner_id'], 'start': ts(c['planned_start_at']), 'end': ts(c['planned_end_at'])} for c in rows('Campaigns')],
}
d, dupes['daily'] = dedup(rows('Daily Marketing'), 'activity_id')
# daily: [date, campaign, impressions, clicks, reach, sessions, reg_starts, spend]
out['daily'] = [[ts(r['activity_date'])[:10], r['campaign_id'], int(r['impressions'] or 0), int(r['clicks'] or 0), int(r['reported_reach'] or 0),
                 int(r['landing_page_sessions'] or 0), int(r['registration_starts'] or 0), int(r['marketing_spend_inr'] or 0)] for r in d]
p, dupes['people'] = dedup(rows('People'), 'person_id')
# people: [id, type, first_seen, first_touch, first_campaign]
out['people'] = [[r['person_id'], r['person_type'], ts(r['first_seen_at']), r['first_touch_source'], r['first_campaign_id']] for r in p]
i, dupes['interactions'] = dedup(rows('Interest and Engagement'), 'interaction_id')
# interactions: [person, campaign, ts, type]
out['interactions'] = [[r['person_id'], r['campaign_id'], ts(r['occurred_at']), r['event_type']] for r in i]
g, dupes['registrations'] = dedup(rows('Registrations'), 'registration_id')
out['registrations'] = [[r['registration_id'], r['person_id'], r['campaign_id'], ts(r['registered_at'])] for r in g]
h, dupes['history'] = dedup(rows('Registration History'), 'history_id')
out['history'] = [[r['registration_id'], ts(r['effective_at']), r['status'], r['history_id']] for r in h]
c, dupes['checkins'] = dedup(rows('Check-ins'), 'event_id')
# checkins: [person, registration, campaign, ts, result, verification, source]
out['checkins'] = [[r['person_id'], r['registration_id'], r['campaign_id'], ts(r['occurred_at']), r['result'], r['verification'], r['source']] for r in c]
out['import_duplicates_removed'] = dupes
os.makedirs(os.path.dirname(OUT), exist_ok=True)
json.dump(out, open(OUT, 'w'), separators=(',', ':'))
print(OUT, os.path.getsize(OUT)//1024, 'KB', dupes)
