import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './auth/AuthContext';
import { BrandingProvider } from './branding/BrandingContext';
import { AppShell } from './components/AppShell';
import { LoadingState } from './components/StateView';
import { BillingPage } from './pages/BillingPage';
import { BrandingPage } from './pages/BrandingPage';
import { DynamicFormPage } from './pages/DynamicFormPage';
import { FormsCataloguePage } from './pages/FormsCataloguePage';
import { FormStudioPage } from './pages/FormStudioPage';
import { JsonBuilderPage } from './pages/JsonBuilderPage';
import { LoginPage } from './pages/LoginPage';
import { OfficerInboxPage } from './pages/OfficerInboxPage';
import { PricingPage } from './pages/PricingPage';
import { SchemaHubPage } from './pages/SchemaHubPage';
import { SubmissionsPage } from './pages/SubmissionsPage';
import { SubscribePage } from './pages/SubscribePage';
import { SuperAdminPage } from './pages/SuperAdminPage';
import { UploadPackagePage } from './pages/UploadPackagePage';

const queryClient = new QueryClient();

function ProtectedRoutes() {
  const { user, loading } = useAuth();
  if (loading) return <LoadingState />;
  if (!user) return <Navigate to="/login" replace />;

  const homePath =
    user.role === 'super_admin'
      ? '/super-admin'
      : user.role === 'tenant_admin'
        ? '/hub'
        : user.role === 'officer'
          ? '/inbox'
          : '/forms';

  return (
    <Routes>
      <Route
        path="/super-admin"
        element={user.role === 'super_admin' ? <SuperAdminPage /> : <Navigate to="/forms" replace />}
      />
      <Route
        path="/hub"
        element={user.role === 'tenant_admin' ? <SchemaHubPage /> : <Navigate to={homePath} replace />}
      />
      <Route
        path="/studio"
        element={user.role === 'tenant_admin' ? <FormStudioPage /> : <Navigate to={homePath} replace />}
      />
      <Route
        path="/admin/build-json"
        element={user.role === 'tenant_admin' ? <JsonBuilderPage /> : <Navigate to={homePath} replace />}
      />
      <Route
        path="/admin/upload-package"
        element={user.role === 'tenant_admin' ? <UploadPackagePage /> : <Navigate to={homePath} replace />}
      />
      <Route
        path="/admin/billing"
        element={user.role === 'tenant_admin' ? <BillingPage /> : <Navigate to={homePath} replace />}
      />
      <Route
        path="/admin/branding"
        element={user.role === 'tenant_admin' ? <BrandingPage /> : <Navigate to={homePath} replace />}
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
        <BrandingProvider>
          <BrowserRouter>
            <AppShell>
              <Routes>
                <Route path="/login" element={<LoginPage />} />
                <Route path="/pricing" element={<PricingPage />} />
                <Route path="/subscribe" element={<SubscribePage />} />
                <Route path="/*" element={<ProtectedRoutes />} />
              </Routes>
            </AppShell>
          </BrowserRouter>
        </BrandingProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}
