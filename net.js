window.AbiNet = (() => {
  const MAX = 4, VERSION = 3, NAME_MAX = 14, LOOKS = 8;
  const PREFIX = "abi3d-room-", GUEST = "abi3d-guest-", SCRIPT = "peerjs.min.js?v=1.5.5";
  const LOAD_LIMIT = 25000, BROKER_LIMIT = 15000, JOIN_LIMIT = 20000, WELCOME_LIMIT = 10000, HELLO_LIMIT = 30000, CALL_LIMIT = 20000;
  const BEAT = 5000, SILENCE = 45000, LOST = 15000, MIC_GAP = 400, SLEEP = 30000, EARLY = 6000, FLUSH = 400;
  const TEXT_LIMIT = 8192, PIPE_LIMIT = 65536, FLOOD = 200, STRIKES = 4, BURST = 2000, WAITING = 8;
  const TALK_ON = 0.14, TALK_OFF = 0.07, TALK_HOLD = 5;
  const GESTURES = ["pointerdown", "pointerup", "touchend", "keydown"];
  const MIC = { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } };

  const players = new Array(MAX).fill(null);
  const noop = () => {};
  let S = null, loading = null, dropScript = noop, ctx = null;

  const net = {
    MAX, VERSION, mode: "off", isHost: false, slot: -1, code: "", mic: false, players, defaultName: "Abi",
    on: { message: noop, players: noop, joined: noop, left: noop, closed: noop, unheard: noop },
    create, join, leave, send, sendTo, relay, setMic, setMuted, setLook, unlock
  };

  const error = (code) => Object.assign(new Error("AbiNet: " + code), { code });
  const byPeer = (id) => players.find((p) => p && !p.me && p.peerId === id);

  function emit(name, ...args) {
    const fn = net.on && net.on[name];
    if (typeof fn !== "function") return;
    try { fn(...args); } catch (e) { console.error(e); }
  }

  function cleanName(raw, fallback) {
    const text = typeof raw === "string" ? raw.slice(0, 200).replace(/\s+/g, " ").replace(/[\p{Cc}\p{Cf}\p{Cs}]/gu, "").replace(/ +/g, " ").trim() : "";
    let out = "";
    for (const ch of text) {
      if (out.length + ch.length > NAME_MAX) break;
      out += ch;
    }
    return out.trim() || fallback;
  }

  function digits() {
    return String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, "0");
  }
  function token() {
    return Array.from(crypto.getRandomValues(new Uint8Array(10)), (b) => b.toString(16).padStart(2, "0")).join("");
  }

  function later(s, fn, ms) {
    const id = setTimeout(() => {
      s.timers.delete(id);
      if (!s.dead) fn();
    }, ms);
    s.timers.add(id);
    return id;
  }
  function stop(s, id) {
    if (!id) return;
    clearTimeout(id);
    s.timers.delete(id);
  }

  function loadPeer() {
    if (window.Peer) return Promise.resolve();
    if (loading) return loading;
    return loading = new Promise((ok, no) => {
      const el = document.createElement("script");
      const done = (good) => {
        el.onload = el.onerror = null;
        loading = null;
        dropScript = noop;
        if (good) return ok();
        el.remove();
        no(error("network"));
      };
      el.onload = () => done(!!window.Peer);
      el.onerror = () => done(false);
      dropScript = () => done(false);
      el.async = true;
      el.src = SCRIPT;
      document.head.appendChild(el);
    });
  }

  function begin(isHost, name, fallback, look, run) {
    if (S) return Promise.reject(error("busy"));
    if (!window.RTCPeerConnection) return Promise.reject(error("unsupported"));
    net.defaultName = cleanName(fallback, cleanName(net.defaultName, "Abi"));
    return new Promise((resolve, reject) => {
      const s = S = {
        isHost, resolve, reject, look, name: cleanName(name, net.defaultName), settled: false, dead: false,
        peer: null, up: false, pause: 0, again: 0, limit: 0, conn: null, links: new Set(), timers: new Set(),
        tick: Date.now(), beat: 0, meter: 0, stream: null, own: null, ask: null, turn: 0,
        out: new Map(), inc: new Map(), early: [], stuck: new Set(), armed: false, tap: () => unlock(), unwatch: noop
      };
      net.mode = "connecting";
      net.isHost = isHost;
      watch(s);
      wakeCtx();
      stayAwake(s);
      s.limit = later(s, () => { dropScript(); fail(s, "network"); }, LOAD_LIMIT);
      loadPeer().then(() => { if (!s.dead) run(s); }).catch((e) => {
        if (e.code !== "network") console.error(e);
        fail(s, "network");
      });
    });
  }

  function create(name, fallback, look) {
    return begin(true, name, fallback, look, (s) => claim(s, 5));
  }

  function claim(s, tries) {
    const code = digits();
    openPeer(s, PREFIX + code, () => {
      players[0] = person(0, s.name, s.peer.id, true, freeLook(s.look, 0));
      opened(s, 0, code);
    }, () => tries > 1 ? claim(s, tries - 1) : fail(s, "busy"));
  }

  function join(code, name, fallback, look) {
    const clean = String(code == null ? "" : code).trim();
    if (!S && !/^\d{6}$/.test(clean)) return Promise.reject(error("notfound"));
    return begin(false, name, fallback, look, (s) => openPeer(s, GUEST + token(), () => reach(s, clean), () => fail(s, "network")));
  }

  const isLook = (n) => Number.isInteger(n) && n >= 0 && n < LOOKS;

  function freeLook(want, slot) {
    const taken = (n) => players.some((p) => p && p.slot !== slot && p.look === n);
    if (isLook(want) && !taken(want)) return want;
    let n = 0;
    while (taken(n)) n++;
    return n;
  }

  function setLook(n) {
    if (net.mode !== "open" || !isLook(n)) return;
    if (net.isHost) wear(S, 0, n);
    else push(S.conn, { t: "_look", look: n });
  }

  function wear(s, slot, n) {
    if (players[slot].look === n || freeLook(n, slot) !== n) return;
    players[slot].look = n;
    tell(s);
    emit("players");
  }

  function iceServers() {
    const r = window.ABI_RELAY, list = [{ urls: ["stun:stun.l.google.com:19302", "stun:stun.cloudflare.com:3478"] }];
    if (r && r.username && r.credential) list.push({ urls: r.urls, username: r.username, credential: r.credential });
    return list;
  }

  function person(slot, name, peerId, me, look = 0) {
    return { slot, name, peerId, look, mic: false, muted: false, level: 0, talking: false, me };
  }

  function opened(s, slot, code) {
    stop(s, s.limit);
    net.mode = "open";
    net.slot = slot;
    net.code = code;
    s.settled = true;
    s.tick = Date.now();
    s.beat = setInterval(() => beat(s), BEAT);
    if (!s.meter) restCtx();
    stayAwake(s);
    s.resolve(code);
    emit("players");
  }

  function stayAwake(s) {
    if (!navigator.wakeLock || document.visibilityState === "hidden" || (s.awake && !s.awake.released)) return;
    navigator.wakeLock.request("screen").then((lock) => {
      if (s.dead || (s.awake && !s.awake.released)) lock.release().catch(noop);
      else s.awake = lock;
    }, noop);
  }

  function fail(s, code) {
    if (s.dead || s.settled) return;
    s.settled = true;
    teardown(s, false);
    s.reject(error(code));
  }

  function end(s, reason) {
    if (s.dead) return;
    if (net.mode !== "open") return fail(s, reason === "host" ? "notfound" : "network");
    teardown(s, true);
    emit("closed", reason);
  }

  function leave() {
    const s = S;
    if (!s) return;
    teardown(s, true);
    if (s.settled) return;
    s.settled = true;
    s.reject(error("cancelled"));
  }

  function teardown(s, bye) {
    if (s.dead) return;
    micOff(s, true);
    for (const id of [...s.inc.keys()]) hangIn(s, id, true);
    s.dead = true;
    S = null;
    if (s.awake && !s.awake.released) s.awake.release().catch(noop);
    for (const id of s.timers) clearTimeout(id);
    s.timers.clear();
    clearInterval(s.beat);
    clearInterval(s.meter);
    s.unwatch();
    disarm(s);
    restCtx();
    players.fill(null);
    Object.assign(net, { mode: "off", isHost: false, slot: -1, code: "", mic: false });
    const peer = s.peer;
    if (!peer) return;
    let told = false;
    if (bye) for (const l of s.links) if (l.conn.open) {
      told = true;
      push(l.conn, { t: "_bye" });
    }
    if (!told) return shut(peer);
    peer.disconnect();
    setTimeout(() => shut(peer), FLUSH);
  }

  function shut(peer) {
    for (const list of Object.values(peer.connections)) for (const c of [...list]) c.close();
    peer.destroy();
  }

  function watch(s) {
    const seen = () => { if (document.visibilityState !== "hidden") wake(s); };
    const online = () => wake(s);
    const hide = (e) => {
      const open = net.mode === "open";
      leave();
      if (open && e && e.persisted) emit("closed", "network");
    };
    document.addEventListener("visibilitychange", seen);
    window.addEventListener("online", online);
    window.addEventListener("pagehide", hide);
    s.unwatch = () => {
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("online", online);
      window.removeEventListener("pagehide", hide);
    };
  }

  function wake(s) {
    if (net.mode === "open") {
      beat(s);
      if (!s.dead) stayAwake(s);
    }
    if (s.dead) return;
    replay(s);
    s.pause = 0;
    redial(s);
    if (s.meter) wakeCtx();
  }

  function beat(s) {
    const gap = Math.max(0, Date.now() - s.tick), slept = gap > SLEEP;
    s.tick = Date.now();
    for (const l of [...s.links]) {
      l.silent += Math.min(gap, BEAT * 2);
      if (l.silent < (slept ? SILENCE + BEAT * 3 : SILENCE)) push(l.conn, { t: "_hb" });
      else if (s.isHost) drop(s, l, true);
      else return end(s, "network");
      if (s.dead) return;
    }
    if (slept && s.peer.open) {
      s.peer.disconnect();
      redial(s);
    }
  }

  function openPeer(s, id, ready, taken) {
    const peer = s.peer = new window.Peer(id, { config: { iceServers: iceServers() } });
    const mine = () => !s.dead && s.peer === peer;
    stop(s, s.limit);
    s.limit = later(s, () => fail(s, "network"), BROKER_LIMIT);

    const handle = peer._handleMessage;
    if (typeof handle === "function") peer._handleMessage = (m) => {
      if (m && m.type === "LEAVE") {
        if (!mine()) return;
        if (s.conn && !s.conn.open && m.src === s.conn.peer) fail(s, "notfound");
        const r = s.out.get(m.src);
        if (r && !r.live) redo(s, m.src, r);
        return;
      }
      try { handle.call(peer, m); } catch (e) { console.warn("AbiNet:", e); }
    };

    peer.on("open", () => {
      if (!mine()) return;
      s.pause = 0;
      stop(s, s.again);
      if (!s.up) {
        s.up = true;
        ready();
      } else recall(s);
    });
    peer.on("error", (e) => {
      if (!mine()) return;
      const type = e && e.type;
      if (!s.up) {
        if (type === "webrtc") return;
        if (type === "unavailable-id") return taken();
        return fail(s, type === "browser-incompatible" ? "unsupported" : "network");
      }
      if (type !== "peer-unavailable") return;
      if (net.mode === "connecting") {
        if (s.conn && !s.conn.open) fail(s, "notfound");
        return;
      }
      for (const [to, r] of [...s.out]) if (!r.live && String(e.message).includes(to)) redo(s, to, r);
    });
    peer.on("disconnected", () => {
      if (!mine() || !s.up) return;
      stop(s, s.again);
      s.again = later(s, () => redial(s), Math.min(30000, 1000 * 2 ** Math.min(s.pause++, 5)) * (0.8 + Math.random() * 0.4));
    });
    peer.on("connection", (conn) => {
      if (mine() && s.isHost && net.mode === "open") greet(s, conn);
      else conn.close();
    });
    peer.on("call", (mc) => {
      if (mine()) answer(s, mc);
      else mc.close();
    });
  }

  function redial(s) {
    const peer = s.peer;
    if (!s.up || !peer || peer.destroyed || !peer.disconnected) return;
    stop(s, s.again);
    try { peer.reconnect(); } catch (e) { console.warn("AbiNet:", e); }
    s.again = later(s, () => {
      if (!peer.open && !peer.disconnected) peer.disconnect();
    }, BROKER_LIMIT);
  }

  function guard(conn) {
    conn.parse = (text) => {
      if (text.length > TEXT_LIMIT) return {};
      try {
        const m = JSON.parse(text);
        return m && typeof m === "object" ? m : {};
      } catch (e) { return {}; }
    };
    conn.stringify = (m) => {
      const text = JSON.stringify(m);
      if (text.length > TEXT_LIMIT) console.warn("AbiNet: message is too large", m.t, text.length);
      return text;
    };
  }
  const proper = (m) => !!m && typeof m === "object" && !Array.isArray(m) && typeof m.t === "string" && m.t.length > 0 && m.t.length <= 24;
  const broken = (e) => !!e && (e.type === "negotiation-failed" || e.type === "connection-closed");

  function push(conn, msg) {
    if (!conn || !conn.open) return;
    if (msg.t === "s" && conn.dataChannel && conn.dataChannel.bufferedAmount > PIPE_LIMIT) return;
    try { conn.send(msg); } catch (e) { console.warn("AbiNet:", e); }
  }

  function greet(s, conn) {
    let waiting = 0;
    for (const l of s.links) if (l.slot < 0) waiting++;
    if (conn.serialization !== "json" || !conn.reliable || waiting >= WAITING) return conn.close();
    const g = { conn, slot: -1, silent: 0, count: 0, since: Date.now(), strikes: 0, over: false, gone: false, limit: 0 };
    s.links.add(g);
    g.limit = later(s, () => drop(s, g), HELLO_LIMIT);
    guard(conn);
    conn.on("data", (m) => { if (!s.dead && !g.gone && !g.over) fromGuest(s, g, m); });
    conn.on("close", () => drop(s, g));
    conn.on("error", (e) => { if (broken(e)) drop(s, g); });
  }

  function flooded(g) {
    const span = Math.abs(Date.now() - g.since);
    g.count++;
    if (span >= 1000) {
      g.strikes = g.count * 1000 / span > FLOOD ? g.strikes + 1 : 0;
      g.count = 0;
      g.since = Date.now();
    }
    return g.strikes >= STRIKES;
  }

  function fromGuest(s, g, m) {
    g.silent = 0;
    if (flooded(g)) return drop(s, g, true);
    if (g.count > BURST || !proper(m)) return;
    if (g.slot < 0) {
      if (m.t === "_hello") admit(s, g, m);
      return;
    }
    if (m.t[0] !== "_") return emit("message", m, g.slot);
    if (m.t === "_bye") return drop(s, g);
    if (m.t === "_look" && isLook(m.look) && Date.now() - (g.lookAt || 0) > 150) {
      g.lookAt = Date.now();
      wear(s, g.slot, m.look);
    }
    if (m.t === "_mic" && typeof m.on === "boolean") {
      g.mic = m.on;
      if (!g.micWait) showMic(s, g);
    }
  }

  function showMic(s, g) {
    const p = players[g.slot];
    if (g.gone || !p || p.mic === g.mic) return;
    p.mic = g.mic;
    g.micWait = later(s, () => { g.micWait = null; showMic(s, g); }, MIC_GAP);
    tell(s);
    emit("players");
  }

  function admit(s, g, m) {
    if (m.v !== VERSION) return refuse(s, g, "version");
    if (byPeer(g.conn.peer)) return drop(s, g);
    if (!players.includes(null)) {
      const name = cleanName(m.name, net.defaultName);
      const cut = (l) => l.conn.peerConnection && l.conn.peerConnection.iceConnectionState === "disconnected" && players[l.slot].name === name;
      const lost = [...s.links].find((l) => l.slot > 0 && (l.silent >= LOST || cut(l)));
      if (lost) drop(s, lost, true);
    }
    const slot = players.indexOf(null, 1);
    if (slot < 0) return refuse(s, g, "full");
    stop(s, g.limit);
    g.slot = slot;
    const p = players[slot] = person(slot, cleanName(m.name, net.defaultName), g.conn.peer, false, freeLook(m.look, slot));
    push(g.conn, { t: "_welcome", v: VERSION, slot, list: roster() });
    tell(s, slot);
    syncCalls(s);
    emit("players");
    if (players[slot] === p) emit("joined", slot, p);
  }

  function refuse(s, g, why) {
    g.over = true;
    push(g.conn, { t: "_no", why });
    g.conn.close({ flush: true });
    stop(s, g.limit);
    g.limit = later(s, () => drop(s, g), 2000);
  }

  function drop(s, g, kick) {
    if (s.dead || g.gone) return;
    g.gone = true;
    s.links.delete(g);
    stop(s, g.limit);
    const p = g.slot > 0 ? players[g.slot] : null;
    if (p) players[g.slot] = null;
    if (kick && g.conn.open) {
      push(g.conn, { t: "_drop" });
      later(s, () => g.conn.close(), FLUSH);
    } else g.conn.close();
    if (!p) return;
    hangUp(s, p.peerId);
    hangIn(s, p.peerId);
    tell(s);
    emit("players");
    if (!s.dead) emit("left", g.slot, p);
  }

  const roster = () => players.map((p) => p && { name: p.name, peerId: p.peerId, mic: p.mic, look: p.look });

  function tell(s, except) {
    const msg = { t: "_roster", list: roster() };
    for (const g of s.links) if (g.slot > 0 && g.slot !== except) push(g.conn, msg);
  }

  function reach(s, code) {
    stop(s, s.limit);
    const conn = s.conn = s.peer.connect(PREFIX + code, { reliable: true, serialization: "json" });
    if (!conn) return fail(s, "network");
    const l = { conn, slot: 0, silent: 0 };
    s.links.add(l);
    guard(conn);
    let seen = false, answered = false;
    const lost = () => {
      if (s.dead) return;
      if (conn.peerConnection && conn.peerConnection.remoteDescription) answered = true;
      if (net.mode === "open") end(s, "network");
      else fail(s, seen || !s.peer.open ? "network" : answered ? "blocked" : "notfound");
    };
    s.limit = later(s, lost, JOIN_LIMIT);
    conn.on("iceStateChanged", () => { answered = true; });
    conn.on("open", () => {
      if (s.dead) return;
      seen = true;
      stop(s, s.limit);
      s.limit = later(s, lost, WELCOME_LIMIT);
      push(conn, { t: "_hello", v: VERSION, name: s.name, look: s.look });
    });
    conn.on("data", (m) => {
      if (s.dead) return;
      l.silent = 0;
      if (proper(m)) fromHost(s, code, m);
    });
    conn.on("close", lost);
    conn.on("error", (e) => { if (broken(e)) lost(); });
  }

  function fromHost(s, code, m) {
    const open = net.mode === "open";
    if (m.t[0] !== "_") {
      if (open) emit("message", m, 0);
    } else if (m.t === "_bye") end(s, "host");
    else if (m.t === "_drop") end(s, "network");
    else if (m.t === "_roster" && open) applyRoster(s, m.list, true);
    else if (m.t === "_no" && !open) fail(s, m.why === "full" || m.why === "version" ? m.why : "network");
    else if (m.t === "_welcome" && !open) {
      if (m.v !== VERSION) return fail(s, "version");
      const entry = Array.isArray(m.list) && Number.isInteger(m.slot) && m.slot > 0 && m.slot < MAX && m.list[m.slot];
      if (!entry) return fail(s, "network");
      players[m.slot] = person(m.slot, cleanName(entry.name, s.name), s.peer.id, true, isLook(entry.look) ? entry.look : 0);
      net.slot = m.slot;
      applyRoster(s, m.list, false);
      opened(s, m.slot, code);
      if (s.dead) return;
      for (const mc of s.early.splice(0)) answer(s, mc);
    }
  }

  function applyRoster(s, list, news) {
    if (!Array.isArray(list)) return;
    const came = [], gone = [], ids = new Set([s.peer.id]);
    for (let i = 0; i < MAX; i++) {
      const old = players[i];
      if (old && old.me) {
        if (list[i] && isLook(list[i].look)) old.look = list[i].look;
        continue;
      }
      const e = list[i], id = i ? e && e.peerId : s.conn.peer;
      const ok = typeof id === "string" && /^[\w-]{1,64}$/.test(id) && !ids.has(id) && (!i || typeof e === "object");
      if (ok) ids.add(id);
      if (old && (!ok || old.peerId !== id)) {
        players[i] = null;
        gone.push(old);
      }
      if (!ok) continue;
      const name = cleanName(e && e.name, net.defaultName);
      if (!players[i]) came.push(players[i] = person(i, name, id, false));
      players[i].name = name;
      players[i].look = e && isLook(e.look) ? e.look : 0;
      players[i].mic = !!e && e.mic === true;
    }
    for (const p of gone) {
      hangUp(s, p.peerId);
      hangIn(s, p.peerId);
    }
    if (!news) return;
    syncCalls(s);
    emit("players");
    for (const p of gone) if (!s.dead) emit("left", p.slot, p);
    for (const p of came) if (!s.dead) emit("joined", p.slot, p);
    if (!s.dead) for (const mc of s.early.splice(0)) answer(s, mc);
  }

  const sendable = (msg) => net.mode === "open" && proper(msg) && msg.t[0] !== "_";

  function send(msg) {
    if (sendable(msg)) for (const l of S.links) if (l.slot >= 0) push(l.conn, msg);
  }
  function sendTo(slot, msg) {
    if (sendable(msg) && S.isHost) for (const l of S.links) if (l.slot === slot && slot > 0) push(l.conn, msg);
  }
  function relay(msg, except) {
    if (sendable(msg) && S.isHost) for (const l of S.links) if (l.slot > 0 && l.slot !== except) push(l.conn, msg);
  }

  function audioSession(type) {
    try { if (navigator.audioSession) navigator.audioSession.type = type; } catch (e) { noop(); }
  }
  function release(stream) {
    for (const t of stream.getTracks()) t.stop();
  }

  function setMic(on) {
    const s = S;
    if (!s || net.mode !== "open") return Promise.resolve(false);
    if (!on) {
      micOff(s, false);
      return Promise.resolve(false);
    }
    if (s.stream) return Promise.resolve(true);
    if (s.ask) micOff(s, true);
    const media = navigator.mediaDevices;
    if (!media || !media.getUserMedia) return Promise.reject(error("unsupported"));
    wakeCtx();
    audioSession("play-and-record");
    const turn = ++s.turn;
    const fresh = () => !s.dead && s.turn === turn;
    return s.ask = new Promise((ok) => ok(media.getUserMedia(MIC))).then((stream) => {
      if (!fresh()) {
        release(stream);
        return false;
      }
      s.ask = null;
      micOn(s, stream);
      return true;
    }, (e) => {
      if (!fresh()) return false;
      s.ask = null;
      audioSession("playback");
      if (!s.meter) restCtx();
      const name = e && e.name;
      throw error(name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError" ? "denied" : name === "TypeError" || name === "NotSupportedError" ? "unsupported" : "nomic");
    });
  }

  function micOn(s, stream) {
    s.stream = stream;
    s.own = { stream, meter: undefined, quiet: 0 };
    net.mic = players[net.slot].mic = true;
    for (const t of stream.getTracks()) t.addEventListener("ended", () => { if (s.stream === stream) micOff(s, false); });
    tellMic(s);
    startMeter(s);
    syncCalls(s);
    emit("players");
  }

  function micOff(s, silent) {
    const { stream, own } = s;
    if (!stream && !s.ask) return;
    s.turn++;
    s.ask = s.stream = s.own = null;
    for (const id of [...s.out.keys()]) hangUp(s, id);
    if (stream) release(stream);
    unmeter(own);
    audioSession("playback");
    if (!s.meter) restCtx();
    net.mic = false;
    const me = players[net.slot];
    if (me) Object.assign(me, { mic: false, talking: false, level: 0 });
    if (silent || !stream) return;
    tellMic(s);
    emit("players");
  }

  function tellMic(s) {
    if (s.isHost) tell(s);
    else push(s.conn, { t: "_mic", on: net.mic });
  }

  function syncCalls(s) {
    if (!s.stream) return;
    for (const p of players) if (p && !p.me && !s.out.has(p.peerId)) dial(s, p.peerId, 0);
  }

  function dial(s, id, tries) {
    const r = { mc: null, tries, live: false, resting: false, limit: 0 };
    s.out.set(id, r);
    const mc = r.mc = s.peer.open ? s.peer.call(id, s.stream) : null;
    if (!mc) return redo(s, id, r);
    r.limit = later(s, () => { if (!r.live) redo(s, id, r); }, CALL_LIMIT);
    mc.on("close", () => redo(s, id, r));
    mc.on("error", () => redo(s, id, r));
    mc.on("iceStateChanged", (state) => {
      if (state !== "connected" && state !== "completed") return;
      r.live = true;
      r.tries = 0;
    });
  }

  function redo(s, id, r) {
    if (s.dead || r.resting || s.out.get(id) !== r) return;
    r.resting = true;
    stop(s, r.limit);
    if (r.mc) r.mc.close();
    r.limit = later(s, () => again(s, id, r), Math.min(15000, 1500 * 2 ** Math.min(r.tries, 4)));
  }
  function again(s, id, r) {
    stop(s, r.limit);
    if (s.out.get(id) !== r) return;
    s.out.delete(id);
    const p = byPeer(id);
    if (!s.stream || !p) return;
    dial(s, id, r.tries + 1);
    if (r.tries === 1) emit("unheard", p.slot, p);
  }
  function recall(s) {
    for (const [id, r] of [...s.out]) if (r.resting) again(s, id, r);
    syncCalls(s);
  }

  function hangUp(s, id) {
    const r = s.out.get(id);
    if (!r) return;
    s.out.delete(id);
    stop(s, r.limit);
    if (r.mc) r.mc.close();
  }

  function answer(s, mc) {
    const id = mc.peer;
    if (!byPeer(id)) {
      if (s.isHost || s.early.length >= MAX) return mc.close();
      s.early.push(mc);
      later(s, () => {
        const i = s.early.indexOf(mc);
        if (i < 0) return;
        s.early.splice(i, 1);
        mc.close();
      }, EARLY);
      return;
    }
    hangIn(s, id);
    const r = { mc, audio: null, stream: null, meter: undefined, quiet: 0 };
    s.inc.set(id, r);
    const off = () => { if (s.inc.get(id) === r) hangIn(s, id); };
    mc.on("stream", (stream) => { if (s.inc.get(id) === r && r.stream !== stream) play(s, id, r, stream); });
    mc.on("close", off);
    mc.on("error", off);
    mc.answer();
  }

  function play(s, id, r, stream) {
    r.stream = stream;
    unmeter(r);
    r.meter = undefined;
    let a = r.audio;
    if (!a) {
      a = r.audio = document.createElement("audio");
      a.autoplay = true;
      a.setAttribute("playsinline", "");
      a.style.display = "none";
      document.body.appendChild(a);
    }
    const p = byPeer(id);
    a.muted = !!p && p.muted;
    a.srcObject = stream;
    start(s, a);
    startMeter(s);
  }

  function start(s, a) {
    const run = a.play();
    if (run && run.then) run.then(() => s.stuck.delete(a), () => {
      if (s.dead || !a.srcObject) return;
      s.stuck.add(a);
      arm(s);
    });
  }

  function hangIn(s, id, silent) {
    const r = s.inc.get(id);
    if (!r) return;
    s.inc.delete(id);
    r.mc.close();
    unmeter(r);
    if (r.audio) {
      s.stuck.delete(r.audio);
      r.audio.pause();
      r.audio.srcObject = null;
      r.audio.remove();
    }
    const p = byPeer(id);
    if (!p) return;
    p.level = 0;
    if (!p.talking) return;
    p.talking = false;
    if (!silent) emit("players");
  }

  function setMuted(slot, on) {
    const p = players[slot];
    if (!S || !p || p.me) return;
    p.muted = !!on;
    const r = S.inc.get(p.peerId);
    if (r && r.audio) r.audio.muted = p.muted;
    emit("players");
  }

  function arm(s) {
    if (s.armed || s.dead) return;
    s.armed = true;
    for (const name of GESTURES) window.addEventListener(name, s.tap, { capture: true, passive: true });
  }
  function disarm(s) {
    if (!s.armed) return;
    s.armed = false;
    for (const name of GESTURES) window.removeEventListener(name, s.tap, { capture: true });
  }

  function unlock() {
    const s = S;
    if (!s) return;
    disarm(s);
    if (!ctx || s.meter) wakeCtx();
    if (!s.meter) restCtx();
    for (const a of [...s.stuck]) start(s, a);
    replay(s);
  }

  function replay(s) {
    for (const r of s.inc.values()) if (r.audio && r.audio.paused && !s.stuck.has(r.audio)) start(s, r.audio);
  }

  function wakeCtx() {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    try {
      if (!ctx && Ctx) ctx = new Ctx();
      if (ctx && ctx.state !== "running") Promise.resolve(ctx.resume()).catch(noop);
    } catch (e) { noop(); }
  }
  function restCtx() {
    try { if (ctx) Promise.resolve(ctx.suspend()).catch(noop); } catch (e) { noop(); }
  }

  function startMeter(s) {
    wakeCtx();
    if (!s.meter && ctx) s.meter = setInterval(() => measure(s), 100);
  }

  function unmeter(r) {
    if (r && r.meter) r.meter.src.disconnect();
  }

  function loudness(r) {
    if (r.meter === undefined && ctx.state === "running") {
      try {
        const src = ctx.createMediaStreamSource(r.stream), an = ctx.createAnalyser();
        an.fftSize = 1024;
        src.connect(an);
        r.meter = { src, an, buf: new Uint8Array(an.fftSize) };
      } catch (e) { r.meter = null; }
    }
    if (!r.meter) return 0;
    const { an, buf } = r.meter;
    an.getByteTimeDomainData(buf);
    let sum = 0;
    for (let i = 0; i < buf.length; i++) sum += (buf[i] - 128) ** 2;
    return Math.min(1, Math.sqrt(sum / buf.length) / 128 * 5);
  }

  function measure(s) {
    if (!s.stream && !s.inc.size) {
      clearInterval(s.meter);
      s.meter = 0;
      restCtx();
      return;
    }
    if (ctx.state !== "running" && !s.armed) {
      wakeCtx();
      arm(s);
    }
    let changed = false;
    for (const p of players) {
      const r = p && (p.me ? s.own : s.inc.get(p.peerId));
      if (!r || !r.stream) continue;
      const v = Math.max(loudness(r), p.level * 0.6);
      p.level = v < 0.01 ? 0 : v;
      r.quiet = v < TALK_OFF ? r.quiet + 1 : 0;
      const talking = p.talking ? r.quiet < TALK_HOLD : v > TALK_ON;
      if (talking !== p.talking) changed = true;
      p.talking = talking;
    }
    if (changed) emit("players");
  }

  return net;
})();
