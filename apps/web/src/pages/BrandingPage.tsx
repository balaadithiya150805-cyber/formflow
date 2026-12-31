import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Lock, Palette } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { useBranding, type TenantBranding } from '../branding/BrandingContext';
import { ImageDropzone } from '../components/ImageDropzone';
import { ErrorState, LoadingState } from '../components/StateView';
import { apiFetch, ApiClientError } from '../lib/api';

const COLOR_SWATCHES = ['#5B3FD6', '#0B7A8C', '#1D4ED8', '#0F766E', '#9333EA'];

export function BrandingPage() {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const { refreshBranding } = useBranding();

  const { data, isLoading, error, refetch } = useQuery({
    queryKey: ['admin-branding'],
    queryFn: () => apiFetch<TenantBranding>('/api/v1/branding'),
  });

  const [displayName, setDisplayName] = useState('');
  const [tagline, setTagline] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#5B3FD6');
  const [footerText, setFooterText] = useState('');

  const [logoFile, setLogoFile] = useState<File | null>(null);
  const [bannerFile, setBannerFile] = useState<File | null>(null);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [removeLogo, setRemoveLogo] = useState(false);
  const [removeBanner, setRemoveBanner] = useState(false);
  const [removeCover, setRemoveCover] = useState(false);

  const [logoPreview, setLogoPreview] = useState<string | null>(null);
  const [bannerPreview, setBannerPreview] = useState<string | null>(null);

  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    setDisplayName(data.displayName || data.orgName || '');
    setTagline(data.tagline || '');
    setPrimaryColor(data.primaryColor || '#5B3FD6');
    setFooterText(data.footerText || '');
    setRemoveLogo(false);
    setRemoveBanner(false);
    setRemoveCover(false);
    setLogoFile(null);
    setBannerFile(null);
    setCoverFile(null);
  }, [data]);

  useEffect(() => {
    if (!logoFile) {
      setLogoPreview(null);
      return;
    }
    const url = URL.createObjectURL(logoFile);
    setLogoPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [logoFile]);

  useEffect(() => {
    if (!bannerFile) {
      setBannerPreview(null);
      return;
    }
    const url = URL.createObjectURL(bannerFile);
    setBannerPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [bannerFile]);

  const saveMutation = useMutation({
    mutationFn: () => {
      const fd = new FormData();
      fd.append('displayName', displayName);
      fd.append('tagline', tagline);
      fd.append('primaryColor', primaryColor);
      fd.append('footerText', footerText);
      if (removeLogo) fd.append('removeLogo', 'true');
      if (removeBanner) fd.append('removeBanner', 'true');
      if (removeCover) fd.append('removeLoginCover', 'true');
      if (logoFile) fd.append('logo', logoFile);
      if (bannerFile) fd.append('banner', bannerFile);
      if (coverFile) fd.append('loginCover', coverFile);
      return apiFetch<TenantBranding>('/api/v1/branding', {
        method: 'PUT',
        body: fd,
      });
    },
    onSuccess: async () => {
      setErrorMsg(null);
      setSuccessMsg(t('branding.savedSuccess'));
      await queryClient.invalidateQueries({ queryKey: ['admin-branding'] });
      await refreshBranding();
    },
    onError: (err) => {
      setSuccessMsg(null);
      setErrorMsg(err instanceof ApiClientError ? err.message : t('app.errorFallback'));
    },
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    saveMutation.mutate();
  }

  if (isLoading) return <LoadingState />;
  if (error || !data) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : t('app.errorFallback')}
        onRetry={() => void refetch()}
      />
    );
  }

  const effectiveLogo = logoPreview ?? (removeLogo ? null : data.logoUrl);
  const effectiveBanner = bannerPreview ?? (removeBanner ? null : data.bannerUrl);
  const effectiveCover = removeCover ? null : data.loginCoverUrl;

  if (!data.customBrandingEnabled) {
    return (
      <div className="mx-auto max-w-2xl rounded-xl border border-[#D5DBEC] bg-white p-8 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#ECE9FF] text-[#5B3FD6]">
            <Lock className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-xl font-bold text-[#151A33]">{t('branding.heading')}</h1>
            <p className="text-sm text-[#4A5473]">{t('branding.lockedDescription')}</p>
          </div>
        </div>
        <div className="mt-6">
          <Link
            to="/admin/billing"
            className="inline-flex h-10 items-center rounded-lg bg-[#5B3FD6] px-5 text-sm font-semibold text-white hover:bg-[#3B23A8]"
          >
            {t('branding.upgradeCta')}
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <div className="flex items-center gap-2">
          <Palette className="h-6 w-6 text-[#5B3FD6]" aria-hidden="true" />
          <h1 className="text-2xl font-bold text-[#151A33]">{t('branding.heading')}</h1>
        </div>
        <p className="mt-1 text-sm text-[#4A5473]">{t('branding.subheading')}</p>
      </div>

      {successMsg ? (
        <div
          className="flex items-start gap-2 rounded-lg border border-[#0B7A54]/30 bg-[#E1F7EE] p-3 text-sm font-medium text-[#0A5C40]"
          role="status"
        >
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{successMsg}</span>
        </div>
      ) : null}

      {errorMsg ? (
        <div
          className="flex items-start gap-2 rounded-lg border border-[#C2272E]/40 bg-[#FDECEC] p-3 text-sm font-medium text-[#8F1D1D]"
          role="alert"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
        <form
          onSubmit={handleSubmit}
          className="space-y-5 rounded-xl border border-[#D5DBEC] bg-white p-6 shadow-[0_1px_2px_rgba(17,24,39,0.05)]"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="br-display-name" className="block text-sm font-semibold text-[#151A33]">
                {t('branding.displayNameLabel')}
              </label>
              <input
                id="br-display-name"
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="mt-1.5 w-full px-3 py-2 text-sm"
              />
            </div>

            <div>
              <label htmlFor="br-tagline" className="block text-sm font-semibold text-[#151A33]">
                {t('branding.taglineLabel')}
              </label>
              <input
                id="br-tagline"
                type="text"
                value={tagline}
                onChange={(e) => setTagline(e.target.value)}
                placeholder={t('branding.taglinePlaceholder')}
                className="mt-1.5 w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="br-primary-color" className="block text-sm font-semibold text-[#151A33]">
                {t('branding.primaryColorLabel')}
              </label>
              <div className="mt-1.5 flex items-center gap-2.5">
                <input
                  id="br-primary-color"
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-9 w-12 cursor-pointer rounded border border-[#D5DBEC] bg-white p-0.5"
                />
                <span className="font-mono text-xs font-semibold text-[#4A5473]">
                  {primaryColor.toUpperCase()}
                </span>
                <div className="flex items-center gap-1.5">
                  {COLOR_SWATCHES.map((hex) => (
                    <button
                      key={hex}
                      type="button"
                      aria-label={`Select color ${hex}`}
                      onClick={() => setPrimaryColor(hex)}
                      className={`h-6 w-6 rounded-full border-2 ${
                        primaryColor.toLowerCase() === hex.toLowerCase()
                          ? 'border-[#151A33] scale-110'
                          : 'border-white shadow-sm'
                      }`}
                      style={{ backgroundColor: hex }}
                    />
                  ))}
                </div>
              </div>
            </div>

            <div>
              <label htmlFor="br-footer" className="block text-sm font-semibold text-[#151A33]">
                {t('branding.footerLabel')}
              </label>
              <input
                id="br-footer"
                type="text"
                value={footerText}
                onChange={(e) => setFooterText(e.target.value)}
                placeholder={t('branding.footerPlaceholder')}
                className="mt-1.5 w-full px-3 py-2 text-sm"
              />
            </div>
          </div>

          <ImageDropzone
            id="br-logo"
            label={t('branding.logoLabel')}
            hint={t('branding.logoHint')}
            maxMb={2}
            file={logoFile}
            existingUrl={removeLogo ? null : data.logoUrl}
            onFileSelect={(f) => {
              setLogoFile(f);
              if (f) setRemoveLogo(false);
            }}
            onRemoveExisting={() => setRemoveLogo(true)}
            aspectClass="h-16"
          />

          <ImageDropzone
            id="br-banner"
            label={t('branding.bannerLabel')}
            hint={t('branding.bannerHint')}
            maxMb={5}
            file={bannerFile}
            existingUrl={removeBanner ? null : data.bannerUrl}
            onFileSelect={(f) => {
              setBannerFile(f);
              if (f) setRemoveBanner(false);
            }}
            onRemoveExisting={() => setRemoveBanner(true)}
            aspectClass="h-20"
          />

          <ImageDropzone
            id="br-cover"
            label={t('branding.loginCoverLabel')}
            hint={t('branding.loginCoverHint')}
            maxMb={5}
            file={coverFile}
            existingUrl={removeCover ? null : data.loginCoverUrl}
            onFileSelect={(f) => {
              setCoverFile(f);
              if (f) setRemoveCover(false);
            }}
            onRemoveExisting={() => setRemoveCover(true)}
            aspectClass="h-20"
          />

          <button
            type="submit"
            disabled={saveMutation.isPending}
            className="h-10 w-full rounded-lg bg-[#5B3FD6] px-4 text-sm font-semibold text-white transition-colors hover:bg-[#3B23A8] disabled:opacity-60"
          >
            {saveMutation.isPending ? t('branding.saving') : t('branding.saveBtn')}
          </button>
        </form>

        {/* Live Portal Preview */}
        <aside className="h-fit space-y-3 rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]">
          <h2 className="text-sm font-bold text-[#151A33]">{t('branding.livePreview')}</h2>
          <div className="overflow-hidden rounded-xl border border-[#D5DBEC] bg-[#F5F5FC]">
            <div
              className="relative flex min-h-[120px] items-end p-4"
              style={{
                backgroundColor: primaryColor,
                backgroundImage: effectiveBanner ? `url(${effectiveBanner})` : undefined,
                backgroundSize: 'cover',
                backgroundPosition: 'center',
              }}
            >
              <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/40 to-black/15" />
              <div className="relative z-10 flex items-center gap-3">
                {effectiveLogo ? (
                  <img
                    src={effectiveLogo}
                    alt="Preview logo"
                    className="h-11 w-11 rounded-lg border border-white/30 bg-white object-contain p-1"
                  />
                ) : (
                  <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-white/90 text-sm font-bold text-[#151A33]">
                    {(displayName || data.orgName).slice(0, 2).toUpperCase()}
                  </div>
                )}
                <div className="text-white">
                  <div className="text-sm font-bold leading-tight">
                    {displayName || data.orgName}
                  </div>
                  <div className="text-xs text-white/90">
                    {tagline || t('branding.previewTaglineFallback')}
                  </div>
                </div>
              </div>
            </div>
            <div className="space-y-2 p-4">
              <div className="h-2.5 w-2/3 rounded bg-[#D5DBEC]" />
              <div className="h-2 w-1/2 rounded bg-[#E6E9F4]" />
              <div
                className="mt-3 inline-block rounded-md px-3 py-1 text-xs font-semibold text-white"
                style={{ backgroundColor: primaryColor }}
              >
                {t('forms.openForm')}
              </div>
            </div>
            {effectiveCover ? (
              <div className="border-t border-[#D5DBEC] px-4 py-2 text-[11px] text-[#4A5473]">
                {t('branding.loginCoverReady')}
              </div>
            ) : null}
            <div className="border-t border-[#D5DBEC] bg-white px-4 py-2 text-[11px] text-[#626C8C]">
              {footerText || t('branding.poweredBy')}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
