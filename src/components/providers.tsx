import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { Analysis, HealthInfo } from '@shared/types';
import { api, ApiError } from '../lib/api';
import { ToastProvider, useToast } from './Toast';

interface DataContextValue {
  analyses: Analysis[];
  health: HealthInfo | null;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
  removeAnalysis: (id: string) => Promise<void>;
  clearAll: () => Promise<void>;
  restoreDemo: () => Promise<void>;
}

const DataContext = createContext<DataContextValue | null>(null);

function DataProvider({ children }: { children: ReactNode }) {
  const [analyses, setAnalyses] = useState<Analysis[]>([]);
  const [health, setHealth] = useState<HealthInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const { push } = useToast();

  const reload = useCallback(async () => {
    try {
      const [list, healthInfo] = await Promise.all([api.listAnalyses(), api.health()]);
      setAnalyses(list.analyses);
      setHealth(healthInfo);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not load AccelGuard data.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void reload();
  }, [reload]);

  const removeAnalysis = useCallback(
    async (id: string) => {
      try {
        await api.deleteAnalysis(id);
        setAnalyses((current) => current.filter((analysis) => analysis.id !== id));
        push({ title: 'Analysis deleted', tone: 'success' });
      } catch (err) {
        push({ title: 'Delete failed', message: err instanceof Error ? err.message : 'Unknown error', tone: 'error' });
        throw err;
      }
    },
    [push],
  );

  const clearAll = useCallback(async () => {
    try {
      await api.clearData();
      setAnalyses([]);
      push({ title: 'Analysis history cleared', message: 'Demo data can be restored from Settings.', tone: 'success' });
    } catch (err) {
      push({ title: 'Could not clear history', message: err instanceof Error ? err.message : 'Unknown error', tone: 'error' });
      throw err;
    }
  }, [push]);

  const restoreDemo = useCallback(async () => {
    try {
      const result = await api.restoreDemo();
      setAnalyses([...result.analyses].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)));
      push({ title: 'Demonstration data restored', message: 'All records are labelled as demo data.', tone: 'success' });
    } catch (err) {
      const message = err instanceof ApiError ? err.message : err instanceof Error ? err.message : 'Unknown error';
      push({ title: 'Could not restore demo data', message, tone: 'error' });
      throw err;
    }
  }, [push]);

  return (
    <DataContext.Provider value={{ analyses, health, loading, error, reload, removeAnalysis, clearAll, restoreDemo }}>
      {children}
    </DataContext.Provider>
  );
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <DataProvider>{children}</DataProvider>
    </ToastProvider>
  );
}

export function useData(): DataContextValue {
  const context = useContext(DataContext);
  if (!context) throw new Error('useData must be used inside DataProvider');
  return context;
}
