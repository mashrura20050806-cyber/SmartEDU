import { motion } from 'framer-motion';
import { forwardRef } from 'react';
import { springTap } from '../../lib/motion.js';

/**
 * The app's button. `variant` picks the existing .button-* style; `loading` disables the button and
 * announces the busy state to assistive technology; `icon` is an optional lucide icon component.
 *
 * Built on motion.button so every button in the app gets the same light, tactile press feedback —
 * MotionConfig (see main.jsx) turns this off automatically for people who prefer reduced motion.
 */
const Button = forwardRef(function Button({
  variant = 'primary', loading = false, icon: Icon, children, className = '', type = 'button', disabled, ...rest
}, ref) {
  const isDisabled = disabled || loading;
  return (
    <motion.button
      ref={ref}
      type={type}
      className={`button button-${variant} ${className}`.trim()}
      disabled={isDisabled}
      aria-busy={loading || undefined}
      whileHover={isDisabled ? undefined : { y: -1 }}
      whileTap={isDisabled ? undefined : { scale: 0.97, y: 0 }}
      transition={springTap}
      {...rest}
    >
      {Icon && <Icon size={16} aria-hidden="true" />}
      {children}
    </motion.button>
  );
});

export default Button;
