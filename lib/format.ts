/** Indian-style money: ₹22.4 L, ₹95,000, ₹1.2 Cr. */
export function inr(v: number | null | undefined, opts: { exact?: boolean } = {}) {
  if (v == null || Number.isNaN(v)) return "–";
  if (opts.exact || Math.abs(v) < 100000) return "₹" + Math.round(v).toLocaleString("en-IN");
  if (Math.abs(v) >= 1e7) return `₹${(v / 1e7).toFixed(2)} Cr`;
  return `₹${(v / 1e5).toFixed(1)} L`;
}
export const pct = (v: number | null | undefined) => (v == null ? "–" : `${v.toFixed(1)}%`);
export const fmtDate = (d: string | null | undefined) =>
  d ? new Date(`${d.slice(0, 10)}T00:00:00Z`).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "–";
