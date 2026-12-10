const DEFAULT_LIMIT = 10;
const MAX_LIMIT = 100;

/** Reads `?page=` and `?limit=` from a query string and clamps them to safe values. */
function parsePagination(query = {}, { defaultLimit = DEFAULT_LIMIT, maxLimit = MAX_LIMIT } = {}) {
  const page = Math.max(Math.floor(Number(query.page)) || 1, 1);
  const limit = Math.min(Math.max(Math.floor(Number(query.limit)) || defaultLimit, 1), maxLimit);
  return { page, limit, skip: (page - 1) * limit, take: limit };
}

/** Slices an in-memory list for the requested page and describes the paging state. */
function paginate(items, { page, limit }) {
  const total = items.length;
  const totalPages = Math.max(Math.ceil(total / limit), 1);
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * limit;
  return {
    items: items.slice(start, start + limit),
    pagination: { page: safePage, limit, total, totalPages },
  };
}

module.exports = { parsePagination, paginate, DEFAULT_LIMIT, MAX_LIMIT };
