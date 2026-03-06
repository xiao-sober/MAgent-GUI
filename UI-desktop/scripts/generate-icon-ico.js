/**
 * Generate Windows `.ico` from `backend/resources/icon.png`.
 *
 * Why: Electron Forge / Squirrel expects `.ico` for Windows installer and app icon.
 *
 * Usage:
 *   node scripts/generate-icon-ico.js
 */

const fs = require('node:fs/promises');
const path = require('node:path');

let sharp;
try {
  // `sharp` is already in the workspace deps (directly or transitively).
  // We keep it as a runtime require to avoid hard failing at install time.
  sharp = require('sharp');
} catch (error) {
  console.error(
    '[gen-icon-ico] Missing dependency "sharp". Install workspace deps first.',
  );
  throw error;
}

function writeIco(images) {
  // ICO header: https://en.wikipedia.org/wiki/ICO_(file_format)
  // ICONDIR (6 bytes) + ICONDIRENTRY (16 bytes each) + image data blobs.
  const sorted = [...images].sort((a, b) => a.size - b.size);
  const count = sorted.length;

  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type: 1 = icon
  header.writeUInt16LE(count, 4);

  const entries = Buffer.alloc(count * 16);
  let offset = header.length + entries.length;

  for (let i = 0; i < count; i += 1) {
    const { size, png } = sorted[i];
    const entryOffset = i * 16;

    const wh = size === 256 ? 0 : size; // 0 means 256
    entries.writeUInt8(wh, entryOffset + 0); // width
    entries.writeUInt8(wh, entryOffset + 1); // height
    entries.writeUInt8(0, entryOffset + 2); // color count
    entries.writeUInt8(0, entryOffset + 3); // reserved
    entries.writeUInt16LE(1, entryOffset + 4); // planes
    entries.writeUInt16LE(32, entryOffset + 6); // bit count (best-effort)
    entries.writeUInt32LE(png.length, entryOffset + 8); // bytes in res
    entries.writeUInt32LE(offset, entryOffset + 12); // image offset

    offset += png.length;
  }

  return Buffer.concat([header, entries, ...sorted.map((x) => x.png)]);
}

async function main() {
  const repoRoot = path.resolve(__dirname, '..');
  const srcPng = path.join(repoRoot, 'backend', 'resources', 'icon.png');
  const destIco = path.join(repoRoot, 'backend', 'resources', 'icon.ico');

  const sizes = [16, 24, 32, 48, 64, 128, 256];

  const srcExists = await fs
    .access(srcPng)
    .then(() => true)
    .catch(() => false);
  if (!srcExists) {
    throw new Error(`Source icon not found: ${srcPng}`);
  }

  const images = [];
  for (const size of sizes) {
    // Use transparent background if source isn't square / has alpha. This is
    // safe even when the source has no alpha.
    const png = await sharp(srcPng)
      .resize(size, size, {
        fit: 'contain',
        background: { r: 0, g: 0, b: 0, alpha: 0 },
      })
      .png()
      .toBuffer();
    images.push({ size, png });
  }

  const ico = writeIco(images);
  await fs.writeFile(destIco, ico);

  console.log(
    `[gen-icon-ico] Wrote ${path.relative(repoRoot, destIco)} (${ico.length} bytes)`,
  );
}

main().catch((error) => {
  console.error('[gen-icon-ico] Failed:', error);
  process.exitCode = 1;
});

