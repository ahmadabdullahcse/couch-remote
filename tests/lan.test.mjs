// Unit tests for the LAN address picker: the first address goes into the QR code.
import assert from "node:assert/strict";
import { test } from "node:test";
import { lanAddresses } from "../lan.mjs";

const v4 = (address, internal = false) => ({ address, family: "IPv4", internal, netmask: "255.255.255.0", mac: "", cidr: null });

test("Windows: Wi-Fi beats the laptop's own Mobile Hotspot", () => {
  const ips = lanAddresses({
    "Local Area Connection* 10": [v4("192.168.137.1")],
    "Wi-Fi": [v4("192.168.0.23")],
    "Loopback Pseudo-Interface 1": [v4("127.0.0.1", true)],
  });
  assert.deepEqual(ips, ["192.168.0.23", "192.168.137.1"]);
});

test("Windows: virtual adapters (Hyper-V, WSL, VirtualBox) are skipped", () => {
  const ips = lanAddresses({
    "vEthernet (WSL)": [v4("172.20.48.1")],
    "VirtualBox Host-Only Network": [v4("192.168.56.1")],
    Ethernet: [v4("10.0.0.5")],
  });
  assert.deepEqual(ips, ["10.0.0.5"]);
});

test("macOS: en0 first, Docker/VPN/AirDrop links skipped", () => {
  const ips = lanAddresses({
    lo0: [v4("127.0.0.1", true)],
    bridge100: [v4("192.168.64.1")],
    utun3: [v4("10.8.0.2")],
    awdl0: [],
    en0: [v4("192.168.0.149")],
  });
  assert.deepEqual(ips, ["192.168.0.149"]);
});

test("Linux: Wi-Fi before wired, docker0 skipped", () => {
  const ips = lanAddresses({
    docker0: [v4("172.17.0.1")],
    enp3s0: [v4("10.1.1.4")],
    wlp2s0: [v4("192.168.1.50")],
  });
  assert.deepEqual(ips, ["192.168.1.50", "10.1.1.4"]);
});

test("public, IPv6 and missing addresses are ignored", () => {
  const ips = lanAddresses({
    en0: [v4("8.8.8.8"), { address: "fe80::1", family: "IPv6", internal: false }],
    en1: undefined,
  });
  assert.deepEqual(ips, []);
});
