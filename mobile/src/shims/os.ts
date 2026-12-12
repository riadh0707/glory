/**
 * Remplaçant mobile de « os » : nom de l'appareil et adresses IP locales,
 * fournis au démarrage par le module natif (voir backend/boot.ts).
 */
let host = "android";
let ifaces: Record<string, Array<{ address: string; family: "IPv4"; internal: boolean; mac: string; netmask: string; cidr: string | null }>> = {};

export function setDeviceNetwork(hostname: string, ips: Array<{ name: string; address: string }>): void {
  host = hostname || "android";
  ifaces = {};
  for (const ip of ips) (ifaces[ip.name] ??= []).push({ address: ip.address, family: "IPv4", internal: false, mac: "00:00:00:00:00:00", netmask: "255.255.255.0", cidr: null });
}

export const hostname = (): string => host;
export const networkInterfaces = () => ifaces;
export const platform = (): string => "android";
export const type = (): string => "Linux";
export const homedir = (): string => "/data";
export const tmpdir = (): string => "/tmp";
export const EOL = "\n";
export default { hostname, networkInterfaces, platform, type, homedir, tmpdir, EOL };
