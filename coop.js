window.AbiCoop = (game) => {
  const net = window.AbiNet;
  const LOOKS = [
    { shirt: null, dot: "#14161b", ink: "#ffffff", tag: "#a9b8cf" },
    { shirt: 0xb0182a, dot: "#e5384a", ink: "#ffffff", tag: "#ff5d6c" },
    { shirt: 0x1c4fc4, dot: "#3f86f5", ink: "#ffffff", tag: "#5aa2ff" },
    { shirt: 0x14803c, dot: "#2fb865", ink: "#0b0f17", tag: "#4fd27f" },
    { shirt: 0xd9a400, dot: "#ffd23f", ink: "#0b0f17", tag: "#ffd23f" },
    { shirt: 0xd8560a, dot: "#ff8c3a", ink: "#0b0f17", tag: "#ff8c3a" },
    { shirt: 0x6a24b8, dot: "#a35cf5", ink: "#ffffff", tag: "#c08fff" },
    { shirt: 0xd5d9e0, dot: "#f3f5f8", ink: "#0b0f17", tag: "#ffffff" }
  ];
  const SEND = 1 / 15, DELAY = 110, REBAR_TIME = 5.9, DROP_AT = 0.478, MAX_HP = 120;
  const DAMAGE = { fist: 5, finger: 1 };
  const ACTS = ["finger", "fist", "groundFist", "pull", "wrap"];
  const HELP_REACH = 3.6;
  const IDLE_LIMIT = 30000;
  const RATES = { fist: [2, 3], finger: [4, 6], tap: [4, 4], act: [12, 12], wrap: [0.5, 3], ko: [1, 3], help: [15, 15], load: [1, 6] };
  const $ = (id) => document.getElementById(id);
  const micButton = $("btn-mic");
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const isIndex = (v, list) => Number.isInteger(v) && v >= 0 && v < list.length;
  const isSlot = (v) => Number.isInteger(v) && v >= 0 && v < net.MAX;
  const words = () => game.text().room;
  const fill = (text, slot) => text.replace("{name}", () => nameOf(slot));
  const nameOf = (slot) => (net.players[slot] && net.players[slot].name) || words().defaultName;

  const avatars = new Map();
  const activeAt = new Map();
  const budgets = new Map();
  let world = null, epoch = 0, phase = "lobby", helpCd = 0, sendIn = 0, tickIn = 0, idle = 0, lastSent = "", lastFrame = 0, lastHitNote = 0, moving = false, frame = 0;
  let behind = 0, held = null;
  let mission = 0, notice = "", busy = false, cardsKey = "", lastWords = null, base = 0, lastBeat = 0;

  const active = () => net.mode === "open";
  const inGame = () => active() && phase === "play" && game.state === "playing";
  const emit = (msg) => { msg.e = epoch; net.send(msg); };
  const deliver = (slot, msg) => {
    msg.e = epoch;
    if (slot === net.slot) receive(msg, net.slot);
    else net.sendTo(slot, msg);
  };
  const hear = (level, run) => { if (level > 0) game.atLevel(level, run); };
  const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
  const loudness = (pos) => game.city() && flat(pos, game.player.root.position) > 75 ? 0 : clamp(1.05 - flat(pos, game.player.root.position) / 26, 0.25, 0.85);

  function lookOf(slot) {
    const p = net.players[slot];
    if (p) return LOOKS[p.look];
    return LOOKS[net.players.some(q => q && !q.look) ? 1 : 0];
  }

  function makeTag(slot) {
    const canvas = document.createElement("canvas");
    canvas.width = 256;
    canvas.height = 80;
    const map = new THREE.CanvasTexture(canvas);
    map.colorSpace = THREE.SRGBColorSpace;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, toneMapped: false, fog: false }));
    sprite.scale.set(2.56, 0.8, 1);
    sprite.renderOrder = 6;
    let shown = "";
    const draw = (name, hp, talking) => {
      const color = lookOf(slot).tag, key = [name, Math.ceil(hp), talking, color].join("|");
      if (key === shown) return;
      shown = key;
      const g = canvas.getContext("2d");
      g.clearRect(0, 0, 256, 80);
      g.font = "800 30px 'Segoe UI', system-ui, sans-serif";
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.lineWidth = 7;
      g.lineJoin = "round";
      g.strokeStyle = "rgba(6,9,14,0.85)";
      const label = (talking ? "🎤 " : "") + name;
      g.strokeText(label, 128, 28, 244);
      g.fillStyle = color;
      g.fillText(label, 128, 28, 244);
      g.fillStyle = "rgba(6,9,14,0.75)";
      g.fillRect(58, 54, 140, 14);
      g.fillStyle = hp > 40 ? "#4fd27f" : "#ff4d5e";
      g.fillRect(61, 57, 134 * clamp(hp / MAX_HP, 0, 1), 8);
      map.needsUpdate = true;
    };
    return { sprite, draw, dispose() { map.dispose(); sprite.material.dispose(); } };
  }

  function makeAvatar(slot) {
    const root = new THREE.Group();
    root.visible = false;
    const actor = window.ElminRig.actor();
    actor.tint(lookOf(slot).shirt);
    const tag = makeTag(slot);
    tag.sprite.frustumCulled = false;
    root.add(tag.sprite);
    const a = {
      slot, root, actor, tag, rope: null, queue: [], skew: null, fresh: true, mode: 0, taps: 0, dropped: true, hp: MAX_HP, speed: 0,
      attackTimer: 0, attackType: null, pullTimer: 0, rebarAnimTimer: 0,
      rebarFailMode: false, rebarFailPower: 0, rebarFailProgress: 0, rebarFailShow: 0, rebarFailDropped: false, hurt: 0, down: 0
    };
    avatars.set(slot, a);
    if (world) settle(a);
    return a;
  }

  function settle(a) {
    world.add(a.root);
    a.actor.attach(a.root, game.material);
    a.rope = null;
    a.queue = [];
    a.fresh = true;
    a.root.visible = false;
    const at = game.spawnAt(a.slot);
    a.root.position.set(at.x, 0, at.z);
    a.root.rotation.set(0, at.yaw, 0);
    a.air = 0;
    Object.assign(a, { mode: 0, taps: 0, dropped: true, hp: MAX_HP, attackTimer: 0, pullTimer: 0, rebarAnimTimer: 0, rebarFailMode: false, rebarFailPower: 0, rebarFailProgress: 0, rebarFailShow: 0, rebarFailDropped: false, hurt: 0, down: 0 });
  }

  function dropAvatar(slot) {
    const a = avatars.get(slot);
    if (!a) return;
    avatars.delete(slot);
    activeAt.delete(slot);
    a.actor.detach();
    a.tag.dispose();
    if (a.root.parent) a.root.parent.remove(a.root);
    if (a.rope) {
      a.rope.removeFromParent();
      a.rope.geometry.dispose();
    }
  }

  const avatarOf = (slot) => avatars.get(slot) || makeAvatar(slot);

  function enter(group) {
    world = group;
    if (!active()) return;
    window.ElminRig.tint(lookOf(net.slot).shirt);
    net.players.forEach(p => { if (p && !p.me) avatarOf(p.slot); });
    const spare = net.players.indexOf(null);
    if (spare > 0) avatarOf(spare);
    avatars.forEach(settle);
    activeAt.clear();
    helpCd = sendIn = 0;
    lastSent = "";
  }

  function dress() {
    if (!active()) return;
    window.ElminRig.tint(lookOf(net.slot).shirt);
    avatars.forEach(a => { if (net.players[a.slot]) a.actor.tint(lookOf(a.slot).shirt); });
  }

  const reveal = (on) => avatars.forEach(a => { a.root.visible = on; });

  const reachOf = () => game.city() ? game.city().half + 5 : 30;
  const validState = (d) => Array.isArray(d) && d.length === 13 && d.every(v => Number.isFinite(v) && Math.abs(v) < 1e10) && Math.abs(d[1]) < reachOf() && Math.abs(d[2]) < reachOf() && d[12] >= 0 && d[12] < 20;

  function feed(slot, d) {
    const a = avatarOf(slot), now = performance.now(), gap = now - d[0];
    const last = a.queue[a.queue.length - 1];
    if (last && d[0] <= last[0]) return;
    noteActivity(slot, d);
    a.heard = now;
    a.skew = a.skew === null || Math.abs(gap - a.skew) > 4000 ? gap : Math.min(a.skew + Math.max(0.5, (gap - a.skew) * 0.05), gap);
    a.queue.push(d);
    if (a.queue.length > 40) a.queue.shift();
  }

  function noteActivity(slot, d) {
    const key = d.slice(1, 7).join(), seen = activeAt.get(slot);
    if (!seen || seen.key !== key) activeAt.set(slot, { key, time: performance.now() });
  }

  function reclaimIdle() {
    if (net.players.filter(Boolean).length < 2) return;
    activeAt.forEach((seen, slot) => {
      if (performance.now() - seen.time > IDLE_LIMIT) giveBack(slot);
    });
  }

  function myState(now) {
    const p = game.player, s = game.struggle, r = (v, k) => Math.round(v * k) / k;
    const fold = s.active && s.mode === "foldFail";
    const mode = fold ? 3 : s.active ? 2 : p.rebarAnimTimer > 0 ? 1 : 0;
    const yaw = Math.atan2(Math.sin(p.root.rotation.y), Math.cos(p.root.rotation.y));
    return [
      Math.round(now), r(p.root.position.x, 100), r(p.root.position.z, 100), r(yaw, 100), mode, r(p.rebarAnimTimer, 100), p.taps,
      r(clamp(p.rebarFailProgress || 0, -1, 2), 100), r(p.rebarFailShow || 0, 100), p.rebarFailDropped ? 1 : 0, Math.ceil(p.hp), r(p.down, 100), r(Math.max(0, p.air), 100)
    ];
  }

  function mayDrop(a, now) {
    if (now - (a.dropAt || -1e9) < 3000) return false;
    a.dropAt = now;
    return true;
  }

  function animateAvatar(a, dt, now) {
    a.attackTimer = Math.max(0, a.attackTimer - dt);
    a.pullTimer = Math.max(0, a.pullTimer - dt);
    a.hurt = Math.max(0, a.hurt - dt * 3.2);
    a.rebarFailPower = a.rebarFailMode ? Math.max(0.1, a.rebarFailPower - dt * 1.3) : 0;
    if (!a.queue.length) return;
    const t = now - a.skew - DELAY, q = a.queue;
    while (q.length > 1 && q[1][0] <= t) q.shift();
    const from = q[0], to = q[1] || from;
    if (a.fresh && t < from[0]) return;
    const k = to === from ? 0 : clamp((t - from[0]) / Math.max(1, to[0] - from[0]), 0, 1);
    const pos = a.root.position, x = lerp(from[1], to[1], k), z = lerp(from[2], to[2], k);
    a.speed = a.fresh || dt <= 0 ? 0 : Math.hypot(x - pos.x, z - pos.z) / dt;
    pos.x = x;
    pos.z = z;
    const lift = lerp(from[12], to[12], k);
    a.rise = Math.abs(lift - a.air) > 0.004 ? 1 : 0;
    a.air = pos.y = lift;
    a.root.rotation.y = from[3] + Math.atan2(Math.sin(to[3] - from[3]), Math.cos(to[3] - from[3])) * k;
    a.hp = clamp(from[10], 0, MAX_HP);
    a.down = clamp(lerp(from[11], to[11], k), 0, 1);

    const mode = from[4], same = to[4] === mode;
    const at = (i) => same ? lerp(from[i], to[i], k) : from[i];
    const level = loudness(pos);
    const bending = mode === 1 || mode === 2;
    if (bending && a.mode !== 1 && a.mode !== 2) a.dropped = at(5) <= DROP_AT;
    a.rebarAnimTimer = bending ? clamp(at(5), 0.01, REBAR_TIME) : 0;
    if (mode === 3 && !a.rebarFailMode) Object.assign(a, { rebarFailMode: true, rebarFailDropped: from[9] === 1, attempt: from[7] > 0.2 ? 4 : Math.round(from[7] / 0.06) });
    if (mode === 3) {
      a.rebarFailProgress = at(7);
      a.rebarFailShow = at(8);
      if (from[9] === 1 && !a.rebarFailDropped) {
        a.rebarFailDropped = true;
        if (mayDrop(a, now)) game.dropBundle(pos, forward(a), a.actor);
      }
    } else if (a.rebarFailMode) Object.assign(a, { rebarFailMode: false, rebarFailProgress: 0, rebarFailShow: 0, rebarFailDropped: false });
    if (from[6] !== a.taps) {
      const heard = !a.fresh && mode > 1 && allowed("tap", a.slot, 0);
      if (!a.fresh && mode === 3) {
        const before = a.mode === 3 ? a.attempt : 0;
        a.rebarFailPower = 1;
        a.attempt = before + (a.mode === 3 ? Math.max(1, from[6] - a.taps) : 1);
        if (heard) hear(level, () => game.sounds.fold(before < 3 && a.attempt >= 3, before === 0 ? 0.25 : 0));
      } else if (!a.fresh && mode === 2) {
        if (heard) hear(level, () => game.sounds.slice(clamp((1 - at(5) / REBAR_TIME) / 0.88, 0, 1) * 0.88, 0.85));
      }
      a.taps = from[6];
    }
    if (bending && !a.dropped && a.rebarAnimTimer <= DROP_AT) {
      a.dropped = true;
      if (mayDrop(a, now)) {
        game.dropBent(pos, forward(a), a.root.rotation.y, a.actor);
        hear(level, game.sounds.rebar);
      }
    }
    a.mode = mode;
    a.fresh = false;
    a.root.visible = true;
  }

  const forward = (a) => new THREE.Vector3(Math.sin(a.root.rotation.y), 0, Math.cos(a.root.rotation.y));

  function drawRope(a) {
    const truck = game.truck;
    const on = !!truck && !truck.pulled && a.root.visible && a.down < 0.05 && a.root.position.distanceTo(truck.group.position) < 7.5;
    if (!on) {
      if (a.rope) a.rope.visible = false;
      return;
    }
    if (!a.rope) {
      const geo = new THREE.CylinderGeometry(0.055, 0.055, 1, 8);
      geo.rotateX(Math.PI / 2);
      a.rope = new THREE.Mesh(geo, AbiWorld.ropeMaterial());
      a.rope.castShadow = true;
      world.add(a.rope);
    }
    const hand = a.actor.handPoint(new THREE.Vector3()) || a.root.position.clone().setY(1.5);
    const hook = truck.group.position.clone().add(truck.hook);
    a.rope.visible = true;
    a.rope.position.copy(hand).lerp(hook, 0.5);
    a.rope.scale.set(1, 1, hand.distanceTo(hook));
    a.rope.lookAt(hook);
  }

  function update(dt, now) {
    moving = false;
    if (!active() || !world || !game.player) return;
    lastFrame = now;
    frame++;
    helpCd = Math.max(0, helpCd - dt);
    if (inGame()) {
      sendIn -= dt;
      idle += dt;
      if (sendIn <= 0) {
        sendIn = Math.max(0, sendIn + SEND);
        const d = myState(now), key = d.slice(1).join();
        noteActivity(net.slot, d);
        if (key !== lastSent || idle > 0.4) {
          lastSent = key;
          idle = 0;
          if (net.isHost) emit({ t: "s", p: 0, d });
          else emit({ t: "s", d });
        }
      }
      if (net.isHost) {
        tickIn -= dt;
        if (tickIn <= 0) {
          tickIn = 1;
          emit({ t: "tick", time: game.timer, score: game.score, marks: game.marks });
        }
      }
    }
    if (phase !== "play") return;
    avatars.forEach(a => {
      const player = net.players[a.slot];
      animateAvatar(a, dt, now);
      if (!a.root.visible) return;
      const acting = a.attackTimer > 0 || a.pullTimer > 0 || a.mode > 0 || a.hurt > 0 || a.down > 0 || a.speed > 0.05;
      moving = moving || acting;
      const far = game.camera.position.distanceTo(a.root.position) > 26;
      if (!far || (frame + a.slot) % 2 === 0) a.actor.update(a, now);
      a.tag.sprite.position.y = lerp(4.75, 1.7, a.down);
      a.tag.draw(nameOf(a.slot), a.hp, !!player && player.talking);
      drawRope(a);
    });
    if (frame % 15 === 0) paintBars();
  }

  function separate(pos, dt) {
    if (!inGame() || game.struggle.active || game.player.downTime !== null) return;
    let pushed = false;
    avatars.forEach(a => {
      if (!a.root.visible || a.down > 0.3 || Math.abs(a.air - game.player.air) > 2) return;
      const dx = pos.x - a.root.position.x, dz = pos.z - a.root.position.z, d = Math.hypot(dx, dz), gap = 1.45 - d;
      if (gap <= 0) return;
      const k = gap * (1 - Math.exp(-dt * 14)), ux = d > 0.01 ? dx / d : net.slot % 2 ? 1 : -1, uz = d > 0.01 ? dz / d : 0;
      pos.x += ux * k;
      pos.z += uz * k;
      game.keepInside(pos);
      pushed = true;
    });
    if (pushed) AbiWorld.collide(pos, 0.7, game.player.air);
  }

  function act(kind) {
    if (!inGame()) return;
    if (net.isHost) emit({ t: "act", p: 0, a: kind });
    else emit({ t: "act", a: kind });
  }

  function showAct(slot, kind) {
    const a = avatarOf(slot);
    if (!a.root.visible) return;
    const level = loudness(a.root.position);
    if (kind === "pull") {
      a.pullTimer = 0.6;
      hear(level, game.sounds.pull);
    } else if (kind === "wrap") {
      game.dust(a.root.position);
      hear(level, game.sounds.wrap);
    } else {
      a.attackType = kind;
      a.attackTimer = kind === "finger" ? 0.28 : 0.58;
      if (kind === "finger" && performance.now() - (a.spoke || 0) > 200) {
        a.spoke = performance.now();
        hear(level, game.sounds.abi);
      }
    }
  }

  function punch(kind, fwd) {
    if (!inGame()) return false;
    const me = game.player.root.position;
    let landed = false;
    avatars.forEach(a => {
      if (!a.root.visible || a.down > 0.05 || Math.abs(a.air - game.player.air) > 2.4) return;
      const dx = a.root.position.x - me.x, dz = a.root.position.z - me.z;
      const ahead = dx * fwd.x + dz * fwd.z, side = Math.abs(dx * fwd.z - dz * fwd.x);
      if (ahead < 0.2 || ahead > 2.9 || side > 1.1) return;
      landed = true;
      a.hurt = 1;
      if (kind === "fist") hear(0.75, game.sounds.hit);
      const msg = { t: "hurt", p: net.slot, to: a.slot, a: kind, x: Math.round(fwd.x * 100) / 100, z: Math.round(fwd.z * 100) / 100 };
      emit(msg);
    });
    return landed;
  }

  function takeHurt(msg) {
    if (msg.p === net.slot) return;
    if (msg.to !== net.slot) {
      const a = avatars.get(msg.to);
      if (!a || !a.root.visible) return;
      a.hurt = 1;
      if (msg.a === "fist" && performance.now() - (a.struckAt || 0) > 200) {
        a.struckAt = performance.now();
        hear(loudness(a.root.position), game.sounds.hit);
      }
      return;
    }
    if (game.state !== "playing" || game.player.downTime !== null) return;
    const by = avatars.get(msg.p);
    if (!by || !by.root.visible || flat(by.root.position, game.player.root.position) > 6) return;
    const size = Math.hypot(msg.x, msg.z) || 1;
    if (msg.a === "fist") hear(0.85, game.sounds.hit);
    const fell = game.hurtPlayer(DAMAGE[msg.a], msg.x / size, msg.z / size);
    const now = performance.now();
    if (fell) {
      game.showCallout(fill(words().knocked, msg.p));
      if (net.isHost) deliver(msg.p, { t: "ko", p: 0, to: msg.p });
      else emit({ t: "ko", to: msg.p });
    } else if (now - lastHitNote > 1600) {
      lastHitNote = now;
      game.showCallout(fill(words().hitBy, msg.p));
    }
  }

  function helpTarget() {
    if (!inGame() || !game.free()) return null;
    const me = game.player.root.position;
    let best = null, reach = HELP_REACH;
    avatars.forEach(a => {
      if (!a.root.visible || (a.mode !== 2 && a.mode !== 3) || a.rebarFailShow > 0 || a.rebarFailDropped || performance.now() - a.heard > 1500) return;
      const d = flat(me, a.root.position);
      if (d < reach) { reach = d; best = a; }
    });
    return best;
  }

  function help() {
    const a = helpTarget();
    if (!a) return false;
    if (helpCd > 0) return true;
    helpCd = 1;
    const p = game.player, dx = a.root.position.x - p.root.position.x, dz = a.root.position.z - p.root.position.z;
    if (!game.is1p()) p.root.rotation.y = Math.atan2(dx, dz);
    p.pullTimer = 0.6;
    act("pull");
    if (net.isHost) deliver(a.slot, { t: "help", p: 0, to: a.slot });
    else emit({ t: "help", to: a.slot });
    return true;
  }

  function want(i) {
    const r = game.pickups[i], now = performance.now();
    if (r.leftAt) {
      const near = now - r.leftAt < 500;
      r.leftAt = near ? now : 0;
      if (near) return;
    }
    if (net.isHost) grant(i, 0);
    else if (!r.asked || now - r.asked > 1500) {
      r.asked = now;
      emit({ t: "want", i, g: r.g });
    }
  }

  function grant(i, slot) {
    const r = game.pickups[i];
    if (!r || r.collected) return;
    if (game.city() && game.pickups.filter(o => o.collected && !o.used && o.by === slot).length >= 4) return;
    r.by = slot;
    game.takePickup(i, slot === 0);
    emit({ t: "pick", i, p: slot, g: r.g });
  }

  function giveBack(slot) {
    game.pickups.forEach((r, i) => {
      if (!r.collected || r.used || r.by !== slot) return;
      game.returnPickup(i);
      emit({ t: "unpick", i, g: r.g });
    });
  }

  function struck(kind, i) {
    if (!active()) return;
    const o = game.breakables[kind]()[i];
    if (net.isHost) emit({ t: "obj", k: kind, i, n: o.hits, p: 0, g: o.g });
    else emit({ t: "hit", k: kind, i, g: o.g });
  }

  function bent(i, counts) {
    if (active() && i >= 0) emit({ t: "bent", i, c: counts ? 1 : 0, p: net.slot, g: game.pickups[i].g });
  }

  function placed(k, i, g, x, z) {
    if (active() && net.isHost) emit({ t: "place", k, i, g, x, z });
  }

  const stale = (msg, o) => (msg.g || 0) !== (o.g || 0);
  const places = () => active() ? [...avatars.values()].filter(a => net.players[a.slot] && a.root.visible).map(a => a.root.position) : [];
  const mates = () => active() ? [...avatars.values()].filter(a => net.players[a.slot] && a.root.visible).map(a => ({ x: a.root.position.x, z: a.root.position.z, yaw: a.root.rotation.y, color: lookOf(a.slot).tag })) : [];

  function pulled() {
    act("pull");
    if (!active()) return;
    if (net.isHost) emit({ t: "truck", p: game.truck.progress });
    else emit({ t: "pull" });
  }

  function setTruck(percent, instantly) {
    const truck = game.truck;
    if (!truck || truck.pulled) return;
    truck.progress = Math.max(truck.progress, clamp(percent, 0, 100));
    if (instantly) {
      const step = truck.startX - truck.progress / 10 - truck.group.position.x;
      truck.group.position.x += step;
      truck.solid.x += step;
    }
    game.updateHUD();
  }

  const snapshot = () => game.city() ? {
    t: "snap", m: game.mission, time: game.timer, race: game.race, marks: game.marks, slots: game.layout(),
    done: [game.progress.concretes, game.progress.rebarsUsed]
  } : ({
    t: "snap", m: game.mission, time: game.timer, score: game.score,
    hits: Object.fromEntries(Object.keys(game.breakables).map(k => [k, game.breakables[k]().map(o => o.hits)])),
    picks: game.pickups.map(r => [r.collected ? 1 : 0, r.used ? 1 : 0, r.by]),
    bends: game.progress.rebarsUsed || 0,
    truck: game.truck ? game.truck.progress : 0, pulled: !!game.truck && game.truck.pulled
  });

  function restore(msg) {
    begin(msg.m, 0);
    if (msg.m > 4) {
      game.setLayout(msg.slots);
      if (Array.isArray(msg.marks)) game.setMarks(msg.marks, true);
      if (Array.isArray(msg.done)) Object.assign(game.progress, { concretes: Number(msg.done[0]) || 0, rebarsUsed: Number(msg.done[1]) || 0 });
      if (game.timer !== null && Number.isFinite(msg.time)) game.timer = msg.time;
      game.updateHUD();
      return;
    }
    Object.keys(game.breakables).forEach(k => {
      const list = game.breakables[k](), hits = msg.hits && Array.isArray(msg.hits[k]) ? msg.hits[k] : [];
      list.forEach((o, i) => {
        const n = clamp(Number(hits[i]) || 0, 0, o.maxHits);
        while (o.hits < n && !o.broken) game.applyStrike(k, i, o.pos.clone().add(new THREE.Vector3(0, 0, 2)), 0);
      });
    });
    (Array.isArray(msg.picks) ? msg.picks : []).forEach((p, i) => {
      const r = game.pickups[i];
      if (!r || !Array.isArray(p) || !p[0]) return;
      r.collected = true;
      r.used = !!p[1];
      r.by = p[2];
      r.group.visible = false;
    });
    if ("rebarsUsed" in game.progress) game.progress.rebarsUsed = clamp(Number(msg.bends) || 0, 0, 9);
    if (game.truck) {
      setTruck(Number(msg.truck) || 0, true);
      if (msg.pulled) game.truck.pulled = true;
    }
    game.score = Number(msg.score) || 0;
    if (game.timer !== null && Number.isFinite(msg.time)) game.timer = msg.time;
    game.updateHUD();
  }

  function begin(m, points) {
    phase = "play";
    mission = m;
    base = points;
    notice = "";
    $("room-overlay").classList.add("hidden");
    game.beginMission(m, points);
    render();
  }

  function startMission(m, points) {
    game.whenShown(m, () => {
      if (!active() || !net.isHost) return;
      epoch++;
      emit({ t: "start", m, score: points, race: game.race });
      begin(m, points);
      if (m > 4) emit({ t: "slots", slots: game.layout() });
    });
  }

  function toLobby() {
    phase = "lobby";
    game.returnToMenu();
    openRoom();
    render();
  }

  function allowed(kind, who, to) {
    const key = `${kind}:${who}:${to}`, now = performance.now(), [rate, burst] = RATES[kind];
    const b = budgets.get(key) || { left: burst, time: now };
    b.left = Math.min(burst, b.left + (now - b.time) / 1000 * rate);
    b.time = now;
    budgets.set(key, b);
    if (b.left < 1) return false;
    b.left--;
    return true;
  }

  const okMission = (m) => Number.isInteger(m) && m >= 0 && m < 9;

  function receive(msg, from) {
    const host = net.isHost;
    if (host && msg.p !== undefined && from !== 0 && msg.p !== from) return;
    if (!host && ["start", "snap", "lobby"].includes(msg.t)) {
      if (!okMission(msg.m)) return;
      if (msg.t !== "lobby" && !allowed("load", 0, 0)) return leaveRoom();
      epoch = Number(msg.e) || 0;
      mission = msg.m;
      game.race = !!msg.race;
      if (msg.t === "lobby") toLobby();
      else if (msg.t === "start") begin(msg.m, Number(msg.score) || 0);
      else restore(msg);
      return;
    }
    if (msg.e !== epoch || phase === "lobby") return;
    const who = host ? from : msg.p;
    switch (msg.t) {
      case "s":
        if (!isSlot(who) || who === net.slot || !validState(msg.d)) return;
        feed(who, msg.d);
        if (host) net.relay({ t: "s", p: who, d: msg.d, e: epoch }, who);
        return;
      case "act":
        if (!isSlot(who) || who === net.slot || !ACTS.includes(msg.a) || !allowed(msg.a === "wrap" ? "wrap" : "act", who, 0)) return;
        showAct(who, msg.a);
        if (host) net.relay({ t: "act", p: who, a: msg.a, e: epoch }, who);
        return;
      case "hurt":
        if (!isSlot(who) || !isSlot(msg.to) || msg.to === who || !Object.hasOwn(DAMAGE, msg.a) || !Number.isFinite(msg.x) || !Number.isFinite(msg.z)) return;
        if (!allowed(msg.a, who, msg.to)) return;
        if (host) net.relay({ t: "hurt", p: who, to: msg.to, a: msg.a, x: msg.x, z: msg.z, e: epoch }, who);
        takeHurt({ ...msg, p: who });
        return;
      case "ko":
        if (!isSlot(who) || !isSlot(msg.to) || !allowed("ko", who, msg.to)) return;
        if (msg.to === net.slot) game.showCallout(fill(words().knockedOut, who));
        else if (host) deliver(msg.to, { t: "ko", p: who, to: msg.to });
        return;
      case "help":
        if (!isSlot(who) || !isSlot(msg.to) || !allowed("help", who, msg.to)) return;
        if (msg.to === net.slot) {
          if (game.state === "playing" && game.pushRebar(true)) game.showCallout(fill(words().helped, who));
        } else if (host) deliver(msg.to, { t: "help", p: who, to: msg.to });
        return;
    }
    if (host) {
      if (game.state !== "playing") return;
      if (msg.t === "hit") {
        const list = typeof msg.k === "string" && Object.hasOwn(game.breakables, msg.k) ? game.breakables[msg.k]() : null;
        if (!list || !isIndex(msg.i, list) || list[msg.i].broken || stale(msg, list[msg.i])) return;
        const pos = avatarOf(from).root.position;
        game.applyStrike(msg.k, msg.i, pos, loudness(pos), from);
        emit({ t: "obj", k: msg.k, i: msg.i, n: list[msg.i].hits, p: from, g: list[msg.i].g });
        game.updateHUD();
      } else if (msg.t === "want") {
        if (isIndex(msg.i, game.pickups) && !stale(msg, game.pickups[msg.i])) grant(msg.i, from);
      } else if (msg.t === "bent") {
        if (!isIndex(msg.i, game.pickups) || stale(msg, game.pickups[msg.i])) return;
        if (!game.pickups[msg.i].collected) grant(msg.i, from);
        if (game.pickups[msg.i].by !== from) return;
        game.bendDone(msg.i, !!msg.c, from);
        emit({ t: "bent", i: msg.i, c: msg.c ? 1 : 0, p: from, g: msg.g });
      } else if (msg.t === "pull") {
        if (!game.truck || game.truck.pulled) return;
        setTruck(game.truck.progress + game.pullStep());
        emit({ t: "truck", p: game.truck.progress });
      }
      if (performance.now() - lastFrame > 1500) game.checkVictory();
      return;
    }
    if (msg.t === "obj") {
      const list = typeof msg.k === "string" && Object.hasOwn(game.breakables, msg.k) ? game.breakables[msg.k]() : null;
      if (!list || !isIndex(msg.i, list) || !Number.isInteger(msg.n) || stale(msg, list[msg.i])) return;
      const o = list[msg.i], a = avatars.get(msg.p), pos = a ? a.root.position : o.pos.clone().add(new THREE.Vector3(0, 0, 2));
      while (o.hits < Math.min(msg.n, o.maxHits) && !o.broken) game.applyStrike(msg.k, msg.i, pos, loudness(pos), isSlot(msg.p) ? msg.p : 0);
      game.updateHUD();
    } else if (msg.t === "pick") {
      if (!isIndex(msg.i, game.pickups) || game.pickups[msg.i].collected || stale(msg, game.pickups[msg.i])) return;
      game.pickups[msg.i].by = msg.p;
      game.takePickup(msg.i, msg.p === net.slot);
    } else if (msg.t === "unpick") {
      if (!isIndex(msg.i, game.pickups) || !game.pickups[msg.i].collected || game.pickups[msg.i].used || stale(msg, game.pickups[msg.i])) return;
      game.pickups[msg.i].asked = 0;
      game.returnPickup(msg.i);
    } else if (msg.t === "bent") {
      if (isIndex(msg.i, game.pickups) && !stale(msg, game.pickups[msg.i])) game.bendDone(msg.i, !!msg.c, isSlot(msg.p) ? msg.p : 0);
    } else if (msg.t === "place") {
      const list = game.city() && (msg.k === 0 || msg.k === 1) ? (msg.k ? game.pickups : game.breakables.concrete()) : null;
      if (!list || !isIndex(msg.i, list) || !Number.isInteger(msg.g) || msg.g <= list[msg.i].g || ![msg.x, msg.z].every(v => Number.isFinite(v) && Math.abs(v) < reachOf())) return;
      game.place(msg.k, msg.i, msg.g, msg.x, msg.z);
    } else if (msg.t === "slots") {
      if (game.city()) game.setLayout(msg.slots);
    } else if (msg.t === "truck") {
      setTruck(Number(msg.p) || 0);
    } else if (msg.t === "tick") {
      if (game.timer !== null && Number.isFinite(msg.time)) game.timer = msg.time;
      if (game.city()) {
        const low = Array.isArray(msg.marks) && msg.marks[net.slot] < game.score;
        behind = low ? behind + 1 : 0;
        if (Array.isArray(msg.marks)) game.setMarks(msg.marks, behind > 2);
      } else if (Number.isFinite(msg.score) && msg.score > game.score) game.score = msg.score;
      game.updateHUD();
    } else if (msg.t === "end") {
      if (game.state === "playing" && ["victory", "gameover", "finish"].includes(msg.how)) {
        if (Array.isArray(msg.marks) && game.city()) game.setMarks(msg.marks, true);
        else if (Number.isFinite(msg.score)) game.score = msg.score;
        game.endMission(msg.how);
      }
    }
  }

  function ended(how) {
    if (!active()) return;
    phase = "end";
    if (net.isHost) emit({ t: "end", how, score: game.score, marks: game.marks });
  }

  function modal(mode, title, desc, add) {
    if (!active()) return false;
    const t = game.text(), r = t.room, m = mission;
    if (mode === "paused") {
      title.textContent = r.title;
      desc.textContent = `${r.code}: ${net.code}`;
      add(t.resumeBtn, "btn-primary", game.togglePause);
      if (net.isHost) add(t.restartBtn, "btn-secondary", () => startMission(m, base));
    } else if (mode === "finish") {
      const list = net.players.filter(Boolean).map(p => ({ name: p.name, points: game.marks[p.slot] })).sort((a, b) => b.points - a.points);
      const tie = list.length > 1 && list[0].points === list[1].points;
      title.textContent = tie ? t.raceTie : t.raceWinner.replace("{name}", () => list[0].name);
      desc.textContent = list.map((p, i) => `${["🥇", "🥈", "🥉", "4."][i]} ${p.name} — ${p.points}`).join("\n") + (net.isHost ? "" : "\n" + r.ends);
      if (net.isHost) add(t.restartBtn, "btn-primary", () => startMission(m, 0));
    } else if (mode === "gameover") {
      title.textContent = t.gameOverTitle;
      desc.textContent = net.isHost ? t.gameOverDesc : r.ends;
      if (net.isHost) add(t.restartBtn, "btn-primary", () => startMission(m, base));
    } else {
      const next = m < 4;
      title.textContent = next ? t.victoryTitle : t.allClearTitle;
      desc.textContent = `${next ? "" : t.allClearDesc + " "}${t.scoreLabel}: ${game.score}${net.isHost ? "" : " • " + r.ends}`;
      if (net.isHost && next) add(t.nextMissionBtn, "btn-primary", () => startMission(m + 1, game.score));
    }
    if (net.isHost) add(r.lobby, "btn-secondary", hostLobby);
    add(net.isHost ? r.close : r.leave, "btn-secondary", leaveRoom);
    return true;
  }

  function hostLobby() {
    epoch++;
    emit({ t: "lobby", m: mission, race: game.race });
    toLobby();
  }

  function clearRoom() {
    [...avatars.keys()].forEach(dropAvatar);
    window.ElminRig.tint(null);
    phase = "lobby";
    epoch = 0;
    moving = false;
    budgets.clear();
  }

  function leaveRoom() {
    net.leave();
    clearRoom();
    game.returnToMenu();
    notice = "";
    render();
  }

  net.on.message = (msg, from) => {
    if (held) { held.push([msg, from]); return; }
    if (net.isHost || !msg || !["start", "snap"].includes(msg.t) || !(msg.m > 4)) return receive(msg, from);
    held = [];
    game.whenShown(5, () => {
      const queue = held;
      held = null;
      if (!active()) return;
      receive(msg, from);
      queue.forEach(([m, f]) => receive(m, f));
    });
  };
  net.on.joined = (slot) => {
    if (game.city()) game.marks[slot] = 0;
    if (net.isHost) {
      if (phase === "play" && game.state === "playing") net.sendTo(slot, { ...snapshot(), e: epoch });
      else net.sendTo(slot, { t: "lobby", m: mission, race: game.race, e: epoch });
    }
    if (phase === "play") {
      avatarOf(slot);
      game.showCallout(fill(words().joined, slot));
    }
    render();
  };
  net.on.left = (slot, player) => {
    if (net.isHost && phase === "play") giveBack(slot);
    dropAvatar(slot);
    if (phase === "play" && player) game.showCallout(words().left.replace("{name}", () => player.name));
    render();
  };
  net.on.players = () => {
    dress();
    render();
  };
  net.on.unheard = (slot) => {
    notice = fill(words().voiceFail, slot);
    if (phase === "play") game.showCallout(notice);
    render();
  };
  net.on.closed = (reason) => {
    clearRoom();
    game.returnToMenu();
    notice = reason === "host" ? words().hostLeft : words().lost;
    openRoom();
    render();
  };

  setInterval(() => {
    const late = performance.now() - lastBeat > 5000;
    lastBeat = performance.now();
    if (!inGame() || !net.isHost) return;
    if (late) activeAt.forEach(seen => { seen.time = performance.now(); });
    reclaimIdle();
    const gap = performance.now() - lastFrame;
    if (gap < 1500) return;
    if (game.timer !== null) game.timer = Math.max(0, game.timer - 1);
    game.recycle(1);
    if (game.truck && !game.truck.pulled && game.truck.progress >= 100) {
      setTruck(100, true);
      game.truckDone();
    }
    emit({ t: "tick", time: game.timer, score: game.score, marks: game.marks });
    if (game.timer !== null && game.timer <= 0) game.endMission(game.city() ? "finish" : "gameover");
    else game.checkVictory();
  }, 1000);

  function openRoom() {
    $("room-overlay").classList.remove("hidden");
    render();
  }

  function wanted() {
    const i = Number(localStorage.getItem("abi_look"));
    return LOOKS[i] ? i : 0;
  }

  const cleanName = () => $("room-name").value.replace(/\s+/g, " ").trim().slice(0, 14);

  function holdPage() {
    if (!history.state || !history.state.room) history.pushState({ room: 1 }, "");
  }

  async function connect(run) {
    const r = words(), name = cleanName();
    if (busy) return;
    if (!name) {
      notice = r.noname;
      $("room-name").focus();
      return render();
    }
    localStorage.setItem("abi_name", name);
    game.ensureAudio();
    busy = true;
    phase = "lobby";
    notice = r.connecting;
    render();
    try {
      await run(name, r.defaultName, wanted());
      notice = localStorage.getItem("abi_look") && net.players[net.slot].look !== wanted() ? words().colorTaken : "";
      if (net.isHost) mission = game.mission;
      holdPage();
    } catch (err) {
      const cancelled = err && err.code === "cancelled";
      if (cancelled && net.mode !== "off") return;
      notice = cancelled ? "" : words()[err && err.code] || words().network;
    }
    busy = false;
    render();
  }

  function joinRoom() {
    const code = $("room-code-input").value.replace(/\D/g, "");
    if (code.length !== 6) {
      notice = words().badcode;
      return render();
    }
    connect((name, fallback, look) => net.join(code, name, fallback, look));
  }

  const link = () => `${location.origin}${location.pathname}?otaq=${net.code}`;

  async function share() {
    const r = words(), data = { title: game.text().gameTitle, text: `${r.shareText} ${r.code}: ${net.code}`, url: link() };
    try {
      if (navigator.share && matchMedia("(pointer: coarse)").matches) return await navigator.share(data);
      await navigator.clipboard.writeText(link());
      notice = r.copied;
    } catch (err) {
      if (err && err.name === "AbortError") return;
      notice = link();
    }
    render();
  }

  async function toggleMic() {
    const r = words();
    net.unlock();
    try {
      await net.setMic(!net.mic);
      notice = "";
    } catch (err) {
      notice = err && err.code === "nomic" ? r.micNone : err && err.code === "unsupported" ? r.unsupported : r.micDenied;
      if (inGame()) game.showCallout(notice);
    }
    render();
  }

  function row(p, slot, cls) {
    const r = words(), el = document.createElement("div");
    const part = (tag, name, text) => {
      const n = document.createElement(tag);
      n.className = name;
      if (text) n.textContent = text;
      el.appendChild(n);
      return n;
    };
    el.className = cls;
    el.dataset.slot = slot;
    const dot = part("span", "room-dot", cls === "room-row" ? String(slot + 1) : "");
    if (!p) {
      el.classList.add("empty");
      part("span", "room-name", r.empty);
      return el;
    }
    dot.style.background = lookOf(slot).dot;
    dot.style.color = lookOf(slot).ink;
    const label = part("span", "room-name", cls === "room-row" ? p.name : (slot === 0 ? "👑 " : "") + p.name + (p.me ? ` (${r.you})` : ""));
    if (slot === 0) label.title = r.host;
    if (cls === "room-row") part("span", "room-mark");
    if (cls === "room-row") part("span", "room-hp").appendChild(document.createElement("i"));
    else part("span", "room-talk", p.mic ? "🎤" : "");
    el.classList.toggle("me", !!p.me);
    el.classList.toggle("mic-on", !!p.mic);
    el.classList.toggle("talking", p.talking);
    el.classList.toggle("muted", !!p.muted);
    if (!p.me) {
      const b = part("button", "room-mute", p.muted ? "🔇" : "🔊");
      b.type = "button";
      b.title = p.muted ? r.unmute : r.mute;
      b.setAttribute("aria-label", b.title);
      b.addEventListener("click", () => { net.setMuted(slot, !p.muted); render(); });
    } else if (cls === "room-row") el.appendChild(micButton);
    return el;
  }

  function paintLooks() {
    const me = active() && net.players[net.slot], mine = me ? me.look : wanted(), names = words().colors;
    document.querySelectorAll(".room-looks").forEach(box => {
      if (!box.children.length) box.append(...LOOKS.map((look, i) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "look";
        b.style.background = look.dot;
        b.addEventListener("click", () => {
          localStorage.setItem("abi_look", i);
          if (active()) net.setLook(i);
          if (!busy) notice = "";
          render();
        });
        return b;
      }));
      [...box.children].forEach((b, i) => {
        b.classList.toggle("on", i === mine);
        b.setAttribute("aria-pressed", String(i === mine));
        b.disabled = !!me && net.players.some(p => p && !p.me && p.look === i);
        b.title = names[i];
        b.setAttribute("aria-label", names[i]);
      });
    });
  }

  let rowsKey = "";
  function paintRows() {
    const key = JSON.stringify([words().you, net.slot, net.players.map(p => p && [p.name, p.mic, p.muted, p.me, p.look])]);
    if (key !== rowsKey) {
      rowsKey = key;
      $("room-slots").replaceChildren(...net.players.map((p, i) => row(p, i, "room-slot")));
      const mates = net.players.filter(Boolean).sort((a, b) => b.me - a.me);
      $("room-list").replaceChildren(...mates.map(p => row(p, p.slot, "room-row")));
      paintBars();
      return;
    }
    document.querySelectorAll(".room-slot, .room-row").forEach(el => {
      const p = net.players[Number(el.dataset.slot)];
      el.classList.toggle("talking", !!p && p.talking);
    });
  }

  function paintBars() {
    document.querySelectorAll("#room-list .room-row").forEach(el => {
      const slot = Number(el.dataset.slot), bar = el.querySelector(".room-hp > i");
      if (!bar) return;
      const hp = slot === net.slot ? game.player.hp : avatars.has(slot) ? avatars.get(slot).hp : MAX_HP;
      bar.style.width = clamp(hp / MAX_HP * 100, 0, 100) + "%";
      bar.classList.toggle("low", hp <= 40);
      el.querySelector(".room-mark").textContent = game.city() ? game.marks[slot] : "";
    });
  }

  function render() {
    const t = game.text(), r = t.room, on = active();
    game.paintRace(on ? mission : game.mission, !on || net.isHost, () => {
      if (on) { epoch++; emit({ t: "lobby", m: mission, race: game.race }); }
      render();
    });
    $("btn-room").textContent = r.open;
    $("room-title").textContent = r.title;
    $("room-name-lbl").textContent = r.name;
    $("room-name").placeholder = r.namePh;
    document.querySelectorAll(".room-look-lbl").forEach(el => { el.textContent = r.color; });
    paintLooks();
    $("btn-room-create").textContent = r.create;
    $("room-or").textContent = r.or;
    $("room-code-input").placeholder = r.codePh;
    $("btn-room-join").textContent = r.join;
    $("room-code-lbl").textContent = r.code;
    $("btn-room-share").textContent = r.share;
    $("btn-room-start").textContent = r.start;
    if (lastWords && lastWords !== r) notice = busy ? r.connecting : "";
    lastWords = r;
    $("room-wait").textContent = r.waitHost;
    $("btn-room-back").textContent = on ? (net.isHost ? r.close : r.leave) : r.back;
    $("room-msg").textContent = notice;
    ["btn-room-create", "btn-room-join"].forEach(id => { $(id).disabled = busy; });
    $("room-entry").classList.toggle("hidden", on);
    $("room-lobby").classList.toggle("hidden", !on);
    $("room-box").classList.toggle("hidden", !on);
    [micButton, $("btn-room-mic")].forEach(b => {
      b.classList.toggle("on", !!net.mic);
      b.setAttribute("aria-label", net.mic ? r.micOn : r.micOff);
    });
    $("btn-room-mic").textContent = "🎤 " + (net.mic ? r.micOn : r.micOff);
    if (!on) return;
    $("room-code").textContent = net.code;
    $("btn-room-start").classList.toggle("hidden", !net.isHost);
    $("room-wait").classList.toggle("hidden", net.isHost);
    paintRows();
    const key = [t.missionLabel, mission, net.isHost].join();
    if (key === cardsKey) return;
    cardsKey = key;
    $("room-missions").replaceChildren(...t.missions.map((m, i) => {
      const card = document.createElement("div"), num = document.createElement("div"), name = document.createElement("div");
      card.className = "mission-card" + (i === mission ? " selected" : "");
      num.className = "mission-num";
      num.textContent = `${i > 4 ? t.mapLabel : t.missionLabel} ${m.id}`;
      name.className = "mission-name";
      name.textContent = m.title;
      card.append(num, name);
      if (net.isHost) card.addEventListener("click", () => {
        mission = i;
        game.selectMission(i);
        epoch++;
        emit({ t: "lobby", m: i, race: game.race });
        render();
      });
      return card;
    }));
  }

  window.addEventListener("popstate", () => {
    if (!active()) return;
    holdPage();
    if (game.state === "playing") game.togglePause();
  });
  $("btn-room").addEventListener("click", openRoom);
  $("btn-room-create").addEventListener("click", () => { game.enterFullscreen(); connect((name, fallback, look) => net.create(name, fallback, look)); });
  $("btn-room-join").addEventListener("click", () => { game.enterFullscreen(); joinRoom(); });
  $("btn-room-share").addEventListener("click", share);
  $("btn-room-start").addEventListener("click", () => { game.enterFullscreen(); startMission(mission, 0); });
  $("btn-room-mic").addEventListener("click", toggleMic);
  micButton.addEventListener("click", toggleMic);
  $("btn-room-back").addEventListener("click", () => {
    if (net.mode !== "off") leaveRoom();
    busy = false;
    notice = "";
    $("room-overlay").classList.add("hidden");
    render();
  });
  $("room-code-input").addEventListener("input", (e) => { e.target.value = e.target.value.replace(/\D/g, "").slice(0, 6); });
  $("room-code-input").addEventListener("keydown", (e) => { if (e.key === "Enter") joinRoom(); });
  $("room-name").value = (localStorage.getItem("abi_name") || "").slice(0, 14);

  const invited = (new URLSearchParams(location.search).get("otaq") || "").replace(/\D/g, "").slice(0, 6);
  if (invited.length === 6) {
    $("room-code-input").value = invited;
    openRoom();
  }

  return {
    get active() { return active(); },
    get guest() { return active() && !net.isHost; },
    get moving() { return moving; },
    get slot() { return active() ? net.slot : 0; },
    placed, places, mates,
    enter, reveal, update, separate, act, punch, struck, bent, pulled, want, help, ended, modal, render,
    canHelp: () => !!helpTarget()
  };
};
