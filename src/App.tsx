import { Navigate, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Dashboard } from './pages/Dashboard';
import { NewAnalysis } from './pages/NewAnalysis';
import { Projects } from './pages/Projects';
import { EnvironmentPage } from './pages/Environment';
import { DiagnosticsPage } from './pages/Diagnostics';
import { ReportsPage } from './pages/Reports';
import { ReportDetail } from './pages/ReportDetail';
import { SettingsPage } from './pages/Settings';
import { NotFound } from './pages/NotFound';

export default function App() {
  return (
    <Layout>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/analysis/new" element={<NewAnalysis />} />
        <Route path="/projects" element={<Projects />} />
        <Route path="/environment" element={<EnvironmentPage />} />
        <Route path="/diagnostics" element={<DiagnosticsPage />} />
        <Route path="/reports" element={<ReportsPage />} />
        <Route path="/reports/:id" element={<ReportDetail />} />
        <Route path="/settings" element={<SettingsPage />} />
        <Route path="/history" element={<Navigate to="/reports" replace />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Layout>
  );
}
