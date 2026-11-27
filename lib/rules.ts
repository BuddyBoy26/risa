/**
 * Scale / change / stop decision rules (the Slide 3 thresholds), applied per sponsor campaign.
 * Kept in one place so the dashboard, the Copilot and the README all quote the same numbers.
 */
export const RULES = {
  minDenominatorForBottleneck: 3,
  tooEarly: { maxOpportunities: 2, maxBrandsReached: 19 },
  scale: { minConfirmed: 3, minOppToConfirmedPct: 50 },
  stop: { minOpportunities: 8, maxConfirmed: 0 },
  change: { minOpportunities: 3, maxOppToConfirmedPct: 20, minReachedForReplyCheck: 30, minReplyRatePct: 10 },
} as const;

export const RULE_TEXT = [
  `TOO EARLY: fewer than ${RULES.tooEarly.maxOpportunities + 1} opportunities and fewer than ${RULES.tooEarly.maxBrandsReached + 1} brands reached: keep running, no decision yet.`,
  `SCALE: at least ${RULES.scale.minConfirmed} confirmed partners AND opportunity-to-confirmed conversion of at least ${RULES.scale.minOppToConfirmedPct}%.`,
  `STOP: ${RULES.stop.minOpportunities}+ opportunities created with ${RULES.stop.maxConfirmed} confirmed: the channel is generating conversations that do not close.`,
  `CHANGE: ${RULES.change.minOpportunities}+ opportunities with opportunity-to-confirmed conversion below ${RULES.change.maxOppToConfirmedPct}%, OR reply rate below ${RULES.change.minReplyRatePct}% after ${RULES.change.minReachedForReplyCheck}+ brands reached: fix offer/targeting/messaging before adding volume.`,
  `KEEP: everything else: continue at current investment and monitor.`,
];

export function classifyCampaign(r: { opportunities: number; brands_reached: number; confirmed: number; opp_to_confirmed_pct: number | null; reply_rate_pct: number | null }) {
  const conv = r.opp_to_confirmed_pct ?? 0;
  if (r.opportunities <= RULES.tooEarly.maxOpportunities && r.brands_reached <= RULES.tooEarly.maxBrandsReached)
    return { status: "too_early", reason: `Only ${r.opportunities} opportunities and ${r.brands_reached} brands reached: not enough evidence yet.` };
  if (r.confirmed >= RULES.scale.minConfirmed && conv >= RULES.scale.minOppToConfirmedPct)
    return { status: "scale", reason: `${r.confirmed} confirmed from ${r.opportunities} opportunities (${conv}% conversion) meets the scale rule.` };
  if (r.opportunities >= RULES.stop.minOpportunities && r.confirmed <= RULES.stop.maxConfirmed)
    return { status: "stop", reason: `${r.opportunities} opportunities but ${r.confirmed} confirmed: meets the stop rule.` };
  if (r.opportunities >= RULES.change.minOpportunities && conv < RULES.change.maxOppToConfirmedPct)
    return { status: "change", reason: `${conv}% opportunity-to-confirmed conversion is below the ${RULES.change.maxOppToConfirmedPct}% bar.` };
  if (r.brands_reached >= RULES.change.minReachedForReplyCheck && (r.reply_rate_pct ?? 0) < RULES.change.minReplyRatePct)
    return { status: "change", reason: `Reply rate ${r.reply_rate_pct}% after ${r.brands_reached} brands reached is below ${RULES.change.minReplyRatePct}%.` };
  return { status: "keep", reason: "No threshold triggered; continue and monitor." };
}
