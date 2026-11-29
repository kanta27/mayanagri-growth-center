# Mayanagri: Attendee Growth prototype (RISA Labs Growth APM assignment)

**Live prototype:** https://kanta27.github.io/mayanagri-growth-center/ (fest site) · [Growth Center](https://kanta27.github.io/mayanagri-growth-center/growth.html)

**Code:** https://github.com/kanta27/mayanagri-growth-center

> GitHub Pages is static hosting, so the copilot runs its **offline analyst** there. To use real Gemini on the live link, either paste your own key in the copilot's ⚙ settings (it calls Google straight from your browser), or deploy this repo to Vercel with `GEMINI_API_KEY` set (see *Run it*).

**Challenge A (Attendee Growth), Mumbai.** There are two linked surfaces:

| Surface | File | What it does |
|---|---|---|
| Fest site | `site/index.html` | The public page for *Mayanagri 2026*, a fictional 4-night college cultural fest in Powai, Mumbai. It has a working pass registration that issues a local-train-ticket pass and records the acquisition source. |
| Growth Center | `site/growth.html` | An analytics dashboard, a campaign and task manager, a 2026 **Plan & bets** model, and an embedded AI Growth Copilot, all running on the supplied attendee dataset. |

## Where each evaluation criterion lives

| Weight | Criterion | Where to look |
|---|---|---|
| 20% | Ambition & quantitative reasoning | **Plan & bets › How high can we aim?** shows the 2025 actual (2,050) next to a **base of 4,138** (2.0×) and a **stretch of 5,502** (2.7×). It also has the reverse funnel (impressions → sessions → people → registrations → visitors), audiences, capacity and budget. Rates tagged `data` are live from the dataset; every driver is tagged `assumption` and editable. |
| 20% | Creative ideas, prioritisation, trade-offs | **Plan & bets › Where we place our bets** ranks five bets by expected incremental verified visitors per ₹1k, each with its concept, rationale, contribution, cost, timeline, test design and KPIs. It also covers dependencies and overlap, and the four things we won't do and why. |
| 15% | Experimentation & adaptability | **Plan & bets › How we'll know** has 10 leading indicators, each with scale and stop thresholds, a live status and the next action. Live rows recompute from the data and the timeline date; team-input rows are entered weekly. |
| 20% | Dashboard & management | **Overview** (snapshot on any date, targets vs actuals, funnel, trends, scorecard with verdicts, projection). **Campaigns** (edit, create, log spend). **Tasks** (kanban). **Data & rules** (definitions, audit trail, export, reset). All changes persist and recompute. |
| 20% | AI copilot | 22 data tools (same set in Gemini and offline mode), including plan, what-if reallocation and guardrails. It answers follow-ups, makes write actions confirm-first and refuses honestly. **96/96 automated checks pass** (`node tools/copilot_eval.js`, report in `tools/copilot_eval_report.md`). |
| 5% | Ownership & communication | This README: decisions, calculations, sources vs assumptions, testing and limitations. |

## Run it

```bash
node tools/dev_server.js            # http://localhost:5173: static site + /api/copilot, like Vercel
```

There are no dependencies. To turn on real AI locally, copy `.env.example` to `.env` and set `GEMINI_API_KEY` (a free key from Google AI Studio). Without a key, everything works with the offline analyst. A plain static server (`python -m http.server 5173 --directory site`) also works; the copilot then runs offline only.

**Deploy to Vercel**
1. Import the repo and set **Root Directory = `site`**.
2. Add the environment variable **`GEMINI_API_KEY`**, plus `GEMINI_MODELS` only if you want your own model fallback order.
3. Deploy. `site/api/copilot.js` becomes the serverless function `/api/copilot`, and the key never reaches the browser.

To rebuild the data from the Excel file: `pip install openpyxl && python tools/export_data.py`

## Why Mumbai

- **Density:** Mumbai and the MMR have hundreds of colleges along a single rail spine (Western, Central and Harbour lines). One venue can reach the whole metro by local train in under 90 minutes, and that reach is what drives attendance.
- **Proven demand:** the city already sustains Asia's largest college fests, which is the benchmark we borrow scale from (not branding).
- **Cheap channels:** dense campus clubs, ambassadors and referral networks are the channels this data shows to be cheapest per verified visitor (see below).

