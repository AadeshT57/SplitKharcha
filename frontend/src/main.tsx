import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { AuthProvider } from './auth/AuthContext';
import { Toaster } from './lib/toast';
import { registerServiceWorker } from './lib/pwa';
import { initTheme } from './lib/theme';
import './index.css';

const root = document.getElementById('root');
if (!root) throw new Error('Root element #root not found');

initTheme();
registerServiceWorker();

createRoot(root).render(
  <StrictMode>
    <BrowserRouter>
      <AuthProvider>
        <App />
        <Toaster />
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>,
);
