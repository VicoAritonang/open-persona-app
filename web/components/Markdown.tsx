// The small part of Markdown chat models write: paragraphs, "-" and "1."
// lists, **bold**, *italic* and `code`. Rendered as React elements, never
// as HTML, so an answer cannot inject markup.

function inline(text: string, key: string) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*)/g);
  return parts.map((p, i) => {
    if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <strong key={`${key}${i}`}>{p.slice(2, -2)}</strong>;
    if (p.startsWith("`") && p.endsWith("`") && p.length > 2) return <code key={`${key}${i}`} className="mono">{p.slice(1, -1)}</code>;
    if (p.startsWith("*") && p.endsWith("*") && p.length > 2) return <em key={`${key}${i}`}>{p.slice(1, -1)}</em>;
    return p;
  });
}

export function Markdown({ text }: { text: string }) {
  const blocks: React.ReactNode[] = [];
  let list: { ordered: boolean; items: string[] } | null = null;
  const flush = () => {
    if (!list) return;
    const Tag = list.ordered ? "ol" : "ul";
    blocks.push(
      <Tag key={blocks.length} style={{ margin: "4px 0", paddingLeft: 22 }}>
        {list.items.map((it, i) => <li key={i}>{inline(it, `l${blocks.length}-${i}-`)}</li>)}
      </Tag>,
    );
    list = null;
  };
  for (const line of text.split("\n")) {
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const num = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || num) {
      const ordered = Boolean(num);
      if (list && list.ordered !== ordered) flush();
      list ??= { ordered, items: [] };
      list.items.push((bullet ?? num)![1]);
      continue;
    }
    flush();
    if (!line.trim()) continue;
    const h = /^#{1,6}\s+(.*)$/.exec(line);
    blocks.push(
      <p key={blocks.length} style={{ margin: "0 0 8px", fontWeight: h ? 650 : undefined }}>{inline(h ? h[1] : line, `p${blocks.length}-`)}</p>,
    );
  }
  flush();
  return <div style={{ whiteSpace: "normal" }}>{blocks}</div>;
}
