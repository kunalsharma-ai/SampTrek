/**
 * A made-up rate card for the tests. Every number here is invented: the real rate card is the pricing team's and
 * is never committed (the repository is public).
 */
const IR_BANDS = ['75-100%', '50-74%', '30-49%', '20-29%', '15-19%', '10-14%', '7-9%', '5-6%', '3-4%', '1-2%'];
const IR_MIDS = [87, 62, 40, 25, 17, 12, 8, 5.5, 3.5, 1.5];
const LOI = ['1-3', '4-6', '7-10', '11-15', '16-20', '21-25', '26-30', '31-35', '36-40', '41-45', '46-50', '51-55', '56-60'];
const LOI_FACTOR = [1, 1, 1, 0.95, 0.9, 0.85, 0.8, 0.75, 0.7, 0.65, 0.6, 0.55, 0.5];

/** grid[loi][ir] = start × (1 + 0.1·loi) × (1 + 0.25·ir), rounded to cents. */
const grid = (start: number) => LOI.map((l, li) => [l, ...IR_BANDS.map((_, ii) => Math.round(start * (1 + 0.1 * li) * (1 + 0.25 * ii) * 100) / 100)]);

export function rateCardData(dataVersion = '2099.01') {
  return {
    dataVersion, currency: 'USD', irBands: IR_BANDS, irMidpoints: IR_MIDS, loiFactor: LOI_FACTOR, proTabs: ['b2b', 'hc', 'pt'],
    markets: [['Global baseline', 'Global', 1, 1, 1], ['United States', 'North America', 1.2, 1.3, 1.5], ['India', 'Asia', 0.6, 0.7, 1.1]],
    iso: { 'United States': 'US', India: 'IN' },
    tabs: [
      { id: 'cn', name: 'Consumer', s: [{ n: 'General population', d: null, k: 'aaaaa1' }], f: [4000, 80, 120] },
      { id: 'b2b', name: 'B2B', s: [{ n: 'IT decision makers', d: null, k: 'bbbbb2', f: [300, 6, 9] }], f: [400, 8, 12] },
      { id: 'hc', name: 'Healthcare', s: [{ n: 'Physicians', d: null, k: 'ccccc3' }], f: [150, 4, 4] },
      { id: 'pt', name: 'Patients', s: [{ n: 'Patients', d: null, k: 'ddddd4' }], f: [200, 10, 15] },
      { id: 'cg', name: 'Caregivers', s: [{ n: 'Caregivers', d: null, k: 'eeeee5' }], f: [250, 15, 25] },
    ],
    pools: { aaaaa1: grid(1), bbbbb2: grid(4), ccccc3: grid(10), ddddd4: grid(5), eeeee5: grid(4) },
    priceFactorApplied: null,
    audiences: {
      cons: { name: 'Consumers 18+', universe: 1, pool: 'aaaaa1', pro: false, premium: 1, panels: 't2o,mfr' },
      b2b: { name: 'Business professionals', universe: 1, pool: 'bbbbb2', pro: true, premium: 1, panels: 't2o,mfr' },
      teen: { name: 'Teens 13-17', universe: 1, pool: 'aaaaa1', pro: false, premium: 1.2, panels: 't2o,mfr' },
      hcp: { name: 'Healthcare professionals', universe: 1, pool: 'ccccc3', pro: true, premium: 1, panels: 'mho' },
      pt: { name: 'Patients', universe: 1, pool: 'ddddd4', pro: true, premium: 1, panels: 'mho' },
      cg: { name: 'Caregivers', universe: 1, pool: 'eeeee5', pro: false, premium: 1, panels: 'mho' },
      tpt: { name: 'Teen patients', universe: 1, pool: 'ddddd4', pro: true, premium: 1.2, panels: 'mho' },
    },
    settings: {
      benchmark: { percentOfGrid: 70, targetingWeight: 100, globalFloor: 1.5, maxDiscount: 30, maxCpi: 400, showToClients: false },
      currencies: [{ code: 'USD', symbol: '$', rate: 1, active: true }, { code: 'INR', symbol: '₹', rate: 80, active: true }],
      rules: [],
    },
  };
}

/** The same rate card as the pricing team's preview page would carry it: plain literals in one script. */
export function rateCardHtml(dataVersion = '2099.02') {
  const d = rateCardData(dataVersion);
  const settings = {
    ...d.settings,
    quota: { softEfficiency: 0.9, hardEfficiency: 0.75, interlockEfficiency: 0.65, softUplift: 1, hardUplift: 3, interlockUplift: 5, quotaUpliftCap: 15, customUplift: 4, maxTargetingUplift: 40, maxAttributes: 15, maxCells: 200, irTargetingWeight: 25 },
    feasibility: { edgeRatio: 1.25, belowOnePctUplift: 1.3, pressureAt: 70, pressureUplift: 8, overUplift: 15, maxDays: 45, lowWarnBelow: 30 },
    launch: { softMin: 10, softMax: 100, softDefaultPct: 10, softNeedsApproval: true, hardNeedsApproval: true, requireSoftFirst: false, maxBatches: 12, minBatch: 10, autoReleasePct: 80 },
    rules: [
      { id: 'r1', name: 'India floor', level: 'country', applies: 'minimum', method: 'floor', value: 2, active: true, when: { country: 'IN' } },
      { id: 'r2', name: 'Preview panel rule', level: 'panel', applies: 'both', method: 'percent', value: 5, active: true, when: { panel: 'x' } },
    ],
  };
  const js = [
    `const V=${JSON.stringify(d.dataVersion)};`,
    `const F=${JSON.stringify({ irMidpoints: d.irMidpoints, loiFactor: d.loiFactor })};`,
    `const M=${JSON.stringify(d.markets)};`,
    `const T=${JSON.stringify(d.tabs)};`,
    `const P=JSON.parse(${JSON.stringify(JSON.stringify(d.pools))});`,
    `const B=${JSON.stringify(d.irBands)};`,
    `const D=${JSON.stringify({ audiences: d.audiences, iso: d.iso })};`,
    `const S=${JSON.stringify(settings)};`,
    `const R=${JSON.stringify(d.proTabs)};`,
    `function App(){ return null }`,
  ].join('\n');
  return `<!DOCTYPE html><html><head><title>Rate cards</title></head><body><div id="root"></div><script>${js}</script></body></html>`;
}