## Data handling (sourced facts)

The source is `Datasets/Attendee Dataset.xlsx` (synthetic *CampusFest 2025*, 12–13 Apr 2025, records from 15 Jan to 20 Apr). In the prototype it stands in for Mayanagri's previous edition. `tools/export_data.py` converts it to `site/data/attendee.json`.

| Rule (from the dataset Read me) | Implementation |
|---|---|
| Identical repeated IDs are import copies | Deduplicated by stable ID: 2 daily, 4 history and 20 check-in rows removed |
| Goals apply to external people | Internal, staff and test identities are excluded everywhere |
| Latest full-state version per entity, no leakage | Status = latest history row with `effective_at ≤` end of the selected IST day |
| Verified attendance | A distinct external person with an `admitted` + `verified` check-in (scanner or manual). The 50 denied and 30 pending/unverified are excluded |
| Anonymous events ≠ people | Sessions and form starts are shown striped and are never converted into people |
| Spend is net | Vendor credits (negative rows) are summed by posting date |

### Validated totals (as of 20 Apr 2025, cross-checked independently in Python)

| Metric | Actual | Goal (revised plan) | % |
|---|---|---|---|
| Identified external people | 3,625 | 3,600 | 100.7% |
| Registered (distinct external) | 2,800 | 3,200 | 87.5% |
| Currently confirmed | 2,500 | – | 89.3% of registered |
| Verified visitors | 2,050 (incl. 125 walk-ins) | 2,200 | 93.2% |
| Spend | ₹2,74,000 | ₹3,00,000 budget | 91.3% |

### Campaign economics (registration-source attribution)

| Campaign | Spend | Registered | Verified | Show rate | ₹/reg | ₹/verified visitor | Verdict |
|---|---|---|---|---|---|---|---|
| Student Referrals | ₹19,000 | 350 | 275 | 78.6% | ₹54 | **₹69** | scale |
| Organic Search | ₹14,000 | 250 | 195 | 78.0% | ₹56 | ₹72 | scale |
| College Partnerships | ₹31,000 | 450 | 385 | 85.6% | ₹69 | ₹81 | scale |
| Community Groups | ₹16,000 | 200 | 165 | 82.5% | ₹80 | ₹97 | hold |
| Campus Ambassadors | ₹42,000 | 520 | 390 | 75.0% | ₹81 | ₹108 | hold |
| Paid Social | ₹93,000 | 680 | 340 | 50.0% | ₹137 | ₹274 | stop |
| Creator Partners | ₹59,000 | 350 | 175 | 50.0% | ₹169 | ₹337 | stop |

₹/verified visitor = ₹/registration ÷ show rate. For example, Paid Social: ₹137 ÷ 0.50 = ₹274. Paid Social and Creator Partners take **55% of spend but deliver 25% of verified visitors.**

## Verdict rules (scale / change / stop)

The unit cost is ₹ per verified visitor once attendance exists, and ₹ per registration before that. Each campaign is compared with the median campaign:

- **Scale:** ≤ 0.85× the median, with no registration leak.
- **Stop:** ≥ 2.5× the median.
- **Change:** ≥ 1.4× the median, *or* a registration rate below 0.85× the median, *or* a nurture opt-out rate above 15%.

## Assumptions (not in the data)

- The **pre-event projection** extends the last 14 days' registration pace to the event start and applies a **70% registered → verified show rate** plus walk-ins at 6% (assumptions, editable in Data & rules). These are deliberately *not* the 2025 outcome: using the real result would leak the future into timeline replays..
- **Attribution is a source relationship, not causal lift.** "Scale" means the best observed efficiency, not guaranteed incremental visitors.
- The fest name, the 2026 lineup, the colleges in the dropdown and the pass benefits are **illustrative**.
- 2026 sign-ups from the fest site are stored in the browser (`localStorage`) and shown in a separate panel. They never merge into the 2025 history.

## 2026 plan: how high can we aim? (`site/js/strategy.js`)

**Budget:** ₹4,00,000 (assumption; +33% on the 2025 revised budget). The plan spends ₹3,99,363.

**Carried-over channels** follow a diminishing-returns curve on their 2025 actuals: visitors = v₂₀₂₅ × (spend / spend₂₀₂₅)^0.7 (elasticity 0.3 is an assumption).

