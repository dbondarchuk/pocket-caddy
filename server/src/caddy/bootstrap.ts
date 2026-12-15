import {
  createHash,
  createPrivateKey,
  createPublicKey,
  createSign,
  generateKeyPairSync,
  X509Certificate,
} from "node:crypto";
import { buildAcmeIssuer } from "./acme.js";

export type BootstrapStepCommand = {
  label: string;
  value: string;
  /** Render with a shell prompt (default true for non-URLs) */
  shell?: boolean;
};

export type BootstrapStep = {
  title: string;
  detail?: string;
  /** Shell command or URL the user can copy */
  command?: string;
  /** Extra copyable blocks (e.g. start vs reload) */
  commands?: BootstrapStepCommand[];
  /** When true, UI should show the bootstrap JSON under this step */
  showConfig?: boolean;
};

export type BootstrapResult = {
  clientCertPem: string;
  clientKeyPem: string;
  clientPublicKeyDerBase64: string;
  caCertPem: string;
  caKeyPem: string;
  caddyJson: Record<string, unknown>;
  /** @deprecated prefer `steps` */
  instructions: string;
  steps: BootstrapStep[];
  adminUrl: string;
};

export type BootstrapOptions = {
  adminIdentity: string; // hostname Caddy will use for remote admin TLS identity
  remoteListen?: string; // default :2021
  localAdminListen?: string; // default localhost:2019
  /** Use internal issuer for identity (homelab) vs public ACME */
  identityMode?: "internal" | "acme";
  acmeEmail?: string;
  dnsProvider?: {
    name: string;
    // provider-specific fields are passed through; secrets should be filled by user
    [key: string]: unknown;
  };
};

/**
 * Generate a dedicated Pocket-Caddy client identity and a Caddy remote-admin
 * bootstrap config the user applies manually on the Caddy host.
 *
 * Uses documented admin.identity + admin.remote.access_control shapes only.
 */
