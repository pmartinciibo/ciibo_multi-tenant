import { paginated, parsePagination } from './pagination.js';

export const DEFAULT_PAGE_SIZE = 50;
const MAX_PAGE_SIZE = 200;

function likePattern(term) {
  return `%${term.replace(/[\\%_]/g, (ch) => `\\${ch}`)}%`;
}

// Reads the list window, sort and search from a request query, against a list's own definition.
//   sorts:       { key: 'SQL expression' }; only these keys are accepted from the query
//   defaultSort: { key, dir }
// A new column sorts ascending unless sortDir says otherwise.
export function readListQuery(query = {}, { sorts, defaultSort }) {
  const page = parsePagination(query, { defaultPageSize: DEFAULT_PAGE_SIZE, maxPageSize: MAX_PAGE_SIZE });
  const sortKey = Object.hasOwn(sorts, query.sort) ? query.sort : defaultSort.key;
  let sortDir = query.sortDir === 'asc' || query.sortDir === 'desc' ? query.sortDir : null;
  if (!sortDir) sortDir = sortKey === defaultSort.key ? defaultSort.dir : 'asc';
  const search = typeof query.search === 'string' ? query.search.trim().slice(0, 100) : '';
  return { ...page, sortKey, sortDir, search };
}

// Runs a paged, sorted, searchable list query and returns { items, pagination }.
//   select, from: SQL fragments (trusted constants)
//   where, params: the list's fixed filter
//   search:  SQL expressions matched with LIKE; a whole-number search also matches idColumn exactly
//   idColumn: the stable tiebreaker, so pages never overlap or skip rows
export async function pagedList(db, query, { select, from, where = '1 = 1', params = [], sorts, defaultSort, search = [], idColumn }) {
  const q = readListQuery(query, { sorts, defaultSort });
  let filter = `(${where})`;
  const filterParams = [...params];
  if (q.search && search.length) {
    const clauses = search.map((expr) => `${expr} LIKE ?`);
    filterParams.push(...search.map(() => likePattern(q.search)));
    if (/^\d{1,10}$/.test(q.search)) {
      clauses.push(`${idColumn} = ?`);
      filterParams.push(Number(q.search));
    }
    filter += ` AND (${clauses.join(' OR ')})`;
  }
  const [[{ total }]] = await db.query(`SELECT COUNT(*) AS total FROM ${from} WHERE ${filter}`, filterParams);
  const dir = q.sortDir === 'desc' ? 'DESC' : 'ASC';
  const [items] = await db.query(
    `SELECT ${select} FROM ${from} WHERE ${filter} ORDER BY ${sorts[q.sortKey]} ${dir}, ${idColumn} ${dir} LIMIT ? OFFSET ?`,
    [...filterParams, q.pageSize, q.offset],
  );
  return paginated(items, Number(total), q);
}
