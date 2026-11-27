/**
 * Metrics engine: pure functions over the loaded Dataset.
 * Every number on the dashboard AND every number the Copilot quotes comes from here.
 *
 * Source rules applied (from the dataset's "Read me"):
 *  - A selected date means END of that day in Asia/Kolkata. Nothing after the cutoff leaks in.
 *  - Identical rows re-imported with the same stable ID are de-duplicated.
 *  - Histories are full-state versions: take the latest version at or before the cutoff (never sum versions).
 *  - A reply is not qualification; qualification is not a confirmed partnership.
 *  - Confirmed value is NOT cash collected. Cash only comes from the app's cash_receipts log.
 */
import type { Dataset, Interaction, OppHistRow, QualRow, Opportunity, Brand } from "./data";
import { RULES, classifyCampaign } from "./rules";

export const OPEN_STAGES = ["prospecting", "contacted", "proposal_sent", "negotiating"] as const;
export const ALL_STAGES = [...OPEN_STAGES, "partner_confirmed", "lost", "withdrawn"] as const;
const STAGE_ORDER: Record<string, number> = { prospecting: 0, contacted: 1, proposal_sent: 2, negotiating: 3, partner_confirmed: 4 };
export const STAGE_LABEL: Record<string, string> = {
  prospecting: "Prospecting", contacted: "Contacted", proposal_sent: "Proposal sent", negotiating: "Negotiating",
  partner_confirmed: "Confirmed", lost: "Lost", withdrawn: "Withdrawn",
};
/** ASSUMPTION: probability that an open deal at this stage confirms. Used only for the projection. */
export const STAGE_WIN_PROB: Record<string, number> = { prospecting: 0.1, contacted: 0.2, proposal_sent: 0.4, negotiating: 0.6 };

const ROOT_EVENTS = new Set(["outreach_sent", "introduction_received", "web_inbound"]);

// ---------- time helpers ----------
export const ts = (s: string) => Date.parse(s);
/** End of the selected day in IST, as epoch ms. */
export const cutoffMs = (asOf: string) => Date.parse(`${asOf}T23:59:59.999+05:30`);
export const istDate = (iso: string) => {
  const d = new Date(Date.parse(iso) + 5.5 * 3600_000);
  return d.toISOString().slice(0, 10);
};
export const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400_000);

const pct = (n: number, d: number) => (d > 0 ? Math.round((n / d) * 1000) / 10 : null);

function dedupe<T extends { row_id: number }>(rows: T[], key: keyof T): T[] {
  const seen = new Set<unknown>();
  const out: T[] = [];
  for (const r of [...rows].sort((a, b) => a.row_id - b.row_id)) {
    if (seen.has(r[key])) continue;
    seen.add(r[key]);
    out.push(r);
  }
  return out;
}

/** Latest version per entity at or before cutoff. Ties on effective_at break by insertion order. */
function latestBy<T extends { row_id: number; effective_at: string }>(rows: T[], key: keyof T, cutoff: number) {
  const m = new Map<unknown, T>();
  for (const r of rows) {
    if (ts(r.effective_at) > cutoff) continue;
    const cur = m.get(r[key]);
    if (!cur || ts(r.effective_at) > ts(cur.effective_at) || (ts(r.effective_at) === ts(cur.effective_at) && r.row_id > cur.row_id)) m.set(r[key], r);
  }
  return m;
}

// ---------- context: everything known as of the cutoff ----------
export interface Filters { campaign?: string; owner?: string; industry?: string }

export interface OppState {
  opp: Opportunity;
  latest: OppHistRow;
  stage: string;
  owner_id: string;
  owner_name: string;
  proposed: number;
  confirmed: number;
  reachedProposal: boolean;
  daysInStage: number;
  history: OppHistRow[];
}

export interface Ctx {
  ds: Dataset;
  asOf: string;
  cutoff: number;
  brands: Brand[];
  brandById: Map<string, Brand>;
  brandCampaign: Map<string, string>;
  interactions: Interaction[];
  qualLatest: Map<string, QualRow>;
  qualHistory: QualRow[];
  opps: OppState[];
}

