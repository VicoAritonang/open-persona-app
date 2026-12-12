// Links and facts the public pages share. The hub is hardcoded for now: one
// trained persona (Indonesian Law) and the library's two example recipes.

export const LINKS = {
  github: "https://github.com/VicoAritonang/open-persona",
  githubApp: "https://github.com/VicoAritonang/open-persona-app",
  goImport: "https://go.vicoworks.com/open-persona",
  pkgDev: "https://pkg.go.dev/go.vicoworks.com/open-persona",
  issues: "https://github.com/VicoAritonang/open-persona/issues",
  developer: "https://github.com/VicoAritonang",
};

export const GO_GET = "go get go.vicoworks.com/open-persona@latest";

export type Kind = "rule" | "concept" | "reference" | "principle" | "procedure" | "example";

export const KINDS: { kind: Kind; label: string; color: string; blurb: string }[] = [
  { kind: "rule", label: "Rule", color: "var(--k-rule)", blurb: "WHEN this holds, THEN that follows, with the article it comes from" },
  { kind: "concept", label: "Concept", color: "var(--k-concept)", blurb: "what a term means, and how it relates to others" },
  { kind: "reference", label: "Reference", color: "var(--k-reference)", blurb: "numbers, thresholds and tables, cited" },
  { kind: "principle", label: "Principle", color: "var(--k-principle)", blurb: "the discipline the persona reasons with" },
  { kind: "procedure", label: "Procedure", color: "var(--k-procedure)", blurb: "steps, in order, with their deadlines" },
  { kind: "example", label: "Example", color: "var(--k-example)", blurb: "a worked case: facts, analysis, conclusion" },
];

export type HubFile = {
  name: string;
  size: string;
  what: string;
  href: string;
  /** Hosted elsewhere (a release asset), so the browser leaves the site. */
  external?: boolean;
};

export type HubPersona = {
  id: string;
  name: string;
  owner: string;
  version: string;
  tagline: string;
  language: string;
  domain: string;
  tags: string[];
  license: string;
  updated: string;
  /** "pack": a trained .persona is published; "recipe": spec and sources only, train it yourself. */
  kind: "pack" | "recipe";
  stats: { label: string; value: string }[];
  headline?: { value: string; label: string };
  files: HubFile[];
  source: string;
};

// The 584 MB pack is too big for the site itself; it is a release asset.
export const PACK_URL =
  "https://github.com/VicoAritonang/open-persona/releases/download/indonesian-law-v1.0.0/indonesian-law.persona";

export const INDONESIAN_LAW = {
  report: { sources: 178, chunks: 7809, units: 46151, entities: 44427 },
  byKind: { rule: 27352, concept: 9156, reference: 6918, principle: 1525, procedure: 1134, example: 66 } as Record<Kind, number>,
  eval: { cases: 66, passed: 66 },
};

// What an agent pays per question on the held-out legal benchmark, and how
// well it does. gpt-5 ran on an 8-case sample only (budget).
export const AGENT_ARMS = [
  { id: "pack", label: "gpt-4o-mini + Indonesian Law pack", perQ: 0.0022, score: "81% on 40 held-out cases", color: "var(--acc)" },
  { id: "rag", label: "gpt-4o-mini + raw-chunk RAG", perQ: 0.0019, score: "64% on the same 40", color: "var(--fg-3)" },
  { id: "big", label: "gpt-5, prompt only", perQ: 0.057, score: "13/16 on an 8-case sample (the pack: 14/16)", color: "var(--k-rule)" },
] as const;

// How the pack got better in the lab, run by run (tuning set, then held-out).
export const LAB_RUNS = [
  { run: "agentik-0", set: "tuning", score: 50, what: "first pack" },
  { run: "agentik-2", set: "tuning", score: 72, what: "boilerplate out, lay-term bridge, legal rerank" },
  { run: "holdout-0", set: "held-out", score: 75, what: "first look at unseen cases" },
  { run: "bench-1", set: "held-out", score: 79, what: "rank rules in the library, a date tool" },
  { run: "bench-2", set: "held-out", score: 78, what: "re-embedded" },
  { run: "bench-3", set: "held-out", score: 81, what: "this release" },
];

export type LawRelease = {
  version: string;
  /** The day the pack was frozen. */
  frozen: string;
  /** The day the law texts were downloaded from their sources. */
  fetched: string;
  /** The law the pack treats as in force. */
  lawAsOf: string;
  pack: string;
  size: string;
  units: number;
  /** Every source in the pack, generated from law/sources. */
  manifest: string;
  notes: string[];
  missing: string[];
};

