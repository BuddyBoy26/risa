# Sponsor Growth Center

The command center for **Challenge B: Sponsorship Growth** of the RISA Labs Growth APM assignment. The festival is in **Mumbai**. The app has these parts, behind admin and team-member logins:

- An analytics dashboard: the sponsor funnel, targets vs. actuals, campaign diagnostics and a projection.
- A management tool: the deal pipeline, cash collection, tasks and a decision log.
- An embedded AI Copilot (Gemini) that answers from the live app data and turns its findings into tasks, after you confirm.

> Part 1 (the 3-slide strategy) is a separate deliverable. Its research, funnel math and prioritization go in the **Strategy** section at the end of this file.

---

## 1. What the product does

| Area | What you can do |
|---|---|
| **Command Center** | Pick any date. Every number is recalculated as of the end of that day (IST), with no later data leaking in. KPIs: confirmed partnerships vs. goal, confirmed value, cash collected, qualified brands vs. goal, open pipeline, projection. A "Needs attention" list generated from the decision rules. Charts: the funnel, targets vs. actuals over time, confirmed value by campaign, pipeline by stage. |
| **Campaigns** | Six sponsor campaigns with stage-by-stage conversion, bottleneck stage, win rate, **simulated** budget and spend, cost per confirmed deal, and an automatic **scale / keep / change / stop** status with the reason. Breakdowns by owner and by industry. Budgets are editable, and you can log decisions. |
| **Pipeline & Cash** | A kanban board of all 58 opportunities. Open a deal to see its stage history, contacts and interaction timeline, and to change its stage. The cash log records money actually received; confirmed and outstanding totals update from it. |
| **Tasks & Decisions** | Board and list views of tasks with owner, due date, priority, status and a link to a campaign or deal. "Overdue" is judged against the selected date. The decision log records scale/change/stop calls together with the evidence at the time. |
| **Data & Rules** | Where each figure comes from (source, app data, simulated, assumption), funnel definitions, duplicates removed, known data gaps, and **Reset to original data**. |
| **AI Copilot** | A side panel on every page. Details in §4. |
| **My dashboard** (members) | A team member's own view: their confirmed deals and value, cash received vs outstanding, open deals by idle time, win rate, tasks, rank on the team leaderboard, their funnel, and a "Needs your attention" list (overdue tasks, deals idle 14+ days, confirmed money not logged). |
| **Admin console** (admins) | Team performance per owner with a link to each member's dashboard, user management (add users, change role, link to an owner, reset passwords, deactivate), and an audit trail of every change made in the app and who made it. |

### Logins and roles

Every page and API route requires signing in. There are two roles:

| | Admin (growth lead) | Team member |
|---|---|---|
| Lands on | Command Center (team) | My dashboard |
| Read team data | Everything | Everything (Command Center is shown as a read-only "Team overview") |
| Deals: change stage, log/remove cash | Any deal | Only deals they own |
| Tasks | Create, edit, assign to anyone | Create for themselves; edit only their own tasks |
| Budgets, decision log, data reset | Yes | No |
| Admin console, user management, other members' dashboards | Yes | No |
| Copilot | All tools | Same read tools; "my" means their owner; can't propose decisions; proposals they aren't allowed to confirm are refused up front |

**Demo accounts** (created on first run; change them on the Account page or in the Admin console):

| Username | Role | Works as | Default password |
|---|---|---|---|
| `admin` | admin | – | `admin123` (or `ADMIN_PASSWORD`) |
| `riya`, `kabir`, `meera`, `nisha` | member | Riya Kapoor (T01), Kabir Shah (T02), Meera Iyer (T03), Nisha Rao (T05) | `team123` (or `MEMBER_PASSWORD`) |

**How it's enforced:** passwords are hashed with scrypt. Signing in sets a signed (HMAC-SHA256), HTTP-only, 12-hour session cookie. Middleware redirects signed-out visitors to `/login` and keeps members out of `/admin`. Every API call re-reads the user from the database, so role changes and deactivation apply immediately. Permission checks live inside the write functions in `lib/actions.ts`, so they apply equally to the UI and to Copilot proposals confirmed by the user. Five failed sign-ins lock that username for a minute. Each app change records who made it (`created_by` / `changed_by`). **Reset data** never touches accounts.

Every edit is saved in Postgres and every view re-reads the data after a change, so analytics and Copilot answers always reflect the current data.

## 2. Architecture

