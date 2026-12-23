import { lookup } from "node:dns/promises";

/**
 * Prüft, ob eine IP-Adresse öffentlich routbar ist.
 * Blockiert Loopback, private Netze, Link-Local (inkl. Cloud-Metadata),
 * CGNAT, Benchmarking-, Dokumentations- und Multicast-/Reserved-Bereiche.
 */
export function isPublicIpAddress(address: string): boolean {
  let ip = address.trim().toLowerCase();
  if (ip.startsWith("[") && ip.endsWith("]")) {
    ip = ip.slice(1, -1);
  }
  // IPv4-mapped IPv6 (::ffff:127.0.0.1)
  if (ip.startsWith("::ffff:")) {
    ip = ip.slice(7);
  }
  const zoneIndex = ip.indexOf("%");
  if (zoneIndex > -1) ip = ip.slice(0, zoneIndex);

  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    const parts = ip.split(".").map((part) => Number(part));
    if (parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
      return false;
    }
    const [a, b, c] = parts;
    if (a === 0) return false; // 0.0.0.0/8
    if (a === 10) return false; // 10.0.0.0/8
    if (a === 127) return false; // Loopback
    if (a === 100 && b >= 64 && b <= 127) return false; // CGNAT
    if (a === 169 && b === 254) return false; // Link-Local + Metadata
    if (a === 172 && b >= 16 && b <= 31) return false; // 172.16.0.0/12
    if (a === 192 && b === 168) return false; // 192.168.0.0/16
    if (a === 192 && b === 0 && c === 0) return false; // 192.0.0.0/24
    if (a === 198 && (b === 18 || b === 19)) return false; // Benchmarking
    if (a === 198 && b === 51 && c === 100) return false; // Dokumentation
    if (a === 203 && b === 0 && c === 113) return false; // Dokumentation
    if (a >= 224) return false; // Multicast/Reserved/Broadcast
    return true;
  }

  if (ip.includes(":")) {
    if (ip === "::" || ip === "::1") return false;
    if (ip.startsWith("fe80:") || ip.startsWith("fe8") || ip.startsWith("fe9") || ip.startsWith("fea") || ip.startsWith("feb")) {
      return false; // Link-Local
    }
    if (/^f[cd][0-9a-f]{2}:/.test(ip)) return false; // Unique Local fc00::/7
    if (/^ff[0-9a-f]{2}:/.test(ip)) return false; // Multicast
    if (ip.startsWith("64:ff9b:")) return false; // NAT64
    if (ip.startsWith("2001:db8:")) return false; // Dokumentation
    return true;
  }

  return false;
}

export interface HostLookupResult {
  address: string;
  family: number;
}

export type HostLookup = (hostname: string) => Promise<HostLookupResult[]>;

const defaultLookup: HostLookup = async (hostname) => {
  const results = await lookup(hostname, { all: true, verbatim: true });
  return results.map((entry) => ({
    address: entry.address,
    family: entry.family,
  }));
};

/**
 * Löst einen Provider-Hostnamen auf und prüft ALLE Antworten gegen private
 * oder reservierte IP-Bereiche (Schutz vor DNS-Rebinding / SSRF).
 */
export async function validateResolvedProviderHost(
  baseUrl: string,
  lookupFn: HostLookup = defaultLookup
): Promise<{ ok: true; addresses: string[] } | { ok: false; error: string }> {
  let url: URL;
  try {
    url = new URL(baseUrl);
  } catch {
    return { ok: false, error: "Die Provider-URL ist ungültig." };
  }
  if (url.protocol !== "https:") {
    return { ok: false, error: "Die Provider-URL muss HTTPS verwenden." };
  }

  const host = url.hostname.toLowerCase();
  // Direkte IP-Literale ohne DNS-Auflösung prüfen.
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host) || host.includes(":")) {
    return isPublicIpAddress(host)
      ? { ok: true, addresses: [host] }
      : {
          ok: false,
          error: "Die Provider-URL verweist auf eine nicht öffentliche Adresse.",
        };
  }

  let entries: HostLookupResult[];
  try {
    entries = await lookupFn(host);
  } catch {
    return {
      ok: false,
      error: "Der Provider-Hostname konnte nicht aufgelöst werden.",
    };
  }
  if (entries.length === 0) {
    return {
      ok: false,
      error: "Der Provider-Hostname konnte nicht aufgelöst werden.",
    };
  }
  for (const entry of entries) {
    if (!isPublicIpAddress(entry.address)) {
      return {
        ok: false,
        error: "Der Provider-Hostname verweist auf eine nicht öffentliche Adresse.",
      };
    }
  }
  return { ok: true, addresses: entries.map((entry) => entry.address) };
}
