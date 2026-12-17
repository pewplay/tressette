/* Tressette by PewPlay — original PewPlay game, revised.
   The classic Italian trick-taking game for two with the 40-card
   Italian deck (cards drawn from code in itcards.js): ten cards each,
   follow suit if you can, the strongest card of the led suit takes
   the trick (3, 2, Ace, King, Knight, Jack, 7, 6, 5, 4), both players
   draw after each trick and the drawn cards are shown to both, Ace =
   1 point, 3/2/court cards = 1/3, last trick = 1, first to 11/21/31.
   Rules, card art, checked tablecloth and the Easy (random) / Normal
   computer players are kept from the original; Expert was rebuilt
   with card counting because the original Expert lost to Normal in
   simulation (it led its safe Threes away). Shell rebuilt on the
   common PewPlay UI with vs Computer (3 levels), 2 players on one
   device (pass-the-device, hands hidden) and Online (common lobby,
   host arbitrates).
   Tressette is turn-based, so there is no pewplay-net.js / latency
   rule 4a: the host holds the stock and both hands, the guest sends
   only intentions (the card played, next hand, rematch), and the host
   broadcasts a redacted snapshot with only the guest's own hand, the
   trick, counts and scores. The host's hand is never sent; the two
   cards drawn after a trick are shown to both, as in the original.
   Zero-bar HUD in the trattoria colours (wood, checked cloth, gold,
   cup red): mode/turn/stock top-left, big scoreboard top-centre
   (match score, points taken this hand, target and the 3-2-Ace
   rule), red fullscreen + pause/sound top-right also in the menu,
   mini ping bottom-left online only (ping/pong probes over the
   room channel). Panels barely rounded, never pills or chips;
   cards are tapped directly on the cloth. */