export function buildCtx(ds: Dataset, asOf: string): Ctx {
  const cutoff = cutoffMs(asOf);
  const brands = ds.brands.filter((b) => ts(b.created_at) <= cutoff);
  const brandById = new Map(ds.brands.map((b) => [b.brand_id, b]));
  const interactions = dedupe(ds.interactions, "interaction_id").filter((i) => ts(i.occurred_at) <= cutoff);
  const qualHistory = dedupe(ds.qualification, "history_id").filter((q) => ts(q.effective_at) <= cutoff);
  const qualLatest = latestBy(qualHistory, "brand_id", cutoff) as Map<string, QualRow>;

  // A brand's acquisition campaign = campaign on its first qualification record (when it entered research).
  const brandCampaign = new Map<string, string>();
  for (const q of [...dedupe(ds.qualification, "history_id")].sort((a, b) => ts(a.effective_at) - ts(b.effective_at) || a.row_id - b.row_id))
    if (!brandCampaign.has(q.brand_id)) brandCampaign.set(q.brand_id, q.sponsor_campaign_id);

  const hist = dedupe(ds.oppHistory, "history_id").filter((h) => ts(h.effective_at) <= cutoff);
  const latest = latestBy(hist, "opportunity_id", cutoff) as Map<string, OppHistRow>;
  const opps: OppState[] = [];
  for (const o of ds.opportunities) {
    if (ts(o.created_at) > cutoff) continue;
    const l = latest.get(o.opportunity_id);
    if (!l) continue;
    const h = hist.filter((x) => x.opportunity_id === o.opportunity_id).sort((a, b) => ts(a.effective_at) - ts(b.effective_at) || a.row_id - b.row_id);
    opps.push({
      opp: o, latest: l, stage: l.stage, owner_id: l.owner_id, owner_name: l.owner_name,
      proposed: l.proposed_value_inr ?? 0,
      confirmed: l.stage === "partner_confirmed" ? l.confirmed_value_inr ?? 0 : 0,
      reachedProposal: h.some((x) => (STAGE_ORDER[x.stage] ?? -1) >= STAGE_ORDER.proposal_sent),
      daysInStage: Math.max(0, Math.floor((cutoff - ts(l.effective_at)) / 86400_000)),
      history: h,
    });
  }
  return { ds, asOf, cutoff, brands, brandById, brandCampaign, interactions, qualLatest, qualHistory, opps };
}

function brandMatches(c: Ctx, brandId: string, f: Filters) {
  const b = c.brandById.get(brandId);
  if (!b) return false;
  if (f.owner && b.owner_id !== f.owner) return false;
  if (f.industry && b.industry.toLowerCase() !== f.industry.toLowerCase()) return false;
  if (f.campaign && c.brandCampaign.get(brandId) !== f.campaign) return false;
  return true;
}
function oppMatches(c: Ctx, o: OppState, f: Filters) {
  if (f.campaign && o.opp.sponsor_campaign_id !== f.campaign) return false;
  if (f.owner && o.owner_id !== f.owner) return false;
  if (f.industry) {
    const b = c.brandById.get(o.opp.brand_id);
    if (!b || b.industry.toLowerCase() !== f.industry.toLowerCase()) return false;
  }
  return true;
}

// ---------- funnel ----------
export interface FunnelStage { key: string; label: string; unit: "brands" | "deals" | "INR"; count: number; conversion_from_previous_pct: number | null; definition: string }

