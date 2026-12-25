window.AbiWorld = (() => {
  const S = 512, M = S - 1;
  const TAU = Math.PI * 2;
  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const mix = (a, b, t) => a + (b - a) * t;
  const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
  let seed = 20261;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const rr = (a, b) => a + (b - a) * rnd();
  const pick = (a) => a[Math.floor(rnd() * a.length) % a.length];

  let renderer, scene, hemi, sun, group = null, sky = null, envCache = [];
  let solids = [], bodies = [], puffs = [];
  let tick = false, slow = 0, frames = 0, last = 0, before = null, settled = false;
  const lazy = {};
  const once = (key, make) => lazy[key] || (lazy[key] = make());

  function noise(cells, octaves) {
    const out = new Float32Array(S * S);
    let amp = 1, total = 0;
    for (let o = 0; o < octaves; o++) {
      const n = cells << o;
      if (n > S) break;
      const lat = Float32Array.from({ length: n * n }, rnd);
      const k = n / S;
      for (let y = 0; y < S; y++) {
        const fy = y * k, y0 = fy | 0, y1 = (y0 + 1) % n;
        let ty = fy - y0; ty = ty * ty * (3 - 2 * ty);
        for (let x = 0; x < S; x++) {
          const fx = x * k, x0 = fx | 0, x1 = (x0 + 1) % n;
          let tx = fx - x0; tx = tx * tx * (3 - 2 * tx);
          const a = lat[y0 * n + x0], b = lat[y0 * n + x1], c = lat[y1 * n + x0], d = lat[y1 * n + x1];
          out[y * S + x] += amp * (a + (b - a) * tx + (c + (d - c) * tx - a - (b - a) * tx) * ty);
        }
      }
      total += amp; amp *= 0.55;
    }
    for (let i = 0; i < out.length; i++) out[i] /= total;
    return out;
  }
  const N = () => once("noise", () => ({ low: noise(4, 6), mid: noise(16, 4), fine: noise(64, 3), alt: noise(4, 6) }));
  const at = (f, x, y) => f[((y & M) << 9) | (x & M)];
  const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

  function toTexture(canvas, srgb, sharp = srgb) {
    const t = new THREE.CanvasTexture(canvas);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = sharp ? Math.min(4, renderer.capabilities.getMaxAnisotropy()) : 1;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  function canvasOf(w, h) {
    const c = document.createElement("canvas");
    c.width = w; c.height = h;
    return c;
  }
  function normalFrom(height, w, h, strength) {
    const c = canvasOf(w, h), ctx = c.getContext("2d"), img = ctx.createImageData(w, h);
    for (let y = 0; y < h; y++) {
      const yu = ((y + h - 1) % h) * w, yd = ((y + 1) % h) * w;
      for (let x = 0; x < w; x++) {
        const dx = (height[y * w + (x + w - 1) % w] - height[y * w + (x + 1) % w]) * strength;
        const dy = (height[yd + x] - height[yu + x]) * strength;
        const l = 1 / Math.sqrt(dx * dx + dy * dy + 1), i = (y * w + x) * 4;
        img.data[i] = (dx * l * 0.5 + 0.5) * 255;
        img.data[i + 1] = (dy * l * 0.5 + 0.5) * 255;
        img.data[i + 2] = (l * 0.5 + 0.5) * 255;
        img.data[i + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    return toTexture(c);
  }
  function surface(key, strength, paint) {
    return once("tex:" + key, () => {
      const n = N();
      const cc = canvasOf(S, S), rc = canvasOf(S, S);
      const cx = cc.getContext("2d"), rx = rc.getContext("2d");
      const ci = cx.createImageData(S, S), ri = rx.createImageData(S, S);
      const height = new Float32Array(S * S), o = { r: 0, g: 0, b: 0, h: 0, k: 1 };
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        paint(x, y, o, n);
        const i = y * S + x, j = i * 4;
        ci.data[j] = o.r; ci.data[j + 1] = o.g; ci.data[j + 2] = o.b; ci.data[j + 3] = 255;
        ri.data[j] = 255; ri.data[j + 1] = o.k * 255; ri.data[j + 2] = 0; ri.data[j + 3] = 255;
        height[i] = o.h;
      }
      cx.putImageData(ci, 0, 0); rx.putImageData(ri, 0, 0);
      return { map: toTexture(cc, true), roughnessMap: toTexture(rc), normalMap: normalFrom(height, S, S, strength) };
    });
  }
  const tone = (o, a, b, t) => { o.r = mix(a[0], b[0], t); o.g = mix(a[1], b[1], t); o.b = mix(a[2], b[2], t); };
  const shade = (o, k) => { o.r *= k; o.g *= k; o.b *= k; };

  const TEX = {
    pavers: () => surface("pavers", 5, (x, y, o, n) => {
      const row = y >> 6, xs = (x + (row & 1) * 64) & M, col = xs >> 7;
      const ex = Math.min(xs & 127, 127 - (xs & 127)), ey = Math.min(y & 63, 63 - (y & 63));
      const e = Math.min(ex, ey) + (at(n.fine, x, y) - 0.5) * 4;
      const id = hash(col + 3, row + 7), stone = smooth(1.5, 5, e);
      tone(o, [128, 116, 102], [176, 160, 138], id * 0.75 + at(n.low, x, y) * 0.5 - 0.1);
      shade(o, 0.8 + at(n.fine, x * 2, y * 2) * 0.35 - smooth(0.6, 0.8, at(n.alt, x, y)) * 0.18);
      const g = [70, 62, 52];
      o.r = mix(g[0], o.r, stone); o.g = mix(g[1], o.g, stone); o.b = mix(g[2], o.b, stone);
      o.h = stone * 0.8 + at(n.fine, x, y) * 0.22 + id * 0.08; o.k = 0.72 + at(n.mid, x, y) * 0.25;
    }),
    asphalt: () => surface("asphalt", 3.2, (x, y, o, n) => {
      const grit = Math.random(), big = at(n.low, x, y);
      const crack = Math.abs(at(n.alt, x, y) - 0.5) < 0.0035 + at(n.mid, x, y) * 0.002 ? 1 : 0;
      tone(o, [82, 83, 86], [122, 121, 120], big * 0.8 + at(n.fine, x, y) * 0.25);
      shade(o, 0.86 + grit * 0.3);
      if (grit > 0.975) tone(o, [o.r, o.g, o.b], [150, 146, 140], 0.6);
      if (crack) shade(o, 0.4);
      const oil = smooth(0.66, 0.78, at(n.alt, x + 200, y + 90));
      shade(o, 1 - oil * 0.35);
      o.h = grit * 0.35 + at(n.fine, x, y) * 0.4 - crack * 0.9; o.k = 0.92 - oil * 0.35;
    }),
    dirt: () => surface("dirt", 6, (x, y, o, n) => {
      const c = 32, gx = x / c, gy = y / c;
      let best = 9, id = 0;
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
        const cx = (Math.floor(gx) + i + 16) % 16, cy = (Math.floor(gy) + j + 16) % 16;
        const h = hash(cx, cy), h2 = hash(cy + 40, cx + 9);
        const d = Math.hypot(Math.floor(gx) + i + h - gx, Math.floor(gy) + j + h2 - gy) / (0.12 + h * h2 * 0.5);
        if (d < best) { best = d; id = h; }
      }
      const peb = 1 - smooth(0.6, 0.95, best), low = at(n.low, x, y);
      tone(o, [104, 86, 66], [156, 134, 106], low * 0.9 + at(n.fine, x, y) * 0.3 - 0.1);
      if (peb > 0) { const g = 104 + id * 46; tone(o, [o.r, o.g, o.b], [g, g * 0.95, g * 0.88], peb * 0.85); }
      shade(o, 0.88 + Math.random() * 0.2);
      o.h = low * 0.7 + peb * 0.55 + at(n.fine, x, y) * 0.3; o.k = 0.95;
    }),
    concrete: () => surface("concrete", 2.4, (x, y, o, n) => {
      const low = at(n.low, x, y), fine = at(n.fine, x, y);
      const pore = smooth(0.74, 0.8, at(n.fine, x * 2 + 77, y * 2)), streak = smooth(0.52, 0.75, at(n.mid, x * 2, y >> 3));
      tone(o, [126, 124, 119], [178, 176, 170], low * 0.9 + fine * 0.2);
      shade(o, 0.95 + Math.random() * 0.08 - pore * 0.35 - streak * 0.12);
      o.h = low * 0.3 + fine * 0.3 - pore * 0.7; o.k = 0.86 + fine * 0.12;
    }),
    plaster: () => surface("plaster", 1.6, (x, y, o, n) => {
      const low = at(n.low, x, y), fine = at(n.fine, x, y);
      const g = 205 + low * 45 + fine * 12 - smooth(0.55, 0.8, at(n.mid, x, y >> 3)) * 26;
      o.r = g; o.g = g * 0.985; o.b = g * 0.96; o.h = fine * 0.6 + low * 0.2; o.k = 0.92;
    }),
    limestone: () => surface("limestone", 3.4, (x, y, o, n) => {
      const row = y >> 6, xs = (x + (row & 1) * 64) & M, col = xs >> 7;
      const e = Math.min(xs & 127, 127 - (xs & 127), y & 63, 63 - (y & 63));
      const id = hash(col + 11, row + 2), stone = smooth(0.5, 3, e + at(n.fine, x, y) * 1.5);
      tone(o, [188, 164, 124], [226, 208, 170], id * 0.6 + at(n.mid, x, y) * 0.6 - 0.1);
      shade(o, (0.7 + stone * 0.3) * (0.93 + at(n.fine, x * 2, y) * 0.14));
      o.h = stone * 0.6 + at(n.fine, x, y) * 0.35; o.k = 0.94;
    }),
    brick: () => surface("brick", 4.5, (x, y, o, n) => {
      const row = y >> 5, xs = (x + (row & 1) * 64) & M, col = xs >> 7;
      const e = Math.min(xs & 127, 127 - (xs & 127), y & 31, 31 - (y & 31)) + (at(n.fine, x, y) - 0.5) * 3;
      const id = hash(col + 5, row + 1), b = smooth(1, 3.4, e);
      tone(o, [118, 56, 38], [176, 96, 64], id * 0.8 + at(n.mid, x, y) * 0.35);
      shade(o, 0.82 + at(n.fine, x * 2, y * 2) * 0.35);
      const g = 150 + at(n.mid, x, y) * 40;
      o.r = mix(g, o.r, b); o.g = mix(g * 0.96, o.g, b); o.b = mix(g * 0.88, o.b, b);
      o.h = b * 0.7 + at(n.fine, x, y) * 0.3; o.k = 0.93;
    }),
    wood: () => surface("wood", 3.6, (x, y, o, n) => {
      const p = x >> 7, u = x & 127, id = hash(p, 4), off = Math.floor(id * 400);
      const warp = at(n.low, x + off, (y >> 2) + off) * 9 + at(n.mid, x * 2 + off, y >> 3) * 2.5;
      const ring = 0.5 + 0.5 * Math.sin(u * 0.16 + warp * 4.2), fib = at(n.fine, x * 3 + off, y >> 4);
      const kx = 40 + id * 50, ky = 120 + id * 260, kd = Math.hypot((u - kx) * 1.5, (y - ky) * 0.8);
      const knot = 1 - smooth(6, 22, kd), gap = 1 - smooth(0.5, 3, Math.min(u, 127 - u));
      tone(o, [92, 56, 30], [166, 114, 68], ring * 0.45 + fib * 0.6 + id * 0.25 - 0.15);
      shade(o, (1 - knot * 0.5) * (1 - gap * 0.75));
      const nail = Math.min(Math.hypot(u - 34, y - 46), Math.hypot(u - 94, y - 46), Math.hypot(u - 34, y - 466), Math.hypot(u - 94, y - 466));
      if (nail < 4) { o.r = 62; o.g = 56; o.b = 52; }
      o.h = ring * 0.2 + fib * 0.35 - gap * 1.2 - (nail < 4 ? 0.4 : 0); o.k = 0.7 + fib * 0.25;
    }),
    metal: () => surface("metal", 5, (x, y, o, n) => {
      const u = (x & 63) / 64, rib = u < 0.12 ? u / 0.12 : u < 0.5 ? 1 : u < 0.62 ? (0.62 - u) / 0.12 : 0;
      const rust = smooth(0.6, 0.72, at(n.low, x, y) * 0.7 + at(n.mid, x * 2, y >> 2) * 0.35);
      const g = 226 + at(n.mid, x, y) * 24 - (1 - rib) * 22 - smooth(0.6, 0.8, at(n.fine, x, y >> 3)) * 14;
      tone(o, [g, g, g], [126, 70, 40], rust * 0.85);
      o.h = rib + at(n.fine, x, y) * 0.05; o.k = mix(0.42, 0.95, rust);
    }),
    paint: () => surface("paint", 1.2, (x, y, o, n) => {
      const g = 232 + at(n.mid, x, y) * 20, dirt = smooth(0.55, 0.8, at(n.low, x, y));
      tone(o, [g, g, g], [150, 140, 126], dirt * 0.4);
      o.h = at(n.fine, x, y) * 0.3; o.k = 0.32 + dirt * 0.45;
    }),
    melon: () => surface("melon", 0.8, (x, y, o, n) => {
      const wob = (at(n.mid, x, y) - 0.5) * 0.85 + (at(n.fine, x, y) - 0.5) * 0.55;
      const s = x / S * 11 + wob, d = Math.abs(s - Math.floor(s) - 0.5) * 2;
      const dark = 1 - smooth(0.36, 0.56, d + (at(n.fine, x * 2, y * 2) - 0.5) * 0.3);
      tone(o, [128, 158, 82], [26, 62, 30], dark);
      shade(o, 0.85 + at(n.fine, x, y) * 0.3);
      const pole = Math.min(y, M - y);
      if (pole < 26) tone(o, [o.r, o.g, o.b], [150, 158, 92], 1 - pole / 26);
      o.h = at(n.low, x, y) * 0.5; o.k = 0.3 + at(n.fine, x, y) * 0.14;
    }),
    flesh: () => surface("flesh", 3, (x, y, o, n) => {
      const v = y / S + (at(n.mid, x, y) - 0.5) * 0.05;
      if (v < 0.07) tone(o, [36, 84, 38], [150, 180, 110], v / 0.07);
      else if (v < 0.2) tone(o, [206, 224, 176], [240, 236, 214], (v - 0.07) / 0.13);
      else tone(o, [236, 120, 110], [206, 28, 40], smooth(0.2, 0.34, v));
      shade(o, 0.86 + at(n.fine, x, y) * 0.28);
      const cx = x % 74 - 37, cy = y - 250 - hash(Math.floor(x / 74), 2) * 150;
      if ((cx * cx) / 40 + (cy * cy) / 260 < 1) { o.r = 26; o.g = 16; o.b = 12; }
      o.h = at(n.fine, x, y); o.k = 0.22 + at(n.mid, x, y) * 0.2;
    }),
    rebar: () => surface("rebar", 7, (x, y, o, n) => {
      const spine = Math.abs(((x + 128) & 255) - 128) < 14 ? 1 : 0;
      const r = ((y + (x & 255) * 0.32) % 32) / 32, rib = spine || (r > 0.32 && r < 0.62) ? 1 : 0;
      const rust = at(n.low, x, y) * 0.6 + at(n.fine, x, y) * 0.6;
      tone(o, [74, 58, 50], [150, 78, 42], smooth(0.35, 0.8, rust));
      shade(o, 0.78 + rib * 0.34);
      o.h = rib + at(n.fine, x, y) * 0.3; o.k = 0.62 + rust * 0.3;
    }),
    bark: () => surface("bark", 6, (x, y, o, n) => {
      const h = at(n.mid, x * 2, y >> 1), patch = smooth(0.5, 0.6, at(n.low, x, y));
      tone(o, [86, 74, 60], [150, 140, 116], h * 0.6 + patch * 0.6);
      o.h = h + patch * 0.3; o.k = 0.95;
    }),
    tarp: () => surface("tarp", 1.2, (x, y, o, n) => {
      const weave = ((x >> 1) + (y >> 1)) & 1, red = ((x >> 6) & 1) === 0;
      if (red) { o.r = 176; o.g = 40; o.b = 38; } else { o.r = 232; o.g = 224; o.b = 206; }
      shade(o, 0.84 + weave * 0.05 + at(n.low, x, y) * 0.2);
      o.h = weave * 0.2 + at(n.low, x, y) * 0.6; o.k = 0.92;
    })
  };

  const GLOSSY = ["paint", "melon", "flesh"];
  const reflective = [];
  let env = null;
  function shiny(m) {
    m.envMap = env;
    reflective.push(m);
    return m;
  }

  function mat(name, extra = {}) {
    const key = "mat:" + name + JSON.stringify(extra);
    return once(key, () => {
      const t = TEX[name]();
      const m = GLOSSY.includes(name)
        ? shiny(new THREE.MeshStandardMaterial({ map: t.map, normalMap: t.normalMap, roughnessMap: t.roughnessMap, roughness: 1, metalness: 0 }))
        : new THREE.MeshLambertMaterial({ map: t.map, normalMap: t.normalMap });
      Object.keys(extra).forEach(k => { if (k === "color") m.color.set(extra.color); else m[k] = extra[k]; });
      return m;
    });
  }
  const plain = (color, roughness = 0.6, metalness = 0, extra = {}) =>
    once("plain:" + color + roughness + metalness + JSON.stringify(extra), () => roughness > 0.36
      ? new THREE.MeshLambertMaterial({ color, ...extra })
      : shiny(new THREE.MeshStandardMaterial({ color, roughness, metalness, ...extra })));

  function uvWorld(geo, scale) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    g.computeVertexNormals();
    const p = g.attributes.position, n = g.attributes.normal, uv = new Float32Array(p.count * 2);
    for (let i = 0; i < p.count; i += 3) {
      const ax = Math.abs(n.getX(i)), ay = Math.abs(n.getY(i)), az = Math.abs(n.getZ(i));
      for (let k = i; k < i + 3; k++) {
        const x = p.getX(k), y = p.getY(k), z = p.getZ(k);
        const [u, v] = ay >= ax && ay >= az ? [x, z] : ax > az ? [z, y] : [x, y];
        uv[k * 2] = u * scale; uv[k * 2 + 1] = v * scale;
      }
    }
    g.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    return g;
  }
  function mesh(geo, material, x = 0, y = 0, z = 0) {
    const m = new THREE.Mesh(geo, material);
    m.position.set(x, y, z);
    m.castShadow = true; m.receiveShadow = true;
    return m;
  }
  const box = (w, h, d, material, x, y, z, uv = 0.3) => mesh(uvWorld(new THREE.BoxGeometry(w, h, d), uv), material, x, y, z);
  function rounded(w, h, d, b, material, x, y, z, uv = 0.3) {
    const s = new THREE.Shape(), a = w / 2 - b, c = h / 2 - b;
    s.moveTo(-a, -c); s.lineTo(a, -c); s.lineTo(a, c); s.lineTo(-a, c); s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth: d - 2 * b, bevelEnabled: true, bevelSize: b, bevelThickness: b, bevelSegments: 2, steps: 1 });
    g.translate(0, 0, -(d - 2 * b) / 2);
    return mesh(uvWorld(g, uv), material, x, y, z);
  }
  const tube = (r, h, material, x, y, z, r2 = r, seg = 14) => mesh(new THREE.CylinderGeometry(r2, r, h, seg), material, x, y, z);
  function bake(root, keep = []) {
    root.updateMatrixWorld(true);
    const inverse = root.matrixWorld.clone().invert(), sets = new Map(), crowds = new Map(), used = [];
    const walk = (o) => {
      if (keep.includes(o)) return;
      if (o.isInstancedMesh) {
        const key = [o.geometry.uuid, o.material.uuid, o.castShadow, o.renderOrder].join();
        if (!crowds.has(key)) crowds.set(key, []);
        crowds.get(key).push(o);
        used.push(o);
      } else if (o.isMesh && !Array.isArray(o.material)) {
        const key = [o.material.uuid, o.castShadow, o.receiveShadow, o.renderOrder].join();
        const g = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld));
        if (!sets.has(key)) sets.set(key, { from: o, parts: [] });
        sets.get(key).parts.push(g);
        used.push(o);
      }
      o.children.forEach(walk);
    };
    root.children.forEach(walk);
    crowds.forEach(list => {
      const from = list[0], all = new THREE.InstancedMesh(from.geometry, from.material, list.reduce((n, o) => n + o.count, 0));
      const m = new THREE.Matrix4(), c = new THREE.Color();
      let i = 0;
      list.forEach(o => {
        const local = new THREE.Matrix4().multiplyMatrices(inverse, o.matrixWorld);
        for (let k = 0; k < o.count; k++) {
          o.getMatrixAt(k, m);
          all.setMatrixAt(i, m.premultiply(local));
          if (o.instanceColor) { o.getColorAt(k, c); all.setColorAt(i, c); }
          i++;
        }
      });
      all.castShadow = from.castShadow; all.receiveShadow = from.receiveShadow; all.renderOrder = from.renderOrder;
      root.add(all);
    });
    used.forEach(o => o.removeFromParent());
    sets.forEach(({ from, parts }) => {
      const g = new THREE.BufferGeometry();
      [["position", 3], ["normal", 3], ["uv", 2]].forEach(([name, size]) => {
        const all = new Float32Array(parts.reduce((n, p) => n + p.attributes[name].array.length, 0));
        let at0 = 0;
        parts.forEach(p => { all.set(p.attributes[name].array, at0); at0 += p.attributes[name].array.length; });
        g.setAttribute(name, new THREE.BufferAttribute(all, size));
      });
      const m = new THREE.Mesh(g, from.material);
      m.castShadow = from.castShadow; m.receiveShadow = from.receiveShadow; m.renderOrder = from.renderOrder;
      root.add(m);
    });
    return root;
  }
  const solid = (x, z, hw, hd, on, top = Infinity) => { const s = { x, z, hw, hd, on, top }; solids.push(s); return s; };

  const SKIES = [
    { top: 0x2c66ad, horizon: 0xc9dbe6, ground: 0x8f8472, sun: 0xfff0d8, dir: [18, 32, 20], power: 3.4, fill: 0.35, cover: 0.52, fog: [55, 190] },
    { top: 0x6d8aa6, horizon: 0xd3d9db, ground: 0x857a6a, sun: 0xfff3e2, dir: [-16, 34, 18], power: 2.6, fill: 0.45, cover: 0.38, fog: [45, 170] },
    { top: 0x3a5590, horizon: 0xf2cba4, ground: 0x7a7068, sun: 0xffd3a4, dir: [-26, 20, 16], power: 4, fill: 0.7, cover: 0.5, fog: [50, 180] }
  ];
  function skyMaterial(p) {
    return new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        top: { value: new THREE.Color(p.top) }, horizon: { value: new THREE.Color(p.horizon) }, ground: { value: new THREE.Color(p.ground) },
        sunCol: { value: new THREE.Color(p.sun) }, sunDir: { value: V(...p.dir).normalize() }, cover: { value: p.cover }, time: { value: 0 }
      },
      vertexShader: "varying vec3 vDir; void main(){ vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }",
      fragmentShader: `
        varying vec3 vDir; uniform vec3 top,horizon,ground,sunCol,sunDir; uniform float cover,time;
        float h(vec2 p){ return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453); }
        float n(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(h(i),h(i+vec2(1,0)),f.x),mix(h(i+vec2(0,1)),h(i+vec2(1,1)),f.x),f.y); }
        float fbm(vec2 p){ float s=0.0,a=0.5; for(int i=0;i<5;i++){ s+=a*n(p); p=p*2.03+vec2(17.0,9.0); a*=0.5; } return s; }
        void main(){
          vec3 d=normalize(vDir); float y=max(d.y,0.0);
          vec3 c=mix(horizon,top,pow(y,0.5)); float s=max(dot(d,sunDir),0.0);
          c+=sunCol*(pow(s,900.0)*14.0+pow(s,60.0)*0.35+pow(s,6.0)*0.12);
          vec2 p=d.xz/(d.y+0.16)*1.7+vec2(time*0.006,time*0.002);
          float f=fbm(p),g=fbm(p+sunDir.xz*0.22);
          float a=smoothstep(cover,cover+0.26,f)*smoothstep(0.02,0.3,d.y);
          vec3 cl=mix(vec3(0.62,0.67,0.74),vec3(1.0,0.98,0.95),clamp(0.75+(f-g)*2.6,0.0,1.0))*mix(horizon,vec3(1.0),0.55)*1.15;
          c=mix(c,cl,a*0.88);
          c=mix(ground,c,smoothstep(-0.03,0.015,d.y));
          gl_FragColor=vec4(c,1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
  }

  function setup(r, sc, camera, hemiLight, dirLight) {
    renderer = r; scene = sc; hemi = hemiLight; sun = dirLight;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 0.92;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    renderer.shadowMap.type = THREE.PCFShadowMap;
    renderer.shadowMap.autoUpdate = false;
    const chunk = THREE.ShaderChunk.shadowmap_pars_fragment, from = chunk.indexOf("#if defined( SHADOWMAP_TYPE_PCF )"), to = chunk.indexOf("#elif defined( SHADOWMAP_TYPE_PCF_SOFT )");
    if (from > 0 && to > from) THREE.ShaderChunk.shadowmap_pars_fragment = chunk.slice(0, from) + `#if defined( SHADOWMAP_TYPE_PCF )
      vec2 texel = vec2( 1.0 ) / shadowMapSize;
      vec2 cell = shadowCoord.xy * shadowMapSize - 0.5;
      vec2 part = fract( cell );
      vec2 base = ( floor( cell ) + 0.5 ) * texel;
      shadow = mix(
        mix( texture2DCompare( shadowMap, base, shadowCoord.z ), texture2DCompare( shadowMap, base + vec2( texel.x, 0.0 ), shadowCoord.z ), part.x ),
        mix( texture2DCompare( shadowMap, base + vec2( 0.0, texel.y ), shadowCoord.z ), texture2DCompare( shadowMap, base + texel, shadowCoord.z ), part.x ), part.y );
    ` + chunk.slice(to);
    camera.far = 520;
    camera.updateProjectionMatrix();
    sun.shadow.bias = -0.0004;
    sun.shadow.normalBias = 0.035;
    renderer.shadowMap.needsUpdate = true;
    sun.shadow.mapSize.set(1536, 1536);
    const later = [...Object.keys(TEX).map(k => () => TEX[k]()), ...["stone", "plaster", "panel"].map(k => () => facadeTexture(k)), () => skyLight(1), () => skyLight(2)];
    const next = () => {
      if (!later.length) return;
      if (document.querySelector(".overlay:not(.hidden)")) later.shift()();
      setTimeout(next, 140);
    };
    setTimeout(next, 900);
    sky = new THREE.Mesh(new THREE.SphereGeometry(420, 32, 20), skyMaterial(SKIES[0]));
    sky.frustumCulled = false;
    sky.renderOrder = 50;
    scene.add(sky, sun.target);
  }

  function skyLight(i) {
    if (!envCache[i]) {
      const s = new THREE.Scene(), gen = new THREE.PMREMGenerator(renderer);
      s.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 20), skyMaterial(SKIES[i])));
      envCache[i] = gen.fromScene(s, 0.02).texture;
      gen.dispose();
    }
    return envCache[i];
  }
  let sunWay = [18, 32, 20];
  function applySky(i) {
    const p = SKIES[i % SKIES.length];
    sky.material.dispose();
    sky.material = skyMaterial(p);
    scene.background = null;
    scene.fog = new THREE.Fog(p.horizon, p.fog[0], p.fog[1]);
    env = skyLight(i);
    reflective.forEach(m => { m.envMap = env; });
    hemi.color.set(p.horizon).lerp(new THREE.Color(p.top), 0.35);
    hemi.groundColor.set(p.ground);
    hemi.intensity = p.fill + 1.9;
    sun.color.set(p.sun);
    sun.intensity = p.power;
    sun.position.set(...p.dir);
    sunWay = p.dir;
    sun.target.position.set(0, 0, 0);
    shadowSpan(32, 95, -0.0004, 0.035);
  }

  function groundPlane(w, d, material, x, z, y, uv) {
    const g = new THREE.PlaneGeometry(w, d);
    g.rotateX(-Math.PI / 2);
    const m = mesh(uvWorld(g, uv), material, x, y, z);
    m.castShadow = false;
    m.renderOrder = y < 0 ? 8 : 6;
    group.add(m);
    return m;
  }

  function facadeTexture(kind) {
    return once("facade:" + kind, () => {
      const W = 1024, c = canvasOf(W, W), g = c.getContext("2d");
      const base = kind === "stone" ? "#cdb68c" : kind === "panel" ? "#b9b4a8" : "#d8cfc0";
      g.fillStyle = base; g.fillRect(0, 0, W, W);
      const n = N(), img = g.getImageData(0, 0, W, W);
      for (let y = 0; y < W; y++) for (let x = 0; x < W; x++) {
        const i = (y * W + x) * 4, v = 0.86 + at(n.low, x >> 1, y >> 1) * 0.2 + at(n.fine, x, y) * 0.08 - smooth(0.6, 0.8, at(n.mid, x, y >> 3)) * 0.1;
        const seam = kind === "stone" ? (y % 32 < 2 || (x + ((y >> 5) & 1) * 32) % 64 < 2 ? 0.86 : 1) : (y % 256 < 4 || x % 256 < 3 ? 0.78 : 1);
        for (let j = 0; j < 3; j++) img.data[i + j] *= v * seam;
      }
      g.putImageData(img, 0, 0);
      for (let r = 0; r < 4; r++) for (let b = 0; b < 4; b++) {
        const x = b * 256 + 62, y = r * 256 + 52, w = 132, h = 138;
        g.fillStyle = "rgba(0,0,0,0.35)"; g.fillRect(x - 8, y - 6, w + 18, h + 18);
        g.fillStyle = kind === "stone" ? "#e6d6b0" : "#d9d6cc"; g.fillRect(x - 10, y - 10, w + 20, h + 14);
        g.fillStyle = "#efeeea"; g.fillRect(x - 3, y - 3, w + 6, h + 6);
        const gl = g.createLinearGradient(x, y, x + w * 0.5, y + h);
        gl.addColorStop(0, "#3b4b59"); gl.addColorStop(0.5, "#1c252d"); gl.addColorStop(1, "#2d3942");
        g.fillStyle = gl; g.fillRect(x + 4, y + 4, w - 8, h - 8);
        if (rnd() < 0.6) {
          g.fillStyle = pick(["rgba(226,216,196,0.75)", "rgba(190,176,160,0.7)", "rgba(168,186,190,0.6)"]);
          const cw = rr(18, 48);
          g.fillRect(x + 4, y + 4, cw, h - 8); g.fillRect(x + w - 4 - cw, y + 4, cw, h - 8);
        }
        g.fillStyle = "#efeeea"; g.fillRect(x + w / 2 - 3, y, 6, h); g.fillRect(x, y + h * 0.3, w, 5);
        g.fillStyle = "#c4beb0"; g.fillRect(x - 14, y + h + 3, w + 28, 9);
        g.fillStyle = "rgba(0,0,0,0.25)"; g.fillRect(x - 14, y + h + 12, w + 28, 5);
        if (rnd() < 0.3) {
          g.fillStyle = "#e4e4e0"; g.fillRect(x + w + 14, y + 86, 38, 34);
          g.fillStyle = "#8d9090"; g.beginPath(); g.arc(x + w + 33, y + 103, 13, 0, TAU); g.fill();
        }
      }
      return new THREE.MeshLambertMaterial({ map: toTexture(c, true) });
    });
  }

  function building(x, z, w, d, floors, kind, ry = 0) {
    const g = new THREE.Group(), fh = 6.4, h = floors * fh;
    g.add(box(w, h, d, facadeTexture(kind), 0, h / 2 + 4.6, 0, 1 / (fh * 4)));
    g.add(box(w + 0.3, 4.6, d + 0.3, mat("limestone", { color: "#d8c8a8" }), 0, 2.3, 0, 0.22));
    g.add(box(w + 1.2, 0.7, d + 1.2, mat("concrete"), 0, h + 4.9, 0));
    g.add(box(w + 0.8, 0.35, d + 0.8, mat("concrete"), 0, 4.7, 0));
    const bays = Math.floor(w / fh), slab = once("slab", () => new THREE.BoxGeometry(4.6, 0.3, 1.7)), rail = once("rail", () => new THREE.BoxGeometry(4.6, 1.5, 0.1));
    const spots = [];
    for (let b = 0; b < bays; b++) if (b % 3 === 1 || bays < 3) for (let f = 0; f < floors; f++) spots.push([(b + 0.5) * fh - bays * fh / 2, f * fh + 5.1]);
    const slabs = new THREE.InstancedMesh(slab, mat("concrete"), spots.length), rails = new THREE.InstancedMesh(rail, plain(0x6e7478, 0.5, 0.4), spots.length);
    const m = new THREE.Matrix4();
    spots.forEach(([sx, sy], i) => {
      slabs.setMatrixAt(i, m.makeTranslation(sx, sy, d / 2 + 0.85));
      rails.setMatrixAt(i, m.makeTranslation(sx, sy + 0.85, d / 2 + 1.66));
    });
    g.add(slabs, rails);
    for (let i = 0; i < Math.floor(w / 7); i++) {
      const sx = (i + 0.5) * 7 - Math.floor(w / 7) * 3.5;
      g.add(box(4.8, 3.3, 0.2, plain(0x2a3640, 0.5, 0.3), sx, 1.9, d / 2 + 0.22));
      g.add(box(5.4, 0.9, 0.3, plain(pick([0x7a2222, 0x23495c, 0x3d5a34, 0x8a6a2a, 0x4a3a5a]), 0.6), sx, 4.05, d / 2 + 0.3));
    }
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    group.add(g);
  }

  const leafMaterial = () => once("leaf", () => {
    const c = canvasOf(256, 256), g = c.getContext("2d");
    for (let i = 0; i < 90; i++) {
      const a = rnd() * TAU, r = Math.sqrt(rnd()) * 104, x = 128 + Math.cos(a) * r, y = 128 + Math.sin(a) * r, l = rr(13, 24);
      g.save(); g.translate(x, y); g.rotate(rnd() * TAU);
      g.fillStyle = `hsl(${rr(78, 108)},${rr(32, 50)}%,${rr(20, 38)}%)`;
      g.beginPath(); g.moveTo(-l, 0); g.quadraticCurveTo(0, -l * 0.62, l, 0); g.quadraticCurveTo(0, l * 0.62, -l, 0); g.fill();
      g.strokeStyle = "rgba(210,225,150,0.35)"; g.lineWidth = 1; g.beginPath(); g.moveTo(-l, 0); g.lineTo(l, 0); g.stroke();
      g.restore();
    }
    return new THREE.MeshLambertMaterial({ map: toTexture(c, true), alphaTest: 0.45, side: THREE.DoubleSide });
  });
  function tree(x, z, k = 1) {
    const g = new THREE.Group(), bark = mat("bark");
    const trunk = mesh(new THREE.CylinderGeometry(0.28, 0.46, 5.2, 10), bark, 0, 2.6, 0);
    g.add(trunk);
    const tips = [[0, 7.4, 0, 2.5]];
    for (let i = 0; i < 5; i++) {
      const a = i / 5 * TAU + rnd(), len = rr(2.4, 3.4);
      const b = mesh(new THREE.CylinderGeometry(0.09, 0.2, len, 7), bark, Math.cos(a) * 0.95, 5.6, Math.sin(a) * 0.95);
      b.rotation.set(Math.sin(a) * 0.75, 0, -Math.cos(a) * 0.75);
      g.add(b);
      tips.push([Math.cos(a) * rr(1.7, 2.3), rr(6.2, 7.6), Math.sin(a) * rr(1.7, 2.3), rr(1.5, 2)]);
    }
    const n = 120, leaves = new THREE.InstancedMesh(once("leafGeo", () => new THREE.PlaneGeometry(2.3, 2.3)), leafMaterial(), n), o = new THREE.Object3D();
    for (let i = 0; i < n; i++) {
      const [tx, ty, tz, r] = tips[i % tips.length], a = rnd() * TAU, b = Math.acos(rr(-1, 1)), q = r * Math.cbrt(rr(0.35, 1));
      o.position.set(tx + Math.sin(b) * Math.cos(a) * q, ty + Math.cos(b) * q * 0.75, tz + Math.sin(b) * Math.sin(a) * q);
      o.rotation.set(rnd() * TAU, rnd() * TAU, rnd() * TAU);
      o.scale.setScalar(rr(0.75, 1.25));
      o.updateMatrix();
      leaves.setMatrixAt(i, o.matrix);
    }
    leaves.castShadow = true; leaves.receiveShadow = true;
    g.add(leaves);
    g.add(mesh(new THREE.TorusGeometry(1.05, 0.13, 8, 24).rotateX(Math.PI / 2), mat("concrete"), 0, 0.08, 0));
    g.position.set(x, 0, z);
    g.scale.setScalar(k);
    group.add(g);
  }
  function lamp(x, z, ry) {
    const g = new THREE.Group(), m = plain(0x2e3436, 0.45, 0.7);
    g.add(tube(0.22, 0.9, m, 0, 0.45, 0, 0.16), tube(0.11, 9, m, 0, 4.9, 0, 0.07));
    const arm = tube(0.06, 2.2, m, 0, 9.3, 1);
    arm.rotation.x = Math.PI / 2;
    g.add(arm, box(0.42, 0.16, 1, m, 0, 9.26, 2.3), box(0.32, 0.05, 0.8, plain(0xfff4da, 0.3, 0, { emissive: 0xfff1cf, emissiveIntensity: 0.5 }), 0, 9.16, 2.3));
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    group.add(g);
  }

  function crateGeometry(w, h, d) {
    const g = new THREE.Group(), wood = mat("wood"), t = 0.06, rows = 3, sh = h / rows * 0.78;
    for (let r = 0; r < rows; r++) {
      const y = h / rows * (r + 0.5);
      g.add(box(w, sh, t, wood, 0, y, d / 2 - t / 2, 0.42), box(w, sh, t, wood, 0, y, -d / 2 + t / 2, 0.42));
      g.add(box(t, sh, d - t * 2, wood, w / 2 - t / 2, y, 0, 0.42), box(t, sh, d - t * 2, wood, -w / 2 + t / 2, y, 0, 0.42));
    }
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => g.add(box(0.1, h, 0.1, wood, a * (w / 2 - 0.09), h / 2, b * (d / 2 - 0.09), 0.42)));
    g.add(box(w - 0.1, 0.05, d - 0.1, wood, 0, 0.05, 0, 0.42));
    return g;
  }
  function fruits(parent, w, d, y, color, r, stretch = 1) {
    const cols = Math.floor(w / (r * 1.9)), rows = Math.floor(d / (r * 1.9)), n = cols * rows + (cols - 1) * (rows - 1);
    const im = new THREE.InstancedMesh(once("fruit", () => new THREE.OctahedronGeometry(1.06, 1)), plain(0xffffff, 0.38), n);
    const o = new THREE.Object3D(), c = new THREE.Color();
    let i = 0;
    for (let l = 0; l < 2; l++) for (let a = 0; a < cols - l; a++) for (let b = 0; b < rows - l; b++) {
      if (!l && a && b && a < cols - 1 && b < rows - 1) continue;
      o.position.set((a - (cols - 1 - l) / 2) * r * 1.95 + rr(-0.02, 0.02), y + l * r * 1.35, (b - (rows - 1 - l) / 2) * r * 1.95 + rr(-0.02, 0.02));
      o.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3);
      o.scale.set(r, r * stretch, r);
      o.updateMatrix();
      im.setMatrixAt(i, o.matrix);
      im.setColorAt(i++, c.set(color).offsetHSL(rr(-0.02, 0.02), 0, rr(-0.07, 0.05)));
    }
    im.count = i;
    im.receiveShadow = true;
    parent.add(im);
  }
  function stall(x, z, ry, cloth) {
    const g = new THREE.Group(), metal = plain(0x8c9296, 0.4, 0.8), wood = mat("wood");
    [[-2.4, 1.3, 5], [2.4, 1.3, 5], [-2.4, -1.3, 5.9], [2.4, -1.3, 5.9]].forEach(([px, pz, h]) => g.add(tube(0.07, h, metal, px, h / 2, pz)));
    const roof = new THREE.PlaneGeometry(5.6, 3.7, 14, 6);
    roof.rotateX(-Math.PI / 2);
    const p = roof.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const u = p.getX(i) / 2.8, v = (p.getZ(i) + 1.85) / 3.7;
      p.setY(i, 5.98 - v * 1.12 - (1 - u * u) * 0.2 * Math.sin(v * Math.PI) - Math.abs(Math.sin(u * 9)) * 0.03);
    }
    roof.computeVertexNormals();
    const m = mat("tarp", { color: cloth, side: THREE.DoubleSide });
    g.add(mesh(roof, m));
    const val = mesh(new THREE.PlaneGeometry(5.6, 0.55, 20, 1), m, 0, 4.62, 1.86);
    const vp = val.geometry.attributes.position;
    for (let i = 0; i < vp.count; i++) if (vp.getY(i) < 0) vp.setY(i, -0.2 - Math.abs(Math.sin(vp.getX(i) * 3.4)) * 0.16);
    g.add(val);
    g.add(box(5, 0.12, 2, wood, 0, 1.75, 0.2, 0.42), box(4.9, 1.6, 0.08, wood, 0, 0.9, 1.12, 0.42));
    [[-2.35, -0.7], [2.35, -0.7]].forEach(([a, b]) => g.add(box(0.12, 1.7, 0.12, wood, a, 0.85, b, 0.42)));
    const goods = [[0xc62d1f, 0.13], [0xe8821e, 0.15], [0x9bb53a, 0.14], [0x3d1f45, 0.14, 1.5], [0xd9b32c, 0.15], [0x4d7a2a, 0.11, 1.9], [0xb23a48, 0.12]];
    for (let i = 0; i < 4; i++) {
      const c = crateGeometry(1.12, 0.42, 1.5), it = pick(goods);
      fruits(c, 0.95, 1.3, 0.3, it[0], it[1], it[2]);
      c.position.set(-1.8 + i * 1.2, 1.82, 0.25);
      c.rotation.x = 0.16;
      g.add(c);
    }
    for (let i = 0; i < 2; i++) {
      const c = crateGeometry(1.1, 0.7, 0.9);
      c.position.set(-1.4 + i * 2.6, 0, -1.9);
      c.rotation.y = rr(-0.3, 0.3);
      g.add(c);
    }
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    group.add(g);
    const side = Math.abs(Math.sin(ry)) > 0.5;
    solid(x, z, side ? 1.5 : 2.6, side ? 2.6 : 1.5);
  }

  function lowWall(name, extra) {
    [[0, -24, 52.9, 0.9], [0, 24, 52.9, 0.9], [-26, 0, 0.9, 47.1], [26, 0, 0.9, 47.1]].forEach(([x, z, w, d]) => {
      group.add(box(w, 1.5, d, mat(name, extra), x, 0.75, z, 0.4));
      group.add(rounded(w + 0.3, 0.24, d + 0.3, 0.05, mat("concrete"), x, 1.6, z));
    });
  }

  function bazaar() {
    groundPlane(300, 300, mat("asphalt"), 0, 0, -0.06, 0.13);
    groundPlane(54, 50, mat("pavers"), 0, 0, 0, 0.4);
    lowWall("limestone", { color: "#e2d3b2" });
    [[-32, 4, "stone"], [0, 5, "plaster"], [32, 4, "stone"], [64, 6, "panel"], [-64, 5, "panel"]].forEach(([x, f, k]) => building(x, -46, 30, 14, f, k));
    [-34, 0, 34].forEach((z, i) => { building(-52, z, 32, 14, 4 + i % 2, i % 2 ? "plaster" : "stone", Math.PI / 2); building(52, z, 32, 14, 5 - i % 2, i % 2 ? "stone" : "panel", -Math.PI / 2); });
    [-34, 0, 34].forEach((x, i) => building(x, 62, 32, 14, 4 + (i + 1) % 2, i % 2 ? "stone" : "plaster", Math.PI));
    [-24, -14, -4, 6, 16, 26].forEach(x => tree(x + rr(-1, 1), -29.5, rr(1, 1.25)));
    [-14, 0, 14].forEach(z => { tree(-32, z, rr(1, 1.2)); tree(32, z, rr(1, 1.2)); });
    [-20, 0, 20].forEach(x => lamp(x, -26.4, 0));
    lamp(-27.6, -7, Math.PI / 2); lamp(27.6, -7, -Math.PI / 2); lamp(-27.6, 12, Math.PI / 2); lamp(27.6, 12, -Math.PI / 2);
    [[-17, "#ffffff"], [-10.2, "#8fb7d8"], [10.2, "#ffffff"], [17, "#a7cf9a"]].forEach(([x, c]) => stall(x, -20.4, 0, c));
    [[-10, "#a7cf9a"], [-2.5, "#ffffff"], [5, "#8fb7d8"]].forEach(([z, c]) => { stall(-22.6, z, Math.PI / 2, c); stall(22.6, z, -Math.PI / 2, c); });
  }

  function crane(x, z) {
    const g = new THREE.Group(), y = plain(0xd9a21b, 0.5, 0.3);
    const bar = (a, b, r) => {
      const d = b.clone().sub(a), m = tube(r, d.length(), y, 0, 0, 0, r, 5);
      m.position.copy(a).add(b).multiplyScalar(0.5);
      m.quaternion.setFromUnitVectors(V(0, 1, 0), d.normalize());
      m.castShadow = false;
      g.add(m);
    };
    const truss = (from, dir, side, up, n, step, w) => {
      const c = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => side.clone().multiplyScalar(a * w).addScaledVector(up, b * w));
      c.forEach(o => bar(from.clone().add(o), from.clone().add(o).addScaledVector(dir, n * step), 0.11));
      for (let i = 0; i < n; i++) for (let k = 0; k < 4; k++) {
        bar(from.clone().add(c[k]).addScaledVector(dir, i * step), from.clone().add(c[(k + 1) % 4]).addScaledVector(dir, (i + 1) * step), 0.06);
      }
    };
    truss(V(0, 0, 0), V(0, 1, 0), V(1, 0, 0), V(0, 0, 1), 16, 3, 0.9);
    truss(V(0, 48.8, 0), V(1, 0, 0), V(0, 0, 1), V(0, 1, 0), 14, 3, 0.7);
    truss(V(0, 48.8, 0), V(-1, 0, 0), V(0, 0, 1), V(0, 1, 0), 4, 3, 0.7);
    bar(V(0, 49, 0), V(0, 56, 0), 0.2); bar(V(0, 56, 0), V(38, 49.6, 0), 0.05); bar(V(0, 56, 0), V(-11, 49.6, 0), 0.05);
    g.add(box(2.6, 3, 2.2, mat("concrete"), -11, 47.4, 0), box(1.8, 2.2, 1.8, plain(0xe8e6de, 0.4), 1.6, 46.6, 1.6));
    bar(V(26, 48, 0), V(26, 22, 0), 0.04); g.add(box(1.2, 0.8, 0.6, plain(0x333333, 0.6), 26, 21.8, 0));
    g.position.set(x, 0, z);
    g.rotation.y = 0.5;
    group.add(g);
  }
  function frameBuilding(x, z, nx, nz, floors) {
    const c = mat("concrete"), s = 6.5, h = 6.6;
    const cols = new THREE.InstancedMesh(uvWorld(new THREE.BoxGeometry(0.9, h, 0.9), 0.3), c, (nx + 1) * (nz + 1) * floors);
    const m = new THREE.Matrix4();
    let i = 0;
    for (let f = 0; f < floors; f++) {
      for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) cols.setMatrixAt(i++, m.makeTranslation(x + (a - nx / 2) * s, f * h + h / 2, z + (b - nz / 2) * s));
      group.add(box(nx * s + 2, 0.55, nz * s + 2, c, x, (f + 1) * h, z, 0.2));
      if (f < floors - 1) for (let a = 0; a < nx; a++) if (rnd() < 0.55) group.add(box(s - 0.9, h * rr(0.35, 1) - 0.55, 0.4, mat("brick"), x + (a + 0.5 - nx / 2) * s, f * h + h * 0.36, z + nz / 2 * s, 0.45));
    }
    group.add(cols);
    const rods = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.05, 0.05, 1.8, 5), rebarMaterial(), (nx + 1) * (nz + 1) * 4);
    i = 0;
    for (let a = 0; a <= nx; a++) for (let b = 0; b <= nz; b++) [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([p, q]) =>
      rods.setMatrixAt(i++, m.makeTranslation(x + (a - nx / 2) * s + p * 0.3, floors * h + 1.1, z + (b - nz / 2) * s + q * 0.3)));
    group.add(rods);
  }
  function construction() {
    groundPlane(300, 300, mat("dirt", { color: "#d8cbb8" }), 0, 0, -0.06, 0.12);
    groundPlane(54, 50, mat("dirt"), 0, 0, 0, 0.27);
    const slab = groundPlane(20, 16, mat("concrete"), 0, -1, 0.012, 0.16);
    slab.material = mat("concrete", { color: "#cfcac0" });
    for (let x = -24; x <= 24; x += 6) [-24.4, 24.4].forEach((z, i) => { if (i === 0 || Math.abs(x) > 40) fence(x, z, 0); });
    for (let z = -21; z <= 21; z += 6) { fence(-26, z, Math.PI / 2); fence(26, z, Math.PI / 2); }
    group.add(box(54, 0.9, 0.7, mat("concrete"), 0, 0.45, 24.6));
    frameBuilding(-6, -46, 6, 2, 4);
    frameBuilding(46, -34, 3, 2, 3);
    crane(28, -58);
    building(-62, -20, 34, 14, 6, "panel", Math.PI / 2);
    building(64, 14, 34, 14, 5, "panel", -Math.PI / 2);
    [-34, 6, 44].forEach((x, i) => building(x, 64, 32, 14, 5 + i % 2, i % 2 ? "stone" : "panel", Math.PI));
    [[-16, -12], [16, -12]].forEach(([x, z]) => {
      group.add(rounded(2, 7.4, 2, 0.08, mat("concrete"), x, 3.7, z));
      for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; group.add(tube(0.06, 2.2, rebarMaterial(), x + Math.cos(a) * 0.7, 8.3, z + Math.sin(a) * 0.7)); }
      solid(x, z, 1, 1);
    });
    [[-20, 3], [20, 6], [-20.5, 15]].forEach(([x, z]) => {
      group.add(box(2.6, 0.22, 2.2, mat("wood"), x, 0.14, z, 0.4), rounded(2.3, 1.7, 1.9, 0.03, mat("brick"), x, 1.12, z, 0.45));
      solid(x, z, 1.3, 1.1, null, 1.97);
    });
    const pile = new THREE.ConeGeometry(4, 2.6, 40, 12), p = pile.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const k = 1 - (p.getY(i) + 1.3) / 2.6;
      p.setX(i, p.getX(i) * (0.85 + hash(Math.round(p.getX(i) * 9), Math.round(p.getZ(i) * 9)) * 0.25));
      p.setY(i, p.getY(i) - Math.max(0, 0.25 - k) * 2);
    }
    group.add(mesh(uvWorld(pile, 0.3), mat("dirt", { color: "#ffe2b0" }), 19.5, 1.25, -18.5));
    solid(19.5, -18.5, 3, 3);
    for (let i = 0; i < 9; i++) {
      const pipe = tube(0.42, 6, mat("concrete"), -18 + (i % 4 - 1.5 + (i > 3 ? 0.5 : 0) + (i > 6 ? 0.5 : 0)) * 0.88, 0.42 + (i > 3 ? 0.75 : 0) + (i > 6 ? 0.75 : 0), -19.4, 0.42, 18);
      pipe.rotation.x = Math.PI / 2;
      group.add(pipe);
    }
    solid(-18, -19.4, 2, 3.1, null, 1.6);
    [[-12, 19], [12, 19.6], [22, 14]].forEach(([x, z]) => cone(x, z));
  }
  const meshWire = () => once("wire", () => {
    const c = canvasOf(64, 64), g = c.getContext("2d");
    g.strokeStyle = "#9aa3a6"; g.lineWidth = 5;
    g.beginPath(); g.moveTo(0, 0); g.lineTo(64, 64); g.moveTo(64, 0); g.lineTo(0, 64); g.stroke();
    const t = toTexture(c, true);
    t.repeat.set(14, 9);
    return new THREE.MeshLambertMaterial({ map: t, alphaTest: 0.3, side: THREE.DoubleSide });
  });
  function fence(x, z, ry) {
    const g = new THREE.Group(), m = plain(0x9aa3a6, 0.4, 0.7);
    const w = new THREE.Mesh(once("fenceGeo", () => new THREE.PlaneGeometry(5.8, 3.8)), meshWire());
    w.position.y = 2.2;
    g.add(w, tube(0.06, 4.2, m, -2.95, 2.1, 0), tube(0.06, 4.2, m, 2.95, 2.1, 0), box(1.1, 0.3, 0.5, mat("concrete"), -2.95, 0.15, 0));
    const t = tube(0.045, 5.8, m, 0, 4.1, 0);
    t.rotation.z = Math.PI / 2;
    g.add(t);
    g.position.set(x, 0, z);
    g.rotation.y = ry;
    group.add(g);
  }
  function cone(x, z) {
    const o = plain(0xe8581c, 0.6), w = plain(0xf3f1ea, 0.5);
    group.add(box(0.9, 0.08, 0.9, plain(0x222222, 0.8), x, 0.05, z), tube(0.33, 1.3, o, x, 0.72, z, 0.06, 18), tube(0.245, 0.26, w, x, 0.78, z, 0.2, 18));
  }

  function container(x, z, y, color, ry = 0) {
    const g = new THREE.Group(), W = 4.6, H = 4.9, L = 11.6, skin = mat("metal", { color }), dark = plain(color, 0.55, 0.3);
    g.add(box(W - 0.12, H - 0.2, L - 0.12, skin, 0, H / 2, 0, 0.32));
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([a, b]) => g.add(box(0.28, H, 0.28, dark, a * (W / 2 - 0.14), H / 2, b * (L / 2 - 0.14))));
    [0.13, H - 0.13].forEach(h => {
      [1, -1].forEach(a => { g.add(box(0.24, 0.26, L, dark, a * (W / 2 - 0.12), h, 0)); g.add(box(W, 0.26, 0.24, dark, 0, h, a * (L / 2 - 0.12))); });
    });
    const steel = plain(0xa8adb0, 0.45, 0.8);
    [-1.5, -0.6, 0.6, 1.5].forEach(a => g.add(tube(0.05, H - 0.6, steel, a, H / 2, L / 2 + 0.06)));
    [-1.05, 1.05].forEach(a => g.add(box(0.7, 0.09, 0.12, steel, a, 1.9, L / 2 + 0.08)));
    g.add(box(0.05, H - 0.5, 0.04, plain(0x111111, 0.9), 0, H / 2, L / 2 - 0.02));
    g.position.set(x, y, z);
    g.rotation.y = ry;
    group.add(g);
    if (y < 1 && Math.abs(x) < 26 && Math.abs(z) < 24) {
      const turned = Math.abs(Math.sin(ry)) > 0.5;
      solid(x, z, turned ? L / 2 : W / 2, turned ? W / 2 : L / 2);
    }
  }
  const lineMaterial = () => once("line", () => {
    const c = canvasOf(256, 64), g = c.getContext("2d"), n = N();
    const img = g.createImageData(256, 64);
    for (let i = 0; i < 256 * 64; i++) {
      const x = i & 255, y = i >> 8, k = at(n.fine, x, y) * 0.6 + at(n.mid, x * 2, y * 2) * 0.5;
      img.data[i * 4] = 222; img.data[i * 4 + 1] = 176; img.data[i * 4 + 2] = 52; img.data[i * 4 + 3] = k > 0.42 ? 225 : 40;
    }
    g.putImageData(img, 0, 0);
    return new THREE.MeshLambertMaterial({ map: toTexture(c, true), transparent: true, polygonOffset: true, polygonOffsetFactor: -2, depthWrite: false });
  });
  function stripe(x, z, w, d) {
    const m = groundPlane(w, d, lineMaterial(), x, z, 0.015, 0.3);
    m.renderOrder = 1;
  }
  function terminal() {
    groundPlane(320, 320, mat("asphalt", { color: "#c9c4c0" }), 0, 0, -0.06, 0.11);
    groundPlane(54, 50, mat("asphalt"), 0, 0, 0, 0.13);
    [-9, 9].forEach(x => stripe(x, 0, 0.28, 46));
    for (let i = 0; i < 9; i++) stripe(-8 + i * 2, 21, 0.9, 3);
    stripe(0, 9.5, 18, 0.28); stripe(0, -13, 18, 0.28);
    [[0, -24.3, 53, 0.6], [0, 24.3, 53, 0.6], [-26.2, 0, 0.6, 48], [26.2, 0, 0.6, 48]].forEach(([x, z, w, d]) => group.add(rounded(w, 1.5, d, 0.1, mat("concrete"), x, 0.75, z)));
    const cols = ["#8f2f24", "#23507a", "#2f7a6a", "#b5682a", "#566066", "#8a8f3a", "#7a2f4a"];
    container(-20.5, -9, 0, cols[1]); container(20.5, -9, 0, cols[2]); container(-20.5, 8, 0, cols[3]); container(20.5, 8, 0, cols[0]);
    for (let i = 0; i < 9; i++) {
      const h = 2 + Math.floor(rnd() * 3);
      for (let k = 0; k < h; k++) container(-52 + i * 13, -36, k * 4.9, pick(cols), Math.PI / 2);
      if (i % 2) for (let k = 0; k < 3; k++) container(-52 + i * 13, -44, k * 4.9, pick(cols), Math.PI / 2);
    }
    for (let i = 0; i < 5; i++) [-37, 37].forEach(x => { for (let k = 0; k < 1 + (i + (x > 0 ? 1 : 0)) % 3; k++) container(x, -22 + i * 12.6, k * 4.9, pick(cols)); });
    const st = plain(0xb4402c, 0.5, 0.4);
    [-20, 20].forEach(x => [-62, -76].forEach(z => group.add(box(1.8, 44, 1.8, st, x, 22, z))));
    group.add(box(100, 3, 2.4, st, 14, 44, -62), box(100, 3, 2.4, st, 14, 44, -76), box(5, 3.4, 16, plain(0xe6e2d8, 0.4), 6, 41, -69));
    [-20, 20].forEach(x => group.add(box(1.4, 2, 16, st, x, 30, -69)));
    const wh = box(90, 16, 20, mat("metal", { color: "#a9b1b5" }), 0, 8, 58, 0.14);
    group.add(wh, box(92, 1, 22, plain(0x5b6468, 0.6, 0.3), 0, 16.4, 58));
    for (let i = 0; i < 6; i++) group.add(box(8, 9, 0.3, plain(0x40607a, 0.5, 0.3), -37 + i * 15, 4.5, 47.9));
    [[-24, -18], [24, -18], [-24, 17], [24, 17]].forEach(([x, z]) => lamp(x * 1.14, z, x > 0 ? -Math.PI / 2 : Math.PI / 2));
    [[-7, -11.5], [7, -11.5], [-13, 14], [13, 14]].forEach(([x, z]) => cone(x, z));
  }

  let wide = false;
  const lightAt = V(), side = V(), over = V();
  function shadowSpan(span, far, bias, normalBias) {
    const c = sun.shadow.camera;
    c.left = c.bottom = -span; c.right = c.top = span; c.near = 2; c.far = far;
    c.updateProjectionMatrix();
    sun.shadow.bias = bias; sun.shadow.normalBias = normalBias;
  }
  function follow(p) {
    const step = 88 / 1536;
    lightAt.set(...sunWay).normalize();
    side.set(0, 1, 0).cross(lightAt).normalize();
    over.copy(lightAt).cross(side);
    const a = Math.round(p.dot(side) / step) * step, b = Math.round(p.dot(over) / step) * step, c = p.dot(lightAt);
    sun.target.position.set(0, 0, 0).addScaledVector(side, a).addScaledVector(over, b).addScaledVector(lightAt, c);
    sun.position.copy(sun.target.position).addScaledVector(lightAt, 150);
  }

  const kit = { mat, plain, shiny, toTexture, normalFrom, leafMaterial };

  function mission(i, g) {
    if (group) group.traverse(o => { if (o.geometry && !o.userData.elmin) o.geometry.dispose(); if (o.isInstancedMesh) o.dispose(); });
    group = g;
    solids = []; bodies = []; puffs = [];
    settled = false; before = null; slow = frames = 0;
    if (wide !== i > 4) { wide = i > 4; renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5)); }
    seed = 4000 + i * 77;
    if (i > 4) {
      applySky(i === 7 ? 2 : 0);
      scene.fog.near = 120;
      scene.fog.far = 430;
      window.AbiCity.build(kit, i - 5, group);
      shadowSpan(44, 260, -0.00016, 0.05);
      return;
    }
    if (window.AbiCity) window.AbiCity.clear();
    applySky(i === 3 ? 0 : i === 4 ? 2 : i);
    [bazaar, construction, terminal, bazaar, terminal][i]();
    const reach = new THREE.Box3();
    group.children.forEach(c => {
      reach.setFromObject(c);
      if (reach.min.x < 29 && reach.max.x > -29 && reach.min.z < 28 && reach.max.z > -28) return;
      c.traverse(o => { o.castShadow = false; if (!o.renderOrder) o.renderOrder = 4; });
    });
    bake(group);
  }

  const rebarMaterial = () => mat("rebar", { metalness: 0.45 });

  function decal(key, w, h, paint, extra) {
    return once("decal:" + key, () => {
      const c = canvasOf(w, h);
      paint(c.getContext("2d"), w, h);
      return new THREE.MeshStandardMaterial({ map: toTexture(c, true), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, roughness: 0.8, ...extra });
    });
  }
  function blob(g, x, y, r, n, jag, sx = 1, sy = 1) {
    g.beginPath();
    for (let i = 0; i <= n; i++) {
      const a = (i % n) / n * TAU, q = r * (1 - jag + hash(i % n + r, x + y) * jag * 2);
      g[i ? "lineTo" : "moveTo"](x + Math.cos(a) * q * sx, y + Math.sin(a) * q * sy);
    }
    g.closePath();
  }
  function cracks(g, x, y, a, len, w) {
    if (len < 8) return;
    g.lineWidth = w;
    g.beginPath(); g.moveTo(x, y);
    const n = 5;
    for (let i = 0; i < n; i++) { a += rr(-0.5, 0.5); x += Math.cos(a) * len / n; y += Math.sin(a) * len / n; g.lineTo(x, y); }
    g.stroke();
    cracks(g, x, y, a + rr(0.2, 0.7), len * 0.55, w * 0.65);
    if (rnd() < 0.7) cracks(g, x, y, a - rr(0.3, 0.9), len * 0.5, w * 0.6);
  }

  function melon() {
    const g = new THREE.Group(), top = new THREE.Group();
    const crate = crateGeometry(1.35, 0.9, 1.35);
    const straw = mesh(new THREE.SphereGeometry(0.62, 18, 8, 0, TAU, 0, Math.PI / 2), mat("wood", { color: "#ffe9a8" }), 0, 0.66, 0);
    straw.scale.y = 0.45;
    crate.add(straw);
    top.position.y = 1.42;
    const body = mesh(new THREE.SphereGeometry(0.52, 40, 28), mat("melon"));
    body.scale.set(1, 1.16, 1);
    const p = body.geometry.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const a = Math.atan2(p.getZ(i), p.getX(i)), r = 1 + Math.cos(a * 9) * 0.008 * (1 - Math.pow(Math.abs(p.getY(i)) / 0.52, 3));
      p.setX(i, p.getX(i) * r); p.setZ(i, p.getZ(i) * r);
    }
    body.geometry.computeVertexNormals();
    const stem = mesh(new THREE.TorusGeometry(0.09, 0.02, 6, 12, 2.2), plain(0x7a7a3a, 0.9), 0.05, 0.6, 0);
    const inner = new THREE.Group();
    inner.rotation.set(0.25, rnd() * TAU, 0.2);
    inner.add(body, stem);
    top.add(inner);
    g.add(bake(crate), top);
    return { group: g, melonGroup: top, melon: body };
  }
  const melonDecal = (i) => decal("melon" + i, 256, 256, (g) => {
      g.strokeStyle = "rgba(18,40,18,0.95)";
      for (let k = 0; k < 7; k++) cracks(g, 128, 104, k / 7 * TAU + i, 46, 4);
      g.fillStyle = "#dfe9c4"; blob(g, 128, 104, 44, 22, 0.16); g.fill();
      g.fillStyle = "#e9837a"; blob(g, 128, 104, 37, 22, 0.14); g.fill();
      g.fillStyle = "#b51526"; blob(g, 128, 104, 31, 20, 0.12); g.fill();
      const rg = g.createRadialGradient(128, 104, 2, 128, 104, 26);
      rg.addColorStop(0, "#1c0205"); rg.addColorStop(1, "rgba(90,4,14,0.2)");
      g.fillStyle = rg; blob(g, 128, 104, 25, 18, 0.12); g.fill();
      g.fillStyle = "rgba(190,18,36,0.85)";
      [[116, 78, 5], [131, 108, 7], [142, 60, 4]].forEach(([x, l, w]) => { g.beginPath(); g.moveTo(x - w, 124); g.lineTo(x + w, 124); g.lineTo(x + w * 0.5, 124 + l); g.arc(x, 124 + l, w * 0.8, 0, Math.PI); g.lineTo(x - w * 0.5, 124 + l); g.fill(); });
    }, { roughness: 0.15 });

  function melonHole(i, dir, y) {
    const m = melonDecal(i);
    const geo = new THREE.PlaneGeometry(0.66, 0.66, 14, 14), p = geo.attributes.position;
    for (let k = 0; k < p.count; k++) p.setZ(k, -(p.getX(k) ** 2 / 1.02 + p.getY(k) ** 2 / 1.2));
    geo.computeVertexNormals();
    const h = new THREE.Mesh(geo, m);
    h.position.set(dir.x * 0.53, y, dir.z * 0.53);
    h.lookAt(dir.x * 3, y, dir.z * 3);
    h.renderOrder = 2 + i;
    return h;
  }

  function wedge(p0, p1, t0, t1, r) {
    const pos = [], uv = [], groups = [], n = 6, sp = (a, b) => [Math.cos(a) * Math.sin(b) * r, Math.cos(b) * r * 1.16, Math.sin(a) * Math.sin(b) * r];
    const g = new THREE.BufferGeometry();
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
      const a0 = mix(p0, p1, i / n), a1 = mix(p0, p1, (i + 1) / n), b0 = mix(t0, t1, j / n), b1 = mix(t0, t1, (j + 1) / n);
      const q = [[a0, b0], [a1, b0], [a1, b1], [a0, b0], [a1, b1], [a0, b1]];
      q.forEach(([a, b]) => { pos.push(...sp(a, b)); uv.push(a / TAU, 1 - b / Math.PI); });
    }
    groups.push(pos.length / 3);
    const edge = [];
    for (let i = 0; i < n; i++) edge.push([mix(p0, p1, i / n), t0]);
    for (let i = 0; i < n; i++) edge.push([p1, mix(t0, t1, i / n)]);
    for (let i = 0; i < n; i++) edge.push([mix(p1, p0, i / n), t1]);
    for (let i = 0; i < n; i++) edge.push([p0, mix(t1, t0, i / n)]);
    const c = sp((p0 + p1) / 2, (t0 + t1) / 2).map(v => v * 0.12);
    edge.forEach((e, i) => {
      const f = edge[(i + 1) % edge.length];
      pos.push(...sp(...f), ...sp(...e), ...c);
      uv.push((i + 1) / 8, 1, i / 8, 1, (i + 0.5) / 8, 0.1);
    });
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2));
    g.addGroup(0, groups[0], 0);
    g.addGroup(groups[0], pos.length / 3 - groups[0], 1);
    g.computeVertexNormals();
    g.computeBoundingBox();
    const mid = g.boundingBox.getCenter(V());
    g.translate(-mid.x, -mid.y, -mid.z);
    return { g, mid };
  }

  function throwBody(m, vel, rest, life = 14) {
    group.add(m);
    bodies.push({ m, vel, rest, life, spin: V(rr(-7, 7), rr(-7, 7), rr(-7, 7)), still: false });
    while (bodies.length > 110) group.remove(bodies.shift().m);
  }
  const puffMaterial = () => once("puff", () => {
    const c = canvasOf(128, 128), g = c.getContext("2d");
    for (let i = 0; i < 26; i++) {
      const a = rnd() * TAU, r = rnd() * 26, x = 64 + Math.cos(a) * r, y = 64 + Math.sin(a) * r, q = rr(16, 34);
      const gr = g.createRadialGradient(x, y, 0, x, y, q);
      gr.addColorStop(0, "rgba(255,255,255,0.13)"); gr.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = gr; g.fillRect(0, 0, 128, 128);
    }
    return toTexture(c, true);
  });
  function puff(pos, color, n, size, speed, rise = 0.8) {
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffMaterial(), color, transparent: true, depthWrite: false, opacity: 0.55, rotation: rnd() * TAU }));
      const a = i / n * TAU + rnd();
      s.position.copy(pos).add(V(Math.cos(a) * 0.3, rr(-0.1, 0.3), Math.sin(a) * 0.3));
      s.scale.setScalar(size * 0.5);
      group.add(s);
      puffs.push({ s, vel: V(Math.cos(a) * speed * rr(0.5, 1), rise * rr(0.3, 1.2), Math.sin(a) * speed * rr(0.5, 1)), life: 1, rate: rr(0.8, 1.3), size });
    }
  }
  const dust = (pos, strong) => puff(V(pos.x, 0.25, pos.z), 0xb9ab95, strong ? 12 : 8, strong ? 2.2 : 1.6, strong ? 4.2 : 3, 0.5);

  function rock(r) {
    const g = new THREE.IcosahedronGeometry(r, 1), p = g.attributes.position, k = rnd() * 50;
    for (let i = 0; i < p.count; i++) {
      const q = 0.62 + hash(Math.round(p.getX(i) * 40 / r) + k, Math.round((p.getY(i) + p.getZ(i) * 3) * 40 / r)) * 0.6;
      p.setXYZ(i, p.getX(i) * q, p.getY(i) * q * 0.75, p.getZ(i) * q);
    }
    return uvWorld(g, 0.6);
  }
  function out(speed, up) { const a = rnd() * TAU; return V(Math.cos(a) * rr(0.3, 1) * speed, rr(0.35, 1) * up, Math.sin(a) * rr(0.3, 1) * speed); }

  const pool = (key, n, make) => once("pool:" + key, () => Array.from({ length: n }, (_, i) => make(i)));
  const planks = () => pool("plank", 6, () => uvWorld(new THREE.BoxGeometry(rr(0.24, 0.42), rr(1.2, 2.9), 0.16), 0.33));
  const splinters = () => pool("splinter", 6, () => uvWorld(new THREE.BoxGeometry(rr(0.03, 0.08), rr(0.18, 0.6), rr(0.02, 0.06)), 0.6));
  const rocks = () => pool("rock", 7, () => rock(1));
  const stubsOfSteel = () => pool("steel", 3, () => new THREE.CylinderGeometry(0.04, 0.04, rr(0.8, 1.5), 8));
  const slices = () => pool("slice", 8, (i) => {
    const a = i >> 1, b = i & 1;
    return wedge(a / 4 * TAU, (a + 1) / 4 * TAU, b ? 1.45 : 0.02, b ? Math.PI - 0.02 : 1.45, 0.52);
  });
  const rinds = () => pool("rind", 1, () => wedge(0, 0.5, 1.2, 1.7, 0.4));
  const drops = () => pool("drop", 1, () => new THREE.IcosahedronGeometry(1, 1));

  const splatDecal = () => decal("splat", 256, 256, (g) => {
          g.fillStyle = "rgba(150,16,34,0.72)"; blob(g, 128, 128, 58, 30, 0.35); g.fill();
          for (let i = 0; i < 46; i++) { const a = rnd() * TAU, r = rr(50, 122); g.beginPath(); g.ellipse(128 + Math.cos(a) * r, 128 + Math.sin(a) * r, rr(2, 9), rr(1.5, 4), a, 0, TAU); g.fill(); }
  }, { roughness: 0.12 });

  function warmUp(i, camera) {
    const wood = { color: "#ffe0b8" }, two = { side: THREE.DoubleSide };
    const list = [mat("concrete"), rebarMaterial(), mat("wood", wood), mat("wood"), crackDecal()];
    if (i === 0) list.push(mat("melon"), mat("flesh", two), plain(0xb3142a, 0.12), plain(0x15100c, 0.35), splatDecal(), ...[0, 1, 2].flatMap(k => [melonDecal(k), doorDecal(k)]));
    if (i === 2) list.push(ropeMaterial());
    if (i === 0 || i === 3) list.push(once("glass", () => new THREE.MeshPhysicalMaterial({ transmission: 0.55, transparent: true })));
    const hold = new THREE.Group(), dot = once("dot", () => new THREE.PlaneGeometry(0.001, 0.001));
    list.forEach(m => { const o = new THREE.Mesh(dot, m); o.frustumCulled = false; o.receiveShadow = true; o.castShadow = true; hold.add(o); });
    const shapes = [...rocks(), ...splinters(), ...planks(), ...stubsOfSteel(), ...(i === 0 ? [drops()[0], ...[...slices(), ...rinds()].map(w => w.g)] : [])];
    shapes.forEach(g => { const o = new THREE.Mesh(g, mat("concrete")); o.frustumCulled = false; o.castShadow = true; o.scale.setScalar(0.0001); hold.add(o); });
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffMaterial(), transparent: true, depthWrite: false }));
    s.scale.setScalar(0.001);
    s.frustumCulled = false;
    hold.add(s);
    camera.updateMatrixWorld();
    hold.position.set(0, 0, -2).applyMatrix4(camera.matrixWorld);
    scene.add(hold);
    renderer.shadowMap.needsUpdate = true;
    const culled = [];
    if (i > 4) group.traverse(o => { if (o.isMesh && o.frustumCulled) { o.frustumCulled = false; culled.push(o); } });
    renderer.render(scene, camera);
    culled.forEach(o => { o.frustumCulled = true; });
    scene.remove(hold);
  }

  function burst(pos, color, count, speed) {
    const at0 = () => pos.clone().add(V(rr(-0.3, 0.3), rr(-0.2, 0.4), rr(-0.3, 0.3)));
    const drop = (geo, m, s, rest, life) => { const o = mesh(geo, m); o.position.copy(at0()); o.scale.set(s * rr(0.6, 1.4), s * rr(0.6, 1.4), s * rr(0.6, 1.4)); throwBody(o, out(speed * 0.8, speed * 0.75), rest, life); };
    const ball = drops()[0];
    if (color === 0xef233c) {
      const juice = plain(0xb3142a, 0.12);
      for (let i = 0; i < count; i++) drop(ball, juice, rr(0.02, 0.07), 0.03, 5);
      puff(pos, 0xd8485a, 4, 1.1, 1.6, 0.4);
      if (count > 20) {
        slices().forEach(w => {
          const o = mesh(w.g, [mat("melon"), mat("flesh", { side: THREE.DoubleSide })]);
          o.position.copy(pos).add(w.mid).add(V(0, 0.12, 0));
          throwBody(o, V(w.mid.x * 12 + rr(-1, 1), rr(2, 5.5) + w.mid.y * 4, w.mid.z * 12 + rr(-1, 1)), 0.2, 40);
        });
        const wet = new THREE.Mesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), splatDecal());
        wet.position.set(pos.x, 0.03, pos.z);
        wet.rotation.y = rnd() * TAU;
        group.add(wet);
      }
    } else if (color === 0x2b7a2b) {
      for (let i = 0; i < 8; i++) { const w = rinds()[0], o = mesh(w.g, [mat("melon"), mat("flesh", { side: THREE.DoubleSide })]); o.position.copy(at0()); o.scale.setScalar(rr(0.5, 0.9)); throwBody(o, out(speed, speed), 0.05, 30); }
    } else if (color === 0x111111) {
      for (let i = 0; i < count; i++) drop(ball, plain(0x15100c, 0.35), 0.025, 0.02, 6);
    } else if (color === 0x2ec4ff || color === 0x38b6ff) {
      const waterMat = plain(0x38b6ff, 0.08, 0.1, { transparent: true, opacity: 0.85 });
      const foamMat = plain(0xe0f7ff, 0.15, 0, { transparent: true, opacity: 0.8 });
      const plasticMat = plain(0x0096c7, 0.2, 0.05, { transparent: true, opacity: 0.72 });
      for (let i = 0; i < count; i++) {
        drop(ball, i % 3 === 0 ? foamMat : waterMat, rr(0.03, 0.095), 0.03, 4.5);
      }
      for (let i = 0; i < 6; i++) {
        const s = mesh(splinters()[i % 6], plasticMat);
        s.position.copy(at0());
        s.scale.setScalar(rr(0.8, 1.4));
        throwBody(s, out(speed * 0.7, speed * 0.7), 0.04, 18);
      }
      puff(pos, 0x90e0ef, 8, 2.1, 2.0, 0.45);
      const puddleMat = decal("waterSplat", 256, 256, (c) => {
        c.fillStyle = "rgba(46, 196, 255, 0.55)";
        blob(c, 128, 128, 92, 24, 0.28); c.fill();
        c.fillStyle = "rgba(180, 238, 255, 0.45)";
        blob(c, 120, 120, 56, 18, 0.22); c.fill();
      }, { roughness: 0.08, metalness: 0.1 });
      const puddle = new THREE.Mesh(new THREE.PlaneGeometry(3.8, 3.8).rotateX(-Math.PI / 2), puddleMat);
      puddle.position.set(pos.x, 0.03, pos.z);
      puddle.rotation.y = rnd() * TAU;
      group.add(puddle);
    } else if (color === 0x7f4f24 || color === 0xa47148) {
      const big = count > 20;
      if (big) for (let i = 0; i < 9; i++) {
        const o = mesh(planks()[i % 6], mat("wood"));
        o.position.copy(pos).add(V(rr(-1.2, 1.2), rr(-1, 1.4), 0));
        o.rotation.z = rr(-0.4, 0.4);
        const v = out(speed * 0.55, speed * 0.55);
        throwBody(o, v, 0.1, 60);
      }
      for (let i = 0; i < count; i++) { const o = mesh(splinters()[i % 6], mat("wood", { color: "#ffe0b8" })); o.position.copy(at0()); throwBody(o, out(speed * 0.7, speed * 0.7), 0.04, 16); }
      puff(pos, 0xb99a72, big ? 9 : 4, big ? 2.2 : 1.2, 1.8);
    } else {
      const big = count > 20;
      for (let i = 0; i < (big ? 22 : count); i++) { const r = big ? rr(0.1, 0.42) : rr(0.05, 0.14), o = mesh(rocks()[i % 7], mat("concrete")); o.scale.setScalar(r); o.position.copy(at0()); throwBody(o, out(speed * 0.55, speed * 0.6), r * 0.45, big ? 60 : 14); }
      if (count === 28) for (let i = 0; i < 4; i++) { const o = mesh(stubsOfSteel()[i % 3], rebarMaterial()); o.position.copy(at0()); throwBody(o, out(3, 4), 0.05, 60); }
      puff(pos, 0xb5b2ac, big ? 12 : 6, big ? 2.8 : 1.6, big ? 2.6 : 1.8);
    }
  }

  function door() {
    const g = new THREE.Group(), panel = new THREE.Group(), stubs = new THREE.Group();
    const frame = mat("wood", { color: "#7d5a3c" }), iron = plain(0x34302d, 0.5, 0.75);
    [-1, 1].forEach(s => {
      g.add(box(1.1, 5.2, 1.1, mat("brick"), s * 2.35, 2.6, 0, 0.45), rounded(1.4, 0.3, 1.4, 0.06, mat("concrete"), s * 2.35, 5.34, 0));
      g.add(box(0.26, 4.75, 0.62, frame, s * 1.67, 2.37, 0, 0.4));
      stubs.add(box(0.34, rr(1.2, 2.4), 0.2, mat("wood"), s * 1.36, rr(0.8, 3.4), 0, 0.33));
    });
    g.add(box(3.6, 0.3, 0.62, frame, 0, 4.86, 0, 0.4), rounded(3.6, 0.55, 0.95, 0.05, mat("concrete"), 0, 5.28, 0), box(3.1, 0.1, 0.9, mat("concrete"), 0, 0.05, 0));
    const leaf = box(3.04, 4.56, 0.2, mat("wood"), 0, 2.42, 0, 0.33);
    panel.add(leaf);
    [0.95, 3.95].forEach(y => {
      panel.add(box(2.9, 0.42, 0.34, frame, 0, y, 0, 0.4));
      [0.19, -0.19].forEach(z => {
        panel.add(box(2.1, 0.16, 0.04, iron, -0.45, y, z));
        for (let i = 0; i < 5; i++) { const b = mesh(once("bolt", () => new THREE.SphereGeometry(0.055, 8, 6)), iron, -1.35 + i * 0.45, y, z + Math.sign(z) * 0.02); panel.add(b); }
      });
    });
    [1, -1].forEach(s => {
      const ring = mesh(new THREE.TorusGeometry(0.17, 0.03, 8, 20), iron, 1.12, 2.35, s * 0.17);
      panel.add(ring, box(0.3, 0.62, 0.05, iron, 1.12, 2.5, s * 0.115));
      panel.add(box(0.42, 0.36, 0.14, plain(0xa8842e, 0.32, 0.85), 0.62, 2.2, s * 0.2));
      const u = mesh(new THREE.TorusGeometry(0.13, 0.028, 8, 16, Math.PI), plain(0xb9bdbf, 0.25, 0.9), 0.62, 2.38, s * 0.2);
      panel.add(u);
    });
    stubs.visible = false;
    bake(g); bake(panel); bake(stubs);
    g.add(panel, stubs);
    return { group: g, panelGroup: panel, panel, stubs };
  }
  const doorDecal = (i) => decal("door" + i, 512, 512, (c) => {
      const r = 74 + i * 34;
      c.strokeStyle = "rgba(20,11,6,0.95)";
      for (let k = 0; k < 9; k++) cracks(c, 256, 256, (k % 2 ? Math.PI / 2 : -Math.PI / 2) + rr(-0.55, 0.55), 130 + i * 24, 7);
      c.fillStyle = "#c89a62";
      for (let k = 0; k < 34; k++) {
        const a = rnd() * TAU, x = 256 + Math.cos(a) * r * 0.86, y = 256 + Math.sin(a) * r, l = rr(24, 82) * (Math.sin(a) > 0 ? 1 : -1), w = rr(4, 11);
        c.fillStyle = pick(["#c89a62", "#dcb47e", "#a87844", "#8a5c32"]);
        c.beginPath(); c.moveTo(x - w, y - l * 0.3); c.lineTo(x + w, y - l * 0.3); c.lineTo(x + rr(-4, 4), y + l); c.fill();
      }
      c.fillStyle = "#130b06"; blob(c, 256, 256, r, 30, 0.2, 0.86, 1.05); c.fill();
      c.strokeStyle = "rgba(232,196,140,0.75)"; c.lineWidth = 4; blob(c, 256, 256, r + 2, 30, 0.2, 0.86, 1.05); c.stroke();
    });

  function doorHole(i) {
    const g = new THREE.Group(), m = doorDecal(i);
    [0.116, -0.116].forEach(z => {
      const p = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m);
      p.position.z = z;
      if (z < 0) p.rotation.y = Math.PI;
      p.renderOrder = 2 + i;
      g.add(p);
    });
    for (let k = 0; k < 9; k++) {
      const a = rnd() * TAU, s = mesh(new THREE.ConeGeometry(0.04, rr(0.25, 0.5), 4), mat("wood", { color: "#ffe0b8" }), Math.cos(a) * 0.3, Math.sin(a) * 0.36, pick([0.14, -0.14]));
      s.rotation.set(rr(-0.9, 0.9), 0, a + Math.PI / 2);
      g.add(s);
    }
    g.position.set(i ? 0.24 : -0.26, i ? 2.45 : 3.0, 0);
    return g;
  }

  function concrete(tier = 2) {
    const g = new THREE.Group(), c = mat("concrete");
    const count = tier >= 4 ? 5 : tier === 3 ? 4 : 3;
    const strapMat = plain(0x2b2d34, 0.5, 0.75);
    for (let i = 0; i < count; i++) {
      const s = new THREE.Group();
      s.position.set(rr(-0.05, 0.05), 0.25 + i * 0.48, rr(-0.04, 0.04));
      s.rotation.y = rr(-0.06, 0.06);
      s.add(rounded(1.9, 0.46, 1.15, 0.045, c, 0, 0, 0, 0.5));
      g.add(s);
      [-0.3, 0.05, 0.36].forEach(z => {
        const r = tube(tier >= 4 ? 0.048 : 0.035, 0.55, rebarMaterial(), 0.98, 0, z);
        r.rotation.z = Math.PI / 2 + rr(-0.2, 0.2);
        r.rotation.y = rr(-0.3, 0.3);
        s.add(r);
      });
      bake(s);
    }
    if (tier >= 4) {
      [-0.78, 0.78].forEach(x => {
        g.add(box(0.08, count * 0.48, 1.2, strapMat, x, count * 0.24, 0, 0.4));
      });
    }
    g.userData.tier = tier;
    g.userData.whole = g.children.map(c => [c.position.clone(), c.rotation.clone()]);
    g.userData.height = count * 0.48;
    return g;
  }
  const crackDecal = () => decal("crack", 512, 512, (c) => {
      c.strokeStyle = "rgba(30,29,28,0.95)";
      for (let k = 0; k < 9; k++) cracks(c, 256, 256, k / 9 * TAU + rr(-0.2, 0.2), rr(90, 150), 8);
      c.fillStyle = "rgba(214,210,202,0.9)"; blob(c, 256, 256, 58, 22, 0.24); c.fill();
      c.fillStyle = "rgba(60,58,56,0.95)"; blob(c, 256, 262, 40, 20, 0.28); c.fill();
    });

  function concreteCracks(g) {
    const m = crackDecal();
    const add = (w, h, x, y, z, rx, ry) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); p.position.set(x, y, z); p.rotation.set(rx, ry, 0); p.renderOrder = 2; g.add(p); };
    add(1.8, 1.15, 0, 1.475, 0, -Math.PI / 2, 0);
    add(1.8, 1.42, 0, 0.73, 0.63, 0, 0); add(1.8, 1.42, 0, 0.73, -0.63, 0, Math.PI);
    add(1.1, 1.42, -1.01, 0.73, 0, 0, -Math.PI / 2);
    g.children.slice(0, 3).forEach(s => { s.rotation.z += rr(-0.04, 0.04); s.position.x += rr(-0.08, 0.08); });
  }

  function mend(g) {
    const whole = g.userData.whole;
    g.children.slice(whole.length).forEach(p => { g.remove(p); p.geometry.dispose(); });
    whole.forEach(([p, r], i) => { g.children[i].position.copy(p); g.children[i].rotation.copy(r); });
    g.rotation.set(0, 0, 0);
  }

  function pickup(thick = false) {
    const g = new THREE.Group(), wood = mat("wood");
    [-1, 1].forEach(x => g.add(box(0.22, 0.2, 1.2, wood, x, 0.1, 0, 0.5)));
    const rodMat = thick ? mat("rebar", { color: 0x7a2e16, metalness: 0.55, roughness: 0.65 }) : rebarMaterial();
    const rodRad = thick ? 0.058 : 0.036;
    const rodCount = thick ? 5 : 7;
    for (let i = 0; i < rodCount; i++) {
      const r = tube(rodRad, rr(3.6, 4.1), rodMat, rr(-0.1, 0.1), 0.25 + (i > 3 ? 0.09 : 0), (i % 4 - 1.5) * 0.14);
      r.rotation.set(0, rr(-0.02, 0.02), Math.PI / 2);
      g.add(r);
    }
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.05, 2.18, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: thick ? 0xff4d4d : 0xffd27a, transparent: true, opacity: thick ? 0.72 : 0.5, depthWrite: false })
    );
    ring.position.y = 0.05;
    bake(g);
    g.add(ring);
    g.userData.ring = ring;
    return g;
  }

  function waterJug() {
    const g = new THREE.Group();
    const crate = box(1.1, 0.9, 1.1, mat("wood"), 0, 0.45, 0, 0.5);
    const jugMat = new THREE.MeshPhysicalMaterial({
      color: 0x2ec4ff, roughness: 0.12, metalness: 0.05,
      transmission: 0.55, transparent: true, opacity: 0.85, ior: 1.35
    });
    const waterInner = new THREE.Mesh(
      new THREE.CylinderGeometry(0.32, 0.32, 0.62, 16),
      new THREE.MeshStandardMaterial({ color: 0x0077b6, roughness: 0.2, transparent: true, opacity: 0.75 })
    );
    waterInner.position.y = 1.24;
    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.76, 18), jugMat);
    body.position.y = 1.32;
    body.castShadow = true;
    const shoulder = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.35, 0.22, 18), jugMat);
    shoulder.position.y = 1.81;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 0.1, 14), plain(0x023e8a, 0.4));
    cap.position.y = 1.96;
    g.add(crate, waterInner, body, shoulder, cap);
    return { group: g, jugParts: [waterInner, body, shoulder, cap] };
  }

  function wheel() {
    const g = new THREE.Group();
    const tyre = mesh(new THREE.TorusGeometry(0.62, 0.23, 14, 32), plain(0x17181a, 0.92));
    tyre.scale.z = 1.25;
    g.add(tyre);
    const rim = tube(0.46, 0.4, plain(0xb7bcc0, 0.35, 0.85), 0, 0, 0, 0.46, 24);
    rim.rotation.x = Math.PI / 2;
    g.add(rim);
    const hub = tube(0.17, 0.5, plain(0x6d7276, 0.4, 0.8), 0, 0, 0, 0.14, 12);
    hub.rotation.x = Math.PI / 2;
    g.add(hub);
    for (let i = 0; i < 8; i++) { const a = i / 8 * TAU; [0.21, -0.21].forEach(z => g.add(mesh(once("nut", () => new THREE.SphereGeometry(0.045, 6, 5)), plain(0x4b4f52, 0.4, 0.8), Math.cos(a) * 0.3, Math.sin(a) * 0.3, z))); }
    return bake(g);
  }
  function truck() {
    const g = new THREE.Group(), wheels = [];
    const red = mat("paint", { color: "#b3261e", metalness: 0.15 }), black = plain(0x1d1f21, 0.7), steel = plain(0x9da3a7, 0.35, 0.85), glass = plain(0x0f171c, 0.06, 0.5);
    g.add(box(11, 0.36, 1.1, black, 0.3, 1.2, 0));
    const cargo = mat("metal", { color: "#e9e7e0", metalness: 0.1 });
    g.add(box(7.6, 4.1, 3.6, cargo, 2.3, 3.55, 0, 0.18));
    [1.55, 5.56].forEach(y => [-1.8, 1.8].forEach(z => g.add(box(7.7, 0.2, 0.14, steel, 2.3, y, z))));
    [-1.5, 6.1].forEach(x => [-1.78, 1.78].forEach(z => g.add(box(0.18, 4.1, 0.18, steel, x, 3.55, z))));
    [-0.9, -0.3, 0.3, 0.9].forEach(z => g.add(tube(0.04, 3.6, steel, 6.17, 3.55, z)));
    const s = new THREE.Shape();
    s.moveTo(-5.3, 0.95); s.lineTo(-1.75, 0.95); s.lineTo(-1.75, 4.5); s.quadraticCurveTo(-1.8, 4.75, -2.2, 4.78); s.lineTo(-4.1, 4.7);
    s.quadraticCurveTo(-4.5, 4.66, -4.68, 4.3); s.lineTo(-5.2, 2.75); s.quadraticCurveTo(-5.42, 2.5, -5.42, 2.1); s.lineTo(-5.42, 1.1); s.closePath();
    const cab = new THREE.ExtrudeGeometry(s, { depth: 3.1, bevelEnabled: true, bevelSize: 0.12, bevelThickness: 0.14, bevelSegments: 3 });
    cab.translate(0, 0, -1.55);
    g.add(mesh(uvWorld(cab, 0.2), red));
    const shield = box(0.08, 1.62, 2.8, glass, -5.04, 3.52, 0);
    shield.rotation.z = -0.325;
    g.add(shield);
    [1, -1].forEach(z => {
      const w = new THREE.Shape();
      w.moveTo(-4.72, 2.85); w.lineTo(-2.95, 2.85); w.lineTo(-2.95, 4.25); w.lineTo(-4.25, 4.25); w.closePath();
      const wm = mesh(new THREE.ExtrudeGeometry(w, { depth: 0.05, bevelEnabled: false }), glass, 0, 0, z > 0 ? 1.67 : -1.72);
      g.add(wm, box(1.95, 0.03, 0.03, black, -3.85, 2.62, z * 1.71), box(0.03, 3.2, 0.03, black, -2.85, 2.75, z * 1.71), box(0.32, 0.07, 0.06, steel, -3.1, 2.4, z * 1.73));
      g.add(box(0.16, 0.8, 0.34, black, -5.05, 3.3, z * 2.05), box(0.08, 0.08, 0.5, black, -4.95, 3.65, z * 1.85));
      g.add(box(0.1, 0.42, 0.6, plain(0xfff8e4, 0.12, 0.1, { emissive: 0xfff2cf, emissiveIntensity: 0.6 }), -5.56, 1.62, z * 1.15), box(0.1, 0.2, 0.3, plain(0xe07a18, 0.3), -5.55, 1.25, z * 1.4));
      g.add(box(0.1, 0.3, 0.42, plain(0x9c1414, 0.3), 6.16, 1.35, z * 1.4));
      const tank = tube(0.42, 1.6, steel, -0.6, 1.0, z * 1.35, 0.42, 20);
      tank.rotation.z = Math.PI / 2;
      g.add(tank);
      [-3.9, 2.9, 4.7].forEach(x => { const q = wheel(); q.position.set(x, 0.85, z * 1.42); g.add(q); wheels.push(q); });
      const arch = mesh(new THREE.TorusGeometry(1, 0.1, 6, 18, Math.PI), black, -3.9, 0.9, z * 1.66);
      arch.scale.z = 2;
      g.add(arch);
    });
    g.add(rounded(0.4, 0.62, 3.5, 0.08, plain(0x2a2c2e, 0.6), -5.6, 0.92, 0), box(0.08, 0.7, 1.7, black, -5.56, 2.12, 0));
    for (let i = 0; i < 4; i++) g.add(box(0.1, 0.05, 1.6, steel, -5.6, 1.88 + i * 0.16, 0));
    g.add(mesh(new THREE.TorusGeometry(0.13, 0.04, 8, 16), steel, -5.88, 0.9, 0));
    bake(g, wheels);
    return { group: g, wheels, hook: V(-5.95, 0.9, 0) };
  }

  const ropeMaterial = () => once("rope", () => {
    const c = canvasOf(64, 64), g = c.getContext("2d");
    g.fillStyle = "#a98a58"; g.fillRect(0, 0, 64, 64);
    g.strokeStyle = "#6d5430"; g.lineWidth = 6;
    for (let i = -64; i < 128; i += 16) { g.beginPath(); g.moveTo(i, 64); g.lineTo(i + 32, 0); g.stroke(); }
    const t = toTexture(c, true);
    t.repeat.set(2, 34);
    return new THREE.MeshLambertMaterial({ map: t });
  });

  function floor(x, z, air) {
    let y = window.AbiCity ? window.AbiCity.floor(x, z, air) : 0;
    solids.forEach(s => { if (s.top > y && s.top <= air + 0.4 && !(s.on && !s.on()) && Math.abs(x - s.x) < s.hw + 0.15 && Math.abs(z - s.z) < s.hd + 0.15) y = s.top; });
    return y;
  }

  function collide(pos, r = 0.7, air = 0) {
    if (window.AbiCity) window.AbiCity.collide(pos, r, air);
    solids.forEach(s => {
      if (s.top <= air + 0.4 || (s.on && !s.on())) return;
      const dx = pos.x - s.x, dz = pos.z - s.z, px = s.hw + r - Math.abs(dx), pz = s.hd + r - Math.abs(dz);
      if (px <= 0 || pz <= 0) return;
      if (px < pz) pos.x += px * (dx < 0 ? -1 : 1); else pos.z += pz * (dz < 0 ? -1 : 1);
    });
  }

  function tuneQuality() {
    const now = performance.now(), ms = now - last;
    last = now;
    if (settled || ms > 250) return;
    slow += ms;
    if (++frames < 30) return;
    const mean = slow / frames, ratio = renderer.getPixelRatio();
    slow = frames = 0;
    if (mean <= 20) { before = null; return; }
    if (ratio <= 0.8) {
      if (before && mean > before.mean * 0.9) renderer.setPixelRatio(before.ratio);
      settled = true;
      return;
    }
    before = before || { mean, ratio };
    renderer.setPixelRatio(Math.max(0.8, ratio * 0.8));
  }

  function update(dt, camera, busy) {
    tuneQuality();
    if (busy || bodies.some(b => !b.still) || (tick = !tick)) renderer.shadowMap.needsUpdate = true;
    if (sky) { sky.position.copy(camera.position); sky.material.uniforms.time.value += dt; }
    for (let i = bodies.length - 1; i >= 0; i--) {
      const b = bodies[i];
      b.life -= dt;
      if (b.life < 0.6) b.m.scale.multiplyScalar(Math.max(0.01, 1 - dt * 5));
      if (b.life <= 0) { group.remove(b.m); bodies.splice(i, 1); continue; }
      if (b.still) continue;
      b.vel.y -= 19 * dt;
      b.m.position.addScaledVector(b.vel, dt);
      b.m.rotation.x += b.spin.x * dt; b.m.rotation.y += b.spin.y * dt; b.m.rotation.z += b.spin.z * dt;
      if (b.m.position.y <= b.rest) {
        b.m.position.y = b.rest;
        if (Math.abs(b.vel.y) < 1.4) {
          b.still = true;
          if (b.rest === 0.1 || b.rest === 0.04) b.m.rotation.set(Math.PI / 2, 0, b.m.rotation.y);
        } else { b.vel.y *= -0.3; b.vel.x *= 0.55; b.vel.z *= 0.55; b.spin.multiplyScalar(0.5); }
      }
    }
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.life -= dt * p.rate;
      if (p.life <= 0) { group.remove(p.s); p.s.material.dispose(); puffs.splice(i, 1); continue; }
      p.vel.multiplyScalar(1 - dt * 2.4);
      p.s.position.addScaledVector(p.vel, dt);
      p.s.scale.setScalar(p.size * (0.5 + (1 - p.life) * 1.5));
      p.s.material.opacity = 0.5 * p.life * p.life;
    }
  }

  return { setup, mission, warmUp, update, collide, floor, follow, mend, solid, rebarMaterial, melon, melonHole, door, doorHole, concrete, concreteCracks, pickup, waterJug, truck, ropeMaterial, burst, dust };
})();
