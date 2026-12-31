import { qualityOf, securityOf } from '../../src/story/story';

const T = (o: Partial<Record<string, number>>) => ({ clicks: 0, completes: 0, terminates: 0, quotaFull: 0, quality: 0, drops: 0, started: 0, approved: 0, rejected: 0, pending: 0, revenue: 0, payout: 0, ...o });

describe('story quality score', () => {
  it('shows no score under 30 clicks', () => {
    expect(qualityOf(T({ clicks: 29 })).score).toBeNull();
  });
  it('uses clean traffic alone until 10 completes are decided', () => {
    const q = qualityOf(T({ clicks: 100, quality: 10, approved: 5, rejected: 4 }));
    expect(q.acceptance).toBeNull();
    expect(q.score).toBe(90);
    expect(q.band).toBe('Excellent');
  });
  it('blends 60% clean traffic and 40% acceptance', () => {
    // clean 0.8, acceptance 0.5 → 0.48 + 0.2 = 68
    const q = qualityOf(T({ clicks: 100, quality: 20, approved: 10, rejected: 10, completes: 20, terminates: 30 }));
    expect(q.score).toBe(68);
    expect(q.band).toBe('Fair');
    expect(q.conversion).toBeCloseTo(0.4);
  });
});

describe('story security score', () => {
  it('is null with no projects', () => {
    expect(securityOf([]).score).toBeNull();
  });
  it('counts only running projects when there are any', () => {
    const allOn = Object.fromEntries(securityOf([{ status: 'LIVE', security: {} }]).checks.map((c) => [c.key, true]));
    const allOff = Object.fromEntries(Object.keys(allOn).map((k) => [k, false]));
    const s = securityOf([{ status: 'LIVE', security: allOn }, { status: 'CLOSED', security: allOff }]);
    expect(s.scope).toBe('running');
    expect(s.score).toBe(100);
    expect(securityOf([{ status: 'LIVE', security: allOn }, { status: 'HOLD', security: allOff }]).score).toBe(50);
  });
  it('checks 13 protections', () => {
    expect(securityOf([{ status: 'DRAFT', security: {} }]).checks).toHaveLength(13);
  });
});
