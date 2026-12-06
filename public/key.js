// License keys, made in the browser. The same format as license-core's key.rs:
// RCAL-XXXXX-XXXXX-XXXXX-XXXXX-XXXXX, Crockford base32, 120 random bits and a check character.
// The admin Worker is sent only hash() and hint(); the key itself never leaves this page.
// Also loaded by the local test (node), which checks these functions against the Rust ones.
"use strict";
(function (root) {
  const ALPHABET = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const utf8 = new TextEncoder();

  async function sha256(text) {
    return new Uint8Array(await root.crypto.subtle.digest("SHA-256", utf8.encode(text)));
  }

  // 15 bytes -> 24 characters, 5 bits each, most significant first.
  function encode(entropy) {
    if (!(entropy instanceof Uint8Array) || entropy.length !== 15) throw new Error("15 bytes of randomness are needed");
    let out = "", buffer = 0, bits = 0;
    for (const byte of entropy) {
      buffer = (buffer << 8) | byte;
      bits += 8;
      while (bits >= 5) {
        bits -= 5;
        out += ALPHABET[(buffer >> bits) & 31];
        buffer &= (1 << bits) - 1;
      }
    }
    return out;
  }

  async function fromEntropy(entropy) {
    const data = encode(entropy);
    const check = ALPHABET[(await sha256("rcalink-license/v1/key-check\n" + data))[0] >> 3];
    return "RCAL-" + (data + check).match(/.{5}/g).join("-");
  }

  async function generate() {
    const entropy = new Uint8Array(15);
    root.crypto.getRandomValues(entropy);
    try {
      return await fromEntropy(entropy);
    } finally {
      entropy.fill(0);
    }
  }

  // What the database stores: SHA-256 of the canonical key, hex.
  async function hash(key) {
    return Array.from(await sha256("rcalink-license/v1/key\n" + key), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function hint(key) {
    return key.slice(-4);
  }

  const api = { fromEntropy, generate, hash, hint };
  if (typeof module === "object" && module.exports) module.exports = api;
  else root.RcalKey = api;
})(typeof globalThis === "object" ? globalThis : this);
