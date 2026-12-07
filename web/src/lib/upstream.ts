export type UpstreamScheme = "http" | "https";

export type ParsedUpstream = {
  scheme: UpstreamScheme;
  /** host:port (no scheme) */
  dial: string;
};

/** Split stored upstream into scheme + dial for the form. */
export function parseUpstream(raw: string): ParsedUpstream {
  const value = raw.trim();
  if (!value) return { scheme: "http", dial: "" };

  const m = value.match(/^(https?):\/\/(.+)$/i);
  if (m) {
    return {
      scheme: m[1].toLowerCase() === "https" ? "https" : "http",
      dial: m[2].replace(/\/+$/, ""),
    };
  }

  return {
    scheme: "http",
    dial: value.replace(/^\/\//, "").replace(/\/+$/, ""),
  };
}

/** Build the value stored/sent to the API. */
export function formatUpstream(scheme: UpstreamScheme, dial: string): string {
  const clean = dial
    .trim()
    .replace(/^\s*https?:\/\//i, "")
    .replace(/\/+$/, "");

  if (!clean) return "";
  if (scheme === "https") return `https://${clean}`;

  return clean;
}
