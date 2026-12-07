// The shared server-side list helper: paging, sort whitelisting, search. A fake db records the SQL.
import { describe, expect, it } from 'vitest';
import { pagedList, readListQuery } from '../../src/listing.js';

const spec = {
  select: 'u.*',
  from: 'platform_Users u',
  where: 'u.TenantId = ?',
  params: [7],
  sorts: { email: 'u.EmailAddress', createdAt: 'u.CreatedAt' },
  defaultSort: { key: 'createdAt', dir: 'desc' },
  search: ['u.EmailAddress', 'u.PhoneNumber'],
  idColumn: 'u.Id',
};

function fakeDb(total, rows) {
  const calls = [];
  return {
    calls,
    async query(sql, params) {
      calls.push({ sql, params });
      return /COUNT\(\*\)/.test(sql) ? [[{ total }]] : [rows];
    },
  };
}

describe('readListQuery', () => {
  it('falls back to the default sort, direction and a 50-row page', () => {
    expect(readListQuery({}, spec)).toMatchObject({ page: 1, pageSize: 50, offset: 0, sortKey: 'createdAt', sortDir: 'desc', search: '' });
  });

  it('sorts a newly chosen column ascending unless told otherwise', () => {
    expect(readListQuery({ sort: 'email' }, spec)).toMatchObject({ sortKey: 'email', sortDir: 'asc' });
    expect(readListQuery({ sort: 'email', sortDir: 'desc' }, spec)).toMatchObject({ sortKey: 'email', sortDir: 'desc' });
  });

  it('ignores sort keys and directions it does not know', () => {
    expect(readListQuery({ sort: 'u.Id; DROP TABLE x', sortDir: 'sideways' }, spec)).toMatchObject({ sortKey: 'createdAt', sortDir: 'desc' });
  });

  it('bounds the page size and page number', () => {
    expect(readListQuery({ page: '-3', pageSize: '100000' }, spec)).toMatchObject({ page: 1, pageSize: 200 });
    expect(readListQuery({ page: '3', pageSize: '20' }, spec)).toMatchObject({ page: 3, pageSize: 20, offset: 40 });
  });
});

describe('pagedList', () => {
  it('counts and pages with the same filter, ordering by the sort key then the id', async () => {
    const db = fakeDb(120, [{ Id: 1 }]);
    const result = await pagedList(db, { page: '2', sort: 'email' }, spec);
    expect(db.calls[0].sql).toContain('SELECT COUNT(*) AS total FROM platform_Users u WHERE (u.TenantId = ?)');
    expect(db.calls[1].sql).toContain('ORDER BY u.EmailAddress ASC, u.Id ASC LIMIT ? OFFSET ?');
    expect(db.calls[1].params).toEqual([7, 50, 50]);
    expect(result).toEqual({ items: [{ Id: 1 }], pagination: { Page: 2, PageSize: 50, TotalCount: 120, HasNext: true } });
  });

  it('searches every listed column, escaping LIKE wildcards', async () => {
    const db = fakeDb(0, []);
    await pagedList(db, { search: ' 50%_off ' }, spec);
    expect(db.calls[0].sql).toContain('AND (u.EmailAddress LIKE ? OR u.PhoneNumber LIKE ?)');
    expect(db.calls[0].params).toEqual([7, '%50\\%\\_off%', '%50\\%\\_off%']);
  });

  it('also matches the id exactly when the search is a whole number', async () => {
    const db = fakeDb(1, []);
    await pagedList(db, { search: '42' }, spec);
    expect(db.calls[0].sql).toContain('OR u.Id = ?');
    expect(db.calls[0].params).toEqual([7, '%42%', '%42%', 42]);
  });

  it('reports the last page as having no next page', async () => {
    const result = await pagedList(fakeDb(50, []), {}, spec);
    expect(result.pagination).toMatchObject({ TotalCount: 50, HasNext: false });
  });
});
