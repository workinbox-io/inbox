/** The public demo's pure rules (server side: lib/server/demo). */
export const DEMO_SLUG = "demo-";
export const isDemoSlug = (slug: string | null | undefined) => !!slug?.startsWith(DEMO_SLUG);
/** Demo people and mailboxes live on `.example` domains, which can never receive real mail. */
export const isDemoAddress = (email: string) => /\.example$/i.test(email.trim().split("@")[1] ?? "");

export const DEMO_REFUSAL = "This isn't available in the demo. Sign up free to use it with your own team.";

/** Writes a demo org's people can't make (non-GET): account, org, billing, keys, devices, imports, public links. */
const BLOCKED = [
  /^\/api\/app\/(account|org|billing|api-keys|connected-apps|team)(\/|$)/,
  // forward-targets mails a verification link to any address; filters can forward.
  /^\/api\/app\/mail\/(native|external-accounts|imap-imports|imports|settings|forward-targets|filters)(\/|$)/,
  /^\/api\/app\/drive\/links(\/|$)/,
  /^\/api\/app\/drive\/items\/[^/]+\/links?(\/|$)/,
  /^\/api\/app\/mentions\/share$/,
  /^\/api\/app\/calendar\/(feed|import)(\/|$)/,
  // Uploads run paid AI calls; questions are answered from the story instead (lib/server/demo/knowledge.ts).
  /^\/api\/app\/knowledge(?!\/ask$)(\/|$)/,
  // Lead forms are public pages; the deal summary is a paid AI call.
  /^\/api\/app\/crm\/(forms|import)(\/|$)/,
  /^\/api\/app\/crm\/deals\/[^/]+\/summary$/,
];
export const demoBlocked = (method: string, path: string) => method !== "GET" && method !== "HEAD" && BLOCKED.some((r) => r.test(path));

/** Words a question is matched by: 4+ letters, accents dropped, cut to 5 letters so "holiday" meets "holidays". */
const stems = (s: string) => new Set(s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ł/g, "l").split(/[^a-z0-9]+/).filter((w) => w.length >= 4).map((w) => w.slice(0, 5)));

/** The demo's stand-in for the knowledge base's model: the story's question sharing the most words (at least 2) with the asked one. */
export function matchQuestion<T extends { question: string }>(asked: string, list: T[]): T | null {
  const words = stems(asked);
  let best: T | null = null;
  let score = 1;
  for (const q of list) {
    const n = [...stems(q.question)].filter((w) => words.has(w)).length;
    if (n > score) [best, score] = [q, n];
  }
  return best;
}