(function () {
  'use strict';
  var IC = window.ItCards;
  var GAME_ID = 'tressette';
  var TARGETS = [11, 21, 31];
  var STRENGTH = { 3: 10, 2: 9, 1: 8, 10: 7, 9: 6, 8: 5, 7: 4, 6: 3, 5: 2, 4: 1 };
  var RANK = { 1: 'Ace', 8: 'Jack', 9: 'Knight', 10: 'King' };
  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function thirds(c) { return c.v === 1 ? 3 : [2, 3, 8, 9, 10].indexOf(c.v) >= 0 ? 1 : 0; }
  function fmt(t) { var i = Math.floor(t / 3), r = t % 3; return r ? (i ? i + ' ' : '') + r + '/3' : '' + i; }
  function cardName(c) { return (RANK[c.v] || c.v) + ' of ' + IC.SUIT_NAMES[c.s]; }
  function sameCard(a, b) { return a && b && a.v === b.v && a.s === b.s; }
  /* old save keys/formats kept: tressette:target (index 0/1/2),
     :level (0 Easy, 1 Normal, 2 Expert), :played, :wins, :muted (JSON) */
  function store(k, v) {
    try {
      if (v === undefined) {
        var raw = localStorage.getItem(GAME_ID + ':' + k);
        return raw === null ? null : JSON.parse(raw);
      }
      localStorage.setItem(GAME_ID + ':' + k, JSON.stringify(v));
    } catch (e) { return null; }
  }
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var muted = store('muted') === true;
  var AC = null;
  function audio() {
    if (!AC) { try { AC = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { AC = null; } }
    if (AC && AC.state === 'suspended') AC.resume();
    return AC;
  }
  function tone(freq, dur, type, vol, slide) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime;
    o.type = type || 'sine'; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, slide), t + dur);
    g.gain.setValueAtTime(vol || 0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
  }
  function noise(dur, vol, freq) {
    if (muted) return;
    var ac = audio(); if (!ac) return;
    var n = Math.floor(ac.sampleRate * dur), buf = ac.createBuffer(1, n, ac.sampleRate), d = buf.getChannelData(0);
    for (var i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / n);
    var src = ac.createBufferSource(); src.buffer = buf;
    var f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq || 1800;
    var g = ac.createGain(); g.gain.value = vol || 0.05;
    src.connect(f); f.connect(g); g.connect(ac.destination); src.start();
  }
  function sClick() { tone(660, 0.07, 'triangle', 0.04); }
  function sDeal() { noise(0.12, 0.05, 2400); }
  function sDrop() { noise(0.06, 0.05, 2200); tone(360, 0.05, 'triangle', 0.05); }
  function sTake(mine) { tone(mine ? 660 : 330, 0.09, 'triangle', 0.08); }
  function sBad() { tone(160, 0.09, 'square', 0.04); }
  function sWin() { [392, 523, 659, 784, 1046].forEach(function (f, i) { setTimeout(function () { tone(f, 0.2, 'triangle', 0.07); }, i * 110); }); }
  function sLose() { tone(330, 0.28, 'triangle', 0.06, 196); }

  var startEl = document.getElementById('start');
  var stageEl = document.getElementById('stage');
  var hudModeEl = document.getElementById('hud-mode');
  var hudModeName = document.getElementById('hud-mode-name');
  var scoreEl = document.getElementById('scoreboard');
  var sbSideL = document.getElementById('sb-side-l'), sbSideR = document.getElementById('sb-side-r');
  var sbNameL = document.getElementById('sb-name-l'), sbNameR = document.getElementById('sb-name-r');
  var sbScoreL = document.getElementById('sb-score-l'), sbScoreR = document.getElementById('sb-score-r');
  var sbSubL = document.getElementById('sb-sub-l'), sbSubR = document.getElementById('sb-sub-r');
  var pingEl = document.getElementById('ping'), pingMs = document.getElementById('ping-ms');
  var btnPause = document.getElementById('btn-pause'), btnFs = document.getElementById('btn-fullscreen');
  var overlayEl = document.getElementById('overlay');
  var passEl = document.getElementById('pass');
  var resultEl = document.getElementById('result');
  var hintEl = document.getElementById('hint');
  var hudTurn = document.getElementById('hud-turn');
  var hudScore = document.getElementById('hud-score');
  var hudDeck = document.getElementById('hud-deck');
  var recordEl = document.getElementById('record');
  var canvas = document.getElementById('game');
  var ctx = canvas.getContext('2d');

  var mode = 'cpu';
  var level = clamp(store('level') === null ? 1 : store('level'), 0, 2);
  var targetIdx = clamp(store('target') === null ? 1 : store('target'), 0, 2);
  var playing = false, paused = false, panelOpen = false, passOpen = false, counted = false;
  var viewer = 0, hoverIdx = -1;
  var room = null, mySlot = 0;
  var stateSeq = 0, appliedSeq = 0, localLock = false;
  var againMe = false, againPeer = false;
  var lastPeerSeen = 0, lastPeerBeat = 0, beatTimer = 0, waitingShown = false, hiddenSince = 0;
  var netRtt = null;   // mini ping readout, online only
  var timers = [];
  function after(sec, fn) { timers.push({ t: sec, fn: fn }); }
  var S = null, G = null, anims = [];

  function shuffle(a) {
    for (var i = a.length - 1; i > 0; i--) {
      var j = (Math.random() * (i + 1)) | 0, t = a[i]; a[i] = a[j]; a[j] = t;
    }
    return a;
  }
  function sortHand(h) { h.sort(function (a, b) { return a.s - b.s || STRENGTH[b.v] - STRENGTH[a.v]; }); }
  function resetMatch(firstLead) {
    S = {
      score: [0, 0], hands: [[], []], stock: [], trick: [], takenThirds: [0, 0],
      lead: firstLead, turn: firstLead, firstLead: firstLead, phase: 'play',
      handNo: 0, lastWinner: -1, handPts: null, lastDrawn: [null, null],
      seen: [], over: false, winner: -1, moves: 0, lastMsg: '', matchFirst: firstLead
    };
    dealHand();
  }
  function dealHand() {
    var d = shuffle(IC.deck());
    S.hands = [d.splice(0, 10), d.splice(0, 10)];
    S.stock = d; S.trick = []; S.takenThirds = [0, 0];
    S.lead = S.firstLead; S.turn = S.lead;
    S.firstLead = 1 - S.firstLead;
    S.phase = 'play'; S.lastWinner = -1; S.handPts = null;
    S.lastDrawn = [null, null]; S.seen = [];
    sortHand(S.hands[0]); sortHand(S.hands[1]);
    anims = []; hoverIdx = -1;
    sDeal();
  }
  function names() {
    if (mode === 'cpu') return ['You', 'CPU'];
    if (mode === 'duo') return ['Player 1', 'Player 2'];
    return mySlot === 0 ? ['You', 'Rival'] : ['Rival', 'You'];
  }
  function marks() { return ['●', '■']; }
  function legalIn(hand, trick, c) {
    if (trick.length !== 1) return true;
    var led = trick[0].card.s;
    return c.s === led || !hand.some(function (x) { return x.s === led; });
  }
  function view() {
    if (mode === 'online' && mySlot === 1) {
      if (!G) return null;
      return {
        viewer: 1, myHand: G.guestHand, oppCount: G.handN[0], stockN: G.stockN,
        trick: G.trick, turn: G.turn, lead: G.lead, phase: G.phase, score: G.score,
        takenThirds: G.takenThirds, handPts: G.handPts, lastWinner: G.lastWinner,
        lastDrawn: G.lastDrawn, over: G.over, winner: G.winner, handNo: G.handNo,
        target: G.target
      };
    }
    if (!S) return null;
    return {
      viewer: viewer, myHand: S.hands[viewer], oppCount: S.hands[1 - viewer].length,
      stockN: S.stock.length, trick: S.trick, turn: S.turn, lead: S.lead,
      phase: S.phase, score: S.score, takenThirds: S.takenThirds,
      handPts: S.handPts, lastWinner: S.lastWinner, lastDrawn: S.lastDrawn,
      over: S.over, winner: S.winner, handNo: S.handNo, target: TARGETS[targetIdx]
    };
  }
  function myTurn() {
    var v = view();
    if (!playing || !v || v.over || v.phase !== 'play' || panelOpen || passOpen || localLock) return false;
    if (mode === 'duo') return v.turn === viewer;
    if (mode === 'cpu') return v.turn === 0;
    return v.turn === mySlot;
  }

  /* Computer: Easy (random) and Normal are the original logic. Expert
     counts played cards (takes points with the cheapest winner, ducks
     worthless leads, leads a safe Ace/Two only when the cards above it
     are gone or held, leads low from suits whose Ace is gone).
     Bot-vs-bot, 6,000 hands, first lead alternating: Normal beats Easy
     78.4% of hands (6.96 vs 4.04 pts/hand), Expert beats Normal 50.4%
     (5.76 vs 5.24). The original Expert lost to Normal 80.6% of hands. */
  function cpuPick() {
    var h = S.hands[1];
    var opts = h.filter(function (c) { return legalIn(h, S.trick, c); });
    if (level === 0) return opts[(Math.random() * opts.length) | 0];
    if (level === 2) return expertPick(h, opts);
    if (S.trick.length === 1) {
      var lead = S.trick[0].card;
      var wins = opts.filter(function (c) { return c.s === lead.s && STRENGTH[c.v] > STRENGTH[lead.v]; })
        .sort(function (a, b) { return STRENGTH[a.v] - STRENGTH[b.v]; });
      if (wins.length && (thirds(lead) > 0 || thirds(wins[0]) > 0 || S.stock.length < 4)) return wins[0];
      return opts.slice().sort(function (a, b) { return thirds(a) - thirds(b) || STRENGTH[a.v] - STRENGTH[b.v]; })[0];
    }
    return opts.slice().sort(function (a, b) {
      return thirds(a) - thirds(b) || STRENGTH[a.v] - STRENGTH[b.v] + (Math.random() - 0.5);
    })[0];
  }
  function expertPick(h, opts) {
    var known = {}, seen = {};
    S.seen.concat(h).forEach(function (c) { known[c.v + '-' + c.s] = 1; });
    S.seen.forEach(function (c) { seen[c.v + '-' + c.s] = 1; });
    if (S.trick.length === 1) {
      var lead = S.trick[0].card;
      var wins = opts.filter(function (c) { return c.s === lead.s && STRENGTH[c.v] > STRENGTH[lead.v]; })
        .sort(function (a, b) { return STRENGTH[a.v] - STRENGTH[b.v]; });
      if (wins.length && thirds(lead) > 0) return wins[0];
      if (wins.length && thirds(wins[0]) === 0 && (S.stock.length < 6 || h.length <= 3)) return wins[0];
      return opts.slice().sort(function (a, b) { return thirds(a) - thirds(b) || STRENGTH[a.v] - STRENGTH[b.v]; })[0];
    }
    var i, c;
    for (i = 0; i < h.length; i++) { c = h[i]; if (c.v === 1 && known['3-' + c.s] && known['2-' + c.s]) return c; }
    for (i = 0; i < h.length; i++) { c = h[i]; if (c.v === 2 && known['3-' + c.s] && known['1-' + c.s]) return c; }
    for (i = 0; i < h.length; i++) { c = h[i]; if (c.v === 3 && seen['1-' + c.s]) return c; }
    var low = h.filter(function (x) { return thirds(x) === 0; });
    if (low.length) {
      var safe = low.filter(function (x) { return seen['1-' + x.s]; });
      return (safe.length ? safe : low).slice().sort(function (a, b) { return STRENGTH[a.v] - STRENGTH[b.v]; })[0];
    }
    return h.slice().sort(function (a, b) { return thirds(a) - thirds(b) || STRENGTH[a.v] - STRENGTH[b.v]; })[0];
  }
  function maybeCpu() {
    if (mode !== 'cpu' || !playing || !S || S.over || S.phase !== 'play' || S.turn !== 1) return;
    after(reduced ? 0.35 : 0.85, function () {
      if (mode === 'cpu' && playing && S && !S.over && S.phase === 'play' && S.turn === 1) applyPlay(1, cpuPick());
    });
  }

  function applyPlay(p, card) {
    if (!S || S.over || S.phase !== 'play' || S.turn !== p) return false;
    var idx = S.hands[p].findIndex(function (c) { return sameCard(c, card); });
    if (idx < 0) return false;
    var played = S.hands[p].splice(idx, 1)[0];
    if (!legalIn(S.hands[p].concat([played]), S.trick, played)) {
      S.hands[p].splice(idx, 0, played); return false;
    }
    S.trick.push({ p: p, card: played });
    S.seen.push(played);
    S.moves++;
    sDrop();
    var g = geo();
    var from = handPos(p === viewer ? 0 : 1, idx, S.hands[p].length + 1, g);
    var dest = trickPos(S.trick.length - 1, p === viewer, g);
    anims.push({ card: played, fx: from.x, fy: from.y, tx: dest.x, ty: dest.y, t: 0 });
    resultEl.textContent = names()[p] + (names()[p] === 'You' ? ' play ' : ' plays ') + 'the ' + cardName(played) + '.';
    S.lastMsg = resultEl.textContent;
    if (S.trick.length === 2) {
      S.phase = 'resolve';
      updateUI();
      if (mode === 'online') broadcast();
      after(reduced ? 0.45 : 1.15, resolveTrick);
      return true;
    }
    S.turn = 1 - p;
    updateUI();
    if (mode === 'online') broadcast();
    flowNext();
    return true;
  }
  function resolveTrick() {
    if (!S || S.phase !== 'resolve') return;
    var a = S.trick[0], b = S.trick[1];
    var w = (b.card.s === a.card.s && STRENGTH[b.card.v] > STRENGTH[a.card.v]) ? b.p : a.p;
    var pts = thirds(a.card) + thirds(b.card);
    S.takenThirds[w] += pts;
    S.lastWinner = w;
    S.trick = [];
    sTake(w === viewer);
    var msg = names()[w] + (names()[w] === 'You' ? ' take ' : ' takes ') + 'the trick' +
      (pts ? ' (' + fmt(pts) + ' point' + (pts === 3 ? '' : 's') + ')' : '') + '.';
    S.lastDrawn = [null, null];
    if (S.stock.length) {
      var da = S.stock.pop(), db = S.stock.pop();
      S.hands[w].push(da); S.hands[1 - w].push(db);
      S.lastDrawn[w] = da; S.lastDrawn[1 - w] = db;
      sortHand(S.hands[0]); sortHand(S.hands[1]);
      msg += ' Drawn: ' + names()[w] + ' ' + cardName(da) + ', ' + names()[1 - w] + ' ' + cardName(db) + '.';
    }
    resultEl.textContent = msg;
    S.lastMsg = msg;
    if (!S.hands[0].length && !S.hands[1].length) { endHand(); return; }
    S.lead = w; S.turn = w; S.phase = 'play';
    updateUI();
    if (mode === 'online') broadcast();
    flowNext();
  }
  function endHand() {
    var p = [0, 1].map(function (k) {
      return Math.floor(S.takenThirds[k] / 3) + (S.lastWinner === k ? 1 : 0);
    });
    S.score[0] += p[0]; S.score[1] += p[1];
    S.handNo++;
    S.handPts = p;
    S.phase = 'end';
    updateUI();
    if (mode === 'online') broadcast();
    showHandEnd();
  }
  function nextHand() {
    if (!S || S.phase !== 'end') return;
    var t = TARGETS[targetIdx];
    if ((S.score[0] >= t || S.score[1] >= t) && S.score[0] !== S.score[1]) { finishMatch(); return; }
    hidePanel();
    dealHand();
    resultEl.textContent = 'Hand ' + (S.handNo + 1) + ' — ' + names()[S.lead] +
      (names()[S.lead] === 'You' ? ' lead.' : ' leads.');
    S.lastMsg = resultEl.textContent;
    updateUI();
    if (mode === 'online') broadcast();
    if (mode === 'duo') passTo(S.lead, resultEl.textContent);
    else flowNext();
  }
  function finishMatch() {
    S.over = true;
    S.winner = S.score[0] > S.score[1] ? 0 : 1;
    S.phase = 'over';
    if (mode === 'online') broadcast();
    matchOver();
  }
  function flowNext() {
    if (!playing || !S || S.over || S.phase !== 'play') return;
    if (mode === 'cpu') maybeCpu();
    else if (mode === 'duo') {
      var next = S.turn, msg = resultEl.textContent;
      after(reduced ? 0.2 : 0.95, function () {
        if (playing && mode === 'duo' && S && !S.over && S.phase === 'play' && S.turn === next) {
          passTo(next, msg + ' ' + names()[next] + ', your turn — follow suit if you can.');
        }
      });
    }
  }

  function humanPlay(card) {
    if (!myTurn()) return;
    var v = view();
    if (!legalIn(v.myHand, v.trick, card)) {
      var led = v.trick[0].card;
      resultEl.textContent = 'You must follow ' + IC.SUIT_NAMES[led.s].toLowerCase() + ' — the ' +
        cardName(led) + ' was led.';
      sBad();
      return;
    }
    if (mode === 'online' && mySlot === 1) {
      localLock = true;
      var m = { k: 'move', card: { v: card.v, s: card.s } };
      if (!room.sendDirect(m, { reliable: true })) room.send('move', m);
      resultEl.textContent = 'You play the ' + cardName(card) + '…';
      updateUI();
      return;
    }
    applyPlay(mode === 'duo' ? viewer : mySlot, card);
  }
  function geo() {
    var W = canvas.clientWidth, H = canvas.clientHeight;
    var port = H > W;
    /* reserve room for the zero-bar HUD: mode + scoreboard on top,
       result + hint at the bottom; two HUD rows in portrait */
    var top = W <= 640 ? 158 : H <= 520 ? 90 : 122;
    var bottom = H <= 520 ? 52 : 88;
    var cw = clamp(Math.min(W / (port ? 5.0 : 10.2), (H - top - bottom) / 4.35), 38, 112);
    var ch = cw * 1.62;
    var oppH = ch * 0.58;
    var handY = H - ch - bottom;
    var oppY = top;
    return { W: W, H: H, port: port, cw: cw, ch: ch, oppH: oppH, oppY: oppY,
             handY: handY, midY: (oppY + oppH + handY) / 2 };
  }
  function handPos(side, i, n, g) {
    var w = side === 0 ? g.cw : g.cw * 0.62;
    var avail = g.W - 24 - w;
    var step = n > 1 ? Math.min(w * 0.92, avail / (n - 1)) : 0;
    return { x: g.W / 2 - ((n - 1) * step + w) / 2 + i * step,
             y: side === 0 ? g.handY : g.oppY, step: step, w: w };
  }
  function trickPos(k, mine, g) {
    return { x: g.W / 2 - g.cw / 2 + (k ? g.cw * 0.38 : -g.cw * 0.38),
             y: g.midY - g.ch / 2 + (mine ? g.ch * 0.08 : -g.ch * 0.08) };
  }
  function cardAt(x, y) {
    var v = view(); if (!v) return -1;
    var g = geo();
    for (var i = v.myHand.length - 1; i >= 0; i--) {
      var q = handPos(0, i, v.myHand.length, g);
      var lift = (myTurn() ? 6 : 0) + (i === hoverIdx && myTurn() ? 12 : 0);
      var w = i < v.myHand.length - 1 ? Math.max(q.step, 18) : g.cw;
      if (x >= q.x && x <= q.x + w && y >= g.handY - lift - 6 && y <= g.handY + g.ch) return i;
    }
    return -1;
  }
  canvas.addEventListener('pointermove', function (e) {
    var r = canvas.getBoundingClientRect();
    hoverIdx = myTurn() ? cardAt(e.clientX - r.left, e.clientY - r.top) : -1;
    canvas.style.cursor = hoverIdx >= 0 ? 'pointer' : 'default';
  });
  canvas.addEventListener('pointerdown', function (e) {
    if (!myTurn()) return;
    var r = canvas.getBoundingClientRect();
    var i = cardAt(e.clientX - r.left, e.clientY - r.top);
    if (i >= 0) { e.preventDefault(); humanPlay(view().myHand[i]); }
  });
  document.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && fsElement()) return; // Esc leaves fullscreen, no pause
    if (e.key === 'Escape' || e.key === 'p' || e.key === 'P') {
      if (panelOpen && paused) { hidePanel(); e.preventDefault(); return; }
      if (playing && !panelOpen && !passOpen) { pauseGame(); e.preventDefault(); }
      return;
    }
    if (!myTurn()) return;
    var i = ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6', 'Digit7', 'Digit8', 'Digit9', 'Digit0'].indexOf(e.code);
    var v = view();
    if (i >= 0 && v.myHand[i]) { e.preventDefault(); humanPlay(v.myHand[i]); }
  });

  function tag(c, cx, cy, text, fill, col) {
    c.font = '800 11px system-ui, sans-serif';
    var w = Math.max(34, c.measureText(text).width + 16);
    c.fillStyle = fill;
    c.beginPath(); c.roundRect(cx - w / 2, cy - 10, w, 20, 4); c.fill();
    c.fillStyle = col; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(text, cx, cy + 0.5);
  }
  function draw() {
    var v = view(); if (!v) return;
    var W = canvas.clientWidth, H = canvas.clientHeight;
    var light = document.documentElement.getAttribute('data-theme') === 'light';
    var wood = ctx.createLinearGradient(0, 0, 0, H);
    wood.addColorStop(0, light ? '#7d4526' : '#4a2615');
    wood.addColorStop(1, light ? '#5f3319' : '#33190c');
    ctx.fillStyle = wood;
    ctx.fillRect(0, 0, W, H);
    ctx.strokeStyle = light ? 'rgba(46,24,10,.35)' : 'rgba(0,0,0,.4)';
    ctx.lineWidth = 2;
    for (var py = 64; py < H; py += 128) {
      ctx.beginPath(); ctx.moveTo(0, py); ctx.lineTo(W, py); ctx.stroke();
    }
    ctx.strokeStyle = light ? 'rgba(255,220,170,.07)' : 'rgba(255,220,170,.05)';
    ctx.lineWidth = 7;
    for (var gy = 30; gy < H; gy += 128) {
      ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(W, gy + 10); ctx.stroke();
    }
    var g = geo();
    var clothW = Math.min(W * 0.88, 820), clothH = Math.min(H * 0.54, 400);
    ctx.save();
    ctx.translate(W / 2, g.midY); ctx.rotate(-0.02);
    ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 22; ctx.shadowOffsetY = 8;
    ctx.fillStyle = light ? '#f4ede0' : '#d9cdb4';
    ctx.beginPath(); ctx.roundRect(-clothW / 2, -clothH / 2, clothW, clothH, 10); ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.beginPath(); ctx.roundRect(-clothW / 2, -clothH / 2, clothW, clothH, 10); ctx.clip();
    var q = Math.max(16, clothW / 26);
    ctx.fillStyle = light ? 'rgba(190,40,40,.34)' : 'rgba(190,40,40,.30)';
    for (var x = -clothW / 2; x < clothW / 2; x += q * 2) ctx.fillRect(x, -clothH / 2, q, clothH);
    for (var y = -clothH / 2; y < clothH / 2; y += q * 2) ctx.fillRect(-clothW / 2, y, clothW, q);
    ctx.strokeStyle = light ? 'rgba(140,29,36,.55)' : 'rgba(140,29,36,.7)';
    ctx.lineWidth = 3;
    ctx.beginPath(); ctx.roundRect(-clothW / 2 + 5, -clothH / 2 + 5, clothW - 10, clothH - 10, 8); ctx.stroke();
    ctx.restore();
    var vg = ctx.createRadialGradient(W / 2, H / 2, 20, W / 2, H / 2, Math.max(W, H) * 0.78);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, light ? 'rgba(60,30,10,.25)' : 'rgba(0,0,0,.5)');
    ctx.fillStyle = vg; ctx.fillRect(0, 0, W, H);

    var n = names(), turn = myTurn();
    var flying = {};
    anims.forEach(function (a) { flying[a.card.v + '-' + a.card.s] = 1; });

    for (var i = 0; i < v.oppCount; i++) {
      var oq = handPos(1, i, v.oppCount, g);
      IC.back(ctx, oq.x, oq.y, g.cw * 0.62, g.oppH, '#7a1e1e');
    }

    var sx = W - g.cw * 0.8 - 22, sy = g.midY - g.ch * 0.4;
    if (v.stockN > 0) {
      for (var k = Math.min(4, Math.ceil(v.stockN / 5)) - 1; k >= 0; k--) {
        IC.back(ctx, sx - k * 1.5, sy - k * 1.5, g.cw * 0.8, g.ch * 0.8, '#7a1e1e');
      }
      tag(ctx, sx + g.cw * 0.4, sy + g.ch * 0.8 + 13, v.stockN + ' in stock', 'rgba(40,20,10,.75)', '#fff');
    } else {
      tag(ctx, sx + g.cw * 0.4, g.midY, 'stock empty', 'rgba(40,20,10,.55)', '#fff');
    }
    var oppDrawn = v.lastDrawn[1 - v.viewer];
    if (oppDrawn && v.phase === 'play') {
      var dy = Math.max(64, sy - g.ch * 0.62);
      IC.face(ctx, sx, dy, g.cw * 0.55, g.ch * 0.55, oppDrawn);
      tag(ctx, sx + g.cw * 0.28, dy - 11, n[1 - v.viewer] + ' drew', 'rgba(40,20,10,.75)', '#ffe8c8');
    }

    v.trick.forEach(function (t, ti) {
      if (flying[t.card.v + '-' + t.card.s]) return;
      var q2 = trickPos(ti, t.p === v.viewer, g);
      ctx.save();
      ctx.translate(q2.x + g.cw / 2, q2.y + g.ch / 2);
      ctx.rotate(ti ? 0.07 : -0.05);
      ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 10; ctx.shadowOffsetY = 4;
      IC.face(ctx, -g.cw / 2, -g.ch / 2, g.cw, g.ch, t.card);
      ctx.restore();
      tag(ctx, q2.x + g.cw / 2, q2.y + g.ch + 12, marks()[t.p] + ' ' + n[t.p], 'rgba(40,20,10,.75)', '#fff');
    });

    var myDrawn = v.lastDrawn[v.viewer];
    v.myHand.forEach(function (c, ci) {
      var q3 = handPos(0, ci, v.myHand.length, g);
      if (passOpen) { IC.back(ctx, q3.x, g.handY, g.cw, g.ch, '#7a1e1e'); return; }
      var ok = turn && legalIn(v.myHand, v.trick, c);
      var lift = (ok ? 6 : 0) + (ci === hoverIdx && ok ? 12 : 0) +
        (myDrawn && sameCard(c, myDrawn) ? 8 : 0);
      IC.face(ctx, q3.x, g.handY - lift, g.cw, g.ch, c,
        myDrawn && sameCard(c, myDrawn) ? 'sel' : null);
      if (turn && !ok) {
        ctx.fillStyle = 'rgba(30,15,5,.42)';
        ctx.beginPath(); ctx.roundRect(q3.x, g.handY - lift, g.cw, g.ch, g.cw * 0.08); ctx.fill();
      }
    });

    anims.forEach(function (a) {
      var t = reduced ? 1 : Math.min(1, a.t);
      var e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      var fx = a.fx + (a.tx - a.fx) * e;
      var fy = a.fy + (a.ty - a.fy) * e - Math.sin(e * Math.PI) * 22;
      IC.face(ctx, fx, fy, g.cw, g.ch, a.card);
    });
  }
  function resize() {
    var dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(canvas.clientWidth * dpr);
    canvas.height = Math.round(canvas.clientHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);

  var LEVEL_NAMES = ['Easy', 'Normal', 'Expert'];
  function syncChrome() {
    var inGame = playing;
    hudModeEl.classList.toggle('hidden', !inGame);
    scoreEl.classList.toggle('hidden', !inGame);
    btnPause.classList.toggle('hidden', !inGame);
    var ping = inGame && mode === 'online' && netRtt != null;
    pingEl.classList.toggle('hidden', !ping);
    if (ping) {
      var ms = Math.round(netRtt);
      pingMs.textContent = ms + ' ms';
      pingEl.className = ms <= 150 ? '' : ms <= 400 ? 'warn' : 'bad';
    }
  }
  function updateUI() {
    var v = view(); if (!v) { syncChrome(); return; }
    var n = names(), mk = marks();
    hudModeName.textContent = mode === 'cpu' ? 'vs Computer · ' + LEVEL_NAMES[level]
      : mode === 'duo' ? '2 players' : 'Online';
    hudTurn.textContent = v.over ? 'Match over'
      : v.phase === 'end' ? 'Hand over'
      : mk[v.turn] + ' ' + n[v.turn] + (myTurn() ? ' — your turn' : ' to play');
    hudScore.textContent = 'FIRST TO ' + v.target;
    sbNameL.textContent = n[0]; sbNameR.textContent = n[1];
    sbScoreL.textContent = v.score[0]; sbScoreR.textContent = v.score[1];
    sbSubL.textContent = 'this hand ' + fmt(v.takenThirds[0]);
    sbSubR.textContent = 'this hand ' + fmt(v.takenThirds[1]);
    sbSideL.classList.toggle('turn', !v.over && v.phase === 'play' && v.turn === 0);
    sbSideR.classList.toggle('turn', !v.over && v.phase === 'play' && v.turn === 1);
    hudDeck.textContent = 'hand ' + (v.handNo + (v.phase === 'end' || v.over ? 0 : 1)) +
      ' · ' + v.stockN + ' in stock';
    syncChrome();
    hintEl.textContent = v.over || v.phase === 'end' ? ''
      : passOpen ? 'Hands stay hidden until the next player is ready'
      : myTurn() ? (v.trick.length ? 'Follow ' + IC.SUIT_NAMES[v.trick[0].card.s].toLowerCase() + ' if you can · keys 1–0 work too'
                                    : 'Your lead · keys 1–0 work too')
      : mode === 'cpu' ? 'CPU is playing…'
      : mode === 'online' ? 'Waiting for your rival…'
      : 'Pass the device';
    if (myTurn() && !passOpen) {
      canvas.setAttribute('aria-label', 'Tressette table. Your hand: ' + v.myHand.map(cardName).join(', ') +
        '. ' + (v.trick.length ? 'Led: ' + cardName(v.trick[0].card) + '. ' : 'You lead. ') +
        'Score ' + n[0] + ' ' + v.score[0] + ', ' + n[1] + ' ' + v.score[1] + ', to ' + v.target +
        '. Press 1 to 0 to play a card.');
    }
  }
  function updateRecord() {
    var played = store('played') || 0, wins = store('wins') || 0;
    recordEl.textContent = played ? 'vs Computer: won ' + wins + ' of ' + played + ' matches' : '';
  }
  function handEndText(v) {
    var n = names();
    return 'Hand: ' + n[0] + ' ' + v.handPts[0] + ' · ' + n[1] + ' ' + v.handPts[1] +
      ' (last trick: ' + n[v.lastWinner] + ', +1).\n' +
      'Match: ' + n[0] + ' ' + v.score[0] + ' — ' + v.score[1] + ' ' + n[1] + ' · to ' + v.target + '.';
  }
  function showHandEnd() {
    var v = view(); if (!v || !v.handPts) return;
    sTake(v.handPts[v.viewer] >= v.handPts[1 - v.viewer]);
    showPanel('Hand over', handEndText(v), 'Next hand', function () {
      if (mode === 'online' && mySlot === 1) {
        var m = { k: 'next' };
        if (!room.sendDirect(m, { reliable: true })) room.send('next', m);
        showPanel('Hand over', handEndText(view()) + '\nWaiting for your rival…', 'Waiting…', function () {}, 'Leave match', openMenu);
      } else nextHand();
    }, 'Main menu', openMenu);
  }
  function matchOver() {
    var v = view();
    if (!v || !v.over || (panelOpen && againMe)) return;
    var n = names();
    var youWon = mode === 'duo' ? null : (mode === 'cpu' ? v.winner === 0 : v.winner === mySlot);
    if (mode === 'cpu' && !counted) {
      counted = true;
      if (v.winner === 0) store('wins', (store('wins') || 0) + 1);
      updateRecord();
    }
    if (youWon) sWin(); else if (youWon === false) sLose();
    var title = mode === 'duo' ? n[v.winner] + ' wins the match!'
      : youWon ? 'You win the match!' : (mode === 'cpu' ? 'The CPU wins the match' : 'Your rival wins the match');
    showPanel('Match over',
      title + '  ' + n[0] + ' ' + v.score[0] + ' — ' + v.score[1] + ' ' + n[1] +
      ' in ' + v.handNo + ' hand' + (v.handNo === 1 ? '' : 's') + '.' +
      (mode === 'online' ? '\nPlay again if your rival agrees too — the first lead swaps.'
                         : '\nThe first lead swaps next match.'),
      'Play again', function () {
        hidePanel();
        if (mode === 'online') requestRematch();
        else startLocal(mode, true);
      },
      'Main menu', openMenu);
  }

  var passPlayer = 0;
  function passTo(p, text) {
    passPlayer = p; passOpen = true; hoverIdx = -1;
    document.getElementById('pass-name').textContent = names()[p];
    document.getElementById('pass-text').textContent = text;
    passEl.classList.remove('hidden');
    document.getElementById('pass-ready').focus();
    updateUI();
  }
  document.getElementById('pass-ready').addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    passOpen = false; viewer = passPlayer;
    passEl.classList.add('hidden');
    updateUI();
  });
  document.getElementById('pass-menu').addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick(); openMenu();
  });

  function snapshot() {
    return {
      seq: ++stateSeq, guestHand: S.hands[1],
      handN: [S.hands[0].length, S.hands[1].length], stockN: S.stock.length,
      trick: S.trick, turn: S.turn, lead: S.lead, phase: S.phase,
      score: S.score, takenThirds: S.takenThirds, handPts: S.handPts,
      lastWinner: S.lastWinner, lastDrawn: S.lastDrawn,
      over: S.over, winner: S.winner, handNo: S.handNo,
      target: TARGETS[targetIdx], moves: S.moves, lastMsg: S.lastMsg
    };
  }
  function broadcast() { if (room) room.replaceState(snapshot()); }
  function hostReceive(d) {
    if (!room || !room.isHost || !S) return;
    if (d.k === 'move' && !S.over && S.phase === 'play' && S.turn === 1) applyPlay(1, d.card);
    else if (d.k === 'next' && S.phase === 'end') nextHand();
    else if (d.k === 'again') { againPeer = true; checkRematch(); }
  }
  /* Firebase RTDB relay drops null and empty arrays/objects and stores
     arrays as numeric-keyed objects: normalize everything received. */
  function asArray(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === 'object') {
      var out = [];
      Object.keys(v).forEach(function (k) { if (/^\d+$/.test(k)) out[+k] = v[k]; });
      for (var i = 0; i < out.length; i++) if (!(i in out)) out[i] = null;
      return out;
    }
    return [];
  }
  function asPair(v) { var a = asArray(v); return [a[0] || 0, a[1] || 0]; }
  function normalizeSnapshot(snap) {
    snap.guestHand = asArray(snap.guestHand).filter(Boolean);
    snap.handN = asPair(snap.handN);
    snap.trick = asArray(snap.trick).filter(Boolean);
    snap.score = asPair(snap.score);
    snap.takenThirds = asPair(snap.takenThirds);
    snap.handPts = snap.handPts ? asPair(snap.handPts) : null;
    var drawn = asArray(snap.lastDrawn);
    snap.lastDrawn = [drawn[0] || null, drawn[1] || null];
    snap.stockN = snap.stockN || 0;
    snap.turn = snap.turn || 0;
    snap.lead = snap.lead || 0;
    snap.phase = snap.phase || 'play';
    snap.lastWinner = snap.lastWinner == null ? -1 : snap.lastWinner;
    snap.over = !!snap.over;
    snap.winner = snap.winner == null ? -1 : snap.winner;
    snap.handNo = snap.handNo || 0;
    snap.target = snap.target || TARGETS[targetIdx];
    snap.moves = snap.moves || 0;
    snap.lastMsg = snap.lastMsg || '';
    return snap;
  }
  function applySnapshot(snap) {
    if (!snap || snap.seq <= appliedSeq) return;
    if (room && room.isHost) { appliedSeq = snap.seq; return; }
    snap = normalizeSnapshot(snap);
    var prevMoves = G ? G.moves : 0;
    var wasOver = G && G.over, wasEnd = G && G.phase === 'end';
    appliedSeq = snap.seq; G = snap; localLock = false;
    if (snap.moves > prevMoves && snap.trick.length) {
      var t = snap.trick[snap.trick.length - 1];
      var g = geo();
      var from = handPos(t.p === 1 ? 0 : 1, 0, 10, g);
      var dest = trickPos(snap.trick.length - 1, t.p === 1, g);
      anims.push({ card: t.card, fx: from.x, fy: from.y, tx: dest.x, ty: dest.y, t: 0 });
      sDrop();
    }
    if (snap.lastMsg) resultEl.textContent = snap.lastMsg;
    if (!snap.over && snap.phase === 'play' && panelOpen && (againMe || wasEnd)) hidePanel();
    updateUI();
    if (snap.phase === 'end' && !wasEnd) showHandEnd();
    if (snap.over && !wasOver) { hidePanel(); matchOver(); }
    if (!snap.over) { againMe = false; againPeer = false; }
  }
  function requestRematch() {
    againMe = true;
    if (room) { if (!room.sendDirect({ k: 'again' }, { reliable: true })) room.send('again', { k: 'again' }); }
    showPanel('Match over', 'Waiting for your rival to accept the rematch…', 'Waiting…', function () {}, 'Leave match', openMenu);
    checkRematch();
  }
  function checkRematch() {
    if (!room || !room.isHost || !againMe || !againPeer) return;
    againMe = false; againPeer = false;
    hidePanel(); counted = false; timers = [];
    resetMatch(1 - S.matchFirst);   // first lead swaps
    viewer = 0;
    resultEl.textContent = 'New match to ' + TARGETS[targetIdx] + ' — ' + names()[S.lead] +
      (names()[S.lead] === 'You' ? ' lead.' : ' leads.');
    S.lastMsg = resultEl.textContent;
    broadcast(); updateUI();
  }
  function startOnline(r) {
    room = r; mode = 'online'; mySlot = r.isHost ? 0 : 1; viewer = mySlot;
    playing = true; paused = false; counted = false; passOpen = false; localLock = false;
    againMe = false; againPeer = false; timers = [];
    stateSeq = 0; appliedSeq = 0; G = null; waitingShown = false;
    lastPeerSeen = performance.now(); lastPeerBeat = 0; beatTimer = 0;
    startEl.classList.add('hidden'); passEl.classList.add('hidden');
    stageEl.classList.remove('hidden');
    netRtt = null;
    hidePanel(); resize(); syncChrome();
    sendProbe('ping', performance.now());
    if (r.isHost) {
      resetMatch(0);
      resultEl.textContent = 'Match to ' + TARGETS[targetIdx] + ' — you lead. Follow suit if you can.';
      S.lastMsg = resultEl.textContent;
      broadcast();
    } else {
      resultEl.textContent = 'Your rival leads.';
    }
    updateUI();
    r.on('state', function (s) { lastPeerSeen = performance.now(); if (s) applySnapshot(s); });
    function onMsg(m) {
      if (!m || m.mine) return;
      lastPeerSeen = performance.now();
      var d = m.d || m;
      if (!d.k && m.type) d = { k: m.type, card: d.card, t: d.t };
      if (d.k === 'ping') { sendProbe('pong', d.t); return; }
      if (d.k === 'pong') {
        if (d.t) { var rtt = performance.now() - d.t; netRtt = netRtt == null ? rtt : netRtt + (rtt - netRtt) * 0.4; syncChrome(); }
        return;
      }
      hostReceive(d);
    }
    r.on('event', onMsg);
    r.on('direct-message', onMsg);
    r.on('players-data', function (all) {
      Object.keys(all || {}).forEach(function (uid) {
        if (uid !== r.uid && all[uid] && all[uid].t && all[uid].t !== lastPeerBeat) {
          lastPeerBeat = all[uid].t; lastPeerSeen = performance.now();
        }
      });
    });
    r.on('player-left', function () { leftAlone('Your rival left the game.'); });
    r.on('closed', function (ev) { if (ev && ev.reason !== 'left') leftAlone('The game was closed.'); });
  }
  function sendProbe(k, t) {
    if (!room) return;
    var m = { k: k, t: t };
    try {
      if (!room.sendDirect(m, { reliable: true })) {
        var pr = room.send(k, m);
        if (pr && pr.catch) pr.catch(function () {});
      }
    } catch (e) { /* ping is best-effort */ }
  }
  function leftAlone(text) {
    if (!playing || mode !== 'online') return;
    showPanel('Online', text, 'Main menu', openMenu, 'Main menu', openMenu);
  }
  function leaveOnline() {
    if (room) { var r = room; room = null; try { r.leave(); } catch (e) {} }
  }

  var primaryFn = null, secondaryFn = null;
  function showPanel(eyebrow, text, primary, pf, secondary, sf) {
    document.getElementById('ov-title').textContent = eyebrow;
    document.getElementById('ov-text').textContent = text;
    var p = document.getElementById('ov-primary'), s = document.getElementById('ov-secondary');
    p.textContent = primary; s.textContent = secondary;
    primaryFn = pf; secondaryFn = sf;
    /* pp-sec-dup: niente secondo pulsante uguale al primo */
    document.getElementById('ov-secondary').style.display = (!secondary || secondary === primary) ? 'none' : '';
    overlayEl.classList.remove('hidden'); panelOpen = true;
    p.focus();
  }
  function hidePanel() { overlayEl.classList.add('hidden'); panelOpen = false; paused = false; }
  document.getElementById('ov-primary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (primaryFn) primaryFn(); });
  document.getElementById('ov-secondary').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); if (secondaryFn) secondaryFn(); });

  var sessionFirst = 0;
  function startLocal(m, rematch) {
    leaveOnline();
    mode = m; playing = true; paused = false; counted = false; timers = []; passOpen = false;
    sessionFirst = rematch ? 1 - sessionFirst : (m === 'cpu' ? (Math.random() < 0.5 ? 0 : 1) : 0);
    viewer = m === 'duo' ? sessionFirst : 0;
    store('target', targetIdx); store('level', level);
    startEl.classList.add('hidden'); passEl.classList.add('hidden');
    stageEl.classList.remove('hidden');
    hidePanel(); resize(); syncChrome();
    resetMatch(sessionFirst);
    if (m === 'cpu') store('played', (store('played') || 0) + 1);
    resultEl.textContent = 'Match to ' + TARGETS[targetIdx] + ' — ' + names()[S.lead] +
      (names()[S.lead] === 'You' ? ' lead.' : ' leads.');
    updateUI();
    if (m === 'duo') passTo(S.lead, resultEl.textContent + ' Follow suit if you can.');
    else maybeCpu();
  }
  function openMenu() {
    leaveOnline();
    playing = false; paused = false; passOpen = false; timers = [];
    hidePanel(); passEl.classList.add('hidden');
    stageEl.classList.add('hidden');
    netRtt = null; syncChrome();
    startEl.classList.remove('hidden');
    updateRecord();
  }
  function pauseGame() {
    if (!playing || panelOpen || passOpen) return;
    var v = view(); if (!v || v.over) return;
    if (mode === 'online') {
      showPanel('Paused', 'Online games keep going — your rival can still play.', 'Resume', hidePanel, 'Leave game', openMenu);
    } else {
      paused = true;
      var n = names();
      showPanel('Paused', n[0] + ' ' + v.score[0] + ' — ' + v.score[1] + ' ' + n[1] +
        ' · first to ' + v.target + ' · ' + hudDeck.textContent,
        'Resume', hidePanel, 'Main menu', openMenu);
    }
  }

  function segGroup(selector, current, apply) {
    document.querySelectorAll(selector).forEach(function (b) {
      var val = +b.dataset.level;
      b.setAttribute('aria-pressed', String(val === current));
      b.classList.toggle('on', val === current);
      b.addEventListener('click', function () {
        apply(val); sClick();
        document.querySelectorAll(selector).forEach(function (x) {
          var xv = +x.dataset.level;
          x.classList.toggle('on', xv === val);
          x.setAttribute('aria-pressed', String(xv === val));
        });
        b.blur();
      });
    });
  }
  segGroup('.seg-btn.lvl', level, function (v) { level = v; store('level', v); });
  segGroup('.seg-btn.tgt', targetIdx, function (v) { targetIdx = v; store('target', v); });
  document.getElementById('btn-cpu').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('cpu'); });
  document.getElementById('btn-duo').addEventListener('click', function (e) { e.currentTarget.blur(); sClick(); startLocal('duo'); });
  document.getElementById('btn-online').addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    if (!window.PewPlayLobby) return;
    window.PewPlayLobby.open({ game: GAME_ID, max: 2, title: 'Play online', gameTitle: 'Tressette', onReady: startOnline, onCancel: openMenu });
  });
  document.getElementById('btn-pause').addEventListener('click', function (e) { e.currentTarget.blur(); pauseGame(); });
  var soundBtn = document.getElementById('btn-sound');
  function syncSound() { soundBtn.setAttribute('aria-pressed', String(!muted)); soundBtn.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on'); }
  soundBtn.addEventListener('click', function (e) { e.currentTarget.blur(); muted = !muted; store('muted', muted); syncSound(); if (!muted) sClick(); });
  /* fullscreen: red button inside the game, also in the menu.
     Safari on iPhone has no element fullscreen: button hidden.
     If the request is refused (iframe without allowfullscreen) hide it. */
  function fsElement() { return document.fullscreenElement || document.webkitFullscreenElement || null; }
  function fsSupported() {
    var el = document.documentElement;
    return !!((document.fullscreenEnabled || document.webkitFullscreenEnabled) &&
              (el.requestFullscreen || el.webkitRequestFullscreen));
  }
  function syncFs() { btnFs.setAttribute('aria-label', fsElement() ? 'Exit fullscreen' : 'Enter fullscreen'); }
  if (!fsSupported()) btnFs.classList.add('hidden');
  document.addEventListener('fullscreenchange', syncFs);
  document.addEventListener('webkitfullscreenchange', syncFs);
  btnFs.addEventListener('click', function (e) {
    e.currentTarget.blur(); sClick();
    try {
      var pr;
      if (fsElement()) pr = document.exitFullscreen ? document.exitFullscreen() : document.webkitExitFullscreen();
      else {
        var el = document.documentElement;
        pr = el.requestFullscreen ? el.requestFullscreen() : el.webkitRequestFullscreen();
      }
      if (pr && pr.catch) pr.catch(function () { btnFs.classList.add('hidden'); });
    } catch (err) { btnFs.classList.add('hidden'); }
  });
  syncSound(); updateRecord(); syncChrome();

  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      hiddenSince = performance.now();
      if (playing && mode !== 'online' && !panelOpen && !passOpen) pauseGame();
    } else hiddenSince = 0;
  });
  window.addEventListener('pagehide', leaveOnline);

  var last = performance.now();
  function frame(now) {
    requestAnimationFrame(frame);
    var dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (playing && (!paused || mode === 'online')) {
      for (var i = timers.length - 1; i >= 0; i--) {
        timers[i].t -= dt;
        if (timers[i].t <= 0) { var fn = timers[i].fn; timers.splice(i, 1); fn(); }
      }
      anims.forEach(function (a) { a.t += dt * 3.8; });
      anims = anims.filter(function (a) { return a.t < 1; });
      if (playing) draw();
    }
    if (mode === 'online' && room && playing) {
      beatTimer -= dt;
      if (beatTimer <= 0) { beatTimer = 2; try { room.setMine({ t: Date.now() }); } catch (e) {} sendProbe('ping', performance.now()); }
      var v = view();
      var silent = (now - lastPeerSeen) / 1000;
      if (silent > 30 && v && !v.over) { leftAlone('Your rival lost the connection or closed the game.'); lastPeerSeen = now; }
      else if (silent > 9 && !panelOpen && v && !v.over && !waitingShown) {
        waitingShown = true;
        showPanel('Online', 'Waiting for your rival…', 'Keep waiting', hidePanel, 'Leave game', openMenu);
      }
      if (silent <= 9) waitingShown = false;
      if (hiddenSince && now - hiddenSince > 15000) openMenu();
    }
  }
  resetMatch(0);
  playing = false;
  resize();
  requestAnimationFrame(frame);
})();