export function funnel(c: Ctx, f: Filters = {}) {
  const brandSet = (pred: (i: Interaction) => boolean) => {
    const s = new Set<string>();
    for (const i of c.interactions) if (pred(i) && brandMatches(c, i.brand_id, f)) s.add(i.brand_id);
    return s;
  };
  const researched = c.brands.filter((b) => brandMatches(c, b.brand_id, f)).length;
  const reached = brandSet((i) => ROOT_EVENTS.has(i.event_type)).size;
  const replied = brandSet((i) => i.event_type === "replied").size;
  const positive = brandSet((i) => i.event_type === "replied" && i.outcome === "positive").size;
  const meetings = brandSet((i) => i.event_type === "meeting_held").size;
  const optOuts = brandSet((i) => i.event_type === "opt_out").size;
  let qualified = 0;
  for (const [bid, q] of c.qualLatest) if (q.qualification_status === "qualified" && brandMatches(c, bid, f)) qualified++;
  const opps = c.opps.filter((o) => oppMatches(c, o, f));
  const oppBrands = new Set(opps.map((o) => o.opp.brand_id)).size;
  const proposals = opps.filter((o) => o.reachedProposal).length;
  const confirmedOpps = opps.filter((o) => o.stage === "partner_confirmed");
  const confirmedValue = confirmedOpps.reduce((s, o) => s + o.confirmed, 0);
  const oppIds = new Set(opps.map((o) => o.opp.opportunity_id));
  const cash = c.ds.cash.filter((r) => r.received_on <= c.asOf && oppIds.has(r.opportunity_id)).reduce((s, r) => s + r.amount_inr, 0);

  const raw: [string, string, FunnelStage["unit"], number, string][] = [
    ["researched", "Brands researched", "brands", researched, "Brands added to the sponsor list (created on or before the date)"],
    ["reached", "Reached", "brands", reached, "Brands with at least one source touch: outreach sent, warm introduction received or inbound form"],
    ["replied", "Replied", "brands", replied, "Brands where a contact replied (any classification)"],
    ["meeting_held", "Meeting held", "brands", meetings, "Brands with a discovery meeting that actually took place"],
    ["qualified", "Qualified", "brands", qualified, "Brands whose latest qualification status is 'qualified'"],
    ["opportunity", "Opportunity", "brands", oppBrands, "Brands with at least one partner opportunity created"],
    ["proposal", "Proposal sent", "deals", proposals, "Opportunities that reached proposal_sent or a later stage"],
    ["confirmed", "Confirmed", "deals", confirmedOpps.length, "Opportunities whose latest stage is partner_confirmed"],
  ];
  const stages: FunnelStage[] = raw.map(([key, label, unit, count, definition], i) => ({
    key, label, unit, count, definition,
    conversion_from_previous_pct: i === 0 ? null : pct(count, raw[i - 1][3]),
  }));
  return {
    stages,
    positive_reply_brands: positive,
    opt_out_brands: optOuts,
    opportunities: opps.length,
    confirmed_value_inr: confirmedValue,
    cash_collected_inr: cash,
    cash_receipts_logged: c.ds.cash.filter((r) => r.received_on <= c.asOf && oppIds.has(r.opportunity_id)).length,
  };
}

