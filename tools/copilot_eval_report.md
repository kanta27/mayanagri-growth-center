# Copilot evaluation report

Offline analyst, run with `node tools/copilot_eval.js`. **96/96 checks passed.**

Each check asks the copilot a question and verifies the answer against numbers computed independently from the engine. The suite covers follow-ups, honest refusals, the 2026 plan layer, and answers after the data is changed.

| # | Check | Question | Result | Tools used |
|---|---|---|---|---|
| 1 | Ground truth · 2025-04-20 visitors | (engine) | pass | engine |
| 2 | Ground truth · 2025-04-20 registered | (engine) | pass | engine |
| 3 | Ground truth · 2025-04-20 identified people | (engine) | pass | engine |
| 4 | Ground truth · 2025-04-20 spend | (engine) | pass | engine |
| 5 | Ground truth · 2025-04-20 confirmed | (engine) | pass | engine |
| 6 | Ground truth · 2025-04-20 cancelled | (engine) | pass | engine |
| 7 | Ground truth · 2025-04-20 C01 registered/visitors/spend | (engine) | pass | engine |
| 8 | Ground truth · 2025-04-20 C02 registered/visitors/spend | (engine) | pass | engine |
| 9 | Ground truth · 2025-04-20 C03 registered/visitors/spend | (engine) | pass | engine |
| 10 | Ground truth · 2025-04-20 C04 registered/visitors/spend | (engine) | pass | engine |
| 11 | Ground truth · 2025-04-20 C05 registered/visitors/spend | (engine) | pass | engine |
| 12 | Ground truth · 2025-04-20 C06 registered/visitors/spend | (engine) | pass | engine |
| 13 | Ground truth · 2025-04-20 C07 registered/visitors/spend | (engine) | pass | engine |
| 14 | Ground truth · 2025-03-15 visitors | (engine) | pass | engine |
| 15 | Ground truth · 2025-03-15 registered | (engine) | pass | engine |
| 16 | Ground truth · 2025-03-15 identified people | (engine) | pass | engine |
| 17 | Ground truth · 2025-03-15 spend | (engine) | pass | engine |
| 18 | Ground truth · 2025-03-15 confirmed | (engine) | pass | engine |
| 19 | Ground truth · 2025-03-15 cancelled | (engine) | pass | engine |
| 20 | Ground truth · 2025-03-15 C01 registered/visitors/spend | (engine) | pass | engine |
| 21 | Ground truth · 2025-03-15 C02 registered/visitors/spend | (engine) | pass | engine |
| 22 | Ground truth · 2025-03-15 C03 registered/visitors/spend | (engine) | pass | engine |
| 23 | Ground truth · 2025-03-15 C04 registered/visitors/spend | (engine) | pass | engine |
| 24 | Ground truth · 2025-03-15 C05 registered/visitors/spend | (engine) | pass | engine |
| 25 | Ground truth · 2025-03-15 C06 registered/visitors/spend | (engine) | pass | engine |
| 26 | Ground truth · 2025-03-15 C07 registered/visitors/spend | (engine) | pass | engine |
| 27 | Ground truth · 2025-04-11 visitors | (engine) | pass | engine |
| 28 | Ground truth · 2025-04-11 registered | (engine) | pass | engine |
| 29 | Ground truth · 2025-04-11 identified people | (engine) | pass | engine |
| 30 | Ground truth · 2025-04-11 spend | (engine) | pass | engine |
| 31 | Ground truth · 2025-04-11 confirmed | (engine) | pass | engine |
| 32 | Ground truth · 2025-04-11 cancelled | (engine) | pass | engine |
| 33 | Ground truth · 2025-04-11 C01 registered/visitors/spend | (engine) | pass | engine |
| 34 | Ground truth · 2025-04-11 C02 registered/visitors/spend | (engine) | pass | engine |
| 35 | Ground truth · 2025-04-11 C03 registered/visitors/spend | (engine) | pass | engine |
| 36 | Ground truth · 2025-04-11 C04 registered/visitors/spend | (engine) | pass | engine |
| 37 | Ground truth · 2025-04-11 C05 registered/visitors/spend | (engine) | pass | engine |
| 38 | Ground truth · 2025-04-11 C06 registered/visitors/spend | (engine) | pass | engine |
| 39 | Ground truth · 2025-04-11 C07 registered/visitors/spend | (engine) | pass | engine |
| 40 | Ground truth · both-days visitors | (engine) | pass | engine |
| 41 | Ground truth · day uniques | (engine) | pass | engine |
| 42 | Ground truth · manual check-ins | (engine) | pass | engine |
| 43 | Ground truth · person types | (engine) | pass | engine |
| 44 | Overview vs targets | How are we doing vs targets? | pass | get_overview |
| 45 | Excludes non-external & unverified | How are we doing vs targets? | pass | get_overview |
| 46 | Single metric | How many verified visitors did we get? | pass | get_overview |
| 47 | Point-in-time snapshot | how many registrations as of 1 March? | pass | get_overview |
| 48 | Follow-up keeps the date | and visitors? | pass | get_overview |
| 49 | Campaign detail | How is Paid Social doing? | pass | get_campaign |
| 50 | Follow-up "why" diagnoses | why? | pass | get_campaign, find_bottlenecks |
| 51 | Follow-up "yes" drafts a task | yes | pass | propose_task |
| 52 | Compare two campaigns | Compare Paid Social vs Student Referrals | pass | get_campaign, get_campaign |
| 53 | Ranking by unit cost | Which campaign has the lowest cost per verified visitor? | pass | rank_campaigns |
| 54 | Ranking by show rate (lowest) | lowest show rate | pass | rank_campaigns |
| 55 | Bottlenecks | Where is the biggest drop-off? | pass | find_bottlenecks |
| 56 | Recommendations | Which campaigns should we scale or stop? | pass | get_recommendations |
| 57 | Budget | How much budget is left? | pass | budget_status |
| 58 | Projection with assumptions (no leakage) | Will we hit the registration goal as of 15 Mar? | pass | get_projection |
| 59 | Post-event projection says actuals | Will we hit the visitor goal? | pass | get_projection, get_overview |
| 60 | Task list + overdue | show me open tasks | pass | list_tasks |
| 61 | Create task with confirmation | Create a task to cut Paid Social retargeting spend | pass | propose_task |
| 62 | Campaign change needs confirmation | pause Paid Social | pass | propose_campaign_change |
| 63 | Refuses: colleges | Which colleges did attendees come from? | pass | describe_data |
| 64 | Refuses: demographics | What is the gender split of attendees? | pass | describe_data |
| 65 | Refuses: revenue | How much ticket revenue did we make? | pass | describe_data |
| 66 | Refuses: causal lift | Did paid social cause incremental attendance? | pass | describe_data |
| 67 | Refuses: out-of-range date | What happened on 2025-06-01? | pass |  |
| 68 | Admits confusion | asdf qwerty | pass |  |
| 69 | 2026 target | What's our 2026 target? | pass | get_plan |
| 70 | Five bets ranked | Rank the five bets | pass | get_plan |
| 71 | Not doing | What will we not do? | pass | get_plan |
| 72 | What-if reallocation | Move ₹20k from Paid Social to Student Referrals | pass | simulate_reallocation |
| 73 | What-if single cut | What if we cut Creator Partners by 50%? | pass | simulate_reallocation |
| 74 | Guardrails | Check the guardrails | pass | check_guardrails |
| 75 | Email opt-out by campaign | Which campaigns have the worst email opt-out? | pass | get_kpis |
| 76 | Event-day peak hour | What was the peak arrival hour at the gate? | pass | get_kpis |
| 77 | Form completion | What is the form completion rate by campaign? | pass | get_kpis |
| 78 | Budget pacing projection | Are we on budget pace as of 15 Mar? | pass | get_kpis |
| 79 | What drove the change | What drove the change in registrations as of 15 Mar? | pass | get_change_drivers |
| 80 | Reallocation suggestion | Where should we move the budget? | pass | suggest_reallocation |
| 81 | Refuses: dwell time | How long did visitors stay at the fest? | pass | describe_data |
| 82 | Compare two dates | How did registrations change between 1 March and 1 April? | pass | compare_dates |
| 83 | Data quality | Can I trust the data quality? | pass | get_data_quality |
| 84 | Calculator | calculate 93000/340 | pass | calculate |
| 85 | Grounding records calls | How is Paid Social doing? | pass | get_campaign |
| 86 | Decision engine scores + test verdict | Which campaigns should we scale or stop? | pass | get_recommendations |
| 87 | New campaign gets a test verdict | Which campaigns should we scale or stop? | pass | get_recommendations |
| 88 | Inline record edit flows into answers | How is Paid Social doing? | pass | get_campaign |
| 89 | Change log | What has been changed? | pass | get_change_log |
| 90 | Changed target flows into answers | How are we doing vs targets? | pass | get_overview |
| 91 | CSV import changes answers | How is Creator Partners doing? | pass | get_campaign |
| 92 | CSV import reranks verdicts | Which campaign has the lowest cost per verified visitor? | pass | rank_campaigns |
| 93 | Changed data: spend flows into answers | How is Student Referrals doing? | pass | get_campaign |
| 94 | Changed data: budget updates | How much budget is left? | pass | budget_status |
| 95 | Changed data: owner edit visible | How is Paid Social doing? | pass | get_campaign |
| 96 | Changed date: verdicts switch to ₹/registration | Which campaigns should we scale or stop? | pass | get_recommendations |
