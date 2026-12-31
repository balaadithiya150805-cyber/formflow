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
    <div className="space-y-5">
      <h1 className="border-b border-[#D5DBEC] pb-3 text-[22px] font-semibold tracking-tight text-[#151A33]">
        {t('forms.catalogueHeading')}
      </h1>

      {query.isLoading ? <LoadingState /> : null}
      {query.error ? (
        <ErrorState message={query.error.message} onRetry={() => void query.refetch()} />
      ) : null}
      {query.data && query.data.items.length === 0 ? (
        <EmptyState message={t('forms.catalogueEmpty')} />
      ) : null}
      {query.data && query.data.items.length > 0 ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {query.data.items.map((item) => (
            <div
              key={item.id}
              className="flex flex-col justify-between rounded-xl border border-[#D5DBEC] bg-white p-5 shadow-[0_1px_2px_rgba(17,24,39,0.05)]"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded bg-[#ECE9FF] px-2 py-0.5 font-mono text-xs font-semibold uppercase text-[#3B23A8]">
                    {item.code}
                  </span>
                  <span className="font-mono text-xs text-[#626C8C]">v{item.latest_version}</span>
                </div>
                <h2 className="mt-3 text-base font-semibold text-[#151A33]">{item.name}</h2>
              </div>
              <div className="mt-4">
                <Link
                  to={`/forms/${item.code}`}
                  className="inline-flex h-9 items-center rounded-lg bg-[#5B3FD6] px-4 text-xs font-semibold text-white transition-colors hover:bg-[#3B23A8]"
                >
                  {t('forms.openForm')}
                </Link>
              </div>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
