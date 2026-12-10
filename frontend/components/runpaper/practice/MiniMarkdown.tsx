"use client";

import { Fragment, type ReactNode } from "react";
import { TexMath } from "@/components/ui/katex-math";

// Small renderer for exercise briefs: paragraphs, bullets, numbered lists,
// **bold**, `code`, $inline math$, and ``` code blocks. No raw HTML.

function inline(text: string, keyBase: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|\$[^$]+\$)/g);
  return parts.map((part, i) => {
    const key = `${keyBase}-${i}`;
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) return <strong key={key}>{part.slice(2, -2)}</strong>;
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2)
      return <code key={key} className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">{part.slice(1, -1)}</code>;
    if (part.startsWith("$") && part.endsWith("$") && part.length > 2) return <TexMath key={key} tex={part.slice(1, -1)} />;
    return <Fragment key={key}>{part}</Fragment>;
  });
}

export function MiniMarkdown({ text, className = "" }: { text: string; className?: string }) {
  const blocks: ReactNode[] = [];
  const lines = (text || "").split("\n");
  let list: { ordered: boolean; items: string[] } | null = null;
  let code: string[] | null = null;

  const flushList = () => {
    if (!list) return;
    const items = list.items.map((it, i) => <li key={i}>{inline(it, `li${blocks.length}-${i}`)}</li>);
    blocks.push(list.ordered
      ? <ol key={blocks.length} className="ml-5 list-decimal space-y-1">{items}</ol>
      : <ul key={blocks.length} className="ml-5 list-disc space-y-1">{items}</ul>);
    list = null;
  };

  for (const raw of lines) {
    const line = raw.replace(/\s+$/, "");
    if (line.trim().startsWith("```")) {
      if (code) {
        blocks.push(<pre key={blocks.length} className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-[12px]">{code.join("\n")}</pre>);
        code = null;
      } else {
        flushList();
        code = [];
      }
      continue;
    }
    if (code) { code.push(raw); continue; }
    const bullet = /^\s*[-*•]\s+(.*)$/.exec(line);
    const numbered = /^\s*\d+[.)]\s+(.*)$/.exec(line);
    if (bullet || numbered) {
      const ordered = !!numbered;
      if (list && list.ordered !== ordered) flushList();
      list = list ?? { ordered, items: [] };
      list.items.push((bullet ?? numbered)![1]);
      continue;
    }
    flushList();
    if (!line.trim()) continue;
    const heading = /^#{1,4}\s+(.*)$/.exec(line);
    if (heading) {
      blocks.push(<p key={blocks.length} className="font-semibold">{inline(heading[1], `h${blocks.length}`)}</p>);
      continue;
    }
    blocks.push(<p key={blocks.length}>{inline(line, `p${blocks.length}`)}</p>);
  }
  flushList();
  if (code) blocks.push(<pre key={blocks.length} className="overflow-x-auto rounded-md bg-muted p-3 font-mono text-[12px]">{(code as string[]).join("\n")}</pre>);
  return <div className={`space-y-2 text-sm leading-relaxed ${className}`}>{blocks}</div>;
}
