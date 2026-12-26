---
name: form-package-spec
description: Use whenever defining, parsing, validating or documenting a Form Package, its files (manifest, form schema, ui schema, workflow, labels), the x- custom keywords, or deciding whether a JSON Schema construct is supported. Also use when writing example packages, seeds, or error messages about package problems. Applies to both Schema Hub and Form Studio output.
---

# Form Package specification (v0)

A Form Package is a folder or zip. JSON is canonical. YAML input is accepted, parsed with a
safe core schema (no custom tags), normalised to JSON, and the YAML is discarded.

```
manifest.json        { code, name, version, tenantCode? }
form.schema.json     JSON Schema draft-07 + x- keywords
ui.schema.json       optional layout hints (RJSF uiSchema)
workflow.json        levels, designations (sequential in MVP-A)
labels/<lang>.json   label bundles (en first; ta, hi in MVP-C)
```
Schemas contain label KEYS (`field.vendor_name.label`), never literal display text.

## Limits (reject before parsing deeply)
Max package 1 MB, nesting depth 8, 500 properties per form, 64 chars per key.

## Supported subset (MVP-A)
- Root `type: object` with `properties` and `required`.
- Scalars: `string`, `number`, `integer`, `boolean`; `format: date | date-time`.
- Constraints: `minimum`, `maximum`, `minLength`, `maxLength`, `pattern`, `enum`.
- `array` of `object` (repeating group), ONE level deep, becomes a child table.
- Local `$ref` only (`#/definitions/...`), resolved before the internal model; no recursion.
- Draft-07 only. Ajv strict mode with every `x-` keyword registered.

REJECT with a precise JSON-path error: `oneOf`, `anyOf`, `allOf`, `not`, `if/then/else`,
`patternProperties`, recursive `$ref`, remote `$ref`, open `additionalProperties` on
persisted objects, arrays of arrays, arrays of scalars (use a group of one field).

## x- keywords
| Keyword | Meaning | MVP-A |
|---|---|---|
| `x-storage` | `{ column, index?, maxLength?, precision?, scale? }` column hints | yes |
| `x-relation` | `{ table, column }` foreign key to a PLATFORM-OWNED table | yes |
| `x-mask` | display mask for sensitive values | yes |
| `x-datasource` | external lookup binding | parsed, then REJECTED at publish with `E_DATASOURCE_UNSUPPORTED` (arrives MVP-C) |
| `x-visible-when` | JsonLogic visibility | reserved, rejected until MVP-B |

An external lookup never becomes a foreign key. It is stored as value plus snapshot (MVP-C).

## Error format
Every validation problem: `{ code, path, message }` where `path` is a JSON Pointer
(`/properties/amount/type`). Never return a generic "invalid schema". Collect all errors.

## Rules
1. Unknown keywords starting `x-` are errors, not ignored.
2. `x-storage.column` is locked once a version is published.
3. Field identity must survive renames of labels. Labels are separate from keys.
4. Keep the spec versioned (`manifest.specVersion`). Breaking spec changes need an ADR.

## Verify
`pnpm --filter form-package-spec test` and the compiler golden tests. Each supported and
each rejected construct has one fixture with expected output or expected error list.

## Anti-patterns
Accepting "mostly valid" packages; silently dropping unsupported keywords; letting a package
choose table or column names directly (names come from the whitelist in `schema-compiler`).
