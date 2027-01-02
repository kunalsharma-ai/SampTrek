/**
 * The plans shown on SampTrek's own website (docs/PLANS_AND_PRICES.md). They are managed in the Master Samp Console, or in
 * Super Admin → Plans, and read from SampTrek's own API. No plan, price or feature list is written in the code.
 */
export interface PublicPrice { currency: string; every: 'month' | 'quarter' | 'year'; amount: number }
export interface PublicPlan {
  key: string; name: string; text: string; priceText: string; prices: PublicPrice[]; highlighted: boolean;
  features: { name: string; text: string; group: string | null; included: boolean }[];
  limits: { name: string; unit: string; value: number | null }[];
  points: string[];
}
export interface PublicPlans { subscriptions: boolean; per: string; currencies: string[]; yearlyByMonth: boolean; plans: PublicPlan[] }

const API = (process.env.API_INTERNAL_URL ?? process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000').replace(/\/$/, '');
const KEEP_MS = 30_000;
let kept: { at: number; plans: Promise<PublicPlans | null> } | null = null;

/** For pages rendered on the server. Kept for half a minute; null when the plans cannot be read, never an older price. */
export function readPlans(): Promise<PublicPlans | null> {
  if (kept && Date.now() - kept.at < KEEP_MS) return kept.plans;
  const plans = fetch(`${API}/api/v1/public/plans`, { cache: 'no-store', signal: AbortSignal.timeout(4000) })
    .then((r) => (r.ok ? (r.json() as Promise<PublicPlans>) : null)).catch(() => null);
  const now = { at: Date.now(), plans };
  kept = now;
  void plans.then((p) => { if (!p && kept === now) kept = null; }); // after a failure the next visitor asks again
  return plans;
}

export const PERIOD = { month: 'month', quarter: 'quarter', year: 'year' } as const;

/** 1999.5 INR as ₹1,999.50, and 0 as Free. */
export function money(amount: number, currency: string): string {
  if (amount === 0) return 'Free';
  const digits = Number.isInteger(amount) ? 0 : 2;
  try {
    return new Intl.NumberFormat(currency === 'INR' ? 'en-IN' : 'en-US', { style: 'currency', currency, minimumFractionDigits: digits, maximumFractionDigits: digits }).format(amount);
  } catch { return `${currency} ${amount.toFixed(digits)}`; }
}
