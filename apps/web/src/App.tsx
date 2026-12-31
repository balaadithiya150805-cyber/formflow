import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { AppShell } from './components/AppShell';
import { LoadingState } from './components/StateView';
import { DynamicFormPage } from './pages/DynamicFormPage';
import { FormsCataloguePage } from './pages/FormsCataloguePage';
import { LoginPage } from './pages/LoginPage';
import { OfficerInboxPage } from './pages/OfficerInboxPage';
import { SchemaHubPage } from './pages/SchemaHubPage';
import { FormStudioPage } from './pages/FormStudioPage';
import { SubmissionsPage } from './pages/SubmissionsPage';

const queryClient = new QueryClient();

function ProtectedRoutes() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState />;
  if (!user) return <Navigate to="/login" replace />;

  const homePath =
    user.role === 'tenant_admin'
      ? '/hub'
      : user.role === 'officer'
        ? '/inbox'
        : '/forms';

  return (
    <Routes>
      <Route
        path="/hub"
        element={user.role === 'tenant_admin' ? <SchemaHubPage /> : <Navigate to={homePath} replace />}
      />
      <Route
        path="/studio"
        element={user.role === 'tenant_admin' ? <FormStudioPage /> : <Navigate to={homePath} replace />}
      />
      <Route path="/inbox" element={<OfficerInboxPage />} />
      <Route path="/forms" element={<FormsCataloguePage />} />
      <Route path="/forms/:code" element={<DynamicFormPage />} />
      <Route path="/submissions" element={<SubmissionsPage />} />
      <Route path="*" element={<Navigate to={homePath} replace />} />
    </Routes>
  );
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <BrowserRouter>
          <AppShell>
            <Routes>
              <Route path="/login" element={<LoginPage />} />
              <Route path="/*" element={<ProtectedRoutes />} />
            </Routes>
          </AppShell>
        </BrowserRouter>
      </AuthProvider>
    </QueryClientProvider>
  );
}
