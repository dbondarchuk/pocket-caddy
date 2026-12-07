import { X509Certificate } from "node:crypto";
import tls from "node:tls";
import type { CaddyClient } from "./client.js";

export type ServedCertificateInfo = {
  hostname: string;
  subject: string;
  issuer: string;
  validFrom: string;
  validTo: string;
  daysRemaining: number;
  san: string[];
  error?: string;
};

export type TlsAutomationSummary = {
  policies: unknown[];
  onDemand?: unknown;
};

export async function readTlsAutomation(
  client: CaddyClient,
): Promise<TlsAutomationSummary> {
  const config = await client.getConfig();
  const apps = (config.apps ?? {}) as Record<string, unknown>;
  const tlsApp = (apps.tls ?? {}) as {
    automation?: { policies?: unknown[]; on_demand?: unknown };
  };

  return {
    policies: tlsApp.automation?.policies ?? [],
    onDemand: tlsApp.automation?.on_demand,
  };
}

/**
 * Inspect certificates currently served by hostnames via TLS handshake.
 * This is NOT a complete inventory of Caddy's internal certificate storage.
 */
export function inspectServedCertificate(
  hostname: string,
  port = 443,
  timeoutMs = 10_000,
): Promise<ServedCertificateInfo> {
  return new Promise((resolve) => {
    const socket = tls.connect(
      {
        host: hostname,
        port,
        servername: hostname,
        rejectUnauthorized: false, // we want the presented cert even if untrusted locally
        timeout: timeoutMs,
      },
      () => {
        try {
          const peer = socket.getPeerX509Certificate?.() ?? null;
          socket.end();
          if (!peer) {
            resolve({
              hostname,
              subject: "",
              issuer: "",
              validFrom: "",
              validTo: "",
              daysRemaining: 0,
              san: [],
              error: "No peer certificate presented",
            });

            return;
          }

          resolve(parsePeer(hostname, peer));
        } catch (err) {
          resolve({
            hostname,
            subject: "",
            issuer: "",
            validFrom: "",
            validTo: "",
            daysRemaining: 0,
            san: [],
            error: err instanceof Error ? err.message : String(err),
          });
        }
      },
    );

    socket.on("error", (err) => {
      resolve({
        hostname,
        subject: "",
        issuer: "",
        validFrom: "",
        validTo: "",
        daysRemaining: 0,
        san: [],
        error: err.message,
      });
    });

    socket.on("timeout", () => {
      socket.destroy();
      resolve({
        hostname,
        subject: "",
        issuer: "",
        validFrom: "",
        validTo: "",
        daysRemaining: 0,
        san: [],
        error: "TLS handshake timeout",
      });
    });
  });
}

function parsePeer(
  hostname: string,
  peer: X509Certificate,
): ServedCertificateInfo {
  const validTo = new Date(peer.validTo);
  const daysRemaining = Math.floor(
    (validTo.getTime() - Date.now()) / (1000 * 60 * 60 * 24),
  );

  const san =
    peer.subjectAltName
      ?.split(",")
      .map((s) => s.trim().replace(/^DNS:/i, ""))
      .filter(Boolean) ?? [];

  return {
    hostname,
    subject: peer.subject,
    issuer: peer.issuer,
    validFrom: peer.validFrom,
    validTo: peer.validTo,
    daysRemaining,
    san,
  };
}

export async function inspectConfiguredHosts(
  hostnames: string[],
): Promise<ServedCertificateInfo[]> {
  const results: ServedCertificateInfo[] = [];
  for (const host of hostnames) {
    results.push(await inspectServedCertificate(host));
  }

  return results;
}
