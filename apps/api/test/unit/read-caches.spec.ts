import { dayList, weekOf } from '../../src/reports/reports.service';
import { noteWrite, reportEpoch } from '../../src/prisma/report-epoch';

describe('report day cache helpers (speed work 2026-12-31)', () => {
  it('lists the UTC days of a dated filter, and only dated, bounded ones', () => {
    expect(dayList({ from: '2026-12-30', to: '2027-01-02' })).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02']);
    expect(dayList({ from: '2026-12-31', to: '2026-12-31' })).toEqual(['2026-12-31']);
    expect(dayList({ from: '2026-12-31' })).toBeNull();
    expect(dayList({})).toBeNull();
    expect(dayList({ from: '2024-01-01', to: '2026-01-01' })).toBeNull();
  });

  it('labels a day with the Monday of its UTC week, like the week grouping', () => {
    expect(weekOf('2026-12-31')).toBe('2026-12-28'); // Thursday
    expect(weekOf('2026-12-28')).toBe('2026-12-28'); // Monday
    expect(weekOf('2027-01-03')).toBe('2026-12-28'); // Sunday
  });
});

describe('report epoch', () => {
  it('moves for approvals, money, test flags, deletes and back-dated sessions, not for respondent outcomes', () => {
    const moved = (model: string, op: string, args: unknown) => {
      const before = reportEpoch();
      noteWrite(model, op, args);
      return reportEpoch() !== before;
    };
    expect(moved('RespondentSession', 'updateMany', { data: { approval: 'APPROVED' } })).toBe(true);
    expect(moved('RespondentSession', 'update', { data: { isTest: true } })).toBe(true);
    expect(moved('RespondentSession', 'deleteMany', { where: {} })).toBe(true);
    expect(moved('RespondentSession', 'createMany', { data: [{ startedAt: new Date('2026-01-01') }] })).toBe(true);
    expect(moved('RespondentSession', 'update', { data: { status: 'COMPLETE', outcomeAt: new Date() } })).toBe(false);
    expect(moved('RespondentSession', 'create', { data: { startedAt: new Date() } })).toBe(false);
    expect(moved('RespondentSession', 'findMany', {})).toBe(false);
    expect(moved('Project', 'update', { data: { approval: 'x' } })).toBe(false);
  });
});
