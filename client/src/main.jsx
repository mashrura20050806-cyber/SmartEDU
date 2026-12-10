import React from 'react';
import ReactDOM from 'react-dom/client';
import { MotionConfig } from 'framer-motion';
import { BrowserRouter } from 'react-router-dom';
import App from './App.jsx';
import SmoothScroll from './components/common/SmoothScroll.jsx';
import { AuthProvider } from './context/AuthContext.jsx';
import { ToastProvider } from './context/ToastContext.jsx';
import { installAudioUnlock } from './lib/sound.js';
import './styles/tokens.css';
import './styles/index.css';
import './styles/theme.css';
import './styles/classroom.css';
import './styles/components.css';

installAudioUnlock();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    {/* reducedMotion="user" makes every framer-motion animation in the app respect the OS-level
        "reduce motion" setting automatically, with no per-component checks needed. */}
    <MotionConfig reducedMotion="user">
      <SmoothScroll>
        <BrowserRouter>
          <ToastProvider>
            <AuthProvider>
              <App />
            </AuthProvider>
          </ToastProvider>
        </BrowserRouter>
      </SmoothScroll>
    </MotionConfig>
  </React.StrictMode>,
);