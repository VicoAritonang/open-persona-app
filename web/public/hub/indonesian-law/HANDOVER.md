# Indonesian Law 1.0.0: handover

Everything a developer, or a coding agent working for one, needs to put the Indonesian Law persona into a product. Read it once before wiring; hand it to your agent as-is.

## What you are getting

| | |
|---|---|
| Persona | `indonesian-law@1.0.0`, an Indonesian legal consultant: criminal law and procedure, civil, family and inheritance, constitutional and administrative, labour, business, land law |
| Language | Bahasa Indonesia (questions and answers) |
| File | `indonesian-law.persona`, 584 MB, one SQLite file: 46,151 units, 44,427 entities, 7,809 source chunks from 178 sources, embeddings of title, body and tags |
| Embeddings | `openai:text-embedding-3-small`; queries must use the same model |
| Retrieval budget | 24 units + 4 verbatim source excerpts per query, 5× candidate pool, 69 rank rules |
| Law as of | KUHP 2023 (UU 1/2023) and KUHAP 2025 (UU 20/2025), in force since 2 January 2026; UU 1/2026 included |
| Library | `go.vicoworks.com/open-persona` at `@main` until the next tagged release (rank rules ship after v0.1.1) |

Files next to this one on the Hub: `spec.json` (identity, boundaries, rules), `indonesian-law.report.json` (training report), `eval.json` (66 retrieval questions), `holdout.json` (40 held-out cases with keys), `benchmark.json` (every graded answer).

## Wire it in

### 1. Get the library and the pack

```sh
go get go.vicoworks.com/open-persona@main
go install go.vicoworks.com/open-persona/cmd/openpersona@main
openpersona inspect -pack indonesian-law.persona        # sanity check: id, version, counts
```

Set `OPENAI_API_KEY` for semantic retrieval (one embedding call per query). Without it, retrieval runs lexical + graph only; it still works, but lay questions ("tetangga merusak pagar") find fewer units.

### 2. The pattern that scored best: a knowledge tool

Give your agent's model a tool and let it call it once per sub-question. That is how the 81% held-out score was measured.

```go
p, err := local.Open("indonesian-law.persona", local.Options{})          // in process
tool, err := openpersona.NewKnowledgeTool(ctx, p, openpersona.ToolOptions{}) // "indonesian-law_knowledge"
```

Agent rules that measurably helped (prompt v3 of the benchmark runner):

1. **Call the tool before the first answer**, always. Without this, 6 of 40 cases were answered from memory.
2. **One query per party and per act.** Multi-party cases lose their second offence otherwise.
3. **Query with the act, not the code**: "penipuan jual beli online", not "KUHP 2023 penipuan". Ask for the equivalent of an old article explicitly ("padanan Pasal 378 KUHP lama").
4. **Give it a date tool** for deadlines (business days, months): `openpersona.NewDateTool` with Indonesian holidays.
5. **Cite only what the tool returned.** Units that cite repealed law are ranked down and marked; the model must not promote them back.

### 3. Or let the persona answer by itself

```go
k, err := p.Knowledge(ctx, question, openpersona.KnowledgeOptions{})  // no model call
// k.System: the full system prompt (identity, boundaries, this knowledge, grounding rules)
// k.Context: the knowledge alone; k.Units / k.Sources: structured, with citations
reply, err := openpersona.Ask(ctx, p, question)                        // needs local.Options{Chat: model}
```

`KnowledgeOptions.AsOf` judges validity at a date: pass the date of the act for transitional cases (acts before 2 January 2026 fall under the old codes and the transitional rules).

### 4. From another language

```sh
docker build -t openpersona https://github.com/VicoAritonang/open-persona.git
docker run -p 8080:8080 -e OPENPERSONA_API_KEY=change-me -e OPENAI_API_KEY \
  -v ./packs:/packs -v ./data:/data openpersona

curl -s localhost:8080/v1/personas/indonesian-law/knowledge -H "Authorization: Bearer change-me" \
  -d '{"query": "penipuan jual beli online", "as_of": "2026-03-01"}'
```

The same server answers gRPC (`openpersona.v1.PersonaService/GetKnowledge`) and MCP (`POST /mcp`).

## What to expect

| Measurement | Result |
|---|---|
| 40 held-out agentic cases, gpt-4o-mini + this pack | 65/80 (81%), $0.0022 per case |
| Same cases, gpt-4o-mini + raw-chunk RAG | 51/80 (64%) |
| 8-case sample, gpt-5 without the pack | 13/16 at $0.057 per case (pack arm: 14/16) |
| 66 retrieval questions | 66/66 with all facts in context; graph units hit@1 61%, hit@5 94% |
| Regulation units citing an article | 92.4%; citations grounded in source 92.8% |

Honest caveats: two earlier builds of the same statute units scored 63/80 and 62/80 on these cases, so read 81% as about 80% (run-to-run noise); the held-out set is partly seen (some rank-rule topics were written after it), gpt-5 ran on 8 cases only, one grader (Claude) without human calibration, one run per configuration.

## Known weaknesses

- The answering model sometimes cites an old article from its own memory even when the replacement is in context (e.g. UU Perlindungan Anak Pasal 82, repealed by Pasal 622 UU 1/2023). Instruct it to prefer what the tool returned.
- Generic wording ranks poorly: "BPJS tidak disetor", "informasi publik desa". Rephrase with the act or the institution.
- Mislabels survive: an article number right but the code wrong (KUHAP 1981 numbering called "KUHAP 2025"). Check citations against the units' `citations` field before showing them as authoritative.
- Not included: UU 4/2023 (P2SK, financial sector) and UU 4/2026.

## Boundaries the persona enforces

From `spec.json`: never invent article numbers, decisions or provisions (say so and point to peraturan.bpk.go.id, peraturan.go.id, putusan3.mahkamahagung.go.id, mkri.id); always decide the applicable law by the date of the act; never help hide a crime, destroy evidence, forge documents, bribe or evade process, while explaining lawful defence rights. Keep these in your own system prompt if you replace the persona's.

## Responsibility and licensing

- This persona is a research tool, not legal advice. Show users that it can be wrong and that a lawyer or a legal aid organisation (OBH/LBH) should confirm anything that matters.
- Statute texts are not protected by copyright in Indonesia (UU 28/2014, Pasal 42) and come from OCR of JDIH BPK PDFs; the State Gazette remains the authentic text.
- The pack holds only statute and code texts and guides written for it; no third-party commentary or Q&A. KUHPerdata comes from a public Hugging Face corpus and the 1945 Constitution, KUHD, KHI and the old KUHP from Wikisource. Check the licence notes in the release before redistributing the pack itself.

## Updating when the law changes

The pack is versioned. A new version retrains only the chunks that changed (`openpersona train -from indonesian-law.persona ...`) and can be compared with `openpersona diff`. Pin a version in production and read the release notes before moving.