// ---------- targets & projection ----------
export function targets(c: Ctx) {
  const active = c.ds.targets.filter((t) => ts(t.effective_at) <= c.cutoff).sort((a, b) => ts(a.effective_at) - ts(b.effective_at)).at(-1) ?? null;
  const fn = funnel(c);
  const qualified = fn.stages.find((s) => s.key === "qualified")!.count;
  const confirmed = fn.stages.find((s) => s.key === "confirmed")!.count;
  const eventDay = istDate(c.ds.event.event_starts_at);
  const daysToEvent = daysBetween(c.asOf, eventDay);
  const open = c.opps.filter((o) => (OPEN_STAGES as readonly string[]).includes(o.stage));
  // After the event starts, open deals can no longer add festival sponsorship, so the projection is just actuals.
  const live = daysToEvent >= 0;
  const expectedFromOpen = live ? open.reduce((s, o) => s + (STAGE_WIN_PROB[o.stage] ?? 0), 0) : 0;
  const expectedValueFromOpen = live ? open.reduce((s, o) => s + (STAGE_WIN_PROB[o.stage] ?? 0) * o.proposed, 0) : 0;
  const goal = active?.confirmed_partnerships_goal ?? null;
  return {
    active_target: active,
    all_target_versions: c.ds.targets,
    qualified_brands: { actual: qualified, goal: active?.qualified_brands_goal ?? null, gap: active ? Math.max(0, active.qualified_brands_goal - qualified) : null, attainment_pct: active ? pct(qualified, active.qualified_brands_goal) : null },
    confirmed_partnerships: { actual: confirmed, goal, gap: goal != null ? Math.max(0, goal - confirmed) : null, attainment_pct: goal != null ? pct(confirmed, goal) : null },
    confirmed_value_inr: fn.confirmed_value_inr,
    cash_collected_inr: fn.cash_collected_inr,
    event_date: eventDay,
    days_to_event: daysToEvent,
    event_passed: daysToEvent < 0,
    projection: {
      method: "ASSUMPTION: confirmed today + sum over open deals of stage win probability " + JSON.stringify(STAGE_WIN_PROB),
      open_deals: open.length,
      projected_confirmed_partnerships: Math.round((confirmed + expectedFromOpen) * 10) / 10,
      projected_confirmed_value_inr: Math.round(fn.confirmed_value_inr + expectedValueFromOpen),
      projected_gap_to_goal: goal != null ? Math.round((goal - confirmed - expectedFromOpen) * 10) / 10 : null,
      note: live ? null : "The event has started/passed: projection equals actual confirmed; open deals are not counted.",
    },
  };
}

// ---------- pipeline ----------
export function pipeline(c: Ctx, f: Filters & { stage?: string } = {}) {
  const rows = c.opps.filter((o) => oppMatches(c, o, f) && (!f.stage || o.stage === f.stage)).map((o) => ({
    opportunity_id: o.opp.opportunity_id,
    brand_id: o.opp.brand_id,
    brand_name: o.opp.brand_name,
    industry: c.brandById.get(o.opp.brand_id)?.industry ?? null,
    campaign_id: o.opp.sponsor_campaign_id,
    campaign_name: c.ds.campaigns.find((x) => x.sponsor_campaign_id === o.opp.sponsor_campaign_id)?.campaign_name ?? null,
    support_type: o.opp.support_type,
    stage: o.stage,
    owner_id: o.owner_id,
    owner_name: o.owner_name,
    proposed_value_inr: o.proposed,
    confirmed_value_inr: o.confirmed,
    weighted_value_inr: Math.round((STAGE_WIN_PROB[o.stage] ?? (o.stage === "partner_confirmed" ? 1 : 0)) * o.proposed),
    days_in_stage: o.daysInStage,
    stage_since: istDate(o.latest.effective_at),
    created_on: istDate(o.opp.created_at),
    last_change_source: o.latest.source,
    cash_received_inr: c.ds.cash.filter((r) => r.opportunity_id === o.opp.opportunity_id && r.received_on <= c.asOf).reduce((s, r) => s + r.amount_inr, 0),
  }));
  const byStage = ALL_STAGES.map((s) => {
    const r = rows.filter((x) => x.stage === s);
    return { stage: s, label: STAGE_LABEL[s], deals: r.length, proposed_value_inr: r.reduce((a, x) => a + x.proposed_value_inr, 0), weighted_value_inr: r.reduce((a, x) => a + x.weighted_value_inr, 0) };
  });
  return { deals: rows, by_stage: byStage };
}

