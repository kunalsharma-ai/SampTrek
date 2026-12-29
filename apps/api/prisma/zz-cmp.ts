import { readFileSync } from 'node:fs';
import { parseRateCardHtml } from '../src/marketplace/rate-card-import';
import { estimate } from '../src/marketplace/pricing-engine';
const rc = parseRateCardHtml(readFileSync('/tmp/rc/rc.html', 'utf8'));
const map: Record<string, string> = { 'cn-general': 'cons', 'b2b-pros': 'b2b', 'hc-hcp': 'hcp', 'pt-all': 'pt', 'cg-all': 'cg', 'cn-teens': 'teen', 'pt-teen': 'tpt' };
for (const o of JSON.parse(readFileSync('/tmp/rc/orig-out.json', 'utf8'))) {
  const r = estimate(rc, { countryCode: o.code, audience: map[o.sid] as never, loi: o.loi, ir: o.ir, n: o.n, custom: [{ name: 'x', sharePct: 40 }] });
  const mine = { feasible: r.feasible, status: r.status, days: r.fieldDays, rec: r.recommendedCpi, min: r.minimumCpi, base: r.baseCpi };
  const theirs = { feasible: o.feasible, status: o.status, days: o.days, rec: o.rec, min: o.min, base: o.base };
  console.log(o.sid, JSON.stringify(mine) === JSON.stringify(theirs) ? 'SAME' : 'DIFF ' + JSON.stringify(mine) + ' vs ' + JSON.stringify(theirs));
}
