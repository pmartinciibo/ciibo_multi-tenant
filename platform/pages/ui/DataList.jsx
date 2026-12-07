import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ErrorMessage, Loading } from './feedback.jsx';
import { count } from './format.js';

export const PAGE_SIZE = 50;

// A list page's body: toolbar (search, filters, create action), hint line, sortable table, paging.
//
// Server lists (load given): each page comes from the server already sorted and filtered.
//   load({ page, pageSize, sort, sortDir, search, ...filters }) → { items, pagination: { TotalCount, HasNext } }
//   A change to search, a filter or the sort reloads from page 1; more pages append.
//   paging: 'more' (a Load more button) or 'infinite' (loads as the end of the list nears the screen).
// Client lists (rows given): every row is already here; sorting happens in the browser.
//
// columns: [{ key, label, field?, render?(row), value?(row), className?, sortable? (default true), card? ('title' | 'hide') }]
//   key is the server sort key; field is the row property shown and sorted when render/value are absent.
// filters: [{ key, label, type: 'select' | 'date', options?: [[value, label]], default? }]
// With urlState, search, filters and sort are mirrored into the query string (defaults left out).
export function DataList({
  columns,
  load,
  rows: clientRows,
  rowKey = (row) => row.Id,
  defaultSort,
  filters = [],
  searchPlaceholder,
  noun = ['item', 'items'],
  actions,
  toolbarEnd,
  urlState = true,
  paging = 'more',
  reloadKey = 0,
  onQueryChange,
  summary,
  emptyText,
  cards = true,
}) {
  const server = typeof load === 'function';
  const sortable = (column) => column.sortable !== false;
  const sortKeys = columns.filter(sortable).map((column) => column.key);
  const defaultDir = (key) => (key === defaultSort.key ? defaultSort.dir : 'asc');

  const [query, setQuery] = useState(() => {
    const params = urlState ? new URLSearchParams(window.location.search) : new URLSearchParams();
    const sort = sortKeys.includes(params.get('sort')) ? params.get('sort') : defaultSort.key;
    const sortDir = ['asc', 'desc'].includes(params.get('sortDir')) ? params.get('sortDir') : defaultDir(sort);
    const values = Object.fromEntries(filters.map((f) => [f.key, params.get(f.key) ?? f.default ?? '']));
    return { search: params.get('search') || '', sort, sortDir, filters: values };
  });
  const [searchText, setSearchText] = useState(query.search);
  const [state, setState] = useState({ items: [], total: 0, page: 0, hasMore: false, loading: server, error: null });

  const loadRef = useRef(load);
  loadRef.current = load;
  const stateRef = useRef(state);
  stateRef.current = state;
  const inFlight = useRef(false);
  const generation = useRef(0);
  const sentinel = useRef(null);

  useEffect(() => {
    onQueryChange?.(query);
    if (!urlState) return;
    const params = new URLSearchParams(window.location.search);
    const put = (key, value, fallback) => (value && value !== fallback ? params.set(key, value) : params.delete(key));
    put('search', query.search, '');
    put('sort', query.sort, defaultSort.key);
    put('sortDir', query.sortDir, defaultDir(query.sort));
    for (const f of filters) put(f.key, query.filters[f.key], f.default ?? '');
    const text = params.toString();
    window.history.replaceState(window.history.state, '', `${window.location.pathname}${text ? `?${text}` : ''}${window.location.hash}`);
  }, [query]);

  const fetchPage = useCallback(
    async (page) => {
      const reset = page === 1;
      if (!reset && inFlight.current) return;
      const mine = reset ? ++generation.current : generation.current;
      inFlight.current = true;
      setState((s) => (reset ? { items: [], total: 0, page: 0, hasMore: false, loading: true, error: null } : { ...s, loading: true, error: null }));
      const activeFilters = Object.fromEntries(Object.entries(query.filters).filter(([, value]) => value !== ''));
      try {
        const data = await loadRef.current({ page, pageSize: PAGE_SIZE, sort: query.sort, sortDir: query.sortDir, search: query.search || undefined, ...activeFilters });
        if (mine !== generation.current) return;
        setState((s) => ({
          items: reset ? data.items : [...s.items, ...data.items],
          total: data.pagination.TotalCount,
          page,
          hasMore: data.pagination.HasNext,
          loading: false,
          error: null,
        }));
      } catch (error) {
        if (mine === generation.current) setState((s) => ({ ...s, loading: false, error }));
      } finally {
        if (mine === generation.current) inFlight.current = false;
      }
    },
    [query],
  );

  useEffect(() => {
    if (server) fetchPage(1);
  }, [fetchPage, reloadKey]);

  const loadMore = useCallback(() => {
    const s = stateRef.current;
    if (s.hasMore && !s.loading && !inFlight.current) fetchPage(s.page + 1);
  }, [fetchPage]);

  // Infinite scroll: load when the end of the list is within 120px of the screen, and keep loading
  // until the list fills the screen.
  useEffect(() => {
    if (!server || paging !== 'infinite') return undefined;
    const check = () => {
      const el = sentinel.current;
      if (el && el.getBoundingClientRect().top < window.innerHeight + 120) loadMore();
    };
    check();
    window.addEventListener('scroll', check, { passive: true });
    window.addEventListener('resize', check);
    return () => {
      window.removeEventListener('scroll', check);
      window.removeEventListener('resize', check);
    };
  }, [server, paging, loadMore, state.items.length, state.loading, state.hasMore]);

  const sortBy = (key) =>
    setQuery((q) => ({ ...q, sort: key, sortDir: q.sort === key ? (q.sortDir === 'asc' ? 'desc' : 'asc') : 'asc' }));
  const runSearch = () => setQuery((q) => ({ ...q, search: searchText.trim() }));
  const clearSearch = () => {
    setSearchText('');
    setQuery((q) => ({ ...q, search: '' }));
  };
  const setFilter = (key, value) => setQuery((q) => ({ ...q, filters: { ...q.filters, [key]: value } }));

  // Client lists sort here.
  let items = state.items;
  if (!server) {
    const column = columns.find((c) => c.key === query.sort);
    const valueOf = column?.value || ((row) => row[column?.field ?? column?.key]);
    items = [...(clientRows || [])];
    if (column) {
      items.sort((a, b) => {
        const x = valueOf(a);
        const y = valueOf(b);
        const order = x == null ? 1 : y == null ? -1 : typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), undefined, { numeric: true });
        return query.sortDir === 'desc' ? -order : order;
      });
    }
  }
  const total = server ? state.total : items.length;
  const loading = server ? state.loading : !clientRows;
  const narrowed = query.search !== '' || filters.some((f) => query.filters[f.key] !== (f.default ?? ''));

  let hint = '';
  if (!loading || items.length) {
    if (query.search) hint = `Found ${count(total)} ${total === 1 ? 'match' : 'matches'}; displaying ${count(items.length)}.`;
    else if (items.length < total) hint = `Showing ${count(items.length)} of ${count(total)} ${noun[1]}.`;
    else hint = `Showing ${count(total)} ${total === 1 ? noun[0] : noun[1]}.`;
    if (server && state.hasMore) hint += ` Page ${state.page} of ${Math.ceil(total / PAGE_SIZE)}.`;
    if (summary) hint += ` ${summary(items, total)}`;
  }

  const cell = (column, row) => (column.render ? column.render(row) : row[column.field ?? column.key] ?? '—');
  const titleColumn = columns.find((c) => c.card === 'title') || columns[0];

  return (
    <div className="data-list">
      {(searchPlaceholder || filters.length > 0 || toolbarEnd) && (
        <div className="toolbar">
          {searchPlaceholder && (
            <>
              <input
                type="search"
                aria-label="Search"
                placeholder={searchPlaceholder}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), runSearch())}
              />
              <button type="button" className="btn btn-secondary" onClick={runSearch}>Search</button>
              <button type="button" className="btn btn-secondary" onClick={clearSearch} disabled={!searchText && !query.search}>Clear</button>
            </>
          )}
          {filters.map((f) => (
            <label key={f.key} className="filter">
              <span>{f.label}</span>
              {f.type === 'date' ? (
                <input type="date" value={query.filters[f.key]} onChange={(e) => setFilter(f.key, e.target.value)} />
              ) : (
                <select value={query.filters[f.key]} onChange={(e) => setFilter(f.key, e.target.value)}>
                  {f.options.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                </select>
              )}
            </label>
          ))}
          {toolbarEnd && <span className="spacer" />}
          {toolbarEnd}
        </div>
      )}
      {hint && <p className="hint-line">{hint}</p>}
      <ErrorMessage error={state.error} />

      {items.length > 0 && (
        <>
          <div className={cards ? 'table-wrap responsive' : 'table-wrap'}>
            <table className="data-table">
              <thead>
                <tr>
                  {columns.map((column) => {
                    if (!sortable(column)) return <th key={column.key} scope="col">{column.label}</th>;
                    const active = query.sort === column.key;
                    return (
                      <th key={column.key} scope="col" className="th-sort" aria-sort={active ? (query.sortDir === 'asc' ? 'ascending' : 'descending') : 'none'}>
                        <button type="button" className={active ? 'th-sort-btn is-sorted' : 'th-sort-btn'} onClick={() => sortBy(column.key)}>
                          {column.label}
                          <span className="sort-indicator" aria-hidden="true">{active ? (query.sortDir === 'asc' ? '▲' : '▼') : '⇅'}</span>
                        </button>
                      </th>
                    );
                  })}
                  {actions && <th scope="col">Actions</th>}
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={rowKey(row)}>
                    {columns.map((column) => <td key={column.key} className={column.className}>{cell(column, row)}</td>)}
                    {actions && <td><div className="row-actions">{actions(row)}</div></td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {cards && (
            <div className="card-list">
              {items.map((row) => (
                <div className="card" key={rowKey(row)}>
                  <div className="card-title">{cell(titleColumn, row)}</div>
                  {columns.filter((c) => c !== titleColumn && c.card !== 'hide').map((column) => (
                    <div className="card-field" key={column.key}>
                      <span className="label">{column.label}</span>
                      <span className={column.className}>{cell(column, row)}</span>
                    </div>
                  ))}
                  {actions && <div className="row-actions">{actions(row)}</div>}
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {loading && <Loading more={items.length > 0} />}
      {!loading && !state.error && items.length === 0 && (
        <div className="empty-state">{narrowed ? `No ${noun[1]} match your search or filter.` : emptyText || `No ${noun[1]} yet.`}</div>
      )}
      {server && !loading && items.length > 0 && !state.hasMore && <div className="end-of-list">End of list.</div>}
      {server && paging === 'more' && state.hasMore && !loading && (
        <div className="load-more"><button type="button" className="btn btn-secondary" onClick={loadMore}>Load more</button></div>
      )}
      {server && paging === 'infinite' && <div ref={sentinel} aria-hidden="true" />}
    </div>
  );
}