| Channel | 2025 spend → 2026 | 2025 visitors → 2026 |
|---|---|---|
| Campus Ambassadors | ₹42k → ₹42k | 390 → 390 |
| Organic Search | ₹14k → ₹14k | 195 → 195 |
| Community Groups | ₹16k → ₹16k | 165 → 165 |
| Paid Social (retargeting only) | ₹93k → ₹40k | 340 → 188 |
| Creator Partners (competition hosts only) | ₹59k → ₹15k | 175 → 67 |

**The five bets.** Each bet's incremental visitors = its 2026 visitors − its 2025 baseline, and expected = incremental × confidence.

| # | Bet | Driver math | 2026 visitors | Incremental | Conf. | Expected | Cost | Score (exp./₹1k) |
|---|---|---|---|---|---|---|---|---|
| 1 | Competition Magnets | 40 colleges × 2 comps → 80 teams × (10 competitors at 95% + 15 supporters at 70%) | 1,600 | 1,600 | 60% | 960 | ₹80,000 | 12.0 |
| 2 | College Crew Passes | 60 colleges × 2 crews × 12 = 1,440 regs × 85.6% show (data) | 1,232 | 847 | 80% | 678 | ₹57,600 | 11.8 |
| 3 | Show-up engine | lifts the blended show rate on every other registration from 76.3% to 80% | 247 | 247 | 70% | 173 | ₹20,163 | 8.6 |
| 4 | Dost Referral Ladder | 1,500 referrers × 0.6 converted invites = 900 regs × 78.6% show (data) | 707 | 432 | 70% | 302 | ₹45,000 | 6.7 |
| 5 | Station takeover | 12 stations × 25 days × 3 regs/day = 900 × 65% show | 585 | 585 | 40% | 234 | ₹69,600 | 3.4 |

**Targets**
- **Base:** carried-over channels + walk-ins (125) + each bet's 2025 baseline + expected = **4,138 verified visitors at ₹97/visitor** (vs 2,050 at ₹134 in 2025).
- **Stretch:** every bet lands as planned = **5,502 at ₹73/visitor**.
- **Capacity:** both sit below the 12,000 unique-visitor cap (assumption).

**Reverse funnel for the base case** (2025 rates, all from data):

| Stage | Base case |
|---|---|
| Verified visitors | 4,138 |
| Registrations (÷ 76.3% blended show rate) | 5,421 |
| Identified people (÷ 77.2% registration rate) | 7,018 |
| Landing sessions (÷ 14.2% session → person) | 49,419 |
| Impressions (÷ 2.4% impression → session) | 20.6 lakh |

**Why believe the base?**
- 67% of it comes from channels and bets with a 2025 track record (crews, referrals, ambassadors, organic, community).
- Low-confidence bets are discounted by their confidence.
- The one bet with no analogue (station takeover) is gated behind a 3-station pilot.

## Part 2 coverage: the Growth Center

| Requirement | How it's met |
|---|---|
| **1. Measure:** full funnel, campaign KPIs, targets vs actuals, conversion rates, budgets, projected outcomes | **Overview:** KPI bullets vs targets with projection ticks, the funnel, weekly trend, campaign scorecard. **Funnel & KPIs:** 20 KPIs across reach, interest, registration, nurture and attendance; acquisition and engagement tables per campaign; registration health; event-day arrivals by hour; budget pacing with projected spend. **Campaigns:** optional per-campaign registration and visitor targets, plus a budget cap with progress bars. |
| **2. Diagnose:** winners, losers, bottlenecks, drivers of change | **Funnel & KPIs:** the stage-conversion heatmap shows where each campaign leaks against the median. **Overview:** the weakest funnel stage, "biggest drag" and "best lever", and **What drove it** (the last 7 days vs the previous 7, split by campaign). |
| **3. Decide:** prioritise, allocate, scale / change / stop | A rule-based verdict per campaign. **Suggested reallocation** (half of the "stop" spend moved into "scale" campaigns, net effect modelled) with a one-click task. **Plan & bets** covers ranked bets and guardrails. |
| **4. Execute:** campaigns, tasks, owners, deadlines; changes update analytics | Campaign editing and creation, daily activity logging, and a kanban task board with owners, due dates, overdue flags and copilot-created tasks. **Data & rules:** edit targets and budget, and **load changed data from CSV** (any source table, deduplicated by ID). Everything persists, has an audit trail and recomputes. |
| **5. Copilot** | 22 tools over live data: a workflow from insight to diagnosis to a confirmed task, follow-ups, honest refusals, and the 96-check eval suite. |