// ---------- campaigns ----------
export function campaignTable(c: Ctx) {
  return c.ds.campaigns.map((cp) => {
    const id = cp.sponsor_campaign_id;
    const ints = c.interactions.filter((i) => i.sponsor_campaign_id === id);
    const touches = ints.filter((i) => ROOT_EVENTS.has(i.event_type)).length;
    const brandsWith = (et: string, outcome?: string) => new Set(ints.filter((i) => i.event_type === et && (!outcome || i.outcome === outcome)).map((i) => i.brand_id)).size;
    const reached = new Set(ints.filter((i) => ROOT_EVENTS.has(i.event_type)).map((i) => i.brand_id)).size;
    const replied = brandsWith("replied");
    const positive = brandsWith("replied", "positive");
    const meetings = brandsWith("meeting_held");
    const optOuts = brandsWith("opt_out");
    let qualified = 0, unqualified = 0, dormant = 0;
    for (const [bid, q] of c.qualLatest) {
      if (c.brandCampaign.get(bid) !== id) continue;
      if (q.qualification_status === "qualified") qualified++;
      else if (q.qualification_status === "unqualified") unqualified++;
      else if (q.qualification_status === "dormant") dormant++;
    }
    const opps = c.opps.filter((o) => o.opp.sponsor_campaign_id === id);
    const confirmed = opps.filter((o) => o.stage === "partner_confirmed");
    const lost = opps.filter((o) => o.stage === "lost" || o.stage === "withdrawn");
    const open = opps.filter((o) => (OPEN_STAGES as readonly string[]).includes(o.stage));
    const confirmedValue = confirmed.reduce((s, o) => s + o.confirmed, 0);
    const budget = c.ds.budgets.find((b) => b.sponsor_campaign_id === id);
    const pStart = istDate(cp.planned_start_at), pEnd = istDate(cp.planned_end_at);
    const elapsed = Math.min(1, Math.max(0, daysBetween(pStart, c.asOf) / Math.max(1, daysBetween(pStart, pEnd))));
    const spend = budget ? Math.round(budget.budget_inr * elapsed) : null;
    const row = {
      campaign_id: id,
      campaign_name: cp.campaign_name,
      channel: cp.channel,
      owner_name: cp.owner_name,
      source_touches: touches,
      brands_reached: reached,
      brands_replied: replied,
      positive_reply_brands: positive,
      meetings_held: meetings,
      opt_outs: optOuts,
      qualified_brands: qualified,
      unqualified_brands: unqualified,
      dormant_brands: dormant,
      opportunities: opps.length,
      proposals: opps.filter((o) => o.reachedProposal).length,
      confirmed: confirmed.length,
      lost_or_withdrawn: lost.length,
      open_deals: open.length,
      confirmed_value_inr: confirmedValue,
      open_pipeline_inr: open.reduce((s, o) => s + o.proposed, 0),
      weighted_open_pipeline_inr: Math.round(open.reduce((s, o) => s + (STAGE_WIN_PROB[o.stage] ?? 0) * o.proposed, 0)),
      reply_rate_pct: pct(replied, reached),
      meeting_rate_pct: pct(meetings, reached),
      opp_to_confirmed_pct: pct(confirmed.length, opps.length),
      win_rate_closed_pct: pct(confirmed.length, confirmed.length + lost.length),
      budget_inr: budget?.budget_inr ?? null,
      simulated_spend_to_date_inr: spend,
      cost_per_confirmed_inr: spend != null && confirmed.length ? Math.round(spend / confirmed.length) : null,
      sponsor_inr_per_rupee_spent: spend ? Math.round((confirmedValue / spend) * 10) / 10 : null,
      spend_is_simulated: true,
      bottleneck: null as null | { from: string; to: string; conversion_pct: number },
      status: "" as string,
      status_reason: "" as string,
    };
    const steps: [string, number, string, number][] = [
      ["reached", reached, "replied", replied],
      ["replied", replied, "meeting held", meetings],
      ["meeting held", meetings, "opportunity", new Set(opps.map((o) => o.opp.brand_id)).size],
      ["opportunity", opps.length, "proposal", row.proposals],
      ["proposal", row.proposals, "confirmed", confirmed.length],
    ];
    let worst: typeof row.bottleneck = null;
    for (const [a, n, b, m] of steps) {
      if (n < RULES.minDenominatorForBottleneck) continue;
      const p = pct(m, n)!;
      if (!worst || p < worst.conversion_pct) worst = { from: a, to: b, conversion_pct: p };
    }
    row.bottleneck = worst;
    const cls = classifyCampaign(row);
    row.status = cls.status;
    row.status_reason = cls.reason;
    return row;
  });
}

