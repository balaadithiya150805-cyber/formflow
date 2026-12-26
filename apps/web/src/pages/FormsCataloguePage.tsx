import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { EmptyState, ErrorState, LoadingState } from '../components/StateView';
import { apiFetch } from '../lib/api';

interface CatalogueItem {
  id: string;
  code: string;
  name: string;
  latest_version: number;
}

export function FormsCataloguePage() {
  const { t } = useTranslation();
  const query = useQuery({
    queryKey: ['forms'],
    queryFn: () => apiFetch<{ items: CatalogueItem[] }>('/api/v1/forms'),
  });

  return (
    <div className="space-y-4">
      <h1 className="text-lg font-semibold text-primary">{t('forms.catalogueHeading')}</h1>

      {query.isLoading ? <LoadingState /> : null}
      {query.error ? (
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data && query.data.items.length === 0 ? (
        <EmptyState message={t('forms.catalogueEmpty')} />
      ) : null}
      {query.data && query.data.items.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {query.data.items.map((item) => (
            <div key={item.id} className="border border-border bg-bg p-4">
              <div className="flex items-baseline justify-between">
                <h2 className="text-base font-semibold text-text">{item.name}</h2>
                <span className="font-mono text-xs text-text-muted">v{item.latest_version}</span>
              </div>
              <p className="mt-1 font-mono text-xs text-text-muted">{item.code}</p>
              <Link
                to={`/forms/${item.code}`}
                className="mt-3 inline-block bg-primary px-3 py-1.5 text-xs font-medium text-white hover:bg-primary/90"
              >
                {t('forms.openForm')}
              </Link>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
