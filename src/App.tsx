import { useEffect } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { queryKeys } from './api/queries';
import { queryClient } from './app/queryClient';
import { ErrorBoundary } from './components/ErrorBoundary';
import { PerfHud } from './features/perf/PerfHud';
import { runController } from './features/run/runController';
import { TaskPage } from './pages/TaskPage';

export function App() {
  useEffect(() => {
    runController.setOnRunChange(() => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.conversations });
    });
    return () => {
      runController.setOnRunChange(null);
    };
  }, []);

  return (
    <ErrorBoundary label="App">
      <Routes>
        <Route path="/" element={<TaskPage />} />
        <Route path="/tasks/:conversationId" element={<TaskPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <PerfHud />
    </ErrorBoundary>
  );
}
