import { Link } from 'react-router-dom';
import Button from '../components/ui/Button.jsx';
import { useDocumentTitle } from '../hooks/useDocumentTitle.js';

/** Shown for any unknown address inside the signed-in app. */
export default function NotFoundPage() {
  useDocumentTitle('Page not found');
  return (
    <section className="dashboard-page not-found">
      <img src="/logo.svg" alt="" width="56" height="56" />
      <div className="page-kicker">404</div>
      <h1>We couldn&apos;t find that page</h1>
      <p className="welcome-subtitle">The link may be old, or the page may have moved.</p>
      <Link to="/app"><Button>Back to your overview</Button></Link>
    </section>
  );
}
