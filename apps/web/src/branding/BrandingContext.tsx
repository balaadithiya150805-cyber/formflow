import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../auth/AuthContext';
import { apiFetch } from '../lib/api';

export interface TenantBranding {
  tenantCode: string;
  orgName: string;
  displayName: string;
  tagline: string | null;
  primaryColor: string;
  footerText: string | null;
  customBrandingEnabled: boolean;
  logoUrl: string | null;
  bannerUrl: string | null;
  loginCoverUrl: string | null;
}

interface BrandingContextValue {
  branding: TenantBranding | null;
  refreshBranding: () => Promise<void>;
}

const BrandingContext = createContext<BrandingContextValue>({
  branding: null,
  refreshBranding: async () => undefined,
});

export function BrandingProvider({ children }: { children: ReactNode }) {
  const { user } = useAuth();
  const [branding, setBranding] = useState<TenantBranding | null>(null);

  const loadBranding = useCallback(async () => {
    if (!user || user.role === 'super_admin') {
      setBranding(null);
      document.documentElement.style.setProperty('--brand-primary', '#5B3FD6');
      return;
    }
    try {
      const data = await apiFetch<TenantBranding>('/api/v1/branding/current');
      setBranding(data);
      const color = data.customBrandingEnabled && /^#[0-9A-Fa-f]{6}$/.test(data.primaryColor)
        ? data.primaryColor
        : '#5B3FD6';
      document.documentElement.style.setProperty('--brand-primary', color);
    } catch {
      setBranding(null);
      document.documentElement.style.setProperty('--brand-primary', '#5B3FD6');
    }
  }, [user]);

  useEffect(() => {
    void loadBranding();
  }, [loadBranding]);

  return (
    <BrandingContext.Provider value={{ branding, refreshBranding: loadBranding }}>
      {children}
    </BrandingContext.Provider>
  );
}

export function useBranding(): BrandingContextValue {
  return useContext(BrandingContext);
}
