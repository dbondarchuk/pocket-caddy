import { execFileSync } from "node:child_process";
import { X509Certificate } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export type MockTlsMaterial = {
  dir: string;
  caCertPem: string;
  caKeyPem: string;
  serverCertPem: string;
  serverKeyPem: string;
  clientCertPem: string;
  clientKeyPem: string;
  caCertPath: string;
  clientCertPath: string;
  clientKeyPath: string;
};

const FILES = {
  caCert: "ca.crt",
  caKey: "ca.key",
  serverCert: "server.crt",
  serverKey: "server.key",
  clientCert: "client.crt",
  clientKey: "client.key",
} as const;

/**
 * Ensure a reusable CA + server + client cert set for the mock Caddy Admin API.
 * Regenerates if any file is missing or a cert is expired / unreadable.
 */
export function ensureMockTlsMaterial(dir: string): MockTlsMaterial {
  fs.mkdirSync(dir, { recursive: true });

  const paths = {
    caCert: path.join(dir, FILES.caCert),
    caKey: path.join(dir, FILES.caKey),
    serverCert: path.join(dir, FILES.serverCert),
    serverKey: path.join(dir, FILES.serverKey),
    clientCert: path.join(dir, FILES.clientCert),
    clientKey: path.join(dir, FILES.clientKey),
  };

  if (!materialLooksValid(paths)) {
    generateWithOpenSsl(dir, paths);
  }

  return {
    dir,
    caCertPem: fs.readFileSync(paths.caCert, "utf8"),
    caKeyPem: fs.readFileSync(paths.caKey, "utf8"),
    serverCertPem: fs.readFileSync(paths.serverCert, "utf8"),
    serverKeyPem: fs.readFileSync(paths.serverKey, "utf8"),
    clientCertPem: fs.readFileSync(paths.clientCert, "utf8"),
    clientKeyPem: fs.readFileSync(paths.clientKey, "utf8"),
    caCertPath: paths.caCert,
    clientCertPath: paths.clientCert,
    clientKeyPath: paths.clientKey,
  };
}

function materialLooksValid(paths: Record<string, string>): boolean {
  try {
    for (const p of Object.values(paths)) {
      if (!fs.existsSync(p) || fs.statSync(p).size < 32) return false;
    }

    const server = new X509Certificate(fs.readFileSync(paths.serverCert));
    const client = new X509Certificate(fs.readFileSync(paths.clientCert));
    const now = Date.now();
    if (Date.parse(server.validTo) <= now) return false;
    if (Date.parse(client.validTo) <= now) return false;

    return true;
  } catch {
    return false;
  }
}

function generateWithOpenSsl(
  dir: string,
  paths: {
    caCert: string;
    caKey: string;
    serverCert: string;
    serverKey: string;
    clientCert: string;
    clientKey: string;
  },
): void {
  const run = (args: string[]) =>
    execFileSync("openssl", args, {
      cwd: dir,
      stdio: ["ignore", "pipe", "pipe"],
    });

  run([
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-keyout",
    paths.caKey,
    "-out",
    paths.caCert,
    "-days",
    "3650",
    "-nodes",
    "-subj",
    "/CN=Pocket-Caddy Mock CA",
  ]);

  const serverCsr = path.join(dir, "server.csr");
  const serverExt = path.join(dir, "server.ext");
  fs.writeFileSync(
    serverExt,
    "subjectAltName=DNS:localhost,IP:127.0.0.1\nbasicConstraints=CA:FALSE\nkeyUsage=digitalSignature,keyEncipherment\nextendedKeyUsage=serverAuth\n",
  );

  run([
    "req",
    "-newkey",
    "rsa:2048",
    "-keyout",
    paths.serverKey,
    "-out",
    serverCsr,
    "-nodes",
    "-subj",
    "/CN=localhost",
  ]);

  run([
    "x509",
    "-req",
    "-in",
    serverCsr,
    "-CA",
    paths.caCert,
    "-CAkey",
    paths.caKey,
    "-CAcreateserial",
    "-out",
    paths.serverCert,
    "-days",
    "3650",
    "-extfile",
    serverExt,
  ]);

  const clientCsr = path.join(dir, "client.csr");
  run([
    "req",
    "-newkey",
    "rsa:2048",
    "-keyout",
    paths.clientKey,
    "-out",
    clientCsr,
    "-nodes",
    "-subj",
    "/CN=pocket-caddy-client",
  ]);

  run([
    "x509",
    "-req",
    "-in",
    clientCsr,
    "-CA",
    paths.caCert,
    "-CAkey",
    paths.caKey,
    "-CAcreateserial",
    "-out",
    paths.clientCert,
    "-days",
    "3650",
  ]);

  for (const tmp of [
    serverCsr,
    clientCsr,
    serverExt,
    path.join(dir, "ca.srl"),
  ]) {
    try {
      fs.unlinkSync(tmp);
    } catch {
      // ignore
    }
  }
}
