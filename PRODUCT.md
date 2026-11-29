# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static HTML/CSS/JS with no build step. State persists in localStorage, and the site deploys as a static folder (Vercel/Netlify). The AI copilot calls the Gemini API from the browser with a key the user supplies, and falls back to an offline analytics engine when no key is set.

## Users

- **Growth team of the festival** (APM, campaign owners such as Meera Iyer, Arjun Verma, Nisha Rao and Dev Malhotra): they run attendee-acquisition campaigns and need to measure the funnel, diagnose campaigns, decide what to scale, change or stop, and track tasks.
- **Evaluators of the RISA Labs Growth APM assignment**: they will test the dashboard by changing data, and test the copilot with unfamiliar questions.
- **Prospective attendees** (students in Mumbai/MMR and across India): they land on the public fest site and register.

## Product Purpose

A prototype for the attendee-growth challenge (Challenge A). It has two parts: a public festival site that drives registrations, and a Growth Center (analytics dashboard, campaign/task manager and AI growth copilot) that runs on the supplied CampusFest attendee dataset. Success means the funnel numbers are accurate (deduplicated, as-of-date correct), edits persist and update the analytics, and the copilot answers from the data, creates tasks only with confirmation, and says when the data cannot answer.

## Positioning

The fest is **Mayanagri** (inferred: name coined by Claude at the user's request, from "City of Dreams", a common name for Mumbai). It is a fictional college cultural festival in Mumbai, inspired by the scale of Asia's largest college fests but with an original identity. The Growth Center's edge is analysis honest to the data: it respects person types, dedup rules and verified-admission rules, and never sums reach as unique people.

## Operating Context

- The dataset is CampusFest 2025 (synthetic, 12–13 Apr 2025, history from 15 Jan to 20 Apr 2025), framed as the fest's previous edition and the baseline for the model.
- 7 campaigns (C01–C07) and owners T03–T06, with targets revised on 15 Mar 2025 (budget ₹2.4L → ₹3.0L).
- The work is evaluated alongside a 3-slide strategy deck and a README.

## Capabilities and Constraints

- Funnel stages: identified external people → registered → confirmed → verified visitors.
- An as-of date selector; no later outcome may appear in an earlier snapshot.
- Campaign and task CRUD, persisted, with analytics that recompute.
- Copilot: grounded tool calls, follow-ups, confirmation before creating tasks, honest refusals.

## Evidence on Hand

- `Datasets/Attendee Dataset.xlsx` and `Datasets/Sponsor Dataset.xlsx` (synthetic).
- There are no real testimonials, artists or sponsors. Any lineup or sponsor shown on the fest site is illustrative and must be labelled as such.

## Product Principles

1. Analysis honest to the data first: show the definition behind every number.
2. Every insight should map to an action (scale, change or stop, or a task).
3. Separate sourced facts from assumptions, visibly.
4. The fest should feel culturally Mumbai: celebratory, not corporate.
