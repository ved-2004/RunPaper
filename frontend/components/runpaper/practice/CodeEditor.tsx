"use client";

import dynamic from "next/dynamic";
import { useTheme } from "next-themes";
import { python } from "@codemirror/lang-python";
import { EditorView, keymap } from "@codemirror/view";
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
  focusText,
}: {
  value: string;
  onChange?: (value: string) => void;
  onRun?: () => void;
  readOnly?: boolean;
  height?: string;
  /** On mount, scroll to and place the cursor on the first line containing this text. */
  focusText?: string;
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
        onCreateEditor={(view) => {
          if (!focusText) return;
          const at = view.state.doc.toString().indexOf(focusText);
          if (at < 0) return;
          const line = view.state.doc.lineAt(at);
          view.dispatch({
            selection: { anchor: line.from },
            effects: EditorView.scrollIntoView(line.from, { y: "center" }),
          });
        }}
        basicSetup={{ lineNumbers: true, foldGutter: false, highlightActiveLine: !readOnly, tabSize: 4 }}
      />
    </div>
  );
}
