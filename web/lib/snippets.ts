import type { CodeTab } from "@/components/site/bits";

// Code shown on the public pages, for any persona id. Every call here exists
// in the library (go.vicoworks.com/open-persona) as published.

export function snippets(id: string, q: string): CodeTab[] {
  return [
    {
      id: "go",
      label: "Go, in process",
      lang: "go",
      code: `import (
    openpersona "go.vicoworks.com/open-persona"
    "go.vicoworks.com/open-persona/local"
)

// Open the pack in your process: no server, no network for retrieval.
p, err := local.Open("${id}.persona", local.Options{})

// What the persona knows about one question. No model call.
k, err := p.Knowledge(ctx, "${q}", openpersona.KnowledgeOptions{})
fmt.Println(k.Context)   // cited units, ready for your model's prompt

// Or hand it to your agent as a tool: "${id}_knowledge".
tool, err := openpersona.NewKnowledgeTool(ctx, p, openpersona.ToolOptions{})`,
    },
    {
      id: "cli",
      label: "CLI",
      lang: "sh",
      code: `go install go.vicoworks.com/open-persona/cmd/openpersona@latest

openpersona inspect -pack ${id}.persona
openpersona chat    -pack ${id}.persona -q "${q}"
openpersona eval    -pack ${id}.persona -set eval.json -v`,
    },
    {
      id: "docker",
      label: "Docker",
      lang: "sh",
      code: `# The server image, built straight from the repository
docker build -t openpersona https://github.com/VicoAritonang/open-persona.git

mkdir -p packs data && mv ${id}.persona packs/
docker run -p 8080:8080 -e OPENPERSONA_API_KEY=change-me \\
  -v ./packs:/packs -v ./data:/data openpersona

# HTTP, gRPC and MCP now answer on :8080`,
    },
    {
      id: "http",
      label: "HTTP",
      lang: "sh",
      code: `curl -s localhost:8080/v1/personas/${id}/knowledge \\
  -H "Authorization: Bearer change-me" \\
  -d '{"query": "${q}"}'

# → { "system": "...", "context": "...", "units": [...], "sources": [...] }`,
    },
  ];
}
