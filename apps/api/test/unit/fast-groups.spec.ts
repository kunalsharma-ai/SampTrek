import { fastGroup, sameResult, toMatch } from '../../src/prisma/fast-groups';

const noIds = async () => [] as string[];

describe('fast counts: Prisma filters as plain MongoDB queries (speed work 2026-12-31)', () => {
  it('turns scalar filters into index-friendly queries', async () => {
    const since = new Date('2026-12-01T00:00:00Z');
    expect(await toMatch('RespondentSession', { organizationId: 'o1', isTest: false, startedAt: { gte: since }, status: { in: ['COMPLETE', 'TERMINATE'] } }, noIds)).toEqual({
      $and: [{ organizationId: 'o1' }, { isTest: false }, { startedAt: { $gte: { $date: '2026-12-01T00:00:00.000Z' } } }, { status: { $in: ['COMPLETE', 'TERMINATE'] } }],
    });
    expect(await toMatch('RespondentSession', { invoiceId: null, NOT: [{ approval: 'REJECTED' }], OR: [{ vendorBillId: { not: null } }, { approval: { notIn: ['PENDING'] } }] }, noIds)).toEqual({
      $and: [{ invoiceId: null }, { $nor: [{ approval: 'REJECTED' }] }, { $or: [{ vendorBillId: { $ne: null } }, { approval: { $nin: ['PENDING'] } }] }],
    });
    // The id column is stored as _id.
    expect(await toMatch('RespondentSession', { id: { in: ['a', 'b'] } }, noIds)).toEqual({ _id: { $in: ['a', 'b'] } });
  });

  it('answers a filter on a related row with the ids of the matching rows', async () => {
    const asked: [string, unknown][] = [];
    const ids = async (model: string, filter: unknown) => (asked.push([model, filter]), ['va1', 'va2']);
    expect(await toMatch('RespondentSession', { organizationId: 'o1', vendorAllocation: { vendorId: 'v1' } }, ids)).toEqual({ $and: [{ organizationId: 'o1' }, { vendorAllocationId: { $in: ['va1', 'va2'] } }] });
    expect(asked).toEqual([['VendorAllocation', { vendorId: 'v1' }]]);
  });

  it('leaves shapes it does not know to Prisma', async () => {
    const delegate = { aggregateRaw: jest.fn() };
    // Text search, to-many relation filters, unknown models, finds.
    expect(await fastGroup(delegate, 'RespondentSession', 'count', { where: { userAgent: { contains: 'iPhone' } } }, noIds)).toBeUndefined();
    expect(await fastGroup(delegate, 'RespondentSession', 'count', { where: { events: { some: { type: 'X' } } } }, noIds)).toBeUndefined();
    expect(await fastGroup(delegate, 'Project', 'count', { where: {} }, noIds)).toBeUndefined();
    expect(await fastGroup(delegate, 'RespondentSession', 'findMany', { where: {} }, noIds)).toBeUndefined();
    expect(await fastGroup(delegate, 'RespondentSession', 'groupBy', { by: ['status'], having: {} }, noIds)).toBeUndefined();
    expect(delegate.aggregateRaw).not.toHaveBeenCalled();
  });

  it('gives results in the shape Prisma gives', async () => {
    const delegate = { aggregateRaw: jest.fn() };
    delegate.aggregateRaw.mockResolvedValueOnce([{ n: { $numberLong: '42' } }]);
    expect((await fastGroup(delegate, 'RespondentSession', 'count', { where: { organizationId: 'o1' } }, noIds))?.result).toBe(42);
    delegate.aggregateRaw.mockResolvedValueOnce([]);
    expect((await fastGroup(delegate, 'RespondentSession', 'count', { where: { organizationId: 'o1' } }, noIds))?.result).toBe(0);

    delegate.aggregateRaw.mockResolvedValueOnce([
      { _id: { k0: 'COMPLETE', k1: null }, c__all: 3, s_revenue: 7.5, sn_revenue: 3 },
      { _id: { k0: 'TERMINATE', k1: 'p1' }, c__all: 2, s_revenue: 0, sn_revenue: 0 },
    ]);
    const g = await fastGroup(delegate, 'RespondentSession', 'groupBy', { by: ['status', 'invoiceId'], where: { organizationId: 'o1' }, _count: { _all: true }, _sum: { revenue: true } }, noIds);
    expect(g?.result).toEqual([
      { status: 'COMPLETE', invoiceId: null, _count: { _all: 3 }, _sum: { revenue: 7.5 } },
      // A sum over no values is null, as Prisma gives.
      { status: 'TERMINATE', invoiceId: 'p1', _count: { _all: 2 }, _sum: { revenue: null } },
    ]);

    delegate.aggregateRaw.mockResolvedValueOnce([{ _id: null, mx_startedAt: { $date: '2026-12-31T10:00:00Z' }, c__all: 5 }]);
    const a = await fastGroup(delegate, 'RespondentSession', 'aggregate', { where: {}, _max: { startedAt: true }, _count: { _all: true } }, noIds);
    expect(a?.result).toEqual({ _max: { startedAt: new Date('2026-12-31T10:00:00Z') }, _count: { _all: 5 } });
  });

  it('sorts and limits groups for top-N lists, ties in key order', async () => {
    const delegate = { aggregateRaw: jest.fn().mockResolvedValue([]) };
    await fastGroup(delegate, 'RespondentSession', 'groupBy', { by: ['projectId'], where: { organizationId: 'o1' }, _count: { _all: true }, orderBy: { _count: { projectId: 'desc' } }, take: 5 }, noIds);
    const pipeline = delegate.aggregateRaw.mock.calls[0][0].pipeline;
    expect(pipeline.slice(-2)).toEqual([{ $sort: { c_projectId: -1, '_id.k0': 1 } }, { $limit: 5 }]);
  });

  it('compares results without caring about row order', () => {
    expect(sameResult([{ a: 1 }, { a: 2 }], [{ a: 2 }, { a: 1 }])).toBe(true);
    expect(sameResult([{ a: 1 }], [{ a: 2 }])).toBe(false);
  });
});