export function generateCaddyBootstrap(
  opts: BootstrapOptions,
): BootstrapResult {
  const remoteListen = opts.remoteListen ?? ":2021";
  const identityMode = opts.identityMode ?? "internal";

  // Mini CA for client certs (and optionally as trust anchor for verifying Caddy if using internal identity)
  const ca = createSelfSigned({
    commonName: "Pocket-Caddy Bootstrap CA",
    isCA: true,
  });

  const client = createCertSignedByCa({
    commonName: "pocket-caddy-client",
    caCertPem: ca.certPem,
    caKeyPem: ca.keyPem,
  });

  const publicKeyDerBase64 = pemCertToBase64Der(client.certPem);

  const caddyJson: Record<string, unknown> = {
    ...adminConfig(opts, publicKeyDerBase64),
    apps: {
      http: {
        servers: {
          srv0: {
            listen: [":443", ":80"],
            routes: [],
          },
        },
      },
      tls: {
        automation: {},
      },
    },
  };

  const portSuffix = remoteListen.startsWith(":")
    ? remoteListen
    : `:${remoteListen}`;

  const adminUrl = `https://${opts.adminIdentity}${portSuffix}`;

  const xcaddyCmd = [
    "xcaddy build \\",
    "  --with github.com/greenpau/caddy-security \\",
    "  --with github.com/caddy-dns/porkbun",
  ].join("\n");

  const steps: BootstrapStep[] = [
    {
      title: "Keep the client certificate and key safe",
      detail:
        "Pocket-Caddy already saved them for this install. Download or back them up if you need them elsewhere.",
    },
    {
      title: "Build Caddy with required modules on the Caddy host",
      detail:
        "Include caddy-security and your DNS provider module (Porkbun shown; swap the package if needed).",
      command: xcaddyCmd,
    },
    {
      title: "Save bootstrap.json on the Caddy host",
      detail:
        "Copy the JSON below into a file named bootstrap.json (or merge admin.identity / admin.remote into your existing config).",
      showConfig: true,
    },
    {
      title: "Apply the bootstrap config",
      detail:
        "If Caddy is already running, `caddy start` fails with “address already in use” on :2019 — use reload instead. Only use start when no Caddy process is listening. Keep admin.listen on localhost; only the remote listener (default :2021) should be reachable from Pocket-Caddy.",
      commands: [
        {
          label: "Caddy already running (recommended)",
          value: "caddy reload --config bootstrap.json",
          shell: true,
        },
        {
          label: "Caddy not running yet",
          value: "caddy start --config bootstrap.json",
          shell: true,
        },
        {
          label: "Optional: stop the existing process first",
          value: "caddy stop",
          shell: true,
        },
      ],
    },
    {
      title: "Make remote admin survive reboots",
      detail:
        "A plain reboot often starts Caddy from a Caddyfile without admin.remote, so :2021 disappears. Either always load bootstrap.json (or a merged JSON that includes admin.remote), or run with --resume so the autosaved API config is restored.",
      commands: [
        {
          label: "Confirm :2021 is up after start",
          value: "ss -lntp | grep 2021 || netstat -lntp | grep 2021",
          shell: true,
        },
        {
          label: "Confirm admin.remote in live config",
          value: "curl -s http://127.0.0.1:2019/config/admin",
          shell: true,
        },
        {
          label: "systemd example — prefer --resume for API-managed hosts",
          value:
            "ExecStart=/usr/bin/caddy run --resume --environ --config /etc/caddy/bootstrap.json",
          shell: true,
        },
      ],
    },
    {
      title: "Restrict network access",
      detail:
        "Firewall the remote admin port so only the Pocket-Caddy host/network can reach it.",
    },
    {
      title: "Point Pocket-Caddy at the Admin API",
      detail: `Use this URL when testing the connection (already prefilled if you generated credentials here).`,
      command: adminUrl,
    },
    {
      title: "Return here and continue",
      detail:
        "Run the connection test with the generated client certificate and key.",
    },
    identityMode === "internal"
      ? {
          title: "Export Caddy’s local CA root (required for Internal CA)",
          detail:
            "Pocket-Caddy must trust Caddy’s admin server certificate. On the Caddy host, fetch the local CA root over the localhost admin API and paste root.crt into the CA field below.",
          commands: [
            {
              label: "Check remote admin is listening",
              value: "ss -lntp | grep 2021 || netstat -lntp | grep 2021",
              shell: true,
            },
            {
              label: "Confirm config has admin.remote",
              value: "curl -s http://127.0.0.1:2019/config/admin | head",
              shell: true,
            },
            {
              label: "Export CA root (paste into Pocket-Caddy)",
              value:
                "curl -s http://127.0.0.1:2019/pki/ca/local | jq -r .root_certificate",
              shell: true,
            },
            {
              label: "Or read root.crt from disk (systemd package path)",
              value:
                "sudo cat /var/lib/caddy/.local/share/caddy/pki/authorities/local/root.crt",
              shell: true,
            },
          ],
        }
      : {
          title: "Confirm public DNS for ACME",
          detail:
            "ACME identity mode: the identity hostname must resolve to this Caddy so it can obtain a certificate.",
        },
  ];

  const instructions = steps
    .map((s, i) => {
      const parts = [`${i + 1}. ${s.title}`];
      if (s.detail) parts.push(s.detail);
      if (s.command) parts.push(`$ ${s.command}`);
      for (const c of s.commands ?? []) {
        parts.push(`${c.label}:\n$ ${c.value}`);
      }

      return parts.join("\n");
    })
    .join("\n\n");

  return {
    clientCertPem: client.certPem,
    clientKeyPem: client.keyPem,
    clientPublicKeyDerBase64: publicKeyDerBase64,
    caCertPem: ca.certPem,
    caKeyPem: ca.keyPem,
    caddyJson,
    instructions,
    steps,
    adminUrl,
  };
}

function adminConfig(opts: BootstrapOptions, publicKeyDerBase64: string) {
  const {
    remoteListen = ":2021",
    localAdminListen = "localhost:2019",
    identityMode = "internal",
  } = opts;

  const identity: Record<string, unknown> = {
    identifiers: [opts.adminIdentity],
  };

  if (identityMode === "internal") {
    identity.issuers = [{ module: "internal", lifetime: "72h" }];
  } else {
    identity.issuers = [
      buildAcmeIssuer({
        email: opts.acmeEmail,
        dnsProvider: opts.dnsProvider ?? null,
      }),
    ];
  }

  return {
    admin: {
      listen: localAdminListen,
      identity,
      remote: {
        listen: remoteListen,
        access_control: [
          {
            public_keys: [publicKeyDerBase64],
            permissions: [
              {
                paths: ["/"],
                methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
              },
            ],
          },
        ],
      },
    },
  };
}

export function previewBootstrap(
  url: string,
  pem: string,
  internal: boolean,
  email?: string,
) {
  try {
    const endpoint = new URL(url);
    const cert = new X509Certificate(pem);
    return {
      clientExpires: new Date(cert.validTo).toISOString(),
      config: adminConfig(
        {
          adminIdentity: endpoint.hostname,
          remoteListen: ":" + (endpoint.port || "443"),
          identityMode: internal ? "internal" : "acme",
          acmeEmail: email,
        },
        cert.raw.toString("base64"),
      ),
    };
  } catch {
    return null;
  }
}

