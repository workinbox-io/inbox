/** Pure checks of a public lead form's POST (lib/server/crm/forms.ts). Tested in test/crm.test.ts. */
export interface Lead {
  name: string;
  email: string;
  company: string;
  phone: string;
  message: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const field = (form: FormData, key: string, max: number) => String(form.get(key) ?? "").trim().slice(0, max);

/** The lead, or why it's refused: a filled honeypot (`website`) is a bot and is dropped quietly. */
export function readLead(form: FormData): { lead: Lead } | { error: "email" | "bot" } {
  if (field(form, "website", 200)) return { error: "bot" };
  const lead = { name: field(form, "name", 200), email: field(form, "email", 254).toLowerCase(), company: field(form, "company", 200), phone: field(form, "phone", 60), message: field(form, "message", 5000) };
  return EMAIL.test(lead.email) ? { lead } : { error: "email" };
}

export const leadTitle = (l: Lead) => l.company || l.name || l.email;

/** The HTML a company pastes on its site: our form in an iframe (a cross-site POST would fail Astro's origin check). */
export const embedSnippet = (origin: string, token: string) =>
  `<iframe src="${origin}/f/${token}?embed=1" title="Contact form" style="width:100%;max-width:480px;height:560px;border:0"></iframe>`;
