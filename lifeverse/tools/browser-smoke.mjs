#!/usr/bin/env node
/**
 * Real-browser smoke test: boots Lifeverse in headless Chromium (with WebGL 2 via SwiftShader), creates a
 * character, waits for the island to load and takes screenshots on the way. Fails on any page error or if
 * the HUD never appears. Works for desktop and emulated phones.
 *
 *   node tools/browser-smoke.mjs [url] [device]
 *   node tools/browser-smoke.mjs http://localhost:5173/ "iPhone 13"
 *
 * Needs `puppeteer-core` and either CHROME_PATH pointing at a Chromium binary or `@sparticuz/chromium`
 * (a self-contained Chromium from npm; on non-Amazon Linux we also unpack its bundled NSS libraries).
 * Screenshots land in artifacts/browser/.
 */
import { mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const url = process.argv[2] ?? 'http://localhost:5173/';
const deviceName = process.argv[3] ?? '';
const outDir = join(process.cwd(), 'artifacts', 'browser'); mkdirSync(outDir, { recursive: true });

const puppeteer = await import('puppeteer-core');
let exe = process.env.CHROME_PATH ?? '';
let extraArgs = [];
if (!exe) {
  const chromium = (await import('@sparticuz/chromium')).default;
  exe = await chromium.executablePath(); extraArgs = chromium.args;
  const libDir = join('/tmp', 'al2023', 'lib');
  if (!existsSync(join(libDir, 'libnss3.so'))) { // the NSS libs are only auto-extracted on Amazon Linux
    const lambdafs = await import(join(require.resolve('@sparticuz/chromium'), '..', 'lambdafs.js'));
    await lambdafs.inflate(join(require.resolve('@sparticuz/chromium'), '..', '..', 'bin', 'al2023.tar.br'));
  }
  process.env.LD_LIBRARY_PATH = libDir + (process.env.LD_LIBRARY_PATH ? ':' + process.env.LD_LIBRARY_PATH : '');
  process.env.FONTCONFIG_PATH ??= '/tmp/fonts';
}
const browser = await puppeteer.launch({ executablePath: exe, env: process.env, headless: true, args: [...extraArgs, '--ignore-gpu-blocklist', '--enable-unsafe-swiftshader', '--window-size=1280,720'], defaultViewport: { width: 1280, height: 720 } });
const page = await browser.newPage();
if (deviceName) { const dev = puppeteer.KnownDevices[deviceName]; if (!dev) throw new Error(`unknown device ${deviceName}`); await page.emulate(dev); }
const t0 = Date.now(); const ts = () => ((Date.now() - t0) / 1000).toFixed(1).padStart(5) + 's';
const errors = [];
page.on('console', (m) => { const t = m.text(); if (/\[vite\]/.test(t)) return; if (m.type() === 'error') errors.push(t); console.log(ts(), `[${m.type()}]`, t.slice(0, 400)); });
page.on('pageerror', (e) => { errors.push(e.message); console.log(ts(), '[pageerror]', e.message, (e.stack ?? '').split('\n').slice(1, 4).join(' | ')); });
page.on('requestfailed', (r) => { errors.push(`request failed ${r.url()}`); console.log(ts(), '[requestfailed]', r.url(), r.failure()?.errorText); });
page.on('response', (r) => { if (r.status() >= 400) { errors.push(`HTTP ${r.status()} ${r.url()}`); console.log(ts(), '[http]', r.status(), r.url()); } });
const slug = (deviceName || 'desktop').replace(/\W+/g, '-').toLowerCase();
const shot = async (name) => { const file = join(outDir, `${slug}-${name}.png`); await page.screenshot({ path: file }); console.log(ts(), 'screenshot', file); };
const state = () => page.evaluate(() => ({ boot: !!document.getElementById('boot'), status: document.getElementById('boot-status')?.textContent ?? null, error: document.querySelector('.boot-error')?.textContent?.slice(0, 400) ?? null, hud: !!document.querySelector('.hud'), customizer: !!document.querySelector('.customizer') }));

await page.goto(url, { waitUntil: 'load', timeout: 60000 });
const gl = await page.evaluate(() => { const c = document.createElement('canvas'); const g = c.getContext('webgl2'); if (!g) return null; const d = g.getExtension('WEBGL_debug_renderer_info'); return d ? g.getParameter(d.UNMASKED_RENDERER_WEBGL) : g.getParameter(g.RENDERER); });
console.log(ts(), 'WebGL 2:', gl ?? 'NOT AVAILABLE');
await page.waitForSelector('#boot button', { timeout: 30000 }); await shot('1-menu');
await page.evaluate(() => { const b = [...document.querySelectorAll('#boot button')].find((x) => /new life/i.test(x.textContent)); b.click(); });
await page.waitForSelector('.customizer', { timeout: 20000 }); await new Promise((r) => setTimeout(r, 1500)); await shot('2-customizer');
await page.evaluate(() => { const b = [...document.querySelectorAll('.customizer button')].find((x) => /^done$/i.test(x.textContent.trim())); b.click(); });
let st = await state(); const tLoad = Date.now();
while (Date.now() - tLoad < 120000) { st = await state(); if (st.error || (!st.boot && st.hud)) break; await new Promise((r) => setTimeout(r, 1000)); }
console.log(ts(), 'after load', JSON.stringify(st), `loaded in ${((Date.now() - tLoad) / 1000).toFixed(1)} s`);
await new Promise((r) => setTimeout(r, 4000)); await shot('3-game');
const info = await page.evaluate(() => { const g = window.lifeverse; if (!g) return null; return { player: { x: +g.player.position.x.toFixed(1), y: +g.player.position.y.toFixed(1), z: +g.player.position.z.toFixed(1), mode: g.player.mode }, systems: g.systems.map((s) => s.name), pendingChunks: g.terrainStreamer.pendingCount, fps: g.fps ?? null }; });
console.log(ts(), 'game', JSON.stringify(info));
// walk forward a few seconds to make sure the loop runs and the player can move
await page.keyboard.down('KeyW'); await new Promise((r) => setTimeout(r, 5000)); await page.keyboard.up('KeyW'); await shot('4-walked');
const after = await page.evaluate(() => { const g = window.lifeverse; return g ? { x: +g.player.position.x.toFixed(1), z: +g.player.position.z.toFixed(1), mode: g.player.mode } : null; });
const moved = info && after ? Math.hypot(after.x - info.player.x, after.z - info.player.z) : 0;
console.log(ts(), 'walked', moved.toFixed(1), 'm', JSON.stringify(after));
// overlays must take REAL pointer input (hit-testing applies — element.click() would not catch a pointer-events regression):
// open the phone, press an app with the mouse/finger, close it with the ✕.
const touch = !!deviceName;
const centre = (sel, re) => page.evaluate((sel, src) => { const rx = src ? new RegExp(src, 'i') : null; const b = [...document.querySelectorAll(sel)].find((x) => !rx || rx.test(x.textContent.trim())); if (!b) return null; const r = b.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; }, sel, re ?? '');
const press = async (sel, re) => { const c = await centre(sel, re); if (!c) return false; if (touch) await page.touchscreen.tap(c.x, c.y); else await page.mouse.click(c.x, c.y); return true; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (touch) await press('#ui-root .tbtn', '^phone$'); else await page.keyboard.press('KeyP');
await wait(800);
const phoneOpened = !!(await page.$('.phone'));
await press('.phone .app', 'bank'); await wait(500);
const phoneTitle = await page.evaluate(() => document.querySelector('.phone .ptitle')?.textContent ?? null);
await press('.phone .pbar button'); await wait(500);
const phoneClosed = !(await page.$('.phone'));
const uiOk = phoneOpened && phoneTitle === 'Bank' && phoneClosed;
console.log(ts(), 'phone (real pointer):', JSON.stringify({ opened: phoneOpened, titleAfterBank: phoneTitle, closed: phoneClosed }));
await browser.close();
const ok = !st.error && st.hud && errors.length === 0 && moved > 0.25 && uiOk;
console.log(ok ? 'SMOKE OK' : `SMOKE FAILED (${st.error ? 'boot error; ' : ''}${errors.length} console/network errors; moved ${moved.toFixed(1)} m${uiOk ? '' : '; phone buttons ignored the pointer'})`);
process.exit(ok ? 0 : 1);
