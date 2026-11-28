// The two secrets of a pull request's Preview (.github/workflows/preview.yml):
// the site's key and the secret of its cookies, as wrangler's --secrets-file
// reads them (JSON).
//
//   PREVIEW_NAME=pr-12 PREVIEW_SEED=… node scripts/preview-secrets.ts out.json
//
// Both are derived from the seed and the Preview's name, so that a Preview
// keeps its key from one push to the next: a server remembers the document
// that publishes the public half for up to an hour, and a new key at each
// push would be refused until then. Nothing of production is involved: a
// Preview has its own address, hence its own `client_id` and its own key.
import { createECDH, hkdfSync } from "node:crypto";
import { writeFileSync } from "node:fs";

const b64 = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/** The secrets of the Preview `name`, from `seed`. */
export function previewSecrets(
  name: string,
  seed: string,
): { CLIENT_KEY: string; SESSION_SECRET: string } {
  const derive = (purpose: string, length: number) =>
    Buffer.from(
      hkdfSync(
        "sha256",
        seed,
        "brigid-demo-preview",
        `${name}:${purpose}`,
        length,
      ),
    );
  const ecdh = createECDH("prime256v1");
  // 32 random-looking bytes are a valid P-256 private key but for about one
  // value in 2^32; the counter is there for that one.
  for (let counter = 0; ; counter++) {
    try {
      ecdh.setPrivateKey(derive(`client-key:${counter}`, 32));
      break;
    } catch {
      if (counter > 8) throw new Error("no P-256 key could be derived");
    }
  }
  const point = ecdh.getPublicKey(); // 0x04, x (32 bytes), y (32 bytes)
  return {
    CLIENT_KEY: JSON.stringify({
      kty: "EC",
      crv: "P-256",
      d: b64(ecdh.getPrivateKey()),
      x: b64(point.subarray(1, 33)),
      y: b64(point.subarray(33, 65)),
      kid: `preview-${name}`,
    }),
    SESSION_SECRET: b64(derive("session-secret", 48)),
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { PREVIEW_NAME: name, PREVIEW_SEED: seed } = process.env;
  const [out] = process.argv.slice(2);
  if (!name || !seed || !out) {
    console.error(
      "usage: PREVIEW_NAME=… PREVIEW_SEED=… preview-secrets.ts <file>",
    );
    process.exit(2);
  }
  writeFileSync(out, JSON.stringify(previewSecrets(name, seed)), {
    mode: 0o600,
  });
}
