import { GraduationCap } from 'lucide-react';
import { Outlet } from 'react-router-dom';

/**
 * Shared shell for unauthenticated pages (sign-in, sign-up, and anything
 * added later such as a "forbidden" or "not found" notice for signed-out
 * visitors). Reuses the .auth-page/.auth-form-side/.auth-mobile-title
 * classes already defined in styles/index.css.
 *
 * NOTE: LoginPage.jsx and RegisterPage.jsx currently render their own
 * complete <main className="auth-page"> wrapper (including their own brand
 * header), so this layout is not wired onto those two routes yet - doing
 * so would nest two <main> elements and duplicate the brand header. Wiring
 * it in cleanly means first pulling the shared <main className="auth-page">
 * + brand-header markup out of LoginPage.jsx/RegisterPage.jsx, which belongs
 * to whoever owns those files. This component is ready to use for that, and
 * is already wired into routing for any unauthenticated route that doesn't
 * yet have its own full-page markup (see AppRoutes.jsx).
 */
export default function AuthLayout() {
  return (
    <main className="auth-page">
      <section className="auth-form-side">
        <div className="auth-mobile-title">
          <span className="brand-mark"><GraduationCap size={20} /></span>
          <strong>SmartEDU</strong>
        </div>
        <div className="auth-form-wrap">
          <Outlet />
        </div>
      </section>
    </main>
  );
}
