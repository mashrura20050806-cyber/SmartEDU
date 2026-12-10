import { Link } from 'react-router-dom';

/**
 * Not part of this sprint's assigned deliverables - added as a minimal
 * placeholder only because AppRoutes.jsx needed a working page to render
 * inside AuthLayout. Was an empty stub before; this is intentionally small.
 */
export default function ForbiddenPage() {
  return (
    <>
      <h2>Access restricted</h2>
      <p>You don&apos;t have permission to view that page.</p>
      <Link className="button button-secondary auth-submit" to="/login">Back to sign in</Link>
    </>
  );
}
