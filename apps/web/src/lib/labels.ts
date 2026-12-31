export function resolveLabelsForLanguage(
  labels: Record<string, Record<string, string>> | undefined,
  lang: string,
): Record<string, string> {
  if (!labels) return {};
  const en = labels.en ?? {};
  const active = labels[lang];
  if (!active || lang === 'en') {
    return en;
  }
  return { ...en, ...active };
}

export function applyLabelsToSchema(
  schema: Record<string, unknown>,
  labels: Record<string, string>,
): Record<string, unknown> {
  const props = schema.properties as Record<string, Record<string, unknown>> | undefined;
  if (!props) return schema;
  const nextProps: Record<string, Record<string, unknown>> = {};
  for (const [key, prop] of Object.entries(props)) {
    const label = labels[`field.${key}.label`];
    const help = labels[`field.${key}.help`];
    const copy: Record<string, unknown> = {
      ...prop,
      ...(label ? { title: label } : {}),
      ...(help ? { description: help } : {}),
    };
    if (copy.type === 'array' && typeof copy.items === 'object' && copy.items !== null) {
      const items = copy.items as Record<string, unknown>;
      const childProps = items.properties as Record<string, Record<string, unknown>> | undefined;
      if (childProps) {
        const nextChild: Record<string, Record<string, unknown>> = {};
        for (const [ck, cp] of Object.entries(childProps)) {
          const cl = labels[`field.${key}.${ck}.label`];
          const ch = labels[`field.${key}.${ck}.help`];
          nextChild[ck] = {
            ...cp,
            ...(cl ? { title: cl } : {}),
            ...(ch ? { description: ch } : {}),
          };
        }
        copy.items = { ...items, properties: nextChild };
      }
    }
    nextProps[key] = copy;
  }
  return { ...schema, properties: nextProps };
}
