/**
 * Choix automatique de l'adresse IP de la tablette, celle que la machine
 * Glory utilise pour lui renvoyer ses événements (comptage en direct, fin
 * d'opération). Partagé par les réglages (écran) et la connexion (logiciel).
 *
 * Ordre de préférence :
 *  1. une adresse de la tablette sur le même réseau que la machine (mêmes
 *     trois premiers nombres) — l'adresse actuelle si elle en fait partie ;
 *  2. l'adresse actuelle, si elle est toujours celle de la tablette ;
 *  3. le Wi-Fi (wlan) ou le câble (eth), sinon la première adresse.
 */
export interface DeviceIp {
  name: string;
  address: string;
}

const net3 = (ip: string) => ip.split(".").slice(0, 3).join(".");

export function machineHost(soapEndpoint: string | undefined): string {
  try {
    return soapEndpoint ? new URL(soapEndpoint).hostname : "";
  } catch {
    return "";
  }
}

export function pickDeviceIp(ips: DeviceIp[], soapEndpoint: string | undefined, current: string | undefined): string {
  const usable = ips.filter((i) => /^\d{1,3}(\.\d{1,3}){3}$/.test(i.address) && !i.address.startsWith("127.") && !i.address.startsWith("169.254."));
  if (!usable.length) return current ?? "";
  const host = machineHost(soapEndpoint);
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) {
    const same = usable.filter((i) => net3(i.address) === net3(host));
    if (same.length) return same.find((i) => i.address === current)?.address ?? same[0].address;
  }
  if (current && usable.some((i) => i.address === current)) return current;
  return (usable.find((i) => /^(wlan|eth)/.test(i.name)) ?? usable[0]).address;
}
