import { createApiClient, createQueryClient, detectLocale, initI18n } from '@landed/web-shell';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { APP_MESSAGES } from './app/messages';
import { AppProviders } from './app/providers';
import { createAppRouter } from './app/router';

// The same locale the pre-paint script in index.html set on <html lang>.
await initI18n(detectLocale(), APP_MESSAGES);

const queryClient = createQueryClient();
const router = createAppRouter({ queryClient, apiClient: createApiClient() });

const root = document.getElementById('root');
if (!root) throw new Error('The #root element is missing from index.html.');

createRoot(root).render(
    <StrictMode>
        <AppProviders router={router} queryClient={queryClient} />
    </StrictMode>,
);