```
Next.js 15 (App Router, TypeScript, Tailwind 4, Recharts)
 ├─ app/                pages + REST API routes (app/api/*)
 ├─ lib/db.ts           DB adapter: Neon serverless Postgres (DATABASE_URL) or embedded PGlite for local dev
 ├─ lib/seed.ts         creates the schema and loads the original dataset on first run; reset
 ├─ lib/data.ts         loads all tables (~2.5k rows) per request
 ├─ lib/metrics.ts      metrics engine: one source of truth for the dashboard AND the Copilot
 ├─ lib/rules.ts        scale/change/stop thresholds
 ├─ lib/actions.ts      all writes, validated with zod
 ├─ lib/copilot/        Gemini function-calling loop + 18 tools
 ├─ db/schema.sql       tables + de-duplicated views
 └─ data/               the original Sponsor Dataset.xlsx + JSON copies used for seeding
```

**Why this design:** the dataset is small, so the metrics are plain, unit-testable TypeScript functions over in-memory data. They don't depend on the database. The dashboard and the Copilot call the **same** functions, so their numbers can't disagree.

## 3. How metrics are calculated

The rules come from the dataset's "Read me":

- **Snapshot date:** the end of the selected day in Asia/Kolkata. Only records with a timestamp at or before that moment count.
- **Duplicate removal:** identical rows re-imported with the same stable ID are removed (3 interactions, 1 qualification version, 2 opportunity versions).
- **Full-state histories:** qualification and deal stage use the **latest version at or before the date**, never a sum of versions.
- A reply isn't qualification, qualification isn't a confirmed partnership, and **confirmed value isn't cash**.

| Funnel stage | Unit | Definition |
|---|---|---|
| Brands researched | brands | Brands created on or before the date |
| Reached | brands | Any source touch: outreach sent, warm introduction received, or inbound form |
| Replied | brands | A contact replied (any classification) |
| Meeting held | brands | A discovery meeting actually took place |
| Qualified | brands | Latest qualification status = qualified |
| Opportunity | brands | At least one opportunity created |
| Proposal sent | deals | The deal reached proposal_sent or a later stage |
| Confirmed | deals | Latest stage = partner_confirmed |
| Cash collected | INR | Sum of receipts logged in the app (the source has none) |

**Attribution:** a brand counts toward the campaign that first sourced it (from its first qualification record), and a deal counts toward its originating campaign. This is observational, not causal.

**Targets:** whichever target version was in force at the date applies. The launch plan (40 qualified brands / 20 partnerships) applies until 15 Mar 09:00; the revised plan (55 / 28) applies after that.

**Projection (assumption):** confirmed deals + Σ(win probability by stage × open deals). The probabilities are prospecting 10%, contacted 20%, proposal 40%, negotiating 60%. Once the event has started, the projection equals actual confirmed deals.

**Simulated spend:** budget × the fraction of the campaign's planned window that has elapsed. The budgets are assumptions; see Data & Rules.

### Decision rules (`lib/rules.ts`)

| Status | Rule |
|---|---|
| Too early | ≤ 2 opportunities and ≤ 19 brands reached |
| **Scale** | ≥ 3 confirmed AND opportunity→confirmed ≥ 50% |
| **Stop** | ≥ 8 opportunities with 0 confirmed |
| **Change** | ≥ 3 opportunities with opportunity→confirmed < 20%, OR reply rate < 10% after 30+ brands reached |
| Keep | Anything else |

On the original data (as of 20 Apr 2025): Warm Partner Introductions, Creator Network Referrals and Partner Interest Form are rated **scale** (24 of 25 deals confirmed, ₹22.4 L). Brand Discovery Email, Brand Leader LinkedIn and Past Conversation Revival are rated **stop** (0 of 33 confirmed).

## 4. AI Copilot

- **Model:** Gemini through Google AI Studio, using `@google/genai` with function calling. The default model is `gemini-2.5-flash` (override with `GEMINI_MODEL`). Overload errors (503) are retried with backoff, then fall back to `gemini-flash-lite-latest`; each call times out after 25 s.
- **No fine-tuning and no vector RAG.** The model is grounded by **tools** that query the live database through the metrics engine. When the data changes, the next answer reflects it immediately.
- **Read tools:** `get_overview`, `get_funnel` (filter by campaign/owner/industry), `compare_campaigns`, `get_pipeline`, `get_breakdown`, `get_trend`, `compare_dates`, `get_brand`, `list_tasks`, `list_cash_and_decisions`, `get_definitions_and_rules`.
- **Fallback:** `run_readonly_sql` runs one SELECT inside a READ ONLY transaction against de-duplicated views, limited to 200 rows, with write keywords blocked. It's for questions no other tool covers.
- **Arithmetic:** `calculate` evaluates exact arithmetic (numbers and operators only), so the model never does math in its head.
- **Write tools (proposals only):** `propose_create_task`, `propose_update_task`, `propose_stage_change`, `propose_cash_receipt`, `propose_decision`. Each proposal is validated, then shown in the chat with **Confirm / Dismiss** buttons. Nothing is written until the user confirms, and the confirmation is passed back to the model so follow-up questions know about it.
- **Honesty rules** in the system prompt:
  - Every number must come from a tool.
  - Evidence and assumptions must be labelled separately.
  - If the data can't answer (loss reasons, bank receipts, causal uplift), say so and name the data that would be needed.
  - Each answer ends with the tools and date it used. The "Data used" section under each answer shows the exact tool calls and results.
