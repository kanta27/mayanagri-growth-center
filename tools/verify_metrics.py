"""Independent ground truth for the Growth Center.

Recomputes the headline metrics straight from the Excel workbook with openpyxl (no shared code with the
JavaScript engine) and writes tools/ground_truth.json. `node tools/copilot_eval.js` then checks the engine
and the copilot against these numbers.

Run:  python tools/verify_metrics.py ["Datasets/Attendee Dataset.xlsx"]
"""
import json, os, sys
from collections import defaultdict
import openpyxl

SRC = sys.argv[1] if len(sys.argv) > 1 else os.path.join(os.path.dirname(__file__), '..', 'Datasets', 'Attendee Dataset.xlsx')
wb = openpyxl.load_workbook(SRC, data_only=True)

def rows(name):
    it = wb[name].iter_rows(values_only=True)
    head = next(it)
    return [dict(zip(head, r)) for r in it if any(v is not None for v in r)]

def dedup(rs, key):
    seen = {}
    for r in rs:
        seen.setdefault(r[key], r)
    return list(seen.values())

def iso(v):
    return v.strftime('%Y-%m-%dT%H:%M:%S') if v else None

daily = dedup(rows('Daily Marketing'), 'activity_id')
people = dedup(rows('People'), 'person_id')
regs = dedup(rows('Registrations'), 'registration_id')
hist = dedup(rows('Registration History'), 'history_id')
checks = dedup(rows('Check-ins'), 'event_id')
ptype = {p['person_id']: p['person_type'] for p in people}

def snapshot(day):
    cut = day + 'T23:59:59'
    ext = lambda pid: ptype.get(pid) == 'external'
    spend = defaultdict(int)
    for r in daily:
        if r['activity_date'].strftime('%Y-%m-%d') <= day:
            spend[r['campaign_id']] += int(r['marketing_spend_inr'] or 0)
    people_n = sum(1 for p in people if p['person_type'] == 'external' and iso(p['first_seen_at']) <= cut)
    latest = {}
    for h in sorted(hist, key=lambda h: iso(h['effective_at'])):
        if iso(h['effective_at']) <= cut:
            latest[h['registration_id']] = h['status']
    per = defaultdict(lambda: defaultdict(int))
    status = defaultdict(int)
    reg_people = set()
    for r in regs:
        if iso(r['registered_at']) <= cut and ext(r['person_id']):
            reg_people.add(r['person_id'])
            st = latest.get(r['registration_id'], 'interested')
            per[r['campaign_id']]['registered'] += 1
            per[r['campaign_id']][st] += 1
            status[st] += 1
    visitors, vis_camp, by_day = set(), {}, defaultdict(set)
    for c in checks:
        if iso(c['occurred_at']) <= cut and ext(c['person_id']) and c['result'] == 'admitted' and c['verification'] == 'verified':
            visitors.add(c['person_id'])
            vis_camp.setdefault(c['person_id'], c['campaign_id'])
            by_day[iso(c['occurred_at'])[:10]].add(c['person_id'])
    for pid, camp in vis_camp.items():
        per[camp or 'none']['visitors'] += 1
    camps = {}
    for cid in sorted(set(spend) | set(k for k in per if k != 'none')):
        camps[cid] = {'spend': spend[cid], 'registered': per[cid]['registered'], 'confirmed': per[cid]['confirmed'],
                      'cancelled': per[cid]['cancelled'], 'visitors': per[cid]['visitors']}
    both = len(set.intersection(*by_day.values())) if len(by_day) >= 2 else 0
    return {'people': people_n, 'registered': len(reg_people), 'visitors': len(visitors), 'spend': sum(spend.values()),
            'status': dict(status), 'campaigns': camps, 'by_day': {d: len(s) for d, s in sorted(by_day.items())}, 'both_days': both}

truth = {'source': os.path.basename(SRC), 'final': snapshot('2025-04-20'), 'mar15': snapshot('2025-03-15'), 'apr11': snapshot('2025-04-11'),
         'person_types': {t: sum(1 for p in people if p['person_type'] == t) for t in sorted({p['person_type'] for p in people})},
         'manual_checkins': sum(1 for c in checks if c['source'] == 'manual')}
out = os.path.join(os.path.dirname(__file__), 'ground_truth.json')
json.dump(truth, open(out, 'w'), indent=1)
f = truth['final']
print(f"wrote {out}: visitors {f['visitors']}, registered {f['registered']}, people {f['people']}, spend {f['spend']}, both days {f['both_days']}")
