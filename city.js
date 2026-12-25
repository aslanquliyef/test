window.AbiCity = (() => {
  const U = 1.9, FLOOR = 6.46, BASE = 6.2, TAU = Math.PI * 2, CHUNK = 95;
  const KEYS = ["a", "b", "c", "d"];
  const lazy = {};
  const once = (key, make) => lazy[key] || (lazy[key] = make());
  let seed = 1, city = null;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rr = (a, b) => a + (b - a) * rnd();
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  function art(kit, key, W, H, strength, paint, shine) {
    return once("art:" + key, () => {
      const make = () => { const c = document.createElement("canvas"); c.width = W; c.height = H; return c; };
      const color = make(), relief = make(), g = color.getContext("2d"), q = relief.getContext("2d", { willReadFrequently: true });
      const old = seed;
      seed = 900 + key.length * 131;
      q.fillStyle = "#808080";
      q.fillRect(0, 0, W, H);
      const both = {
        g, q,
        rect(x, y, w, h, fill, up) { g.fillStyle = fill; g.fillRect(x, y, w, h); if (up !== undefined) { q.fillStyle = `rgb(${up},${up},${up})`; q.fillRect(x, y, w, h); } },
        arch(x, y, w, h, fill, up) { [[g, fill], [q, `rgb(${up},${up},${up})`]].forEach(([c, f]) => { c.fillStyle = f; c.beginPath(); c.moveTo(x, y + h); c.lineTo(x, y + w / 2); c.arc(x + w / 2, y + w / 2, w / 2, Math.PI, 0); c.lineTo(x + w, y + h); c.closePath(); c.fill(); }); }
      };
      paint(both, W, H);
      const px = q.getImageData(0, 0, W, H).data, height = new Float32Array(W * H);
      for (let i = 0; i < height.length; i++) height[i] = px[i * 4] / 255;
      seed = old;
      const maps = { map: kit.toTexture(color, true), normalMap: kit.normalFrom(height, W, H, strength), vertexColors: true };
      return shine ? kit.shiny(new THREE.MeshStandardMaterial({ ...maps, roughness: 0.16, metalness: 0.55, envMapIntensity: 1.25 })) : new THREE.MeshLambertMaterial(maps);
    });
  }

  function stones(p, W, H, base, row, wide, spread) {
    p.rect(0, 0, W, H, base, 128);
    for (let y = 0, r = 0; y < H; y += row, r++) for (let x = (r % 2) * -wide / 2; x < W; x += wide) {
      const k = Math.round(rr(-spread, spread));
      p.g.fillStyle = k > 0 ? `rgba(255,246,220,${k / 100})` : `rgba(74,52,24,${-k / 100})`;
      p.g.fillRect(x, y, wide, row);
      p.g.fillStyle = "rgba(70,50,28,0.3)";
      p.g.fillRect(x, y, wide, 2); p.g.fillRect(x, y, 2, row);
      p.q.fillStyle = "#666"; p.q.fillRect(x, y, wide, 2); p.q.fillRect(x, y, 2, row);
    }
    for (let i = 0; i < W * H / 900; i++) { p.g.fillStyle = `rgba(${rnd() < 0.5 ? "60,40,20" : "255,250,235"},${rr(0.02, 0.1)})`; p.g.fillRect(rnd() * W, rnd() * H, rr(1, 6), rr(1, 3)); }
    for (let i = 0; i < W / 40; i++) {
      const x = rnd() * W, y = rnd() * H, l = rr(40, 190), s = p.g.createLinearGradient(0, y, 0, y + l);
      s.addColorStop(0, "rgba(60,44,26,0.16)"); s.addColorStop(1, "rgba(60,44,26,0)");
      p.g.fillStyle = s; p.g.fillRect(x, y, rr(4, 18), l);
    }
  }
  function glassFill(g, x, y, w, h) {
    const s = g.createLinearGradient(x, y, x + w * 0.6, y + h);
    s.addColorStop(0, "#5f7b8e"); s.addColorStop(0.42, "#2a3a46"); s.addColorStop(0.55, "#1b262e"); s.addColorStop(1, "#33434d");
    return s;
  }
  function pane(p, x, y, w, h, frame, arched) {
    const shape = arched ? p.arch : p.rect;
    shape(x - 12, y - 14, w + 24, h + 18, "#ead9b4", 205);
    shape(x - 3, y - 3, w + 6, h + 6, "rgba(40,28,16,0.8)", 60);
    shape(x, y, w, h, frame, 92);
    shape(x + 7, y + 7, w - 14, h - 14, glassFill(p.g, x, y, w, h), 40);
    if (rnd() < 0.55) {
      const c = pick(["rgba(232,222,204,0.72)", "rgba(196,176,150,0.62)", "rgba(178,60,48,0.35)"]), k = rr(0.12, 0.3) * w;
      p.g.fillStyle = c;
      p.g.fillRect(x + 7, y + (arched ? w / 2 : 7), k, h - (arched ? w / 2 : 7) - 7);
      p.g.fillRect(x + w - 7 - k, y + (arched ? w / 2 : 7), k, h - (arched ? w / 2 : 7) - 7);
    }
    p.rect(x + w / 2 - 4, y + 4, 8, h - 8, frame, 96);
    p.rect(x + 4, y + h * 0.36, w - 8, 7, frame, 96);
    p.rect(x - 18, y + h + 2, w + 36, 11, "#dcc99f", 225);
    p.g.fillStyle = "rgba(40,28,14,0.32)";
    p.g.fillRect(x - 18, y + h + 13, w + 36, 7);
  }

  const MATS = {
    oil: (kit) => art(kit, "oil", 1024, 1024, 5, (p, W) => {
      stones(p, W, W, "#d2ba8c", 32, 64, 13);
      for (let f = 0; f < 4; f++) {
        for (let b = 0; b < 4; b++) {
          const x = b * 256, y = f * 256;
          p.rect(x - 14, y, 28, 256, "#dfcba0", 200);
          p.rect(x + 14, y, 4, 256, "rgba(60,42,20,0.28)", 128);
          p.rect(x - 20, y + 20, 40, 14, "#ead9b4", 230);
          pane(p, x + 72, y + 52, 112, 160, "#5b4632", f % 2 === 0);
          if (f % 2) { p.g.fillStyle = "#ead9b4"; p.q.fillStyle = "#dedede"; [p.g, p.q].forEach(c => { c.beginPath(); c.moveTo(x + 52, y + 38); c.lineTo(x + 128, y + 12); c.lineTo(x + 204, y + 38); c.closePath(); c.fill(); }); } else p.rect(x + 116, y + 26, 24, 30, "#ead9b4", 240);
        }
        p.rect(0, f * 256, W, 12, "#ead9b4", 235);
        p.rect(0, f * 256 + 12, W, 6, "rgba(50,34,16,0.35)", 100);
      }
    }),
    old: (kit) => art(kit, "old", 1024, 1024, 6, (p, W) => {
      stones(p, W, W, "#c4a878", 32, 74, 22);
      for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
        const x = b * 256, y = f * 256;
        if ((b + f * 3) % 5 === 0) {
          p.rect(x + 44, y + 44, 168, 176, "#6a4526", 215);
          for (let i = 0; i < 3; i++) { p.rect(x + 54 + i * 52, y + 54, 44, 108, "#2c2018", 60); p.g.fillStyle = "#94683c"; for (let k = 0; k < 6; k++) p.g.fillRect(x + 54 + i * 52, y + 58 + k * 18, 44, 4); for (let k = 0; k < 4; k++) p.g.fillRect(x + 57 + i * 52 + k * 12, y + 54, 3, 108); }
          p.rect(x + 54, y + 170, 148, 40, "#7c5430", 180);
        } else pane(p, x + 82, y + 66, 92, 138, pick(["#6b4a2c", "#e8e2d2", "#3f5a5c"]), rnd() < 0.5);
      }
    }),
    grand: (kit) => art(kit, "grand", 1024, 1024, 6, (p, W) => {
      stones(p, W, W, "#d9c8a2", 64, 128, 7);
      for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
        const x = b * 256, y = f * 256;
        p.rect(x - 24, y, 48, 256, "#e6d8b6", 215);
        p.rect(x - 10, y, 4, 256, "rgba(80,60,34,0.25)", 170); p.rect(x + 6, y, 4, 256, "rgba(80,60,34,0.25)", 170);
        pane(p, x + 68, y + 46, 120, 168, "#efe9da", f === 0);
        p.rect(x + 24, y + 236, 208, 20, "#cbb689", 150);
      }
    }),
    panel: (kit) => art(kit, "panel", 1024, 1024, 4, (p, W) => {
      stones(p, W, W, "#cfc4ae", 256, 256, 6);
      for (let f = 0; f < 4; f++) for (let b = 0; b < 4; b++) {
        const x = b * 256, y = f * 256;
        if (b % 2) {
          p.rect(x + 14, y + 40, 228, 196, "#b8ab92", 60);
          p.rect(x + 14, y + 40, 228, 106, glassFill(p.g, x, y, 228, 106), 46);
          for (let i = 0; i <= 4; i++) p.rect(x + 14 + i * 55, y + 40, 8, 106, "#ecebe5", 110);
          p.rect(x + 8, y + 146, 240, 92, pick(["#b9a27a", "#9fb0ae", "#c7b48f", "#a98b6c"]), 220);
          p.rect(x + 8, y + 146, 240, 8, "#e8dfca", 245);
        } else pane(p, x + 66, y + 60, 124, 140, "#f1efe9", false);
        if (rnd() < 0.45) { p.rect(x + 200, y + 206, 46, 36, "#e6e6e1", 240); p.g.fillStyle = "#85898a"; p.g.beginPath(); p.g.arc(x + 223, y + 224, 13, 0, TAU); p.g.fill(); }
      }
    }),
    glass: (kit) => art(kit, "glass", 512, 512, 2.5, (p, W) => {
      p.rect(0, 0, W, W, "#4a7da6", 128);
      for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) {
        const l = rr(38, 58);
        p.rect(x * 64 + 3, y * 64 + 4, 58, 56, `hsl(${rr(200, 212)},${rr(42, 60)}%,${l}%)`, 128);
        p.rect(x * 64, y * 64 + 58, 64, 6, "#b7c9d4", 200);
      }
      for (let x = 0; x < 8; x++) p.rect(x * 64, 0, 4, W, "#d3e0e8", 220);
    }, true),
    shop: (kit) => art(kit, "shop", 2048, 256, 5, (p, W, H) => {
      stones(p, W, H, "#cdb588", 32, 64, 11);
      ["ÇAY EVİ", "APTEK", "", "KABAB", "MARKET", "", "ÇÖRƏK", "XALÇA"].forEach((name, i) => {
        const x = i * 256;
        p.rect(x - 16, 0, 32, H, "#dcc798", 215);
        p.rect(x - 20, H - 26, 40, 26, "#b89f72", 235);
        if (!name) {
          p.arch(x + 70, 34, 116, 222, "#ead9b4", 215);
          p.arch(x + 82, 46, 92, 210, "#5a3a20", 90);
          p.rect(x + 126, 60, 4, 196, "#2c1b0e", 40);
          for (let k = 0; k < 3; k++) [92, 134].forEach(dx => p.rect(x + dx, 100 + k * 50, 30, 38, "#71492a", 130));
          p.rect(x + 118, 162, 6, 18, "#d9b45a", 200);
          return;
        }
        const tint = pick(["#8a2430", "#1f4d63", "#2f5d3a", "#7a5a1e", "#50386a"]);
        p.rect(x + 28, 66, 200, 170, "#2b2f33", 70);
        p.rect(x + 34, 72, 128, 146, glassFill(p.g, x + 34, 72, 128, 146), 50);
        for (let k = 0; k < 26; k++) { p.g.fillStyle = `hsla(${rnd() * 60},70%,${rr(45, 75)}%,0.75)`; p.g.fillRect(x + 40 + rnd() * 110, 130 + Math.floor(rnd() * 3) * 28, rr(6, 14), rr(8, 20)); }
        p.rect(x + 170, 72, 52, 164, glassFill(p.g, x + 170, 72, 52, 164), 50);
        p.rect(x + 176, 150, 5, 34, "#e6c67a", 160);
        p.rect(x + 22, 22, 212, 42, tint, 225);
        p.g.fillStyle = "#fff4d8"; p.g.font = "800 30px 'Segoe UI',system-ui,sans-serif"; p.g.textAlign = "center"; p.g.textBaseline = "middle"; p.g.fillText(name, x + 128, 44);
      });
    }),
    keep: (kit) => art(kit, "keep", 1024, 1024, 9, (p, W) => {
      p.rect(0, 0, W, W, "#a98f68", 128);
      for (let y = 0; y < W; y += 32) {
        const out = (y >> 5) % 2 === 0;
        for (let x = (out ? 0 : -30); x < W; x += 60) {
          p.rect(x, y, 60, 32, `hsl(${rr(33, 40)},${rr(24, 34)}%,${out ? rr(56, 66) : rr(40, 49)}%)`, out ? 200 : 70);
          p.rect(x, y, 2, 32, "rgba(50,34,16,0.4)", out ? 140 : 40);
        }
        p.g.fillStyle = "rgba(40,26,12,0.42)";
        if (out) p.g.fillRect(0, y + 28, W, 6);
      }
      for (let i = 0; i < 2600; i++) { p.g.fillStyle = `rgba(${rnd() < 0.6 ? "50,34,16" : "255,240,205"},${rr(0.04, 0.16)})`; p.g.fillRect(rnd() * W, rnd() * W, rr(2, 9), rr(1, 5)); }
    })
  };
  const paintMat = () => once("paint", () => new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide }));

  function groundMaterial(kit, mask, size, plaza) {
    const road = kit.mat("asphalt"), stone = kit.mat("pavers");
    const m = new THREE.MeshLambertMaterial({ map: stone.map, normalMap: stone.normalMap });
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, { mask: { value: mask }, roadMap: { value: road.map }, span: { value: size }, plaza: { value: plaza } });
      s.vertexShader = "varying vec2 vSpot;\n" + s.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\nvSpot = position.xz;");
      s.fragmentShader = "uniform sampler2D mask, roadMap; uniform float span, plaza; varying vec2 vSpot;\n" + s.fragmentShader.replace("#include <map_fragment>", `
        vec4 k = texture2D( mask, vSpot / span + 0.5 );
        vec3 stone = texture2D( map, vMapUv ).rgb * mix( vec3( 1.06, 1.0, 0.9 ), vec3( 1.14, 1.08, 1.0 ), plaza );
        vec3 tar = texture2D( roadMap, vMapUv * 0.42 ).rgb * 0.8;
        float speck = texture2D( roadMap, vMapUv * 1.7 ).r, wide = texture2D( roadMap, vMapUv * 0.09 ).g;
        vec3 grass = mix( vec3( 0.075, 0.13, 0.03 ), vec3( 0.2, 0.27, 0.075 ), speck * 1.2 + wide * 0.8 - 0.35 );
        vec2 slab = abs( fract( vSpot / 15.0 ) - 0.5 );
        float band = smoothstep( 0.452, 0.46, max( slab.x, slab.y ) ), knot = smoothstep( 0.452, 0.46, min( slab.x, slab.y ) );
        stone = mix( stone, stone * mix( vec3( 0.62, 0.55, 0.48 ), vec3( 0.7, 0.42, 0.34 ), plaza ), band * 0.8 );
        stone = mix( stone, vec3( 0.62, 0.58, 0.5 ), knot * 0.7 );
        stone *= 0.86 + 0.28 * wide;
        vec3 land = mix( stone, tar, smoothstep( 0.4, 0.6, k.r ) );
        land = mix( land, grass, smoothstep( 0.4, 0.6, k.g ) );
        land = mix( land, vec3( 0.68, 0.66, 0.6 ), smoothstep( 0.3, 0.7, k.b ) );
        diffuseColor.rgb *= land;`).replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
        normal = normalize( mix( normal, nonPerturbedNormal, smoothstep( 0.4, 0.6, max( k.r, k.g ) ) ) );`);
    };
    return m;
  }

  function build(kit, index, group) {
    clear();
    const data = window.BAKU[KEYS[index]], half = data.r * U, full = half + 30 * U, key = KEYS[index];
    seed = 7000 + index * 311;
    const pts = (f) => { const out = []; for (let i = 0; i < f.length; i += 2) out.push([f[i] * U, f[i + 1] * U]); return out; };
    const buckets = new Map(), solids = [], grid = new Map();
    const CELL = 12;

    function bucket(material, x, z, cast = true) {
      const id = [material.uuid, Math.floor(x / CHUNK), Math.floor(z / CHUNK), cast].join();
      if (!buckets.has(id)) buckets.set(id, { material, cast, p: [], n: [], t: [], c: [] });
      return buckets.get(id);
    }
    const tint = new THREE.Color();
    function quad(b, A, B, C, D, uv, color, soft) {
      const ux = B[0] - A[0], uy = B[1] - A[1], uz = B[2] - A[2], vx = D[0] - A[0], vy = D[1] - A[1], vz = D[2] - A[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      tint.set(color === undefined ? 0xffffff : color);
      [[A, 0], [B, 1], [C, 2], [A, 0], [C, 2], [D, 3]].forEach(([v, i]) => {
        const m = soft && soft[i];
        b.p.push(v[0], v[1], v[2]); if (m) b.n.push(m[0], m[1], m[2]); else b.n.push(nx, ny, nz); b.t.push(uv[i][0], uv[i][1]); b.c.push(tint.r, tint.g, tint.b);
      });
    }
    const flatUv = (A, B, C, D) => [[0, 0], [1, 0], [1, 1], [0, 1]];
    function block(b, x, y, z, w, h, d, ry, color, top = color) {
      const c = Math.cos(ry), s = Math.sin(ry), at = (a, e, f) => [x + a * c + f * s, y + e, z - a * s + f * c];
      const a = w / 2, f = d / 2, uv = flatUv();
      quad(b, at(-a, 0, f), at(a, 0, f), at(a, h, f), at(-a, h, f), uv, color);
      quad(b, at(a, 0, -f), at(-a, 0, -f), at(-a, h, -f), at(a, h, -f), uv, color);
      quad(b, at(a, 0, f), at(a, 0, -f), at(a, h, -f), at(a, h, f), uv, color);
      quad(b, at(-a, 0, -f), at(-a, 0, f), at(-a, h, f), at(-a, h, -f), uv, color);
      quad(b, at(-a, h, f), at(a, h, f), at(a, h, -f), at(-a, h, -f), uv, top);
      if (y > 0.5) quad(b, at(-a, 0, -f), at(a, 0, -f), at(a, 0, f), at(-a, 0, f), uv, color);
    }
    function grow(P, e) {
      return P.map((p, i) => {
        const a = P[(i + P.length - 1) % P.length], b = P[(i + 1) % P.length];
        const l1 = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1, l2 = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
        const n1 = [(p[1] - a[1]) / l1, -(p[0] - a[0]) / l1], n2 = [(b[1] - p[1]) / l2, -(b[0] - p[0]) / l2];
        const k = Math.max(0.45, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
        return [p[0] + (n1[0] + n2[0]) / k * e, p[1] + (n1[1] + n2[1]) / k * e];
      });
    }
    function rounding(P) {
      const n = P.map((a, i) => { const e = P[(i + 1) % P.length], l = Math.hypot(e[0] - a[0], e[1] - a[1]) || 1; return [(e[1] - a[1]) / l, 0, -(e[0] - a[0]) / l]; });
      const join = (a, b) => { if (a[0] * b[0] + a[2] * b[2] < 0.8) return a; const x = a[0] + b[0], z = a[2] + b[2], l = Math.hypot(x, z); return [x / l, 0, z / l]; };
      return P.map((_, i) => { const a = join(n[i], n[(i + P.length - 1) % P.length]), e = join(n[i], n[(i + 1) % P.length]); return [e, a, a, e]; });
    }
    function wall(b, P, Q, y0, y1, uvOf, color) {
      P.forEach((a, i) => {
        const j = (i + 1) % P.length, e = P[j], c = Q[i], d = Q[j], u = uvOf(Math.hypot(e[0] - a[0], e[1] - a[1]), i);
        if (u) quad(b, [e[0], y0, e[1]], [a[0], y0, a[1]], [c[0], y1, c[1]], [d[0], y1, d[1]], u, color);
      });
    }
    function ledge(b, P, y0, y1, e, color) {
      const O = grow(P, e), uv = (l) => [[0, 0], [l * 0.12, 0], [l * 0.12, 0.12], [0, 0.12]];
      wall(b, O, O, y0, y1, uv, color);
      P.forEach((a, i) => {
        const j = (i + 1) % P.length, c = P[j], o = O[i], q = O[j], u = [[0, 0], [1, 0], [1, 0.1], [0, 0.1]];
        quad(b, [o[0], y1, o[1]], [q[0], y1, q[1]].slice(), [c[0], y1, c[1]], [a[0], y1, a[1]], u, color);
        quad(b, [q[0], y0, q[1]], [o[0], y0, o[1]], [a[0], y0, a[1]], [c[0], y0, c[1]], u, color);
      });
    }
    function lid(b, P, y, uvScale, color) {
      const v = P.map(p => new THREE.Vector2(p[0], -p[1])).reverse(), faces = THREE.ShapeUtils.triangulateShape(v, []);
      tint.set(color);
      faces.forEach(f => {
        const T = f.map(i => v[i]);
        if ((T[1].x - T[0].x) * (T[2].y - T[0].y) - (T[1].y - T[0].y) * (T[2].x - T[0].x) < 0) T.reverse();
        T.forEach(q => { b.p.push(q.x, y, -q.y); b.n.push(0, 1, 0); b.t.push(q.x * uvScale, -q.y * uvScale); b.c.push(tint.r, tint.g, tint.b); });
      });
    }
    function solidOf(P, top = Infinity) {
      const s = { P, top, x0: Infinity, x1: -Infinity, z0: Infinity, z1: -Infinity };
      P.forEach(p => { s.x0 = Math.min(s.x0, p[0]); s.x1 = Math.max(s.x1, p[0]); s.z0 = Math.min(s.z0, p[1]); s.z1 = Math.max(s.z1, p[1]); });
      solids.push(s);
      for (let x = Math.floor((s.x0 - 2) / CELL); x <= Math.floor((s.x1 + 2) / CELL); x++) for (let z = Math.floor((s.z0 - 2) / CELL); z <= Math.floor((s.z1 + 2) / CELL); z++) {
        const id = x * 1000 + z;
        if (!grid.has(id)) grid.set(id, []);
        grid.get(id).push(s);
      }
      return s;
    }
    const spun = (x, z, w, d, ry) => { const c = Math.cos(ry), s = Math.sin(ry); return [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, f]) => [x + a * w / 2 * c + f * d / 2 * s, z - a * w / 2 * s + f * d / 2 * c]); };

    const size = 2048, area = full * 2.6, k = size / area, sheet = document.createElement("canvas");
    sheet.width = sheet.height = size;
    const g = sheet.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#000"; g.fillRect(0, 0, size, size);
    g.translate(size / 2, size / 2); g.scale(k, k);
    g.lineCap = g.lineJoin = "round";
    const trace = (P, close) => { g.beginPath(); P.forEach((p, i) => i ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); if (close) g.closePath(); };
    const greens = data.g.map(([kind, f]) => ({ kind, P: pts(f) })), roads = data.w.map(([w, drive, f]) => ({ w: w * U, drive, L: pts(f) }));
    greens.forEach(({ kind, P }) => { if (kind) return; trace(P, true); g.fillStyle = "#00ff00"; g.fill(); g.strokeStyle = "#0000ff"; g.lineWidth = 0.7; g.stroke(); });
    roads.filter(r => !r.drive).forEach(r => { trace(r.L); g.strokeStyle = "#000"; g.lineWidth = r.w; g.stroke(); });
    roads.filter(r => r.drive).forEach(r => { trace(r.L); g.strokeStyle = "#0000ff"; g.lineWidth = r.w + 1; g.stroke(); });
    roads.filter(r => r.drive).forEach(r => { trace(r.L); g.strokeStyle = "#ff0000"; g.lineWidth = r.w; g.stroke(); });
    g.lineCap = "butt";
    roads.filter(r => r.drive && r.w > 11).forEach(r => { trace(r.L); g.strokeStyle = "#ff00ff"; g.lineWidth = 0.5; g.setLineDash([5, 6]); g.stroke(); g.setLineDash([]); });

    const homes = data.b.map(([h, kind, f]) => ({ h: h * U, kind, P: pts(f) }));
    const cells = Math.ceil(full * 2), map = new Uint8Array(cells * cells);
    function stamp(P, reach, bit) {
      const xs = P.map(p => p[0]), zs = P.map(p => p[1]), c = (v) => clamp(Math.floor(v + full), 0, cells - 1);
      const x0 = c(Math.min(...xs) - reach), x1 = c(Math.max(...xs) + reach), z1 = c(Math.max(...zs) + reach);
      for (let j = c(Math.min(...zs) - reach); j <= z1; j++) for (let i = x0; i <= x1; i++) {
        const x = i + 0.5 - full, z = j + 0.5 - full;
        if (within(P, x, z) || (reach && P.some((p, n) => nearLine(p, P[(n + 1) % P.length], x, z) < reach * reach))) map[j * cells + i] |= bit;
      }
    }
    function nearLine(a, b, x, z) {
      const ex = b[0] - a[0], ez = b[1] - a[1], t = clamp(((x - a[0]) * ex + (z - a[1]) * ez) / (ex * ex + ez * ez || 1), 0, 1), dx = x - a[0] - ex * t, dz = z - a[1] - ez * t;
      return dx * dx + dz * dz;
    }
    roads.filter(r => r.drive).forEach(r => { for (let i = 0; i < r.L.length - 1; i++) stamp([r.L[i], r.L[i + 1]], r.w / 2, 2); });
    homes.forEach(b => stamp(b.P, 0.6, 1));
    const water = data.s.map(pts);
    water.forEach(P => stamp(P, 1.4, 1));
    const read = (x, z) => { const a = Math.floor(x + full), b = Math.floor(z + full); return a < 0 || b < 0 || a >= cells || b >= cells ? 3 : map[b * cells + a]; };
    const RING = Array.from({ length: 8 }, (_, i) => [Math.cos(i / 8 * TAU), Math.sin(i / 8 * TAU)]);
    const roomy = (x, z, r, road) => { const bad = road ? 1 : 3; if (read(x, z) & bad) return false; for (const [a, b] of RING) if (read(x + a * r, z + b * r) & bad) return false; return true; };

    const trim = once("trim", () => { const m = kit.mat("limestone").clone(); m.vertexColors = true; return m; });
    const roof = once("roof", () => { const m = kit.mat("concrete").clone(); m.vertexColors = true; return m; });
    const flat = paintMat(), stoneTints = [0xffffff, 0xf2e6cc, 0xe8d6b4, 0xfff4de, 0xe2cfae, 0xf4ddc0];
    homes.forEach((b, n) => {
      const { P } = b, cx = P.reduce((s, p) => s + p[0], 0) / P.length, cz = P.reduce((s, p) => s + p[1], 0) / P.length, color = pick(stoneTints);
      solidOf(P);
      if (b.kind === 2) return keep(P, b.h, cx, cz);
      if (b.kind === 3) return flame(P, b.h * 0.62, cx, cz, n);
      const floors = Math.max(1, Math.round(b.h / FLOOR)), tall = floors > 11;
      const style = b.kind === 1 ? "glass" : key === "a" && floors < 5 ? pick(["old", "old", "oil"]) : tall ? "panel" : key === "c" && floors > 7 ? "grand" : floors > 6 ? pick(["panel", "grand"]) : pick(["oil", "oil", "grand"]);
      const skin = MATS[style](kit), up = floors - 1, top = BASE + up * FLOOR, body = bucket(skin, cx, cz), trims = bucket(trim, cx, cz), things = bucket(flat, cx, cz);
      const shift = Math.floor(rnd() * 4), sway = Math.floor(rnd() * 8);
      if (up) {
        wall(body, P, P, BASE, top, (l) => { const n = Math.max(1, Math.round(l / 6.8)) / 4, s = shift / 4; return l < 4.2 ? null : [[s, 0], [s + n, 0], [s + n, up / 4], [s, up / 4]]; }, color);
        wall(trims, P, P, BASE, top, (l) => l < 4.2 ? [[0, 0], [l * 0.2, 0], [l * 0.2, (top - BASE) * 0.2], [0, (top - BASE) * 0.2]] : null, color);
      }
      wall(bucket(MATS.shop(kit), cx, cz), P, P, 0, BASE, (l, i) => { const n = Math.max(0.5, Math.round(l / 7)) / 8, s = (sway + i * 3) % 8 / 8; return [[s, 0], [s + n, 0], [s + n, 1], [s, 1]]; }, color);
      ledge(trims, P, BASE - 0.35, BASE + 0.35, 0.5, 0xf3e4c4);
      ledge(trims, P, top - 0.2, top + 0.45, 0.55, 0xf3e4c4);
      ledge(trims, P, top + 0.45, top + 0.95, 1.05, 0xfff2d6);
      ledge(trims, P, top + 0.95, top + 2.1, 0.1, color);
      const inner = grow(P, -0.7).slice().reverse();
      wall(trims, inner, inner, top + 0.9, top + 2.1, (l) => [[0, 0], [l * 0.2, 0], [l * 0.2, 0.2], [0, 0.2]], color);
      const rusty = key === "a" ? rnd() < 0.3 : rnd() < 0.35;
      lid(bucket(roof, cx, cz), P, top + 1, 0.12, rusty ? 0xb5674a : pick([0xb9ab95, 0xa79c8a, 0xc6b79c]));
      for (let i = 0; i < 3; i++) {
        const x = cx + rr(-6, 6), z = cz + rr(-6, 6);
        if (!within(P, x, z)) continue;
        if (rnd() < 0.5) block(things, x, top + 1, z, 2.6, 1.7, 1.6, rnd() * 3, 0xd7dbd9, 0x9aa1a3); else block(things, x, top + 1, z, 3.6, 3.4, 3.6, rnd() * 3, 0xc9b790, 0x8f7f63);
      }
      P.forEach((a, i) => {
        const e = P[(i + 1) % P.length], l = Math.hypot(e[0] - a[0], e[1] - a[1]), n = Math.round(l / 6.8);
        if (n < 2 || !up || style === "glass") return;
        const dx = (e[0] - a[0]) / l, dz = (e[1] - a[1]) / l, nx = dz, nz = -dx, ry = Math.atan2(-dz, dx) + Math.PI, step = l / n;
        if (!roomy(a[0] + dx * l / 2 + nx * 3, a[1] + dz * l / 2 + nz * 3, 0.5, true)) return;
        for (let q = 0; q < n; q++) {
          const x = a[0] + dx * (q + 0.5) * step, z = a[1] + dz * (q + 0.5) * step, wood = style === "old";
          if (q % 3 === 1 || n < 3 && q === 0) for (let f = 0; f < Math.min(up, 9); f++) {
            if (style === "panel" || (wood && rnd() < 0.35)) continue;
            const y = BASE + f * FLOOR + 0.35, ox = x + nx * 0.85, oz = z + nz * 0.85, rail = wood ? 0x6a4526 : 0x2c2f31;
            block(things, ox, y, oz, 5, 0.3, 1.7, ry, wood ? 0x7c5430 : 0xe4d4b0);
            block(things, x + nx * 1.62, y + 1.75, z + nz * 1.62, 5, 0.13, 0.13, ry, rail);
            for (let t = -5; t <= 5; t++) block(things, x + nx * 1.62 - Math.cos(ry) * t * 0.48, y + 0.3, z + nz * 1.62 + Math.sin(ry) * t * 0.48, 0.08, 1.5, 0.08, ry, rail);
            [-2.45, 2.45].forEach(t => block(things, ox - Math.cos(ry) * t, y + 0.3, oz + Math.sin(ry) * t, 0.1, 1.55, 1.6, ry, rail));
          }
          if (q % 2 === 0 && rnd() < 0.55) awning(things, x, z, nx, nz, ry, pick([0x8a2430, 0x1f4d63, 0x2f5d3a, 0xc08a2a]));
        }
      });
    });

    function awning(b, x, z, nx, nz, ry, color) {
      const c = -Math.cos(ry), s = Math.sin(ry), n = 6, w = 5;
      for (let i = 0; i < n; i++) {
        const u0 = (i / n - 0.5) * w, u1 = ((i + 1) / n - 0.5) * w, at = (u, out, y) => [x + c * u + nx * out, y, z + s * u + nz * out], tone = i % 2 ? 0xf2ead8 : color;
        quad(b, at(u0, 2.3, 3.9), at(u1, 2.3, 3.9), at(u1, 0.1, 5), at(u0, 0.1, 5), flatUv(), tone);
        quad(b, at(u0, 2.3, 3.5), at(u1, 2.3, 3.5), at(u1, 2.3, 3.9), at(u0, 2.3, 3.9), flatUv(), tone);
      }
    }
    function keep(P, h, cx, cz) {
      const b = bucket(MATS.keep(kit), cx, cz), t = bucket(trim, cx, cz);
      let run = 0;
      const soft = rounding(P);
      P.forEach((a, i) => {
        const e = P[(i + 1) % P.length], l = Math.hypot(e[0] - a[0], e[1] - a[1]), u0 = run / 14, u1 = (run += l) / 14;
        quad(b, [e[0], 0, e[1]], [a[0], 0, a[1]], [a[0], h, a[1]], [e[0], h, e[1]], [[u1, 0], [u0, 0], [u0, h / 14], [u1, h / 14]], 0xffffff, soft[i]);
      });
      ledge(t, P, h - 0.6, h + 0.5, 0.35, 0xd8c096);
      ledge(t, P, h + 0.5, h + 2.4, 0.05, 0xcbb084);
      const inner = grow(P, -0.8).slice().reverse();
      wall(t, inner, inner, h, h + 2.4, (l) => [[0, 0], [l * 0.2, 0], [l * 0.2, 0.3], [0, 0.3]], 0xcbb084);
      lid(bucket(roof, cx, cz), P, h + 0.4, 0.12, 0xb9a47c);
    }
    function flame(P, h, cx, cz, n, far) {
      const steps = 34, soft = rounding(P), b = far || bucket(once("flame", () => { const m = MATS.glass(kit).clone(); m.fog = false; return kit.shiny(m); }), cx, cz), lean = n * 2.1;
      const at = (p, t) => { const w = Math.max(0.015, (1 + 0.24 * Math.sin(t * 2.7)) * Math.pow(1 - t, 0.52)), s = t * t * 13; return [cx + (p[0] - cx) * w + Math.cos(lean) * s, t * h, cz + (p[1] - cz) * w + Math.sin(lean) * s]; };
      P.forEach((a, i) => {
        const e = P[(i + 1) % P.length], u = Math.max(1, Math.round(Math.hypot(e[0] - a[0], e[1] - a[1]) / 3)) / 8;
        for (let s = 0; s < steps; s++) { const t0 = s / steps, t1 = (s + 1) / steps; quad(b, at(e, t0), at(a, t0), at(a, t1), at(e, t1), [[0, t0 * h / 26], [u, t0 * h / 26], [u, t1 * h / 26], [0, t1 * h / 26]], 0xffffff, soft[i]); }
      });
    }

    const spots = [], put = (x, z, r) => spots.push([x, z, r]), alone = (x, z, r) => spots.every(s => Math.hypot(s[0] - x, s[1] - z) > s[2] + r);
    const inMap = (x, z, e = 3) => Math.abs(x) < half - e && Math.abs(z) < half - e;
    const start = [[14, 24], [0, 0], [0, 0], [40, 40]][index], home = nearest(start[0], start[1]);
    function nearest(x, z) { for (let r = 0; r < 160; r += 3) for (let i = 0; i < 16; i++) { const a = i / 16 * TAU, px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r; if (roomy(px, pz, 11, true) && roomy(px, pz, 6, true)) return [px, pz]; } return [x, z]; }
    put(home[0], home[1], 13);

    const trees = [];
    const plant = (x, z, s) => { if (trees.length < 120 && inMap(x, z, -24) && roomy(x, z, 2.4) && alone(x, z, 4)) { trees.push([x, z, s]); put(x, z, 1.2); } };
    data.t.forEach(([x, z]) => plant(x * U, z * U, rr(0.95, 1.35)));
    greens.forEach(({ P }) => {
      const xs = P.map(p => p[0]), zs = P.map(p => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), z0 = Math.min(...zs), z1 = Math.max(...zs);
      for (let i = 0; i < Math.min(46, (x1 - x0) * (z1 - z0) / 420); i++) { const x = rr(x0, x1), z = rr(z0, z1); if (within(P, x, z)) plant(x, z, rr(0.9, 1.5)); }
    });
    const lamps = [], cars = [], seats = [];
    roads.forEach(({ L, w, drive }) => {
      let walk = rr(4, 14);
      for (let i = 0; i < L.length - 1; i++) {
        const a = L[i], e = L[i + 1], l = Math.hypot(e[0] - a[0], e[1] - a[1]), dx = (e[0] - a[0]) / l, dz = (e[1] - a[1]) / l;
        while (walk < l) {
          const x = a[0] + dx * walk, z = a[1] + dz * walk, side = rnd() < 0.5 ? 1 : -1, ox = -dz * side, oz = dx * side;
          if (drive) {
            const px = x + ox * (w / 2 - 2.1), pz = z + oz * (w / 2 - 2.1);
            if (cars.length < 46 && w > 8 && rnd() < 0.5 && inMap(px, pz, -20) && roomy(px, pz, 4, true) && alone(px, pz, 5.4)) { cars.push([px, pz, Math.atan2(dx, dz) + (side > 0 ? Math.PI : 0)]); put(px, pz, 5); }
            const qx = x - ox * (w / 2 + 1.6), qz = z - oz * (w / 2 + 1.6);
            if (lamps.length < 46 && inMap(qx, qz, -20) && roomy(qx, qz, 0.8) && alone(qx, qz, 10)) { lamps.push([qx, qz, Math.atan2(ox, oz)]); put(qx, qz, 0.6); }
            if (rnd() < 0.5) plant(x - ox * (w / 2 + 2.6) + dx * 6, z - oz * (w / 2 + 2.6) + dz * 6, rr(0.8, 1.1));
          } else {
            const qx = x + ox * (w / 2 + 1), qz = z + oz * (w / 2 + 1);
            if (seats.length < 34 && inMap(qx, qz) && roomy(qx, qz, 2.4) && alone(qx, qz, 6)) { seats.push([qx, qz, Math.atan2(-ox, -oz)]); put(qx, qz, 2.2); }
          }
          walk += rr(11, 19);
        }
        walk -= l;
      }
    });
    const wander = (n, r, make) => { for (let t = 0, k = 0; t < n * 14 && k < n; t++) { const near = rnd() < 0.55 ? 0.42 : 0.94, x = rr(-half, half) * near, z = rr(-half, half) * near; if (!inMap(x, z, 6) || !roomy(x, z, r) || !roomy(x, z, r * 0.5) || !alone(x, z, r + 1)) continue; make(x, z, Math.floor(rnd() * 4) * Math.PI / 2); put(x, z, r); k++; } };
    wander(key === "b" ? 40 : 22, 3.2, (x, z) => { if (trees.length < 120) trees.push([x, z, rr(0.9, 1.35)]); });
    const deck = (x, z, ry) => { const c = Math.cos(ry), s = Math.sin(ry); return (a, f) => [x + a * c + f * s, z - a * s + f * c]; };
    wander(26, 4.6, (x, z, ry) => {
      const b = bucket(flat, x, z), t = bucket(trim, x, z), at = deck(x, z, ry), iron = 0x23282a;
      block(t, x, 0, z, 8, 0.7, 0.55, ry, 0xf0e2c4);
      [-4, 0, 4].forEach(a => { const p = at(a, 0); block(t, p[0], 0, p[1], 0.8, 2.1, 0.8, ry, 0xf6ead0); block(t, p[0], 2.1, p[1], 1, 0.18, 1, ry, 0xfff2d6); });
      for (let a = -3.5; a < 3.6; a += 0.5) if (Math.abs(a) > 0.4) { const p = at(a, 0); block(b, p[0], 0.7, p[1], 0.09, 1.2, 0.09, ry, iron); }
      [1, 1.75].forEach(y => block(b, x, y, z, 8, 0.1, 0.12, ry, iron));
      solidOf(spun(x, z, 8.8, 1, ry), 2.1);
    });
    wander(24, 4, (x, z, ry) => {
      const t = bucket(trim, x, z), b = bucket(flat, x, z), at = deck(x, z, ry);
      block(t, x, 0, z, 6, 1.15, 2, ry, 0xe9dabb);
      block(t, x, 1.15, z, 6.3, 0.16, 2.3, ry, 0xfff2d6);
      block(b, x, 1.3, z, 5.6, 0.1, 1.6, ry, 0x3c2a1c);
      for (let i = 0; i < 46; i++) { const p = at(rr(-2.6, 2.6), rr(-0.65, 0.65)), h = rr(0.25, 0.7), w = rr(0.16, 0.34); block(b, p[0], 1.35, p[1], w, h, w, rnd() * 3, pick([0x2f6b2c, 0x3f8436, 0x55983f]), i % 3 ? 0x5aa045 : pick([0xe4405a, 0xf2c230, 0xf3e9f2, 0xb14fc4])); }
      solidOf(spun(x, z, 6.3, 2.3, ry), 1.35);
    });
    wander(20, 3.4, (x, z, ry) => {
      const t = bucket(roof, x, z), at = deck(x, z, ry), P = (a, y, f) => { const p = at(a, f); return [p[0], y, p[1]]; }, prof = [[-0.75, 0], [-0.75, 0.3], [-0.3, 0.75], [-0.2, 1.7], [0.2, 1.7], [0.3, 0.75], [0.75, 0.3], [0.75, 0]];
      for (let i = 0; i < 6; i++) { const q0 = -2.4 + i * 0.8, q1 = q0 + 0.8; prof.slice(1).forEach(([f1, y1], n) => { const [f0, y0] = prof[n]; quad(t, P(q1, y0, f0), P(q0, y0, f0), P(q0, y1, f1), P(q1, y1, f1), flatUv(), i % 2 ? 0xe8e4da : 0xc23327); }); }
      [-2.4, 2.4].forEach(a => prof.slice(1, 7).forEach(([f1, y1], n) => { const [f0, y0] = prof[n], A = P(a, 0, 0), B = P(a, y0, f0), C = P(a, y1, f1); if (a < 0) quad(t, A, B, C, A, flatUv(), 0xb9b4a8); else quad(t, A, C, B, A, flatUv(), 0xb9b4a8); }));
      solidOf(spun(x, z, 4.8, 1.5, ry), 1.7);
    });
    wander(16, 3, (x, z, ry) => {
      const b = bucket(flat, x, z), at = deck(x, z, ry);
      [[-0.95, 0, 0], [0.95, 0, 0], [0, 1.6, 0.1]].forEach(([a, y, w], i) => {
        if (i === 2 && rnd() < 0.4) return;
        const p = at(a, w), wood = pick([0x9a6a3c, 0x87592f, 0xa87a49]);
        block(b, p[0], y, p[1], 1.7, 1.6, 1.7, ry + w, wood, 0xb98a56);
        [0, 0.7, 1.4].forEach(h => block(b, p[0], y + h, p[1], 1.78, 0.2, 1.78, ry + w, 0x6d4524));
        if (i === 2) solidOf(spun(p[0], p[1], 1.8, 1.8, ry + w), 3.2);
      });
      solidOf(spun(x, z, 3.7, 1.8, ry), 1.6);
    });
    wander(16, 4.4, (x, z, ry) => {
      const b = bucket(flat, x, z), at = deck(x, z, ry), tone = pick([0xb3262e, 0x1f5d7a, 0x2f6d42, 0xd08a25]);
      block(b, x, 0, z, 0.14, 6.4, 0.14, ry, 0xe9e4d8);
      for (let i = 0; i < 8; i++) { const a0 = i / 8 * TAU, a1 = (i + 1) / 8 * TAU, P = (a, r, y) => [x + Math.cos(a) * r, y, z + Math.sin(a) * r], c = i % 2 ? 0xf3ead6 : tone; quad(b, P(a1, 3.1, 5.3), P(a0, 3.1, 5.3), P(a0, 0.02, 6.5), P(a1, 0.02, 6.5), flatUv(), c); quad(b, P(a1, 3.1, 4.95), P(a0, 3.1, 4.95), P(a0, 3.1, 5.3), P(a1, 3.1, 5.3), flatUv(), tone); }
      block(b, x, 1.6, z, 2, 0.12, 2, ry, 0xe7dcc3, 0xf4ecd8);
      block(b, ...at(0.4, 0.3).reduce((o, v, i) => (o.splice(i * 2, 0, v), o), [1.72]), 0.4, 0.42, 0.4, ry, 0x9a2f22);
      [[0, 1.9, 0], [0, -1.9, Math.PI], [1.9, 0, Math.PI / 2], [-1.9, 0, -Math.PI / 2]].forEach(([a, f, turn]) => {
        const p = at(a, f), q = at(a * 1.33, f * 1.33);
        block(b, p[0], 0.95, p[1], 1.1, 0.12, 1.1, ry, 0x7a4a28);
        block(b, q[0], 1, q[1], a ? 0.12 : 1.1, 1.35, a ? 1.1 : 0.12, ry, 0x7a4a28);
        [[-0.45, -0.45], [0.45, -0.45], [-0.45, 0.45], [0.45, 0.45]].forEach(([u, v]) => { const l = at(a + u, f + v); block(b, l[0], 0, l[1], 0.1, 0.95, 0.1, ry, 0x4d2f1a); });
      });
      solidOf(spun(x, z, 2.2, 2.2, ry), 1.7);
    });
    wander(9, 5, (x, z, ry) => {
      const b = bucket(flat, x, z), at = deck(x, z, ry), tone = pick([0x1f5d7a, 0x8a2430, 0x2f5d3a]);
      block(b, x, 0, z, 5, 1.9, 4, ry, tone); block(b, x, 4.7, z, 5, 0.5, 4, ry, 0xf0e8d6); block(b, x, 5.2, z, 5.8, 0.35, 4.8, ry, tone);
      [[-2.4, -1.9], [2.4, -1.9], [-2.4, 1.9], [2.4, 1.9]].forEach(([a, f]) => { const p = at(a, f); block(b, p[0], 1.9, p[1], 0.22, 2.8, 0.22, ry, 0xf0e8d6); });
      block(b, x, 1.9, z, 4.5, 2.8, 3.5, ry, 0x2b3a44);
      const p = at(0, 2.05); block(b, p[0], 1.85, p[1], 5, 0.14, 0.9, ry, 0xe9dabb);
      for (let i = 0; i < 26; i++) { const q = at(-2 + (i % 13) * 0.33, 1.78); block(b, q[0], 2.1 + Math.floor(i / 13) * 1.1, q[1], 0.24, rr(0.4, 0.75), 0.12, ry, pick([0xd9412f, 0xf2c230, 0x3f9a4a, 0xe9e4d8, 0x2f74b5, 0xe07b28])); }
      solidOf(spun(x, z, 5.2, 4.3, ry));
    });
    seats.forEach(([x, z, ry]) => {
      const b = bucket(flat, x, z), c = Math.cos(ry), s = Math.sin(ry);
      [-0.55, -0.1, 0.35].forEach(d => block(b, x + s * d, 1.05, z + c * d, 4.2, 0.14, 0.36, ry, 0x8a5a34));
      [1.5, 2].forEach(y => block(b, x - s * 0.85, y, z - c * 0.85, 4.2, 0.36, 0.14, ry, 0x8a5a34));
      [-1.7, 1.7].forEach(d => { block(b, x + c * d, 0, z - s * d, 0.16, 1.05, 1.3, ry, 0x2c2f31); block(b, x + c * d - s * 0.85, 1, z - s * d - c * 0.85, 0.16, 1.5, 0.16, ry, 0x2c2f31); });
      solidOf(spun(x, z, 4.2, 1.7, ry), 1.2);
    });
    lamps.forEach(([x, z, ry]) => {
      const b = bucket(flat, x, z), s = Math.sin(ry), c = Math.cos(ry), iron = 0x23282a;
      block(b, x, 0, z, 0.9, 0.7, 0.9, ry, iron); block(b, x, 0.7, z, 0.5, 1.3, 0.5, ry, iron); block(b, x, 2, z, 0.24, 8, 0.24, ry, iron);
      [-1, 1].forEach(d => { block(b, x + s * d * 0.9, 9.6, z + c * d * 0.9, 0.12, 0.12, 1.8, ry, iron); block(b, x + s * d * 1.7, 9, z + c * d * 1.7, 0.62, 0.7, 0.62, ry, 0xfff3d0, iron); block(b, x + s * d * 1.7, 9.7, z + c * d * 1.7, 0.8, 0.14, 0.8, ry, iron); });
      solidOf(spun(x, z, 0.8, 0.8, ry));
    });
    cars.forEach(([x, z, ry]) => {
      const b = bucket(flat, x, z), c = Math.cos(ry), s = Math.sin(ry), color = pick([0xf1f1ee, 0xf1f1ee, 0x1d1f22, 0x8f979c, 0x9d1f24, 0x23456e, 0xc9b48a, 0x5b2d7a]);
      const P = (a, y, f) => [x + a * c + f * s, y, z - a * s + f * c], uv = flatUv();
      const prof = [[-4.6, 0.75], [-4.7, 1.75], [-3.4, 2.05], [-2.2, 3.15], [0.9, 3.2], [2.3, 2.1], [4.3, 1.8], [4.6, 0.75]], half0 = 1.95, narrow = (y) => y > 2.3 ? 1.55 : half0;
      for (let i = 0; i < prof.length; i++) {
        const [f0, y0] = prof[i], [f1, y1] = prof[(i + 1) % prof.length], glassy = i === 2 || i === 4;
        quad(b, P(-narrow(y0), y0, f0), P(narrow(y0), y0, f0), P(narrow(y1), y1, f1), P(-narrow(y1), y1, f1), uv, glassy ? 0x1c262e : i === 7 ? 0x111111 : color);
      }
      [-1, 1].forEach(d => {
        quad(b, P(d * half0, 0.75, -4.6), P(d * half0, 0.75, 4.6), P(d * half0, 1.8, 4.3), P(d * half0, 1.75, -4.7), uv, color);
        quad(b, P(d * half0, 1.75, -4.7), P(d * half0, 1.8, 4.3), P(d * half0, 2.1, 2.3), P(d * half0, 2.05, -3.4), uv, color);
        quad(b, P(d * half0, 2.05, -3.4), P(d * half0, 2.1, 2.3), P(d * 1.55, 3.2, 0.9), P(d * 1.55, 3.15, -2.2), uv, 0x1c262e);
        block(b, ...P(d * 1.72, 2.05, -0.6), 0.16, 1.1, 0.2, ry, color);
        [-2.9, 2.9].forEach(f => { for (let q = 0; q < 10; q++) { const a0 = q / 10 * TAU, a1 = (q + 1) / 10 * TAU, R = 0.78, wy = (a) => R + Math.sin(a) * R, wf = (a) => f + Math.cos(a) * R; quad(b, P(d * 2.02, R, f), P(d * 2.02, wy(a0), wf(a0)), P(d * 2.02, wy(a1), wf(a1)), P(d * 2.02, R, f), uv, 0x17181a); quad(b, P(d * 2.05, R, f), P(d * 2.05, R + Math.sin(a0) * 0.42, f + Math.cos(a0) * 0.42), P(d * 2.05, R + Math.sin(a1) * 0.42, f + Math.cos(a1) * 0.42), P(d * 2.05, R, f), uv, 0xb9bfc2); } });
        block(b, ...P(d * 1.4, 1.3, 4.45), 0.7, 0.36, 0.2, ry, 0xfff6dc); block(b, ...P(d * 1.4, 1.35, -4.68), 0.7, 0.36, 0.16, ry, 0xc01f1f);
      });
      solidOf(spun(x, z, 4, 9.4, ry), 2.05);
      solidOf(spun(x - Math.sin(ry) * 0.6, z - Math.cos(ry) * 0.6, 3.2, 3.9, ry), 3.2);
    });

    const wet = once("wet", () => kit.shiny(new THREE.MeshStandardMaterial({ color: 0x2f8fa8, roughness: 0.08, metalness: 0.35 })));
    const spray = once("spray", () => new THREE.MeshBasicMaterial({ color: 0xe8f6ff, transparent: true, opacity: 0.4, depthWrite: false, side: THREE.DoubleSide }));
    water.forEach(P => {
      const cx = P.reduce((s, p) => s + p[0], 0) / P.length, cz = P.reduce((s, p) => s + p[1], 0) / P.length, wide = Math.min(...P.map(p => Math.hypot(p[0] - cx, p[1] - cz)));
      const t = bucket(trim, cx, cz), inner = P.slice().reverse();
      ledge(t, P, 0, 1.1, 0.8, 0xf0e2c4);
      wall(t, inner, inner, 0.3, 1.1, (l) => [[0, 0], [l * 0.2, 0], [l * 0.2, 0.2], [0, 0.2]], 0xd9c9a6);
      lid(bucket(wet, cx, cz, false), P, 0.75, 0.1, 0xffffff);
      solidOf(grow(P, 0.8), 1.1);
      if (within(P, cx, cz) && wide > 1.5) for (let i = 0; i < 7; i++) {
        const a = i / 6 * TAU, r = i === 6 ? 0 : Math.min(wide * 0.55, 6), jet = new THREE.Mesh(once("jet", () => new THREE.CylinderGeometry(0.05, 0.5, 1, 7, 1, true).translate(0, 0.5, 0)), spray);
        jet.position.set(cx + Math.cos(a) * r, 0.7, cz + Math.sin(a) * r);
        jet.scale.set(1, i === 6 ? 7 : 4, 1);
        jet.renderOrder = 9;
        jet.userData.elmin = true;
        group.add(jet);
      }
    });

    const rail = bucket(flat, 0, 0);
    [[0, -half, 0], [0, half, 0], [-half, 0, 1], [half, 0, 1]].forEach(([x, z, turn]) => {
      for (let q = -half + 2; q < half; q += 4) {
        const px = turn ? x : q, pz = turn ? q : z;
        if (read(px, pz) & 1) continue;
        const b = bucket(flat, px, pz);
        block(b, px, 0, pz, turn ? 0.5 : 3.6, 0.5, turn ? 3.6 : 0.5, 0, 0xcfc3a8);
        block(b, px, 2, pz, turn ? 0.14 : 4, 0.16, turn ? 4 : 0.14, 0, 0x23282a);
        block(b, px, 1.2, pz, turn ? 0.12 : 4, 0.12, turn ? 4 : 0.12, 0, 0x23282a);
        block(b, px, 0.5, pz, 0.2, 1.7, 0.2, 0, 0x23282a);
      }
    });

    const bark = kit.mat("bark"), leaf = kit.leafMaterial(), trunk = once("trunk", () => new THREE.CylinderGeometry(0.24, 0.42, 5.6, 8).translate(0, 2.8, 0)), blade = once("blade", () => new THREE.PlaneGeometry(2.9, 2.9));
    const plots = new Map(), dummy = new THREE.Object3D();
    trees.forEach(t => { const id = Math.floor(t[0] / CHUNK) + "," + Math.floor(t[1] / CHUNK); if (!plots.has(id)) plots.set(id, []); plots.get(id).push(t); solidOf(spun(t[0], t[1], 0.9, 0.9, 0)); });
    plots.forEach(list => {
      const each = 64, stems = new THREE.InstancedMesh(trunk, bark, list.length), leaves = new THREE.InstancedMesh(blade, leaf, list.length * each);
      let i = 0;
      list.forEach(([x, z, s], n) => {
        dummy.position.set(x, 0, z); dummy.rotation.set(0, rnd() * TAU, 0); dummy.scale.setScalar(s); dummy.updateMatrix();
        stems.setMatrixAt(n, dummy.matrix);
        const lobes = Array.from({ length: 5 }, (_, q) => [Math.cos(q / 5 * TAU + n) * (q ? 1.7 : 0), rr(6.2, 8), Math.sin(q / 5 * TAU + n) * (q ? 1.7 : 0), rr(1.7, 2.4)]);
        for (let q = 0; q < each; q++) {
          const [lx, ly, lz, r] = lobes[q % 5], a = rnd() * TAU, e = Math.acos(rr(-1, 1)), d = r * Math.cbrt(rr(0.45, 1));
          dummy.position.set(x + (lx + Math.sin(e) * Math.cos(a) * d) * s, (ly + Math.cos(e) * d * 0.75) * s, z + (lz + Math.sin(e) * Math.sin(a) * d) * s);
          dummy.rotation.set(rnd() * TAU, rnd() * TAU, rnd() * TAU); dummy.scale.setScalar(s * rr(0.8, 1.2)); dummy.updateMatrix();
          leaves.setMatrixAt(i++, dummy.matrix);
        }
      });
      [stems, leaves].forEach(m => { m.castShadow = m.receiveShadow = true; m.userData.elmin = true; m.computeBoundingSphere(); group.add(m); });
    });

    if (key !== "d") {
      const b = { material: once("haze", () => new THREE.MeshBasicMaterial({ color: 0x88a4bd, fog: false })), cast: false, p: [], n: [], t: [], c: [] };
      const [ax, az] = [[-0.86, 0.5], [-0.8, 0.6], [-0.88, 0.47]][index];
      [[0, 0], [17, -13], [-15, -16]].forEach(([dx, dz], n) => { const x = ax * 330 + dx * 1.6, z = az * 330 + dz * 1.6; flame([[x - 11, z - 7], [x + 11, z - 7], [x + 11, z + 7], [x - 11, z + 7]], 118 - n * 8, x, z, n, b); });
      buckets.set("haze", b);
    }

    buckets.forEach(b => {
      if (!b.p.length) return;
      const geo = new THREE.BufferGeometry();
      [["position", b.p, 3], ["normal", b.n, 3], ["uv", b.t, 2], ["color", b.c, 3]].forEach(([name, list, n]) => geo.setAttribute(name, new THREE.Float32BufferAttribute(list, n)));
      const m = new THREE.Mesh(geo, b.material);
      m.castShadow = b.cast; m.receiveShadow = b.cast;
      group.add(m);
    });
    const mask = new THREE.CanvasTexture(sheet);
    mask.flipY = false;
    mask.anisotropy = 8;
    const floor = new THREE.PlaneGeometry(area, area).rotateX(-Math.PI / 2), at = floor.attributes.position, uv = floor.attributes.uv;
    for (let i = 0; i < at.count; i++) uv.setXY(i, at.getX(i) * 0.26, at.getZ(i) * 0.26);
    const land = new THREE.Mesh(floor, groundMaterial(kit, mask, area, key === "b" ? 1 : 0));
    land.receiveShadow = true;
    land.renderOrder = 8;
    group.add(land);

    solids.slice(homes.length).forEach(s => stamp(s.P, 0.7, 1));
    const open = new Uint8Array(cells * cells), queue = [[Math.floor(home[0] + full), Math.floor(home[1] + full)]];
    while (queue.length) {
      const [x, z] = queue.pop(), id = z * cells + x;
      if (open[id] || !inMap(x - full, z - full, 5) || !roomy(x - full, z - full, 1.2, true)) continue;
      open[id] = 1;
      queue.push([x + 1, z], [x - 1, z], [x, z + 1], [x, z - 1]);
    }
    const free = (x, z, r = 4.5) => inMap(x, z, 8) && open[Math.floor(z + full) * cells + Math.floor(x + full)] === 1 && roomy(x, z, r, true) && roomy(x, z, r * 0.5, true);
    const places = [], near = (x, z, gap) => places.some(p => Math.hypot(p[0] - x, p[1] - z) < gap) || Math.hypot(home[0] - x, home[1] - z) < 9;
    for (let t = 0, gap = 34; places.length < 48 && t < 9000; t++) {
      if (t % 700 === 699) gap = Math.max(9, gap * 0.75);
      const close = places.length < 8, x = Math.round(close ? home[0] + rr(-42, 42) : rr(-half, half)), z = Math.round(close ? home[1] + rr(-42, 42) : rr(-half, half));
      if (free(x, z) && !near(x, z, close ? 14 : gap)) places.push([x, z]);
    }
    while (places.length < 48) places.push([Math.round(home[0]) + places.length % 7 * 4 - 12, Math.round(home[1]) + 9 + Math.floor(places.length / 7) * 4]);

    const chart = document.createElement("canvas"), v = chart.getContext("2d");
    chart.width = chart.height = cells;
    v.fillStyle = "#b9ad93"; v.fillRect(0, 0, cells, cells);
    v.translate(full, full);
    v.lineCap = v.lineJoin = "round";
    const draw = (P, fill) => { v.beginPath(); P.forEach((p, i) => i ? v.lineTo(p[0], p[1]) : v.moveTo(p[0], p[1])); if (fill) { v.closePath(); v.fillStyle = fill; v.fill(); } };
    greens.forEach(({ kind, P }) => { if (!kind) draw(P, "#6f9a55"); });
    roads.forEach(r => { draw(r.L); v.strokeStyle = r.drive ? "#4d5359" : "#d8ccb0"; v.lineWidth = r.drive ? r.w : Math.max(2, r.w * 0.7); v.stroke(); });
    water.forEach(P => draw(P, "#4fb3d6"));
    homes.forEach(b => { draw(b.P, b.kind > 1 ? "#ffc43d" : "#7b6748"); v.strokeStyle = "#3f3220"; v.lineWidth = 1.2; v.stroke(); });
    v.strokeStyle = "#ef233c"; v.lineWidth = 3; v.strokeRect(-half, -half, half * 2, half * 2);

    const mark = homes.filter(b => b.kind > 1).map(b => b.P[0]).sort((a, b) => Math.hypot(a[0] - home[0], a[1] - home[1]) - Math.hypot(b[0] - home[0], b[1] - home[1]))[0];
    const yaw = mark ? Math.atan2(mark[0] - home[0], mark[1] - home[1]) : Math.PI;
    city = { key, index, half, full, home, yaw, free, grid, places, chart, trash: [mask, land.material], stats: { homes: homes.length, trees: trees.length, cars: cars.length, solids: solids.length, places: places.length, open: open.reduce((a, b) => a + b, 0) } };
    return city;

    function within(P, x, z) { let c = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > z) !== (P[b][1] > z) && x < (P[b][0] - P[a][0]) * (z - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) c = !c; return c; }
  }

  const cellOf = (x, z) => city.grid.get(Math.floor(x / 12) * 1000 + Math.floor(z / 12)) || [];
  function inside(P, x, z) { let c = false; for (let a = 0, b = P.length - 1; a < P.length; b = a++) if ((P[a][1] > z) !== (P[b][1] > z) && x < (P[b][0] - P[a][0]) * (z - P[a][1]) / (P[b][1] - P[a][1]) + P[a][0]) c = !c; return c; }

  function floor(x, z, air) {
    let y = 0;
    if (city) cellOf(x, z).forEach(s => { if (s.top > y && s.top <= air + 0.4 && inside(s.P, x, z)) y = s.top; });
    return y;
  }

  function sight(x, z, dx, dz, far) {
    let best = far;
    const seen = new Set();
    for (let d = 0; d <= far + 6; d += 6) cellOf(x + dx * d, z + dz * d).forEach(s => {
      if (s.top < 6 || s.x1 - s.x0 < 3 || seen.has(s)) return;
      seen.add(s);
      const P = s.P;
      for (let a = 0, b = P.length - 1; a < P.length; b = a++) {
        const ex = P[a][0] - P[b][0], ez = P[a][1] - P[b][1], q = dx * ez - dz * ex;
        if (Math.abs(q) < 1e-6) continue;
        const wx = P[b][0] - x, wz = P[b][1] - z, t = (wx * ez - wz * ex) / q, u = (wx * dz - wz * dx) / q;
        if (t > 0 && t < best && u >= 0 && u <= 1) best = t;
      }
    });
    return best;
  }

  function clear() {
    if (city) city.trash.forEach(t => t.dispose());
    city = null;
  }

  function collide(pos, r = 0.7, air = 0) {
    if (!city) return;
    for (let pass = 0; pass < 2; pass++) {
      const near = city.grid.get(Math.floor(pos.x / 12) * 1000 + Math.floor(pos.z / 12));
      if (near) near.forEach(s => {
        if (s.top <= air + 0.4) return;
        if (pos.x < s.x0 - r || pos.x > s.x1 + r || pos.z < s.z0 - r || pos.z > s.z1 + r) return;
        let best = Infinity, bx = 0, bz = 0, nx = 0, nz = 0, inside = false;
        const P = s.P;
        for (let a = 0, b = P.length - 1; a < P.length; b = a++) {
          const A = P[b], B = P[a], ex = B[0] - A[0], ez = B[1] - A[1], l = ex * ex + ez * ez || 1;
          if ((B[1] > pos.z) !== (A[1] > pos.z) && pos.x < (A[0] - B[0]) * (pos.z - B[1]) / (A[1] - B[1]) + B[0]) inside = !inside;
          const t = clamp(((pos.x - A[0]) * ex + (pos.z - A[1]) * ez) / l, 0, 1), px = A[0] + ex * t, pz = A[1] + ez * t, d = Math.hypot(pos.x - px, pos.z - pz);
          if (d < best) { best = d; bx = px; bz = pz; nx = ez / Math.sqrt(l); nz = -ex / Math.sqrt(l); }
        }
        if (!inside && best >= r) return;
        if (!inside && best > 1e-4) { nx = (pos.x - bx) / best; nz = (pos.z - bz) / best; }
        pos.x = bx + nx * r;
        pos.z = bz + nz * r;
      });
    }
    pos.x = clamp(pos.x, -city.half + 1.5, city.half - 1.5);
    pos.z = clamp(pos.z, -city.half + 1.5, city.half - 1.5);
  }

  return { build, collide, floor, sight, get city() { return city; }, clear };
})();
