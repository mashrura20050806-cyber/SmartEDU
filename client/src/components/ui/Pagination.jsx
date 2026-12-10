import { ChevronLeft, ChevronRight } from 'lucide-react';
import Button from './Button.jsx';

/** Previous / next controls with a "Showing a-b of n" summary. Renders nothing when there is nothing to page. */
export default function Pagination({ page, totalPages, total, limit, onPageChange }) {
  if (!total) return null;
  const first = (page - 1) * limit + 1;
  const last = Math.min(page * limit, total);
  return (
    <nav className="pagination" aria-label="Pagination">
      <span className="pagination-summary" role="status">Showing {first}&ndash;{last} of {total}</span>
      <div className="pagination-buttons">
        <Button variant="secondary" icon={ChevronLeft} disabled={page <= 1} onClick={() => onPageChange(page - 1)} aria-label="Previous page">Previous</Button>
        <span className="pagination-page">Page {page} of {totalPages}</span>
        <Button variant="secondary" disabled={page >= totalPages} onClick={() => onPageChange(page + 1)} aria-label="Next page">
          Next <ChevronRight size={16} aria-hidden="true" />
        </Button>
      </div>
    </nav>
  );
}
