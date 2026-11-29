// Focused E2E for the Dashboard transport: the YouTube-style progress bar and
// volume control that appear when a take or a layered mix plays. No account or
// audio files are needed because the demo takes render locally.
// Run: node frontend/scripts/testPlayer.mjs
import assert from 'node:assert/strict';
import {appendFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
import {createServer} from 'vite';

const logFile = process.env.PLAYER_LOG || '';
function note(text) {
  if (logFile) appendFileSync(logFile, `${text}\n`);
  console.log(text);
}

const root = fileURLToPath(new URL('../', import.meta.url));
let server, browser, failed = 0;
try {
  server = await createServer({root, logLevel: 'error', server: {host: '127.0.0.1', port: 0, hmr: false}});
  await server.listen();
  note('server ready');
  browser = await chromium.launch(process.env.BROWSER_PATH ? {executablePath: process.env.BROWSER_PATH} : {channel: 'chrome'});
  note('browser ready');
  const page = await browser.newPage({
    baseURL: `http://127.0.0.1:${server.httpServer.address().port}`,
    viewport: {width: 1280, height: 900},
  });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));

  await page.goto('/dashboard');
  await page.evaluate(() => {
    const takes = [
      {id: 'root-take', part: 'guitar', name: 'Root take', created: '2026-05-01T12:00:00Z'},
      {id: 'chorus-take', part: 'mix', name: 'Chorus branch', parent: 'root-take', created: '2026-05-02T12:00:00Z'},
      // Dashboard only lists projects with at least one recorded (non-demo) take.
      {id: 'recorded-take', name: 'Recorded take', created: '2026-05-03T12:00:00Z'},
    ];
    localStorage.setItem('swarhub:guest', JSON.stringify({projects: [{id: 'player-probe', title: 'Player probe', is_public: false, takes}]}));
  });
  await page.reload();
  await page.getByRole('heading', {name: 'Player probe'}).click();
  await page.getByRole('heading', {name: 'Player probe.', exact: true}).waitFor();
  note('project open');

  assert.equal(await page.getByRole('button', {name: 'Save master mix'}).count(), 0, 'Save master mix must be gone');
  assert.equal(await page.getByRole('button', {name: 'Sync now'}).count(), 0, 'Sync now must be gone');

  await page.getByRole('button', {name: 'Play full take'}).click();
  const bar = page.locator('.take-player');
  await bar.waitFor();
  note('solo bar visible');
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.max) > 0);
  await page.getByRole('button', {name: 'Pause playback'}).waitFor();
  const seek = page.getByRole('slider', {name: 'Seek'});
  const volume = page.getByRole('slider', {name: 'Volume'});
  assert.equal(await bar.locator('.player-line strong').innerText(), 'Root take');
  assert.match(await bar.locator('.player-time').innerText(), /^\d\d:\d\d \/ \d\d:\d\d$/);
  assert.ok(Number(await seek.getAttribute('max')) > 0, 'Seek must know the take duration');
  if (process.env.PLAYER_SHOTS) {
    await page.locator('.repository').screenshot({path: `${process.env.PLAYER_SHOTS}/player-solo.png`});
  }

  await seek.fill('5');
  assert.ok(Math.abs(Number(await seek.inputValue()) - 5) < 1.5, 'Seek must move the take');
  note('seek works');

  await volume.fill('0.35');
  await page.getByRole('button', {name: 'Mute playback'}).click();
  assert.equal(await page.getByRole('button', {name: 'Unmute playback'}).getAttribute('aria-pressed'), 'true');
  await page.getByRole('button', {name: 'Unmute playback'}).click();
  note('volume and mute work');

  if (await page.getByRole('button', {name: 'Resume playback'}).count()) {
    await page.getByRole('button', {name: 'Resume playback'}).click();
  }
  await page.getByRole('button', {name: 'Pause playback'}).click();
  await page.waitForTimeout(300);
  const paused = await bar.locator('.player-time').innerText();
  await page.waitForTimeout(700);
  assert.equal(await bar.locator('.player-time').innerText(), paused, 'Pause must stop the clock');
  await page.getByRole('button', {name: 'Resume playback'}).click();
  await page.waitForFunction(time => document.querySelector('.player-time')?.textContent !== time, paused);
  note('pause and resume work');

  await page.getByRole('button', {name: 'Stop playback'}).click();
  await bar.waitFor({state: 'detached'});
  note('close works');

  await page.getByText('Layer mixer', {exact: true}).click();
  await page.getByRole('checkbox', {name: 'Chorus branch'}).check();
  await page.getByRole('button', {name: 'Play layers'}).click();
  await bar.waitFor();
  assert.equal(await bar.locator('.player-line strong').innerText(), '2 layered takes');
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.max) > 0);
  note('layered bar visible');

  // A take stored in IndexedDB uses a temporary object URL. React StrictMode
  // remounts the player in development, so the URL must stay valid until stop.
  await page.goto('/dashboard');
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const request = indexedDB.open('swarhub-audio', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('takes');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    const rate = 8000, frames = rate * 2, bytes = frames * 2;
    const buffer = new ArrayBuffer(44 + bytes), view = new DataView(buffer);
    const tag = (position, text) => [...text].forEach((character, index) => view.setUint8(position + index, character.charCodeAt(0)));
    tag(0, 'RIFF'); view.setUint32(4, 36 + bytes, true); tag(8, 'WAVE'); tag(12, 'fmt ');
    view.setUint32(16, 16, true); view.setUint16(20, 1, true); view.setUint16(22, 1, true);
    view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
    view.setUint16(32, 2, true); view.setUint16(34, 16, true); tag(36, 'data'); view.setUint32(40, bytes, true);
    await new Promise((resolve, reject) => {
      const transaction = db.transaction('takes', 'readwrite');
      transaction.objectStore('takes').put({blob: new Blob([buffer], {type: 'audio/wav'})}, 'real-take');
      transaction.oncomplete = resolve;
      transaction.onerror = () => reject(transaction.error);
    });
    db.close();
    localStorage.setItem('swarhub:guest', JSON.stringify({projects: [{id: 'real-probe', title: 'Real probe', is_public: false, takes: [{id: 'real-take', name: 'Recorded take', created: '2026-05-04T12:00:00Z'}]}]}));
  });
  await page.reload();
  await page.getByRole('heading', {name: 'Real probe'}).click();
  await page.getByRole('button', {name: 'Play full take'}).click();
  await bar.waitFor();
  await page.getByRole('button', {name: 'Pause playback'}).waitFor();
  await page.waitForFunction(() => Number(document.querySelector('.player-seek')?.max) > 1);
  note('recorded take plays from IndexedDB');
  if (process.env.PLAYER_SHOTS) {
    await page.locator('.repository').screenshot({path: `${process.env.PLAYER_SHOTS}/player-mix.png`});
  }

  assert.deepEqual(errors, [], 'Uncaught page errors');
  note('PASS player progress, seek, pause, volume, mute and layered playback');
} catch (error) {
  failed++;
  note(`FAIL\n${error.stack}`);
} finally {
  try { await browser?.close(); } finally {
    try { await server?.close(); } finally { /* done */ }
  }
}
process.exit(failed ? 1 : 0);