// Newest first. A law update is a new release: fetch, rebuild the changed
// sources, retrain (only chunks whose text changed are extracted again).
export const LAW_RELEASES: LawRelease[] = [
  {
    version: "1.0.0",
    frozen: "2026-12-12",
    fetched: "2026-11-20",
    lawAsOf: "2 January 2026",
    pack: PACK_URL,
    size: "584 MB",
    units: 46151,
    manifest: "/hub/indonesian-law/sources.json",
    notes: [
      "First public release: 178 sources, 46,151 units, 69 rank rules. Statute texts and guides written for the pack only: no third-party commentary or Q&A.",
      "The new criminal code (KUHP 2023), criminal procedure code (KUHAP 2025) and the penalty adjustment law (UU 1/2026) as the law in force from 2 January 2026; the repealed KUHP and KUHAP 1981 kept for acts and proceedings before that day.",
      "UU ITE: the provisions that lapsed when KUHP 2023 took effect (Pasal II UU 1/2024, among them Pasal 27A and 28(2)–(3)) and those repealed by Pasal 622 KUHP 2023 are treated as no longer in force, with their KUHP 2023 equivalents.",
      "Laws of 2026 included: UU 1/2026 (penalty adjustment), UU 2/2026 (domestic workers), UU 3/2026 (witness and victim protection, replacing UU 13/2006), UU 5/2026 (police).",
      "Embeddings over each unit's title, body and tags; duplicate units merged.",
    ],
    missing: [
      "UU 4/2023 (financial sector omnibus) and UU 4/2026: left out for size.",
      "Government and ministerial regulations (PP, Perpres, Permen) and court decisions, except those summarised in the guides.",
      "Regional regulations (Perda).",
    ],
  },
];

export const HUB: HubPersona[] = [
  {
    id: "indonesian-law",
    name: "Indonesian Law",
    owner: "vicoworks",
    version: "1.0.0",
    tagline:
      "An Indonesian legal consultant: criminal, civil, family, labour, business and land law, cited to the article, and aware of which law was in force on the day of the act.",
    language: "Bahasa Indonesia",
    domain: "Law",
    tags: ["statutes", "kuhp-2023", "kuhap-2025", "legal", "rag-alternative", "held-out-benchmark"],
    license: "Mixed: see HANDOVER.md",
    updated: "2026-12-12",
    kind: "pack",
    stats: [
      { label: "sources", value: "178" },
      { label: "units", value: "46,151" },
      { label: "held-out", value: "81%" },
    ],
    headline: { value: "26×", label: "cheaper than gpt-5, as good on the sample" },
    files: [
      { name: "indonesian-law.persona", size: "584 MB", what: "The frozen pack: 46,151 units, entity links and embeddings (text-embedding-3-small)", href: PACK_URL, external: true },
      { name: "HANDOVER.md", size: "7 KB", what: "Everything a developer or a coding agent needs to wire Indonesian Law into a product", href: "/hub/indonesian-law/HANDOVER.md" },
      { name: "spec.json", size: "24 KB", what: "Identity, expertise, boundaries, retrieval budget and 69 rank rules", href: "/hub/indonesian-law/spec.json" },
      { name: "indonesian-law.report.json", size: "1 KB", what: "Training report: sources, chunks, units by kind, built-in eval", href: "/hub/indonesian-law/indonesian-law.report.json" },
      { name: "eval.json", size: "8 KB", what: "66 retrieval questions frozen into the pack's own eval", href: "/hub/indonesian-law/eval.json" },
      { name: "holdout.json", size: "45 KB", what: "40 held-out agentic cases with keys checked against the statute texts", href: "/hub/indonesian-law/holdout.json" },
      { name: "benchmark.json", size: "198 KB", what: "Every answer of the held-out benchmark (arms A, B, D) with its grade", href: "/hub/indonesian-law/benchmark.json" },
    ],
    source: "https://github.com/VicoAritonang/open-persona",
  },
  {
    id: "kora",
    name: "Kora",
    owner: "open-persona",
    version: "recipe",
    tagline: "A travel agent that plans trips across Indonesia, Japan, Saudi Arabia (umrah) and Sweden down to the hour: transfers, visas, budgets, festivals. Built to sit next to flight, hotel and search tools.",
    language: "Bahasa Indonesia",
    domain: "Travel",
    tags: ["umrah", "itinerary", "agent-tools", "example"],
    license: "Apache-2.0",
    updated: "2026-11-19",
    kind: "recipe",
    stats: [
      { label: "sources", value: "30" },
      { label: "units", value: "1,318" },
      { label: "eval", value: "40 held-out" },
    ],
    files: [
      { name: "spec.json", size: "", what: "Identity and retrieval budget", href: "https://github.com/VicoAritonang/open-persona/tree/main/examples/travel", external: true },
      { name: "sources/", size: "", what: "The 30 training documents", href: "https://github.com/VicoAritonang/open-persona/tree/main/examples/travel/sources", external: true },
    ],
    source: "https://github.com/VicoAritonang/open-persona/tree/main/examples/travel",
  },
  {
    id: "fina",
    name: "Fina",
    owner: "open-persona",
    version: "recipe",
    tagline: "A finance controller who knows the approval matrix, procurement thresholds and reimbursement policy of a company, from 12 policy documents.",
    language: "Bahasa Indonesia",
    domain: "Finance",
    tags: ["policy", "approvals", "procurement", "example"],
    license: "Apache-2.0",
    updated: "2026-11-19",
    kind: "recipe",
    stats: [
      { label: "sources", value: "12" },
      { label: "kind", value: "policy" },
    ],
    files: [
      { name: "spec.json", size: "", what: "Identity and retrieval budget", href: "https://github.com/VicoAritonang/open-persona/tree/main/examples/finance", external: true },
      { name: "sources/", size: "", what: "The 12 policy documents", href: "https://github.com/VicoAritonang/open-persona/tree/main/examples/finance/sources", external: true },
    ],
    source: "https://github.com/VicoAritonang/open-persona/tree/main/examples/finance",
  },
];

export const hubPersona = (id: string) => HUB.find((p) => p.id === id);
