"use client";

import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { python } from "@codemirror/lang-python";
import { keymap } from "@codemirror/view";
import { Prec, type Extension } from "@codemirror/state";
import { useMemo } from "react";

// CodeMirror touches `document`; load it on the client only.
const CodeMirror = dynamic(() => import("@uiw/react-codemirror"), {
  ssr: false,
  loading: () => <div className="h-[420px] rounded-lg border border-border bg-muted/30 animate-pulse" />,
});

export function CodeEditor({
  value,
  onChange,
  onRun,
  readOnly = false,
  height = "420px",
}: {
  value: string;
  onChange?: (value: string) => void;
  onRun?: () => void;
  readOnly?: boolean;
  height?: string;
}) {
  const { resolvedTheme } = useTheme();
  const extensions = useMemo(() => {
    const ext: Extension[] = [python()];
    if (onRun) {
      ext.push(
        Prec.highest(
          keymap.of([{ key: "Mod-Enter", run: () => { onRun(); return true; } }]),
        ),
      );
    }
    return ext;
  }, [onRun]);

  return (
    <div className="overflow-hidden rounded-lg border border-border text-[13px]">
      <CodeMirror
        value={value}
        height={height}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        extensions={extensions}
        onChange={onChange}
        readOnly={readOnly}
        basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: !readOnly, tabSize: 4 }}
      />
    </div>
  );
}
