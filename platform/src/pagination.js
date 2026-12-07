// The shared Pagination object used by the platform and by applications.
export function parsePagination(query = {}, { defaultPageSize = 25, maxPageSize = 100 } = {}) {
  const page = Math.max(1, Number.parseInt(query.page, 10) || 1);
  const requested = Number.parseInt(query.pageSize, 10) || defaultPageSize;
  const pageSize = Math.min(maxPageSize, Math.max(1, requested));
  return { page, pageSize, offset: (page - 1) * pageSize };
}

export function paginated(items, totalCount, { page, pageSize }) {
  return {
    items,
    pagination: {
      Page: page,
      PageSize: pageSize,
      TotalCount: totalCount,
      HasNext: page * pageSize < totalCount,
    },
  };
}