// ---------- breakdowns ----------
export function breakdown(c: Ctx, by: "owner" | "industry") {
  return by === "owner" ? ownerBreakdown(c) : industryBreakdown(c);
}

export function ownerBreakdown(c: Ctx) {
  {
    return c.ds.owners.map((o) => {
      const opps = c.opps.filter((x) => x.owner_id === o.owner_id);
      const conf = opps.filter((x) => x.stage === "partner_confirmed");
      const open = opps.filter((x) => (OPEN_STAGES as readonly string[]).includes(x.stage));
      return {
        owner_id: o.owner_id, owner_name: o.owner_name,
        brands_owned: c.brands.filter((b) => b.owner_id === o.owner_id).length,
        opportunities_owned: opps.length,
        confirmed: conf.length,
        confirmed_value_inr: conf.reduce((s, x) => s + x.confirmed, 0),
        open_deals: open.length,
        open_pipeline_inr: open.reduce((s, x) => s + x.proposed, 0),
        open_tasks: c.ds.tasks.filter((t) => t.owner_id === o.owner_id && t.status !== "done").length,
        overdue_tasks: c.ds.tasks.filter((t) => t.owner_id === o.owner_id && t.status !== "done" && t.due_date && t.due_date < c.asOf).length,
      };
    });
  }
}

export function industryBreakdown(c: Ctx) {
  const industries = [...new Set(c.ds.brands.map((b) => b.industry))].sort();
  return industries.map((ind) => {
    const fn = funnel(c, { industry: ind });
    const get = (k: string) => fn.stages.find((s) => s.key === k)!.count;
    return {
      industry: ind,
      brands: get("researched"), reached: get("reached"), replied: get("replied"), meetings_held: get("meeting_held"),
      qualified: get("qualified"), opportunities: fn.opportunities, confirmed: get("confirmed"),
      confirmed_value_inr: fn.confirmed_value_inr,
      reply_rate_pct: pct(get("replied"), get("reached")),
    };
  });
}

// ---------- trend ----------
export const TREND_METRICS = ["confirmed", "qualified", "opportunity", "replied", "meeting_held", "reached", "confirmed_value_inr", "proposal"] as const;
export function trend(ds: Dataset, metric: string, from: string, to: string, stepDays = 7, f: Filters = {}) {
  const pts: { date: string; value: number; goal: number | null }[] = [];
  const dates: string[] = [];
  for (let d = from; d <= to; d = addDays(d, stepDays)) dates.push(d);
  if (dates.at(-1) !== to) dates.push(to);
  for (const d of dates) {
    const c = buildCtx(ds, d);
    const fn = funnel(c, f);
    const value = metric === "confirmed_value_inr" ? fn.confirmed_value_inr : metric === "opportunity" ? fn.opportunities : fn.stages.find((s) => s.key === metric)?.count ?? 0;
    const t = ds.targets.filter((x) => ts(x.effective_at) <= c.cutoff).at(-1);
    const goal = !t ? null : metric === "confirmed" ? t.confirmed_partnerships_goal : metric === "qualified" ? t.qualified_brands_goal : null;
    pts.push({ date: d, value, goal });
  }
  return pts;
}

