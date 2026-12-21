// Draws build/icon.icns from build/icon.svg. Run it after changing the drawing: node scripts/icon.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright-core';

const build = resolve(import.meta.dirname, '../build');
const svg = readFileSync(join(build, 'icon.svg'), 'utf8');
const types = { 16: ['icp4'], 32: ['icp5', 'ic11'], 64: ['ic12'], 128: ['ic07'], 256: ['ic08', 'ic13'], 512: ['ic09', 'ic14'], 1024: ['ic10'] };

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
const parts = [];
for (const [size, names] of Object.entries(types)) {
  await page.setViewportSize({ width: Number(size), height: Number(size) });
  await page.setContent(`<style>body{margin:0}svg{display:block;width:100vw;height:100vh}</style>${svg}`);
  const png = await page.screenshot({ omitBackground: true });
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
