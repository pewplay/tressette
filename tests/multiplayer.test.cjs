// Automated multiplayer test (two simulated remote users, relay path).
// Run: node tests/multiplayer.test.cjs [--delay ms] [--jitter ms] [--duplicate 0..1] [--seed n]
// See tests/README.md.
// tressette online relay, finto Firebase semantica RTDB vera, diretto off.
const { chromium } = require('playwright');
const fs = require('fs'), path = require('path'), http = require('http');
const root = path.join(__dirname, '..');
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  let p = decodeURIComponent(req.url.split('?')[0]); if (p === '/') p = '/index.html';
  fs.readFile(path.join(root, p), (e, d) => { if (e) { res.writeHead(404); res.end(); } else { res.writeHead(200, { 'Content-Type': types[path.extname(p)] || 'text/plain' }); res.end(d); } });
});
const sleep = ms => new Promise(r => setTimeout(r, ms));
const logs = [];
(async () => {
  await new Promise(r => server.listen(0, r));
  const url = 'http://127.0.0.1:' + server.address().port + '/index.html';
  const browser = await chromium.launch();
  const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 }, reducedMotion: 'reduce' });
  const fake = fs.readFileSync(path.join(__dirname, 'fake-firebase.js'), 'utf8');
  await ctx.addInitScript(() => { delete window.RTCPeerConnection; try { localStorage.setItem('tressette:target', '0'); } catch (e) {} });
  const __arg=(n,d)=>{const i=process.argv.indexOf('--'+n);return i>=0?+process.argv[i+1]:d;};
  await ctx.addInitScript(o=>{window.__FAKE_FB__=o;},{delay:__arg('delay',0),jitter:__arg('jitter',0),duplicate:__arg('duplicate',0),seed:__arg('seed',12345)});
  await ctx.route('https://www.gstatic.com/firebasejs/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', headers: { 'Access-Control-Allow-Origin': '*' }, body: fake }));
  async function mkPage(name) {
    const p = await ctx.newPage();
    p.on('console', m => { if ((m.type() === 'error' || m.type() === 'warning') && !/AudioContext/.test(m.text())) logs.push(name + ' console.' + m.type() + ': ' + m.text()); });
    p.on('pageerror', e => logs.push(name + ' PAGEERROR: ' + e.message + (e.stack ? ' | ' + e.stack.split('\n').slice(0, 3).join(' ') : '')));
    await p.goto(url);
    return p;
  }
  const host = await mkPage('HOST'), guest = await mkPage('GUEST');
  const pages = [host, guest];
  await sleep(500);
  await host.click('#btn-online');
  await host.waitForSelector('.ppl-btn.primary', { timeout: 20000 });
  await host.click('.ppl-btn.primary');
  await host.waitForSelector('.ppl-code', { timeout: 30000 });
  const code = (await host.$eval('.ppl-code', e => e.textContent)).trim();
  console.log('CODE', code);
  await guest.click('#btn-online');
  await guest.waitForSelector('.ppl-box .ppl-btn', { timeout: 20000 });
  const btns = await guest.$$('.ppl-box .ppl-btn');
  await btns[1].click();
  await guest.fill('.ppl-input', code);
  await guest.keyboard.press('Enter');
  await sleep(3500);
  const info = async p => p.evaluate(() => ({
    result: document.getElementById('result').textContent,
    turn: document.getElementById('hud-turn').textContent,
    score: document.getElementById('hud-score').textContent,
    deck: document.getElementById('hud-deck').textContent,
    overlay: !document.getElementById('overlay').classList.contains('hidden'),
    ovTitle: document.getElementById('ov-title').textContent,
    ovText: document.getElementById('ov-text').textContent.replace(/\n/g, ' '),
    primary: document.getElementById('ov-primary').textContent,
    aria: document.getElementById('game').getAttribute('aria-label'),
  }));
  const show = async label => console.log(label, 'HOST', JSON.stringify(await info(host)), 'GUEST', JSON.stringify(await info(guest)));
  await show('join');

  async function playMatch(label) {
    let plays = 0, hands = 0;
    for (let step = 0; step < 400; step++) {
      let actor = -1, over = false, nextHand = false;
      for (let i = 0; i < 40; i++) {
        const h = await info(host), g = await info(guest);
        if (h.overlay && g.overlay && /Play again/.test(h.primary)) { over = true; break; }
        if (h.overlay && /Next hand/.test(h.primary)) { nextHand = true; break; }
        if (/your turn/.test(h.turn) && !h.overlay) actor = 0;
        else if (/your turn/.test(g.turn) && !g.overlay) actor = 1;
        if (actor >= 0) break;
        await sleep(300);
      }
      if (over) { await show(label + ' over'); console.log(label, 'plays', plays, 'hands', hands + 1); return true; }
      if (nextHand) {
        hands++;
        console.log(label, 'hand', hands, 'done, plays', plays);
        await host.click('#ov-primary');
        await sleep(1500);
        continue;
      }
      if (actor < 0) { await show(label + ' STUCK'); console.log(label, 'plays so far', plays); return false; }
      // prova le carte finche' una legale viene giocata (turno cambia o mano finisce)
      await pages[actor].evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      const beforeTurn = (await info(pages[actor])).turn;
      let played = false;
      for (const k of ['1','2','3','4','5','6','7','8','9','0']) {
        await pages[actor].keyboard.press(k);
        await sleep(350);
        const now = await info(pages[actor]);
        if (now.turn !== beforeTurn || now.overlay) { played = true; break; }
      }
      if (!played) { await show(label + ' NO LEGAL KEY actor=' + actor); return false; }
      plays++;
      await sleep(700);
    }
    await show(label + ' end-loop');
    return false;
  }
  const ok1 = await playMatch('match1');
  console.log('match1 complete:', ok1);
  if (ok1) {
    const h = await info(host), g = await info(guest);
    console.log('final scores host/guest:', h.score, '|', g.score);
    await host.click('#ov-primary'); await sleep(800);
    await guest.click('#ov-primary'); await sleep(2500);
    await show('rematch');
    const ok2 = await playMatch('match2');
    console.log('match2 complete:', ok2);
    const h2 = await info(host), g2 = await info(guest);
    console.log('final2 scores host/guest:', h2.score, '|', g2.score);
  }
  console.log('--- ERROR LOGS (' + logs.length + ') ---');
  logs.slice(0, 20).forEach(l => console.log(l));
  await browser.close(); server.close();
  process.exit(logs.length ? 2 : 0);
})().catch(e => { console.error('SCRIPT FAIL', e.message); logs.slice(0, 20).forEach(l => console.log(l)); process.exit(1); });
