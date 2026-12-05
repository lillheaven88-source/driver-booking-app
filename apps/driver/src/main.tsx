import '@dilber/web-kit/styles.css';
import { AuthProvider, createQueryClient, initI18n, SocketProvider } from '@dilber/web-kit';
import { QueryClientProvider } from '@tanstack/react-query';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router';
import { App } from './App.tsx';
import { overlay, routes } from './routes.tsx';

initI18n();
const qc = createQueryClient();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <QueryClientProvider client={qc}>
      <BrowserRouter>
        <AuthProvider role="driver">
          <SocketProvider>
            <App routes={routes} overlay={overlay} />
          </SocketProvider>
        </AuthProvider>
      </BrowserRouter>
    </QueryClientProvider>
  </StrictMode>,
);
