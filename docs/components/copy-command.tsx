"use client";

import { useEffect, useState, type ReactNode } from "react";

type CopyCommandProps = {
  /** Shell command to copy and display */
  command?: string;
  /** Optional header label (default: Command) */
  label?: string;
  /** Alternative to `command` when written as MDX children */
  children?: ReactNode;
};

function textFromChildren(children: ReactNode): string {
  if (children == null || typeof children === "boolean") return "";
  if (typeof children === "string" || typeof children === "number") {
    return String(children);
  }

  if (Array.isArray(children)) {
    return children.map(textFromChildren).join("");
  }

  if (typeof children === "object" && "props" in children) {
    return textFromChildren(
      (children as { props?: { children?: ReactNode } }).props?.children,
    );
  }

  return "";
}

export function CopyCommand({ command, label, children }: CopyCommandProps) {
  const value = (command ?? textFromChildren(children)).replace(
    /^\n+|\n+$/g,
    "",
  );

  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;

    const timer = window.setTimeout(() => setCopied(false), 1600);
    return () => window.clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      const ta = document.createElement("textarea");
      ta.value = value;
      ta.style.position = "fixed";
      ta.style.left = "-9999px";
      document.body.appendChild(ta);
      ta.select();
      document.execCommand("copy");
      document.body.removeChild(ta);
      setCopied(true);
    }
  }

  if (!value) return null;

  return (
    <div className="docs-copy-command">
      <div className="docs-copy-command-header">
        <span className="docs-copy-command-label">{label ?? "Command"}</span>
        <button
          type="button"
          className="docs-copy-command-btn"
          onClick={() => void copy()}
          aria-label={copied ? "Copied" : "Copy"}
        >
          {copied ? (
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <path d="M20 6 9 17l-5-5" />
            </svg>
          ) : (
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              aria-hidden="true"
            >
              <rect x="9" y="9" width="13" height="13" rx="2" />
              <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
            </svg>
          )}
        </button>
      </div>
      <pre className="docs-copy-command-body">
        <code>
          <span className="docs-copy-command-prompt" aria-hidden="true">
            $
          </span>
          <span className="docs-copy-command-text">{value}</span>
        </code>
      </pre>
    </div>
  );
}
