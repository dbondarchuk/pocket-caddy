import net from "node:net";

const DEFAULT_PRIVATE = [
  "10.0.0.0/8",
  "172.16.0.0/12",
  "192.168.0.0/16",
  "127.0.0.0/8",
  "::1/128",
  "fc00::/7",
];

export function isIpInCidrs(ip: string, cidrs: string[]): boolean {
  for (const cidr of cidrs) {
    if (ipInCidr(ip, cidr)) return true;
  }

  return false;
}

export function parseCidrList(raw: string | undefined): string[] {
  if (!raw || !raw.trim()) return DEFAULT_PRIVATE;

  return raw
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

export function assertSetupAccess(opts: {
  remoteIp: string | undefined;
  allowedCidrs: string[];
  setupSecret: string;
  providedSecret: string | undefined;
}): { ok: true } | { ok: false; error: string } {
  const ip = opts.remoteIp || "";
  const ipOk = ip && isIpInCidrs(ip, opts.allowedCidrs);
  if (opts.setupSecret) {
    if (opts.providedSecret !== opts.setupSecret) {
      return { ok: false, error: "Invalid setup secret" };
    }

    return { ok: true };
  }

  if (!ipOk) {
    return {
      ok: false,
      error:
        "Anonymous setup is restricted to private networks. Provide SETUP_SECRET or connect from LAN.",
    };
  }

  return { ok: true };
}

function ipInCidr(ip: string, cidr: string): boolean {
  const [range, bitsStr] = cidr.split("/");
  if (!range) return false;

  const family = net.isIP(ip);
  const rangeFamily = net.isIP(range);
  if (!family || family !== rangeFamily) return false;

  const bits =
    bitsStr !== undefined ? Number(bitsStr) : family === 4 ? 32 : 128;

  if (family === 4) {
    const ipNum = ipv4ToInt(ip);
    const rangeNum = ipv4ToInt(range);
    const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
    return (ipNum & mask) === (rangeNum & mask);
  }

  // IPv6 simplified: only exact /128 and prefix compares via buffers
  const ipBuf = ipv6ToBuf(ip);
  const rangeBuf = ipv6ToBuf(range);
  const fullBytes = Math.floor(bits / 8);
  const rem = bits % 8;
  for (let i = 0; i < fullBytes; i++) {
    if (ipBuf[i] !== rangeBuf[i]) return false;
  }

  if (rem) {
    const mask = 0xff << (8 - rem);
    if ((ipBuf[fullBytes] & mask) !== (rangeBuf[fullBytes] & mask))
      return false;
  }

  return true;
}

function ipv4ToInt(ip: string): number {
  return ip.split(".").reduce((acc, oct) => (acc << 8) + Number(oct), 0) >>> 0;
}

function ipv6ToBuf(ip: string): Buffer {
  // Expand :: notation
  const parts = ip.split("::");
  let head = parts[0] ? parts[0].split(":") : [];
  let tail = parts[1] ? parts[1].split(":") : [];
  if (parts.length === 1) {
    head = ip.split(":");
    tail = [];
  }

  const missing = 8 - (head.length + tail.length);
  const full = [
    ...head,
    ...Array(Math.max(missing, 0)).fill("0"),
    ...tail,
  ].slice(0, 8);

  const buf = Buffer.alloc(16);
  full.forEach((h, i) => buf.writeUInt16BE(parseInt(h || "0", 16), i * 2));
  return buf;
}
