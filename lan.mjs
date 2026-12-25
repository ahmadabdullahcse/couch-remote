// Picks this computer's address on the local network, best guess first.
// The first one goes into the QR code, so it must be the one phones can reach.

// Virtual adapters phones can never reach (VMs, containers, VPNs, Apple-internal links).
const VIRTUAL = /vEthernet|VirtualBox|VMware|docker|utun|bridge|WSL|Hyper-V|tailscale|zerotier|awdl|llw|virbr|veth/i;
const PRIVATE_IPV4 = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;

function rank(name, address) {
  // Windows Mobile Hotspot / Internet Connection Sharing always uses 192.168.137.x on adapters
  // named "Local Area Connection* N". Only phones on the laptop's own hotspot can use it.
  if (address.startsWith("192.168.137.") || /Local Area Connection\*|Bluetooth/i.test(name)) return 3;
  if (/wi-?fi|wlan|wireless|^en0$/i.test(name)) return 0; // Wi-Fi (Windows "Wi-Fi", Linux "wlan0"/"wlp2s0", Mac "en0")
  if (/ethernet|^eth\d|^en/i.test(name)) return 1;      // wired
  return 2;
}

/** @param {ReturnType<typeof import("node:os").networkInterfaces>} interfaces */
export function lanAddresses(interfaces) {
  const found = [];
  for (const [name, addrs] of Object.entries(interfaces)) {
    if (VIRTUAL.test(name)) continue;
    for (const a of addrs ?? []) {
      if (a.family === "IPv4" && !a.internal && PRIVATE_IPV4.test(a.address)) {
        found.push({ address: a.address, rank: rank(name, a.address) });
      }
    }
  }
  return found.sort((a, b) => a.rank - b.rank).map((f) => f.address);
}