function pemCertToBase64Der(pem: string): string {
  const cert = new X509Certificate(pem);
  return cert.raw.toString("base64");
}

function createSelfSigned(opts: { commonName: string; isCA?: boolean }): {
  certPem: string;
  keyPem: string;
} {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });

  const notBefore = new Date();
  const notAfter = new Date();
  notAfter.setFullYear(notAfter.getFullYear() + 10);

  const certPem = buildCertificate({
    subject: opts.commonName,
    issuer: opts.commonName,
    publicKey,
    privateKey,
    notBefore,
    notAfter,
    isCA: opts.isCA ?? false,
  });

  return {
    certPem,
    keyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

function createCertSignedByCa(opts: {
  commonName: string;
  caCertPem: string;
  caKeyPem: string;
}): { certPem: string; keyPem: string } {
  const { privateKey, publicKey } = generateKeyPairSync("rsa", {
    modulusLength: 2048,
  });

  const caKey = createPrivateKey(opts.caKeyPem);
  const caCert = new X509Certificate(opts.caCertPem);

  const notBefore = new Date();
  const notAfter = new Date();
  notAfter.setFullYear(notAfter.getFullYear() + 5);

  const cnMatch = /CN=([^,\n]+)/.exec(caCert.subject);
  const issuerCn = cnMatch?.[1] ?? "Pocket-Caddy Bootstrap CA";

  const certPem = buildCertificate({
    subject: opts.commonName,
    issuer: issuerCn,
    publicKey,
    privateKey: caKey,
    notBefore,
    notAfter,
    isCA: false,
  });

  return {
    certPem,
    keyPem: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

/**
 * Minimal X.509 certificate builder for bootstrap identities.
 * Good enough for Caddy access_control public_keys (base64 DER).
 */
function buildCertificate(opts: {
  subject: string;
  issuer: string;
  publicKey:
    | ReturnType<typeof createPublicKey>
    | ReturnType<typeof generateKeyPairSync>["publicKey"];
  privateKey:
    | ReturnType<typeof createPrivateKey>
    | ReturnType<typeof generateKeyPairSync>["privateKey"];
  notBefore: Date;
  notAfter: Date;
  isCA: boolean;
}): string {
  // Use OpenSSL-free approach via node crypto X509 — Node 22 doesn't ship a full cert builder.
  // Fallback: create a CSR-like self-contained PEM using a compact ASN.1 encoder.
  const serial = createHash("sha256")
    .update(opts.subject + Date.now().toString())
    .digest()
    .subarray(0, 8);

  const tbs = encodeTbsCertificate({
    serial,
    subject: opts.subject,
    issuer: opts.issuer,
    publicKeyPem: opts.publicKey
      .export({ type: "spki", format: "pem" })
      .toString(),
    notBefore: opts.notBefore,
    notAfter: opts.notAfter,
    isCA: opts.isCA,
  });

  const signer = createSign("SHA256");
  signer.update(tbs);
  signer.end();
  const signature = signer.sign(opts.privateKey);

  const certDer = encodeCertificate(tbs, signature);
  return derToPem(certDer, "CERTIFICATE");
}

// --- Minimal ASN.1 DER helpers ---

function derToPem(der: Buffer, label: string): string {
  const b64 = der.toString("base64");
  const lines = b64.match(/.{1,64}/g)?.join("\n") ?? b64;
  return `-----BEGIN ${label}-----\n${lines}\n-----END ${label}-----\n`;
}

function asn1Length(len: number): Buffer {
  if (len < 128) return Buffer.from([len]);

  const bytes: number[] = [];
  let n = len;
  while (n > 0) {
    bytes.unshift(n & 0xff);
    n >>= 8;
  }

  return Buffer.from([0x80 | bytes.length, ...bytes]);
}

function asn1Sequence(...parts: Buffer[]): Buffer {
  const content = Buffer.concat(parts);
  return Buffer.concat([
    Buffer.from([0x30]),
    asn1Length(content.length),
    content,
  ]);
}

function asn1Set(...parts: Buffer[]): Buffer {
  const content = Buffer.concat(parts);
  return Buffer.concat([
    Buffer.from([0x31]),
    asn1Length(content.length),
    content,
  ]);
}

function asn1Context(tag: number, ...parts: Buffer[]): Buffer {
  const content = Buffer.concat(parts);
  return Buffer.concat([
    Buffer.from([0xa0 | tag]),
    asn1Length(content.length),
    content,
  ]);
}

function asn1Integer(buf: Buffer): Buffer {
  let b = buf;
  if (b[0] & 0x80) b = Buffer.concat([Buffer.from([0x00]), b]);
  return Buffer.concat([Buffer.from([0x02]), asn1Length(b.length), b]);
}

function asn1ObjectIdentifier(oid: string): Buffer {
  const parts = oid.split(".").map(Number);
  const body: number[] = [40 * parts[0] + parts[1]];
  for (const part of parts.slice(2)) {
    const stack: number[] = [];
    let n = part;
    stack.push(n & 0x7f);
    n >>= 7;
    while (n > 0) {
      stack.push(0x80 | (n & 0x7f));
      n >>= 7;
    }

    body.push(...stack.reverse());
  }

  return Buffer.concat([
    Buffer.from([0x06]),
    asn1Length(body.length),
    Buffer.from(body),
  ]);
}

function asn1Utf8(str: string): Buffer {
  const b = Buffer.from(str, "utf8");
  return Buffer.concat([Buffer.from([0x0c]), asn1Length(b.length), b]);
}

function asn1BitString(data: Buffer): Buffer {
  const content = Buffer.concat([Buffer.from([0x00]), data]);
  return Buffer.concat([
    Buffer.from([0x03]),
    asn1Length(content.length),
    content,
  ]);
}

function asn1Null(): Buffer {
  return Buffer.from([0x05, 0x00]);
}

function asn1Time(date: Date): Buffer {
  // UTCTime YYMMDDHHMMSSZ for dates < 2050
  const yy = String(date.getUTCFullYear()).slice(2);
  const pad = (n: number) => String(n).padStart(2, "0");
  const s =
    yy +
    pad(date.getUTCMonth() + 1) +
    pad(date.getUTCDate()) +
    pad(date.getUTCHours()) +
    pad(date.getUTCMinutes()) +
    pad(date.getUTCSeconds()) +
    "Z";

  const b = Buffer.from(s, "ascii");
  return Buffer.concat([Buffer.from([0x17]), asn1Length(b.length), b]);
}

function nameSequence(cn: string): Buffer {
  return asn1Sequence(
    asn1Set(
      asn1Sequence(
        asn1ObjectIdentifier("2.5.4.3"), // CN
        asn1Utf8(cn),
      ),
    ),
  );
}

function encodeTbsCertificate(opts: {
  serial: Buffer;
  subject: string;
  issuer: string;
  publicKeyPem: string;
  notBefore: Date;
  notAfter: Date;
  isCA: boolean;
}): Buffer {
  const spkiDer = pemToDer(opts.publicKeyPem);
  const basicConstraints = opts.isCA
    ? asn1Sequence(
        asn1ObjectIdentifier("2.5.29.19"),
        Buffer.from([0x01, 0x01, 0xff]), // critical BOOLEAN TRUE
        (() => {
          const bc = asn1Sequence(Buffer.from([0x01, 0x01, 0xff])); // cA=TRUE
          return Buffer.concat([
            Buffer.from([0x04]),
            asn1Length(bc.length),
            bc,
          ]);
        })(),
      )
    : null;

  const extensions = basicConstraints
    ? asn1Context(3, asn1Sequence(basicConstraints))
    : Buffer.alloc(0);

  return asn1Sequence(
    asn1Context(0, asn1Integer(Buffer.from([0x02]))), // version 3
    asn1Integer(opts.serial),
    asn1Sequence(asn1ObjectIdentifier("1.2.840.113549.1.1.11"), asn1Null()), // sha256WithRSAEncryption
    nameSequence(opts.issuer),
    asn1Sequence(asn1Time(opts.notBefore), asn1Time(opts.notAfter)),
    nameSequence(opts.subject),
    spkiDer,
    extensions,
  );
}

function encodeCertificate(tbs: Buffer, signature: Buffer): Buffer {
  return asn1Sequence(
    tbs,
    asn1Sequence(asn1ObjectIdentifier("1.2.840.113549.1.1.11"), asn1Null()),
    asn1BitString(signature),
  );
}

function pemToDer(pem: string): Buffer {
  const b64 = pem
    .replace(/-----BEGIN [^-]+-----/, "")
    .replace(/-----END [^-]+-----/, "")
    .replace(/\s+/g, "");

  return Buffer.from(b64, "base64");
}
