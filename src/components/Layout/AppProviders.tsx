import React, { useEffect } from 'react';
import { BrowserRouter } from 'react-router-dom';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v6';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { defaultShouldDehydrateQuery } from '@tanstack/react-query';
import { queryClient, queryPersister, QUERY_PERSIST_BUSTER } from '../../lib/queryClient';
import { shouldPersistQueryKey } from '../../lib/idbPersister';
import { syncArchiveFreshness } from '../../lib/archiveFreshness';
import { UserPreferencesProvider } from '../../contexts/UserPreferencesContext';
import { ExperienceModeProvider } from '../../contexts/ExperienceModeContext';
import { InspectQueryProvider } from '../../contexts/InspectQueryContext';
import { TooltipProvider } from '../ui/tooltip';

interface AppProvidersProps {
  children: React.ReactNode;
}

export const AppProviders: React.FC<AppProvidersProps> = ({ children }) => {
  useEffect(() => {
    const isTestEnv =
      (typeof import.meta !== 'undefined' && import.meta.env?.MODE === 'test') ||
      (typeof process !== 'undefined' && Boolean(process.env?.VITEST));
    if (isTestEnv) return;
    void syncArchiveFreshness(queryClient);
  }, []);

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: queryPersister,
        buster: QUERY_PERSIST_BUSTER,
        dehydrateOptions: {
          shouldDehydrateQuery: (query) =>
            shouldPersistQueryKey(query.queryKey) && defaultShouldDehydrateQuery(query),
        },
      }}
    >
      <BrowserRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
        <NuqsAdapter>
          <UserPreferencesProvider>
            <ExperienceModeProvider>
              <InspectQueryProvider>
                <TooltipProvider delayDuration={200}>
                  {children}
                </TooltipProvider>
              </InspectQueryProvider>
            </ExperienceModeProvider>
          </UserPreferencesProvider>
        </NuqsAdapter>
      </BrowserRouter>
    </PersistQueryClientProvider>
  );
};