## How the AI copilot works (and what happens when Gemini is down)

The copilot has two brains sharing one toolbelt of **22 data tools**. The tools run in the browser on the current data: your edits, imports and the timeline date.

| Mode | When | What it is |
|---|---|---|
| **Gemini (server)** | default when `GEMINI_API_KEY` is set on the server | A real LLM. `site/api/copilot.js` is a serverless relay that adds the secret key and forwards the conversation to Gemini. Gemini decides which tools to call, the browser runs them, and Gemini writes the answer from the results. |
| **Gemini (your key)** | if you paste your own key in the copilot's settings | The same loop, calling Google directly from the browser. Useful for testing; the key stays in that browser only. |
| **Offline analyst** | no key, or **any Gemini failure** | A rule-based question router over the same 22 tools. The numbers are computed live; the wording comes from templates. |

**Fallback.** Order: your key, then the server, then offline. If a Gemini call fails for any reason (invalid key, quota/429, timeout after 30 s, network error, or a host with no `/api`), that question is answered by the offline analyst with a one-line note. The server route is paused for 30–60 s so later questions don't wait on repeated failures. The mode badge in the copilot header always shows which brain answers next.

**Relay safety.**
- The key lives only in the server environment.
- POSTs must come from the same site (Origin check).
- Bodies are capped at 300 KB and 60 turns.
- Models are allowlisted and output is capped.
- There is a best-effort rate limit of 30 requests per minute per IP.
- Error messages are scrubbed of anything key-like.

**Tested.** `tools/mock_gemini.js` stands in for Gemini.
- The full loop (browser, relay, a "model" function call, a browser tool run on live data, the final answer) was verified end-to-end.
- The bad-key and no-`/api` paths fall back correctly.
- The relay's guards refuse missing or foreign Origins, malformed bodies and unknown models.
- **Real Gemini** was verified through the local relay. A free-form "keep only three campaigns" question used 13 tool calls including the exact calculator, with every figure matching the data. A new multi-step cost question came back correct (₹1,22,000 ÷ 1,535 = ₹79.48). It refused honestly on attendee age, and a task request produced a confirm-first proposal.

**Model fallback chain.** Google retires models and some are closed to new accounts (`gemini-2.5-flash` and `-lite` were for this key), and others time out or are overloaded. So the relay walks a chain with a 12-second per-model timeout inside a 26-second budget, and remembers the last model that worked:

`gemini-3.6-flash → gemini-3.5-flash-lite → gemini-flash-lite-latest → gemini-3.5-flash → gemini-flash-latest → …`

The chain was set from a live probe on 29 Nov 2026. You can override it with `GEMINI_MODELS`. An invalid key stops immediately rather than trying every model.

## Decision engine (`Decisions` view)

- **Efficiency map:** x is unit cost ÷ the median campaign, y is show-up rate (confirm rate before the event), bubble size is spend.
- **Efficiency score (0–100):** 50 points for unit cost vs the median, 30 for show-up (or confirm rate), 20 for registration rate. The verdict comes from the threshold rules; the score orders campaigns within a verdict.
- **Verdicts:**
  - **scale:** ≤ 0.85× the median with no registration leak.
  - **change:** ≥ 1.4×, a leaky registration rate, or opt-out > 15%.
  - **stop:** ≥ 2.5×.
  - **test:** fewer than 30 registrations (too little data to judge).
- **Decision cards:** each card shows its evidence, a recommended action, **Create task**, **Apply** (sets status and planned budget, recorded in the audit trail), and **Explain with copilot**. Planned budgets are **simulated** (the dataset has none): 2025 spend rounded up to the next ₹5,000, labelled in the UI.
- **Reallocation what-if:** from, to and an amount slider, with a diminishing-returns model on 2025 actuals (an assumption).

## Changing the data

