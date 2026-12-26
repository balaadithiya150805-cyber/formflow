import { AlertCircle, Lock } from 'lucide-react';
import { useTranslation } from 'react-i18next';

export function LoadingState() {
  const { t } = useTranslation();
  return (
    <div className="border border-border bg-surface p-6 text-sm text-text-muted" role="status">
      {t('app.loading')}
    </div>
  );
}

export function EmptyState({ message }: { message: string }) {
  return (
    <div className="border border-border bg-surface p-6 text-sm text-text-muted">
      {message}
    </div>
  );
}

export function ErrorState({
  message,
  traceId,
  onRetry,
}: {
  message?: string;
  traceId?: string;
  onRetry?: () => void;
}) {
  const { t } = useTranslation();
  return (
    <div
      className="border border-error bg-bg p-4 text-sm text-error"
      role="alert"
    >
      <div className="flex items-start gap-2">
        <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
        <div className="flex-1">
          <p className="font-medium">{message || t('app.errorFallback')}</p>
          {traceId ? <p className="mt-1 text-xs text-text-muted">traceId: {traceId}</p> : null}
        </div>
        {onRetry ? (
          <button
            type="button"
            onClick={onRetry}
            className="border border-border bg-surface px-3 py-1 text-xs font-medium text-text hover:bg-border/30"
          >
            {t('app.retry')}
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function PermissionDeniedState() {
  const { t } = useTranslation();
  return (
    <div className="border border-border bg-surface p-6 text-sm text-text" role="alert">
      <div className="flex items-center gap-2 font-medium">
        <Lock className="h-4 w-4 text-text-muted" aria-hidden="true" />
        <span>{t('app.permissionDenied')}</span>
      </div>
    </div>
  );
}
