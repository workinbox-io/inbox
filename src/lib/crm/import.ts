/** A deals CSV read in the browser: columns guessed by header name (Pipedrive/HubSpot exports, Polish names), rows to send. */
import { parseMoney } from "./rules";

export const IMPORT_FIELDS = ["title", "value", "stage", "owner", "company", "email", "name", "expectedClose", "note"] as const;
export type ImportField = (typeof IMPORT_FIELDS)[number];

const NAMES: Record<ImportField, RegExp> = {
  title: /^(deal|deal name|title|name of deal|nazwa|tytu[łl]|szansa)( name| title)?$/i,
  value: /^(value|amount|deal value|kwota|warto[śs][ćc])/i,
  stage: /^(stage|deal stage|status|etap)$/i,
  owner: /^(owner|deal owner|assigned to|w[łl]a[śs]ciciel|opiekun)/i,
  company: /^(company|organization|organisation|account|firma|organizacja)( name)?$/i,
  email: /e-?mail/i,
  name: /^(contact|contact name|person|osoba|kontakt|imi[ęe] i nazwisko)$/i,
  expectedClose: /(close|zamkni)/i,
  note: /^(note|notes|description|notatk|opis)/i,
};

/** Column index per field, the first header matching each; title falls back to the first column. */
export function guessColumns(headers: string[]): Partial<Record<ImportField, number>> {
  const out: Partial<Record<ImportField, number>> = {};
  const used = new Set<number>();
  for (const f of IMPORT_FIELDS) {
    const i = headers.findIndex((h, j) => !used.has(j) && NAMES[f].test(h.trim()));
    if (i >= 0) (out[f] = i), used.add(i);
  }
  if (out.title === undefined && headers.length && !used.has(0)) out.title = 0;
  return out;
}

/** `YYYY-MM-DD` from ISO, `DD.MM.YYYY` or `DD/MM/YYYY`; undefined otherwise. */
export function readDay(s: string) {
  const v = s.trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(v)) return v.slice(0, 10);
  const m = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(v);
  return m ? `${m[3]}-${m[2]!.padStart(2, "0")}-${m[1]!.padStart(2, "0")}` : undefined;
}

export function toImportRows(rows: string[][], cols: Partial<Record<ImportField, number>>) {
  const cell = (r: string[], f: ImportField) => (cols[f] === undefined ? "" : (r[cols[f]!] ?? "").trim());
  return rows
    .map((r) => {
      const value = parseMoney(cell(r, "value"));
      return {
        title: cell(r, "title") || cell(r, "company") || cell(r, "name"),
        value: value ?? undefined,
        stage: cell(r, "stage") || undefined,
        owner: cell(r, "owner") || undefined,
        company: cell(r, "company") || undefined,
        email: cell(r, "email") || undefined,
        name: cell(r, "name") || undefined,
        expectedClose: readDay(cell(r, "expectedClose")),
        note: cell(r, "note") || undefined,
      };
    })
    .filter((r) => r.title);
}
