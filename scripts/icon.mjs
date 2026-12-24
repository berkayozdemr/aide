// Draws build/icon.icns for Macs and build/icon.ico for Windows from build/icon.svg. Run it after changing the drawing: node scripts/icon.mjs
// It uses Google Chrome, or the browser that CHROME names.
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const build = resolve(import.meta.dirname, '../build');
const svg = readFileSync(join(build, 'icon.svg'), 'utf8');
const types = { 16: ['icp4'], 24: [], 32: ['icp5', 'ic11'], 48: [], 64: ['ic12'], 128: ['ic07'], 256: ['ic08', 'ic13'], 512: ['ic09', 'ic14'], 1024: ['ic10'] };

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' });
const page = await browser.newPage();
const parts = [];
const forWindows = [];
const draw = async (size, picture) => {
  await page.setViewportSize({ width: size, height: size });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${picture}`);
  return page.screenshot({ omitBackground: true });
};
for (const [size, names] of Object.entries(types)) {
  const png = await draw(Number(size), svg);
  // 256 is the largest that Windows knows. An icon there fills its square, so the empty margin goes.
  if (Number(size) <= 256) forWindows.push([Number(size), await draw(Number(size), svg.replace(/viewBox="[^"]*"/, 'viewBox="100 100 824 824"'))]);
  for (const name of names) {
    const head = Buffer.alloc(8);
    head.write(name, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    parts.push(head, png);
  }
}
await browser.close();
const body = Buffer.concat(parts);
const head = Buffer.alloc(8);
head.write('icns', 0, 'ascii');
head.writeUInt32BE(body.length + 8, 4);
writeFileSync(join(build, 'icon.icns'), Buffer.concat([head, body]));

// First a list with the size of each picture and where it starts, then the pictures. A size of 256 is written as 0.
const list = Buffer.alloc(6 + 16 * forWindows.length);
list.writeUInt16LE(1, 2);
list.writeUInt16LE(forWindows.length, 4);
let start = list.length;
forWindows.forEach(([size, png], i) => {
  const at = 6 + 16 * i;
  list.writeUInt8(size % 256, at);
  list.writeUInt8(size % 256, at + 1);
  list.writeUInt16LE(1, at + 4);
  list.writeUInt16LE(32, at + 6);
  list.writeUInt32LE(png.length, at + 8);
  list.writeUInt32LE(start, at + 12);
  start += png.length;
});
writeFileSync(join(build, 'icon.ico'), Buffer.concat([list, ...forWindows.map(([, png]) => png)]));