- **Data & rules › Load changed data:** upload a changed **workbook (.xlsx)**, read in the browser with no library (ZIP + `DecompressionStream` + sheet XML), or one table as **CSV**. It uses the same rules as `tools/export_data.py`: dedupe by stable ID, IST timestamps, latest status version, external admitted + verified attendance. Uploading the original workbook reproduces every number exactly. The original is downloadable at `site/data/Attendee-Dataset-original.xlsx`.
- **Daily marketing records:** edit any value inline. Edits are an overlay; the source is never mutated.
- **Targets & constraints and projection assumptions:** editable, persisted, and read by every view and the copilot.
- **Data quality panel:**
  - person types and check-in breakdown;
  - people admitted more than once (counted once);
  - excluded internal / staff / test admissions, and manual check-ins;
  - vendor credits, duplicates removed, and integrity checks.

## Independent verification

`python tools/verify_metrics.py` recomputes the headline metrics straight from the Excel workbook with openpyxl, with no code shared with the JavaScript engine. It writes `tools/ground_truth.json`, and `node tools/copilot_eval.js` checks the engine against it:
- visitors, registrations, people, spend, confirmed and cancelled on 15 Mar, 11 Apr and 20 Apr;
- every campaign's registered, visitors and spend on those dates;
- day uniques and both-days visitors, manual check-ins and person types.

## Growth Center features

1. **Measure:** a timeline scrubber sets the as-of date, so every number is a point-in-time snapshot. Press ▶ to replay the campaign. The page shows KPI bullets against targets (with projection ticks), a funnel, a last-7-days delta, weekly trends and a sortable scorecard.
2. **Diagnose:** the weakest stage is highlighted, along with callouts for the "biggest drag" and the "best lever".
3. **Decide:** each campaign gets a rule-based verdict, with its evidence shown on hover and in the campaign cards.
4. **Execute:** you can edit a campaign's status, owner, budget cap and notes, create campaigns, log daily activity (it flows into spend and ₹/reg) and manage a kanban board of tasks (drag, edit, delete with undo). Everything persists in `localStorage` with an **audit trail**, and the Data & rules view can export the state or reset it.
5. **AI Copilot:**
   - **Gemini mode** (paste a Google AI Studio key in ⚙): uses function calling over 22 tools that compute from *current* app data, including your edits.
   - **Offline analyst** (no key needed): answers the same tools from parsed intents.
   - **Writes need confirmation:** `propose_task` and `propose_campaign_change` return a card that you confirm or edit before anything changes.
   - **Honesty built in:** it refuses questions the data cannot answer (demographics, colleges, revenue, causal lift, out-of-range dates) and labels inferences as inferences.

### Demo workflow (insight → action)

`How is Paid Social doing?` → `why?` (evidence table, ₹/visitor decomposition and a labelled inference) → `yes` (drafts a task) → **Create task** → it appears on the Tasks board tagged *from copilot*. Then try `Which colleges did attendees come from?`: the copilot honestly says the data can't answer. Move the timeline to 15 Mar and ask `Will we hit the registration goal?` to get the projection with its assumptions.

## Testing

- `node tools/copilot_eval.js` runs **96 checks** against the real engine and copilot code. The checks cover numbers vs independent computation, follow-ups, confirm-first actions, honest refusals, the plan layer, and answers after the data is changed (logged spend, an edited owner, a different as-of date). Current result: **96/96 pass**; the report is in `tools/copilot_eval_report.md`.
- Funnel totals were cross-checked in Python straight from the Excel file (2,050 visitors, 2,800 registered, ₹2,74,000 spend).
- The full workflow was run in the browser: question → `why?` → `yes` → confirm the task → it appears on the board, then the timeline scrubber and the 15 Mar projection.

## Tools used

- Claude Code (Opus 5.5) wrote the code.
- Design process: the *impeccable* skill (direction "Bandra Wall"; self-hosted fonts Bungee, Archivo and Kalam) and *ui-ux-pro-max* (chart and motion guidance).
- **Google Gemini** generated the mural and the posters.
- Reference elements from the four Canva festival decks: pop-art starbursts and EQ energy (#1), the content structure of day lineup, zones, passes and stats (#2), and the neon-night palette (#4).
- Python + openpyxl for the data export.

## Known limitations

- Persistence is per browser (`localStorage`). A shared team setup would move this state to Supabase or Postgres.
- The offline analyst covers common question shapes. Truly free-form questions need the Gemini key.
- The QR code on the issued pass is decorative (not scannable).
- The show-rate benchmark used in projections is an assumption.
