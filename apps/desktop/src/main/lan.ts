import { networkInterfaces } from 'node:os';

/** This computer's address on its local network (the first private IPv4), or null. */
export function lanAddress(): string | null {
    const candidates: string[] = [];
    for (const [name, addresses] of Object.entries(networkInterfaces())) {
        if (/^(docker|br-|veth|vmnet|vboxnet|utun|tun|tap|lo)/i.test(name)) continue;
        for (const address of addresses ?? []) {
            if (address.family === 'IPv4' && !address.internal) candidates.push(address.address);
        }
    }
    const isPrivate = (ip: string) => /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip);
    return candidates.find(isPrivate) ?? candidates[0] ?? null;
}