- **Follow-ups:** the full conversation, including tool calls, is sent with each turn and capped to the most recent turns.

**Example workflow:** "Are we on track?" → 24/28, gap of 4, cold channels 0/33 → "What should we do?" → shift effort to warm intros and creators, with figures → proposes 3 tasks → Confirm → the tasks appear under Tasks, linked to campaigns, origin "copilot". Then "How much cash have we collected?" → ₹0 logged; the source has no receipt data; confirmed value is ₹22.4 L.

## 5. Setup

Requirements: Node 20+.

```bash
npm install
cp .env.example .env.local     # then fill in the values
npm run dev                    # http://localhost:3000
```

| Variable | Purpose |
|---|---|
| `DATABASE_URL` | Neon connection string. **If empty, the app uses an embedded Postgres (PGlite) in `./.pglite-data`**, so it runs locally with no setup. |
| `GEMINI_API_KEY` | Google AI Studio key. Needs a project on the free tier or with credits. |
| `GEMINI_MODEL` | Optional model override. |
| `AUTH_SECRET` | Signs session cookies. **Required in production** (16+ random characters); local dev falls back to a fixed dev secret. |
| `ADMIN_PASSWORD`, `MEMBER_PASSWORD` | Passwords for the demo accounts created on first run. Set them before the first run of any public deployment. |

On first request the app creates the schema and loads the original dataset automatically. Use **Data & Rules → Reset data** to restore the original data at any time.

**Deploy (Vercel + Neon):** import the repo into Vercel and add `DATABASE_URL` (Neon), `GEMINI_API_KEY`, `AUTH_SECRET`, `ADMIN_PASSWORD` and `MEMBER_PASSWORD` as environment variables. The first request seeds the Neon database.

**Checks:**

```bash
npm run check:metrics -- 2025-03-20   # prints the funnel, targets, campaigns and owners for a date
npm run test:tools                    # runs all 18 Copilot tools against a separate test DB, no Gemini calls
npx tsc --noEmit && npm run lint
```

## 6. Testing done

- Funnel, targets, campaign and owner numbers checked against an independent pandas calculation on the raw xlsx: 24 confirmed, ₹22,40,000, 58 opportunities, latest stages, duplicates removed.
- No-leakage check: a stage change effective 5 Apr shows on 20 Apr but not on 4 Apr. A cash receipt dated 10 Apr counts on 20 Apr but not on 9 Apr.
- Validation: unknown owners or campaigns, malformed dates and too-short titles are rejected with clear errors. The Copilot can't propose an invalid action.
- SQL tool: `DELETE`, multi-statement and injection attempts are blocked. Queries run in a read-only transaction.
- Reset restores the original state.

## 7. Known limitations

- The source has **no spend, no cash receipts and no loss reasons**. Spend is simulated. Cash counts only what is logged in the app. Loss reasons can't be analysed.
- The projection uses assumed stage probabilities, not fitted ones. The dataset has too few closed deals per stage to fit them reliably.
- Edits are dated to the end of the selected date. A later version in the source data still wins after its own date, which is how the history model is meant to work.
- Accounts are simple username/password with two roles. No SSO, password-reset email or 2FA. The sign-in throttle is in memory, so it resets on restart and isn't shared across serverless instances.
- Members can read all team data (deliberate, for transparency); only writes are restricted by ownership.
- The Gemini free tier has rate limits, and Google may use free-tier prompts to improve its products. That's acceptable here because the data is synthetic.
- Metrics are computed in memory on each request. That's fine for thousands of rows; at much larger scale they should move to SQL views.

## 8. Tools used

Next.js 15, React 19, TypeScript, Tailwind CSS 4, Recharts, zod, `@neondatabase/serverless`, `@electric-sql/pglite`, `@google/genai`, and pandas/openpyxl (a one-off conversion of the xlsx to JSON seed files). Built with the help of Claude Code. All code was reviewed, type-checked and tested as described above.

## Strategy (Part 1): to be completed

Mumbai choice, sponsor segments, the base and stretch funnel model, the five ranked ideas with prioritization, and the scale/change/stop thresholds. These link to the rules implemented in `lib/rules.ts`.
