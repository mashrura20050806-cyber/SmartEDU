import { AnimatePresence, motion } from 'framer-motion';
import { CheckCircle2, Info, TriangleAlert, X, XCircle } from 'lucide-react';
import { useToast } from '../../hooks/useToast.js';
import { toastVariants } from '../../lib/motion.js';

const ICON_BY_TYPE = {
  success: CheckCircle2,
  warning: TriangleAlert,
  error: XCircle,
  info: Info,
};

export default function ToastStack() {
  const { toasts, dismiss } = useToast();
  if (!toasts.length) return null;

  return (
    <div className="toast-stack" role="region" aria-label="Notifications">
      <AnimatePresence>
        {toasts.map((toast) => {
          const Icon = ICON_BY_TYPE[toast.type] || Info;
          return (
            <motion.div
              key={toast.id}
              layout
              variants={toastVariants}
              initial="initial"
              animate="animate"
              exit="exit"
              className={`toast toast-${toast.type}`}
              role="status"
            >
              <Icon size={18} className="toast-icon" />
              <div className="toast-copy">
                {toast.title && <strong>{toast.title}</strong>}
                {toast.message && <p>{toast.message}</p>}
              </div>
              <button type="button" className="toast-dismiss" aria-label="Dismiss" onClick={() => dismiss(toast.id)}>
                <X size={14} />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
