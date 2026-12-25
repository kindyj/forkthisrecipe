import { BlockList, isIP } from 'node:net';

/** https://www.iana.org/assignments/iana-ipv4-special-registry */
const IPV4_NOT_PUBLIC: [string, number][] = [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10],
  ['127.0.0.0', 8],
  // Azure's own services answer here, on every machine it hosts.
  ['168.63.129.16', 32],
  ['169.254.0.0', 16],
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.0.2.0', 24],
  ['192.88.99.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['198.51.100.0', 24],
  ['203.0.113.0', 24],
  // Multicast, reserved and broadcast.
  ['224.0.0.0', 3],
];

/** All public IPv6 addresses are in here. Loopback, private, link-local and mapped ones are not. */
const IPV6_PUBLIC: [string, number] = ['2000::', 3];

/** The parts of it that are not public, or that carry an IPv4 address inside. */
const IPV6_NOT_PUBLIC: [string, number][] = [
  ['2001::', 23],
  ['2001:db8::', 32],
  ['2002::', 16],
  ['3fff::', 20],
];

const ipv4_not_public = new BlockList();
for (const [start, length] of IPV4_NOT_PUBLIC) ipv4_not_public.addSubnet(start, length, 'ipv4');
const ipv6_public = new BlockList();
ipv6_public.addSubnet(...IPV6_PUBLIC, 'ipv6');
const ipv6_not_public = new BlockList();
for (const [start, length] of IPV6_NOT_PUBLIC) ipv6_not_public.addSubnet(start, length, 'ipv6');

/** Whether an IP address belongs to a machine anybody on the internet can reach. */
export function isPublicAddress(address: string): boolean {
  switch (isIP(address)) {
    case 4:
      return !ipv4_not_public.check(address, 'ipv4');
    case 6:
      return ipv6_public.check(address, 'ipv6') && !ipv6_not_public.check(address, 'ipv6');
    default:
      return false;
  }
}
