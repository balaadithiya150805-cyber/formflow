import { useTranslation } from 'react-i18next';
import { resolveLabelsForLanguage } from '../lib/labels';

interface ReadablePayloadViewProps {
  payload: Record<string, unknown>;
  formSchema?: Record<string, unknown>;
  uiSchema?: Record<string, unknown>;
  labels?: Record<string, Record<string, string>>;
  lang?: string;
}

function formatFallbackLabel(rawKey: string): string {
  return rawKey
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/[_-]+/g, ' ')
    .trim()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function getOrderedVisibleKeys(
  obj: Record<string, unknown>,
  uiSchema?: Record<string, unknown>,
): string[] {
  const visibleKeys = Object.keys(obj).filter((k) => !k.startsWith('_'));
  const order = uiSchema?.['ui:order'];
  if (!Array.isArray(order)) return visibleKeys;

  const ordered = order
    .map(String)
    .filter((k) => k !== '*' && !k.startsWith('_') && Object.prototype.hasOwnProperty.call(obj, k));
  const seen = new Set(ordered);
  const rest = visibleKeys.filter((k) => !seen.has(k));
  return [...ordered, ...rest];
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  return typeof val === 'object' && val !== null && !Array.isArray(val);
}

function resolveLabel(
  key: string,
  labelPrefix: string,
  resolvedLabels: Record<string, string>,
  schemaProp?: Record<string, unknown>,
): string {
  const bundleLabel = resolvedLabels[`${labelPrefix}.label`];
  if (bundleLabel) return bundleLabel;
  if (schemaProp && typeof schemaProp.title === 'string' && schemaProp.title.trim()) {
    return schemaProp.title;
  }
  return formatFallbackLabel(key);
}

export function ReadablePayloadView({
  payload,
  formSchema,
  uiSchema,
  labels,
  lang = 'en',
}: ReadablePayloadViewProps) {
  const { t } = useTranslation();
  const resolvedLabels = resolveLabelsForLanguage(labels, lang);
  const snapshots = isPlainObject(payload._snapshots)
    ? (payload._snapshots as Record<string, { value?: string; label?: string }>)
    : {};

  function renderFields(
    obj: Record<string, unknown>,
    schemaProps: Record<string, Record<string, unknown>> | undefined,
    uiNode: Record<string, unknown> | undefined,
    prefix: string,
    useSnapshots: boolean,
  ) {
    const keys = getOrderedVisibleKeys(obj, uiNode);
    if (keys.length === 0) {
      return <p className="px-4 py-3 text-sm text-[#626C8C]">—</p>;
    }

    return (
      <dl className="grid grid-cols-1 divide-y divide-[#D5DBEC] sm:grid-cols-2 sm:divide-y-0">
        {keys.map((key, idx) => {
          const prop = schemaProps?.[key];
          const labelPrefix = prefix ? `${prefix}.${key}` : `field.${key}`;
          const label = resolveLabel(key, labelPrefix, resolvedLabels, prop);
          const rawVal = obj[key];
          const snap = useSnapshots ? snapshots[key] : undefined;
          const displayVal =
            snap && typeof snap.label === 'string' && snap.label.trim() ? snap.label : rawVal;

          const isComplex =
            Array.isArray(displayVal) || isPlainObject(displayVal);
          const childUi = isPlainObject(uiNode?.[key])
            ? (uiNode[key] as Record<string, unknown>)
            : undefined;
          const childSchemaProps =
            prop && isPlainObject(prop.properties)
              ? (prop.properties as Record<string, Record<string, unknown>>)
              : undefined;
          const arrayItemProps =
            prop && isPlainObject(prop.items) && isPlainObject(prop.items.properties)
              ? (prop.items.properties as Record<string, Record<string, unknown>>)
              : undefined;
          const arrayItemUi =
            childUi && isPlainObject(childUi.items)
              ? (childUi.items as Record<string, unknown>)
              : undefined;

          return (
            <div
              key={key}
              className={`border-[#D5DBEC] px-4 py-3 sm:border-b ${
                isComplex ? 'sm:col-span-2' : idx % 2 === 0 ? 'sm:border-r' : ''
              }`}
            >
              <dt className="text-xs font-semibold text-[#626C8C]">{label}</dt>
              <dd className="mt-1 text-sm text-[#151A33]">
                {displayVal === null || displayVal === undefined || displayVal === '' ? (
                  <span className="text-[#626C8C]">—</span>
                ) : typeof displayVal === 'boolean' ? (
                  <span>{displayVal ? t('app.yes') : t('app.no')}</span>
                ) : Array.isArray(displayVal) ? (
                  displayVal.length === 0 ? (
                    <span className="text-[#626C8C]">—</span>
                  ) : displayVal.every((item) => isPlainObject(item)) ? (
                    <div className="mt-2 space-y-2">
                      {(displayVal as Record<string, unknown>[]).map((item, i) => (
                        <div
                          key={i}
                          className="overflow-hidden rounded-lg border border-[#D5DBEC] bg-[#FCFCFF]"
                        >
                          <div className="border-b border-[#D5DBEC] bg-[#F2F4FB] px-3 py-1.5 text-xs font-semibold text-[#3B23A8]">
                            #{i + 1}
                          </div>
                          {renderFields(item, arrayItemProps, arrayItemUi, labelPrefix, false)}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <ul className="list-disc space-y-0.5 pl-5 text-sm">
                      {displayVal.map((item, i) => (
                        <li key={i}>{String(item)}</li>
                      ))}
                    </ul>
                  )
                ) : isPlainObject(displayVal) ? (
                  <div className="mt-2 overflow-hidden rounded-lg border border-[#D5DBEC] bg-[#FCFCFF]">
                    {renderFields(displayVal, childSchemaProps, childUi, labelPrefix, false)}
                  </div>
                ) : (
                  <span className="break-words">{String(displayVal)}</span>
                )}
              </dd>
            </div>
          );
        })}
      </dl>
    );
  }

  const rootProps =
    formSchema && isPlainObject(formSchema.properties)
      ? (formSchema.properties as Record<string, Record<string, unknown>>)
      : undefined;

  return (
    <div className="mt-3 overflow-hidden rounded-xl border border-[#D5DBEC] bg-white">
      {renderFields(payload, rootProps, uiSchema, '', true)}
    </div>
  );
}