// ---------- brand detail ----------
export function brandDetail(c: Ctx, query: string) {
  const q = query.trim().toLowerCase();
  const matches = c.ds.brands.filter((b) => b.brand_id.toLowerCase() === q || b.brand_name.toLowerCase() === q);
  const b = matches[0] ?? c.ds.brands.find((x) => x.brand_name.toLowerCase().includes(q));
  if (!b) return { found: false, query, suggestions: c.ds.brands.filter((x) => x.brand_name.toLowerCase().split(" ").some((w) => q.includes(w))).slice(0, 8).map((x) => x.brand_name) };
  const known = ts(b.created_at) <= c.cutoff;
  return {
    found: true,
    known_as_of_date: known,
    brand: { ...b, acquisition_campaign_id: c.brandCampaign.get(b.brand_id) ?? null },
    contacts: c.ds.contacts.filter((x) => x.brand_id === b.brand_id && ts(x.created_at) <= c.cutoff).map((x) => ({ contact_id: x.contact_id, name: x.contact_name, job_title: x.job_title })),
    qualification_history: c.qualHistory.filter((x) => x.brand_id === b.brand_id).sort((a, z) => ts(a.effective_at) - ts(z.effective_at)).map((x) => ({ date: x.effective_at, status: x.qualification_status, reason: x.reason })),
    current_qualification: c.qualLatest.get(b.brand_id)?.qualification_status ?? null,
    interactions: c.interactions.filter((x) => x.brand_id === b.brand_id).sort((a, z) => ts(a.occurred_at) - ts(z.occurred_at)).map((x) => ({ at: x.occurred_at, campaign: x.sponsor_campaign_id, channel: x.channel, event: x.event_type, outcome: x.outcome, summary: x.summary })),
    opportunities: c.opps.filter((o) => o.opp.brand_id === b.brand_id).map((o) => ({ opportunity_id: o.opp.opportunity_id, stage: o.stage, proposed_value_inr: o.proposed, confirmed_value_inr: o.confirmed, owner: o.owner_name, stage_history: o.history.map((h) => ({ date: h.effective_at, stage: h.stage, source: h.source })) })),
    activations: c.ds.activations.filter((a) => a.brand_id === b.brand_id && ts(a.linked_at) <= c.cutoff),
    tasks: c.ds.tasks.filter((t) => t.linked_id === b.brand_id),
  };
}

// ---------- data quality / known gaps ----------
export function dataNotes(ds: Dataset) {
  const dupCount = (rows: { [k: string]: unknown }[], key: string) => rows.length - new Set(rows.map((r) => r[key])).size;
  return {
    duplicates_removed: {
      interactions: dupCount(ds.interactions as never, "interaction_id"),
      qualification_history: dupCount(ds.qualification as never, "history_id"),
      opportunity_history: dupCount(ds.oppHistory as never, "history_id"),
    },
    gaps: [
      "No cash/bank receipt data in the source. 'Confirmed value' is a reported amount, not cash collected. Cash collected only counts receipts logged in this app.",
      "No marketing spend in the source. Campaign budgets and spend-to-date are SIMULATED assumptions (editable).",
      "Lost/withdrawn deals have no loss-reason field, so reasons for losses cannot be determined from the data.",
      "Sponsor activations record an association with attendee campaigns, not causal attendee uplift.",
      "Campaign attribution is observational (first-touch for brands, originating campaign for deals), not causal.",
    ],
    assumptions: [
      `Projection uses stage win probabilities ${JSON.stringify(STAGE_WIN_PROB)} (assumption, not fitted).`,
      "Simulated spend to date = budget x share of the campaign's planned window elapsed.",
      "Campaign status thresholds are the Slide 3 decision rules (see Campaigns page).",
    ],
  };
}

export function snapshot(ds: Dataset, asOf: string) {
  const c = buildCtx(ds, asOf);
  return {
    as_of: asOf,
    as_of_cutoff: `${asOf}T23:59:59+05:30`,
    event: ds.event,
    funnel: funnel(c),
    targets: targets(c),
    pipeline: pipeline(c),
    campaigns: campaignTable(c),
    owners: ownerBreakdown(c),
    industries: industryBreakdown(c),
    tasks: {
      open: ds.tasks.filter((t) => t.status !== "done").length,
      overdue: ds.tasks.filter((t) => t.status !== "done" && t.due_date && t.due_date < asOf).length,
      done: ds.tasks.filter((t) => t.status === "done").length,
    },
    data_notes: dataNotes(ds),
  };
}
export type Snapshot = ReturnType<typeof snapshot>;
