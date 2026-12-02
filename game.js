// ================================================================
//  TRESSETTE — PewPlay
//  @bg #3a1a12
//  @accent #d9a441
//  @files art.js itcards.js
//  Tressette a due contro la CPU con le carte italiane. Si risponde
//  al seme, prende la carta più forte del seme di uscita (3, 2, asso,
//  re, cavallo, fante, 7, 6, 5, 4). Dopo ogni presa si pesca dal mazzo.
//  Asso = 1 punto, 3/2/figure = 1/3, ultima presa = 1. Partita a 21.
// ================================================================
(function () {
  'use strict';
  const { clamp, sfx, store, lerp, rand } = PP;
  const A = PP.art, IC = window.ItCards;
  const GAME_ID = 'tressette';
  const TARGETS = [11, 21, 31];
  const LEVELS = ['Easy', 'Normal', 'Expert'];
  const STRENGTH = { 3: 10, 2: 9, 1: 8, 10: 7, 9: 6, 8: 5, 7: 4, 6: 3, 5: 2, 4: 1 };
  const thirds = c => (c.v === 1 ? 3 : [2, 3, 8, 9, 10].includes(c.v) ? 1 : 0); // in terzi di punto

  let target = 1, level = 1, frozen = false;
  let G = null, geo = {}, BTN = [], handRects = [];

  function newHand() {
    const d = PP.shuffle(IC.deck());
    G.hands = [d.splice(0, 10), d.splice(0, 10)]; G.stock = d; G.trick = []; G.taken = [[], []]; G.lead = G.firstLead; G.turn = G.lead;
    G.firstLead = 1 - G.firstLead; G.phase = 'play'; G.cpuT = 1; G.lastDrawn = [null, null]; G.handEnd = null; G.seen = [];
    sortHand();
  }
  function newGame() { G = { score: [0, 0], firstLead: Math.random() < 0.5 ? 0 : 1, msg: '', msgT: 0, hands: [[], []], stock: [], trick: [], taken: [[], []], handNo: 0 }; newHand(); }
  function prep() { newGame(); }
  function start() { prep(); store.set('played', store.get('played', 0) + 1); }
  function say(t, c = '#fff', d = 1.4) { G.msg = t; G.msgT = d; G.msgCol = c; }
  function sortHand() { G.hands[0].sort((a, b) => a.s - b.s || STRENGTH[b.v] - STRENGTH[a.v]); }

  const legal = (who, c) => { if (G.trick.length !== 1) return true; const led = G.trick[0].c.s; return c.s === led || !G.hands[who].some(x => x.s === led); };
  function play(who, c) {
    if (G.turn !== who || G.phase !== 'play' || !legal(who, c)) return false;
    const h = G.hands[who]; h.splice(h.indexOf(c), 1);
    G.trick.push({ who, c, t: 0 }); G.seen.push(c);
    sfx.noise(0.05, 0.06, 2200);
    if (G.trick.length === 2) { G.phase = 'resolve'; G.resolveT = 1.1; }
    else { G.turn = 1 - who; G.cpuT = 0.9; }
    return true;
  }
  function winnerOf(t) { const [a, b] = t; return b.c.s === a.c.s && STRENGTH[b.c.v] > STRENGTH[a.c.v] ? b.who : a.who; }
  function resolveTrick() {
    const w = winnerOf(G.trick);
    G.taken[w].push(...G.trick.map(t => t.c)); G.lastWinner = w;
    const pts = G.trick.reduce((s, t) => s + thirds(t.c), 0);
    if (pts >= 3) say(w === 0 ? `You take ${fmt(pts)}` : `CPU takes ${fmt(pts)}`, w === 0 ? '#ffe08a' : '#ffb0a0', 1);
    G.trick = []; sfx.tone(w === 0 ? 660 : 330, 0.08, 'triangle', 0.08);
    // pesca: prima chi ha preso; le carte pescate sono mostrate a entrambi
    if (G.stock.length) { const a = G.stock.pop(), b = G.stock.pop(); G.hands[w].push(a); G.hands[1 - w].push(b); G.lastDrawn[w] = a; G.lastDrawn[1 - w] = b; G.showDraw = 1.6; sortHand(); }
    if (!G.hands[0].length && !G.hands[1].length) return endHand();
    G.lead = w; G.turn = w; G.phase = 'play'; G.cpuT = 1.0;
  }
  const fmt = t => { const i = Math.floor(t / 3), r = t % 3; return r ? `${i ? i + ' ' : ''}${r}/3` : `${i}`; };
  function endHand() {
    const p = [0, 1].map(k => Math.floor(G.taken[k].reduce((s, c) => s + thirds(c), 0) / 3) + (G.lastWinner === k ? 1 : 0));
    G.score[0] += p[0]; G.score[1] += p[1]; G.handNo++;
    G.handEnd = { p }; G.phase = 'end';
    p[0] > p[1] ? sfx.win() : sfx.lose();
  }
  function nextHand() {
    const t = TARGETS[target];
    if ((G.score[0] >= t || G.score[1] >= t) && G.score[0] !== G.score[1]) return finish();
    newHand();
  }
  function finish() {
    G.over = true; const won = G.score[0] > G.score[1];
    if (won) store.set('wins', store.get('wins', 0) + 1);
    PP.game.overDelay = 200;
    PP.result({ title: won ? 'You win the game!' : 'The CPU wins', score: `${G.score[0]}–${G.score[1]}`, label: 'final score', record: false, stats: [{ label: 'Hands', value: G.handNo }, { label: 'Target', value: TARGETS[target] }] });
  }

  // ── CPU ─────────────────────────────────────────
  function cpuMove() {
    const h = G.hands[1], opts = h.filter(c => legal(1, c));
    let pick;
    if (level === 0) pick = PP.pick(opts);
    else if (G.trick.length === 1) {
      const lead = G.trick[0].c, wins = opts.filter(c => c.s === lead.s && STRENGTH[c.v] > STRENGTH[lead.v]).sort((a, b) => STRENGTH[a.v] - STRENGTH[b.v]);
      const value = thirds(lead);
      if (wins.length && (value > 0 || thirds(wins[0]) > 0 || G.stock.length < 4)) pick = wins[0];
      else if (opts[0].s !== lead.s && level === 2) pick = opts.slice().sort((a, b) => thirds(b) - thirds(a) || STRENGTH[a.v] - STRENGTH[b.v])[0]; // sullo scarto dà punti se tanto non può rispondere… ma solo se non serve
      else pick = opts.slice().sort((a, b) => thirds(a) - thirds(b) || STRENGTH[a.v] - STRENGTH[b.v])[0];
      if (opts[0].s !== lead.s) pick = opts.slice().sort((a, b) => thirds(a) - thirds(b) || STRENGTH[a.v] - STRENGTH[b.v])[0];
    } else {
      // in uscita: gioca un 3 o un 2 "sicuro" se ha anche l'asso dello stesso seme, altrimenti una carta liscia
      const safe = opts.filter(c => (c.v === 3) || (c.v === 2 && (h.some(x => x.s === c.s && x.v === 3) || G.seen.some(x => x.s === c.s && x.v === 3))));
      if (safe.length && level === 2) pick = safe[0];
      else pick = opts.slice().sort((a, b) => thirds(a) - thirds(b) || STRENGTH[a.v] - STRENGTH[b.v] + (Math.random() - 0.5))[0];
    }
    play(1, pick);
  }
  function update(dt) {
    if (!G) return;
    G.msgT -= dt; for (const t of G.trick) t.t = Math.min(1, t.t + dt * 4); if (G.showDraw > 0) G.showDraw -= dt;
    if (frozen || G.over) return;
    if (G.phase === 'resolve') { G.resolveT -= dt; if (G.resolveT <= 0) resolveTrick(); return; }
    if (G.phase === 'play' && G.turn === 1) { G.cpuT -= dt; if (G.cpuT <= 0) cpuMove(); }
  }

  // ── DISEGNO ─────────────────────────────────────
  function layout() {
    const W = PP.W, H = PP.H, port = H > W;
    const cw = port ? Math.min(W / 4.4, H / 7.5) : Math.min(W / 9, H / 4.6, 120), ch = cw * 1.62;
    geo = { W, H, port, cw, ch, handY: H - ch - 16, cpuY: port ? 134 : 16, cx: W / 2, cy: H / 2 - 10 };
  }
  function table(ctx) {
    const { W, H } = geo;
    // tavolo da osteria: legno scuro e tovaglia a quadri ai bordi
    ctx.fillStyle = '#4a2416'; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = A.pat(ctx, 'wood', { color: '#6a3820', scale: 1, rings: 0.25, warp: 0.4 }); ctx.fillRect(0, 0, W, H);
    const cw = Math.min(W * 0.62, 640), chh = Math.min(H * 0.44, 340), x = W / 2 - cw / 2, y = geo.cy - chh / 2;
    ctx.save(); ctx.translate(W / 2, geo.cy); ctx.rotate(-0.03);
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 20; ctx.shadowOffsetY = 8; ctx.fillStyle = '#f4ede0'; ctx.fillRect(-cw / 2, -chh / 2, cw, chh); ctx.shadowColor = 'transparent';
    const q = Math.max(14, cw / 22);
    for (let i = 0; i * q < cw; i++) for (let j = 0; j * q < chh; j++) { if ((i + j) % 2) { ctx.fillStyle = 'rgba(190,40,40,.55)'; ctx.fillRect(-cw / 2 + i * q, -chh / 2 + j * q, q, q); } else if (i % 2 && j % 2) { ctx.fillStyle = 'rgba(190,40,40,.85)'; ctx.fillRect(-cw / 2 + i * q, -chh / 2 + j * q, q, q); } }
    ctx.fillStyle = A.pat(ctx, 'paper', { color: '#f0e8d8', scale: 0.8 }); ctx.globalAlpha = 0.35; ctx.fillRect(-cw / 2, -chh / 2, cw, chh); ctx.globalAlpha = 1;
    ctx.restore(); void x; void y;
    A.vignette(ctx, W, H, 0.55);
  }
  function draw(ctx, W, H) {
    if (!G) prep();
    layout(); table(ctx);
    const { cw, ch } = geo;
    // mazzo (con l'ultima carta pescabile in vista sotto)
    const sx = geo.port ? W - cw * 0.8 - 14 : W - cw - 30, sy = geo.cy - ch / 2;
    for (let k = Math.min(4, Math.ceil(G.stock.length / 5)) - 1; k >= 0; k--) IC.back(ctx, sx - k * 1.5, sy - k * 1.5, cw * 0.8, ch * 0.8, '#7a1e1e');
    if (G.stock.length) PP.text(`${G.stock.length}`, sx + cw * 0.4, sy + ch * 0.8 + 14, 12, 'rgba(255,240,220,.7)', 'center', 800);
    // mano della CPU
    const n1 = G.hands[1].length, s1 = Math.min(cw * 0.45, (W - 140) / Math.max(1, n1));
    G.hands[1].forEach((c, i) => IC.back(ctx, W / 2 - (n1 - 1) * s1 / 2 - cw * 0.35 + i * s1, geo.cpuY, cw * 0.7, ch * 0.7, '#7a1e1e'));
    // presa in corso
    G.trick.forEach((t, k) => {
      const e = PP.easeOut(t.t), from = t.who === 0 ? { x: W / 2, y: geo.handY } : { x: W / 2, y: geo.cpuY };
      const tx = W / 2 - cw / 2 + (k ? cw * 0.35 : -cw * 0.35), ty = geo.cy - ch / 2 + (t.who === 0 ? ch * 0.1 : -ch * 0.1);
      ctx.save(); ctx.translate(lerp(from.x - cw / 2, tx, e) + cw / 2, lerp(from.y, ty, e) + ch / 2); ctx.rotate((k ? 0.08 : -0.06) * e);
      ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4; IC.face(ctx, -cw / 2, -ch / 2, cw, ch, t.c); ctx.restore();
    });
    // carte appena pescate, mostrate a entrambi
    if (G.showDraw > 0 && G.lastDrawn[1]) { ctx.globalAlpha = clamp(G.showDraw * 2, 0, 1); PP.text('CPU drew', sx + cw * 0.4, sy - ch * 0.62 - 12, 11, '#ffe8c8', 'center', 800); IC.face(ctx, sx, sy - ch * 0.62, cw * 0.55, ch * 0.55, G.lastDrawn[1]); ctx.globalAlpha = 1; }
    // mano del giocatore
    const h = G.hands[0], n = h.length, step = Math.min(cw * 0.92, (W - 24 - cw) / Math.max(1, n - 1)), x0 = W / 2 - ((n - 1) * step + cw) / 2;
    handRects = [];
    const my = G.turn === 0 && G.phase === 'play';
    h.forEach((c, i) => {
      const ok = my && legal(0, c), y = geo.handY - (ok && G.hover === c ? 14 : 0) - (G.showDraw > 0 && c === G.lastDrawn[0] ? 10 : 0);
      IC.face(ctx, x0 + i * step, y, cw, ch, c, G.showDraw > 0 && c === G.lastDrawn[0]);
      if (my && !ok) { ctx.fillStyle = 'rgba(30,15,5,.38)'; ctx.beginPath(); ctx.roundRect(x0 + i * step, y, cw, ch, cw * 0.08); ctx.fill(); }
      handRects.push({ c, x: x0 + i * step, y, w: i < n - 1 ? step : cw, h: ch });
    });
    // punteggi
    const cur = [0, 1].map(k => G.taken[k].reduce((s, c) => s + thirds(c), 0));
    A.panel(ctx, 12, geo.port ? 10 : H / 2 - 56, 128, 112, 12, '#2a120a', { depth: 3 });
    const py = geo.port ? 10 : H / 2 - 56;
    PP.text('You', 26, py + 24, 13, '#fff', 'left', 800); PP.text(`${G.score[0]}`, 126, py + 24, 18, '#ffd98a', 'right', 900);
    PP.text('CPU', 26, py + 50, 13, '#fff', 'left', 800); PP.text(`${G.score[1]}`, 126, py + 50, 18, '#ffd98a', 'right', 900);
    PP.text(`this hand ${fmt(cur[0])} · ${fmt(cur[1])}`, 76, py + 76, 10, 'rgba(255,240,220,.6)', 'center', 700);
    PP.text(`to ${TARGETS[target]}`, 76, py + 94, 10, 'rgba(255,240,220,.5)', 'center', 700);
    if (geo.port) void 0;
    BTN = [];
    if (G.phase === 'end') {
      const e = G.handEnd, bx = W / 2, by = geo.cy;
      A.panel(ctx, bx - 160, by - 60, 320, 120, 16, '#2a120a', { depth: 4 });
      PP.text(`Hand: you ${e.p[0]} · CPU ${e.p[1]}`, bx, by - 30, 19, '#ffe8c8', 'center', 900);
      PP.text(`Last trick: ${G.lastWinner === 0 ? 'you' : 'CPU'} (+1)`, bx, by - 6, 12, 'rgba(255,240,220,.7)', 'center', 700);
      if (!frozen) { const r = A.button(ctx, bx - 70, by + 14, 140, 40, 'Next hand', { primary: true, color: '#d9a441' }); BTN.push({ ...r, a: 'next' }); }
    } else {
      const info = G.turn === 0 && G.phase === 'play' ? (G.trick.length ? 'Follow suit if you can' : 'Your lead') : G.phase === 'play' ? 'CPU is playing…' : '';
      if (info) { ctx.font = `800 13px ${PP.FONT}`; const tw = ctx.measureText(info).width + 24; ctx.fillStyle = 'rgba(40,18,8,.8)'; ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2, geo.handY - 36, tw, 26, 13); ctx.fill(); PP.text(info, W / 2, geo.handY - 22, 13, 'rgba(255,240,220,.95)', 'center', 800); }
    }
    if (G.msgT > 0) { ctx.globalAlpha = clamp(G.msgT * 2, 0, 1); PP.text(G.msg, W / 2, geo.cy + ch * 0.75, 17, G.msgCol, 'center', 900); ctx.globalAlpha = 1; }
  }

  // ── INPUT ───────────────────────────────────────
  const inside = (p, r) => p.x >= r.x && p.x <= r.x + r.w && p.y >= r.y && p.y <= r.y + r.h;
  function pointerDown(p) {
    if (!G || G.over || frozen) return;
    for (const b of BTN) if (A.hit(p, b) && b.a === 'next') return nextHand();
    for (let i = handRects.length - 1; i >= 0; i--) if (inside(p, handRects[i])) { const c = handRects[i].c; if (!play(0, c) && G.turn === 0 && G.phase === 'play') { say('You must follow suit', '#ffd0a0'); sfx.tone(160, 0.08, 'square', 0.04); } return; }
  }
  function pointerMove(p) { if (G) G.hover = (handRects.slice().reverse().find(r => inside(p, r)) || {}).c; }
  function keyDown(code) {
    if (!G) return;
    if (/^Digit[0-9]$/.test(code)) { const i = (+code.slice(5) + 9) % 10, c = G.hands[0][i]; if (c) play(0, c); }
    if ((code === 'Enter' || code === 'Space') && G.phase === 'end') nextHand();
  }

  function demo(n) {
    start(); frozen = true;
    if (n === 1) { G.turn = 0; G.trick = [{ who: 1, c: { v: 1, s: 2 }, t: 1 }]; G.hands[0] = [{ v: 3, s: 2 }, { v: 2, s: 0 }, { v: 10, s: 2 }, { v: 7, s: 1 }, { v: 4, s: 3 }, { v: 9, s: 0 }, { v: 5, s: 2 }, { v: 1, s: 1 }, { v: 8, s: 3 }]; sortHand(); G.score = [9, 7]; G.taken[0] = [{ v: 2, s: 1 }, { v: 9, s: 1 }, { v: 1, s: 0 }, { v: 4, s: 0 }]; G.stock.length = 12; }
    else if (n === 2) { G.trick = [{ who: 0, c: { v: 10, s: 1 }, t: 1 }, { who: 1, c: { v: 3, s: 1 }, t: 1 }]; G.phase = 'resolve'; G.score = [14, 16]; G.msg = 'CPU takes 2/3'; G.msgT = 99; G.msgCol = '#ffb0a0'; G.showDraw = 99; G.lastDrawn = [G.hands[0][3], { v: 1, s: 3 }]; }
    else { G.hands = [[], []]; G.stock = []; G.taken = [new Array(22).fill(0).map((_, i) => ({ v: [1, 3, 2, 8, 9, 10, 4, 5][i % 8], s: i % 4 })), []]; G.lastWinner = 0; G.handEnd = { p: [7, 4] }; G.phase = 'end'; G.score = [20, 13]; }
  }
  function icon(c, S) {
    c.fillStyle = '#6a3820'; c.fillRect(0, 0, S, S); c.fillStyle = A.pat(c, 'wood', { color: '#6a3820', scale: 0.7 }); c.fillRect(0, 0, S, S);
    const w = S * 0.38, h = w * 1.62;
    [[3, 0, -0.2], [2, 1, 0], [1, 2, 0.2]].forEach(([v, s, r], i) => { c.save(); c.translate(S * (0.3 + i * 0.2), S * 0.55); c.rotate(r); IC.face(c, -w / 2, -h / 2, w, h, { v, s }); c.restore(); });
  }

  PP.run({
    id: GAME_ID,
    title: 'Tressette',
    intro: 'The classic Italian trick-taking game for two, with a 40-card Italian deck.\nFollow suit, win the tricks with Aces, Threes and Twos, and reach the target first.',
    stats: () => [{ label: 'Wins', value: store.get('wins', 0), hi: true }, { label: 'Games', value: store.get('played', 0) }],
    choices: () => [
      { label: 'Play to', style: 'cards', value: target, onChange: i => { target = i; PP.showMain(); }, options: [{ label: '11 points', desc: 'Roughly one hand' }, { label: '21 points', desc: 'The usual game' }, { label: '31 points', desc: 'A long match' }] },
      { label: 'CPU', options: LEVELS, value: level, onChange: i => { level = i; PP.showMain(); }, descs: ['Plays almost at random', 'Takes points when it can', 'Remembers the threes and leads safely'] },
    ],
    playLabel: 'Deal',
    pauseText: () => `You ${G.score[0]} · CPU ${G.score[1]}`,
    init() { target = store.get('target', 1); level = store.get('level', 1); },
    start() { frozen = false; store.set('target', target); store.set('level', level); start(); },
    update, draw, pointerDown, pointerMove, keyDown, demo, icon,
  });
})();
