import { getStoredTheme, type ThemeMode } from "@/lib/theme";
import Editor, { loader, type OnMount } from "@monaco-editor/react";
import * as monaco from "monaco-editor";
// monaco-editor@0.58 exports map `./*` → `./esm/vs/*.js` (do not prefix esm/vs/).
import editorWorker from "monaco-editor/editor/editor.worker?worker";
import jsonWorker from "monaco-editor/language/json/json.worker?worker";
import { useEffect, useState } from "react";

let monacoConfigured = false;

function ensureMonaco() {
  if (monacoConfigured) return;

  monacoConfigured = true;

  self.MonacoEnvironment = {
    getWorker(_workerId: string, label: string) {
      if (label === "json") return new jsonWorker();

      return new editorWorker();
    },
  };

  loader.config({ monaco });
}

ensureMonaco();

type MonacoJsonEditorProps = {
  value: string;
  onChange: (value: string) => void;
  height?: string | number;
  readOnly?: boolean;
};

export function MonacoJsonEditor({
  value,
  onChange,
  height = 420,
  readOnly = false,
}: MonacoJsonEditorProps) {
  const [theme, setTheme] = useState<ThemeMode>(() => getStoredTheme());

  useEffect(() => {
    const sync = () => {
      const mode = document.documentElement.getAttribute("data-theme");
      if (mode === "light" || mode === "dark") setTheme(mode);
    };

    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });

    return () => observer.disconnect();
  }, []);

  const handleMount: OnMount = (editor) => {
    editor.updateOptions({
      tabSize: 2,
      insertSpaces: true,
    });
  };

  return (
    <div className="overflow-hidden rounded-md border border-border">
      <Editor
        height={height}
        language="json"
        theme={theme === "light" ? "light" : "vs-dark"}
        value={value}
        onChange={(next) => onChange(next ?? "")}
        onMount={handleMount}
        options={{
          automaticLayout: true,
          fontSize: 12,
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", "Courier New", monospace',
          minimap: { enabled: false },
          scrollBeyondLastLine: false,
          wordWrap: "on",
          formatOnPaste: true,
          formatOnType: true,
          readOnly,
          padding: { top: 12, bottom: 12 },
          renderLineHighlight: "line",
          bracketPairColorization: { enabled: true },
        }}
        loading={
          <div className="flex h-[420px] items-center justify-center text-sm text-muted-foreground">
            Loading editor…
          </div>
        }
      />
    </div>
  );
}
