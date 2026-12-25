window.ElminRig = (() => {
  const URL_GLB = "elmin.glb";
  const HEIGHT = 4.1;
  const REBAR_TIME = 5.9;
  const REBAR_RELEASE = 5.42;
  const ARRAYS = { 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const SIZES = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const FINGERS = ["Index", "Middle", "Ring", "Pinky"];
  const TAU = Math.PI * 2;
  const SIZE = HEIGHT / 1.8517;

  const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
  const Q = () => new THREE.Quaternion();
  const AX = V(1, 0, 0), AY = V(0, 1, 0), AZ = V(0, 0, 1);
  const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { t = clamp(t); return t * t * (3 - 2 * t); };
  const span = (t, a, b) => smooth((t - a) / (b - a));

  const bx = V(), by = V(), bz = V(), bm = new THREE.Matrix4();
  function basis(dir, side) {
    by.copy(dir).normalize();
    bx.copy(side).addScaledVector(by, -side.dot(by)).normalize();
    bz.crossVectors(bx, by);
    return Q().setFromRotationMatrix(bm.makeBasis(bx, by, bz));
  }
  const euler = new THREE.Euler();
  const turnOf = (r) => Q().setFromEuler(euler.set(r[0], r[1], r[2], "YXZ"));

  async function parse(url) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(url + " " + res.status);
    const buf = await res.arrayBuffer();
    const jsonLen = new DataView(buf).getUint32(12, true);
    const json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, 20, jsonLen)));
    const base = 28 + jsonLen;
    const read = (index) => {
      const acc = json.accessors[index];
      const start = base + json.bufferViews[acc.bufferView].byteOffset;
      const Type = ARRAYS[acc.componentType];
      return new Type(buf.slice(start, start + acc.count * SIZES[acc.type] * Type.BYTES_PER_ELEMENT));
    };
    const prim = json.meshes[0].primitives[0];
    const attr = {
      position: new THREE.BufferAttribute(read(prim.attributes.POSITION), 3),
      normal: new THREE.BufferAttribute(read(prim.attributes.NORMAL), 3),
      uv: new THREE.BufferAttribute(read(prim.attributes.TEXCOORD_0), 2),
      skinIndex: new THREE.BufferAttribute(read(prim.attributes.JOINTS_0), 4),
      skinWeight: new THREE.BufferAttribute(read(prim.attributes.WEIGHTS_0), 4)
    };
    const index = read(prim.indices);

    const image = json.images[0];
    const view = json.bufferViews[image.bufferView];
    const blobUrl = URL.createObjectURL(new Blob([new Uint8Array(buf, base + view.byteOffset, view.byteLength)], { type: image.mimeType }));
    const map = await new THREE.TextureLoader().loadAsync(blobUrl);
    URL.revokeObjectURL(blobUrl);
    map.flipY = false;
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 8;
    const material = new THREE.MeshStandardMaterial({
      map, roughness: 0.72, metalness: 0, emissive: 0xffffff, emissiveMap: map, emissiveIntensity: 0.07
    });
    return { json, attr, index, material, inverse: read(json.skins[0].inverseBindMatrices) };
  }

  function dye(base) {
    const material = base.clone(), color = new THREE.Color();
    material.onBeforeCompile = (shader) => {
      shader.uniforms.shirtTint = { value: color };
      shader.vertexShader = "varying vec3 vRest;\n" + shader.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
        vRest = position;`);
      shader.fragmentShader = "uniform vec3 shirtTint;\nvarying vec3 vRest;\n" + shader.fragmentShader
        .replace("#include <map_fragment>", `#include <map_fragment>
        float hem = 0.88413 - vRest.z * ( 0.02169 + vRest.z * ( 0.48215 + vRest.z * 0.62089 ) );
        float shirt = smoothstep( -0.004, 0.0, vRest.y - hem )
          * ( 1.0 - smoothstep( 0.0, 0.008, vRest.y - min( 1.6, 1.543 - 0.48 * vRest.z ) ) )
          * ( 1.0 - smoothstep( -0.005, 0.015, abs( vRest.x ) - 0.35 * vRest.y ) )
          * ( 1.0 - smoothstep( 0.09, 0.22, max( diffuseColor.r, max( diffuseColor.g, diffuseColor.b ) ) ) );
        vec3 dyed = shirtTint * min( 1.3, 0.4 + dot( diffuseColor.rgb, vec3( 0.3, 0.59, 0.11 ) ) * 24.0 );
        diffuseColor.rgb = mix( diffuseColor.rgb, dyed, shirt );`)
        .replace("#include <emissivemap_fragment>", `#include <emissivemap_fragment>
        totalEmissiveRadiance = mix( totalEmissiveRadiance, emissive * dyed, shirt );`);
    };
    material.customProgramCacheKey = () => "abi-shirt";
    return { material, color };
  }

  function armIndex(data) {
    const { json, attr, index } = data;
    const within = (name) => {
      const joints = json.skins[0].joints.map(i => name.test(json.nodes[i].name));
      return (v) => {
        let sum = 0;
        for (let k = 0; k < 4; k++) if (joints[attr.skinIndex.array[v * 4 + k]]) sum += attr.skinWeight.array[v * 4 + k];
        return sum > 0.3;
      };
    };
    const lower = within(/(Left|Right)(ForeArm|Hand)/), whole = within(/(Left|Right)(Arm|ForeArm|Hand)/);
    const out = [], upper = [];
    for (let i = 0; i < index.length; i += 3) {
      const t = [index[i], index[i + 1], index[i + 2]];
      if (t.every(lower)) out.push(...t); else if (t.every(whole)) upper.push(...t);
    }
    data.lowerArm = out.length;
    out.push(...upper);
    return new Uint16Array(out);
  }

  function shapeOf(data, kind) {
    if (!data[kind]) {
      const geometry = data[kind] = new THREE.BufferGeometry();
      Object.keys(data.attr).forEach(k => geometry.setAttribute(k, data.attr[k]));
      geometry.setIndex(new THREE.BufferAttribute(kind === "arms" ? armIndex(data) : data.index, 1));
    }
    return data[kind];
  }

  function instantiate(data, armsOnly) {
    const { json } = data;
    const mesh = new THREE.SkinnedMesh(shapeOf(data, armsOnly ? "arms" : "whole"), data.material);
    if (!armsOnly && !data.weighed) {
      mesh.normalizeSkinWeights();
      data.weighed = true;
    }
    mesh.castShadow = !armsOnly;
    mesh.receiveShadow = !armsOnly;
    mesh.frustumCulled = false;

    const joints = json.skins[0].joints;
    const nodes = json.nodes.map((def, i) => {
      const node = joints.includes(i) ? new THREE.Bone() : new THREE.Object3D();
      node.name = def.name || "";
      if (def.translation) node.position.fromArray(def.translation);
      if (def.rotation) node.quaternion.fromArray(def.rotation);
      return node;
    });
    json.nodes.forEach((def, i) => (def.children || []).forEach(c => nodes[i].add(nodes[c])));
    const body = new THREE.Group();
    json.scenes[0].nodes.forEach(i => body.add(nodes[i]));
    body.add(mesh);
    body.updateMatrixWorld(true);
    data.inverses = data.inverses || joints.map((_, i) => new THREE.Matrix4().fromArray(data.inverse, i * 16));
    mesh.bind(new THREE.Skeleton(joints.map(i => nodes[i]), data.inverses), new THREE.Matrix4());
    const bones = {};
    joints.forEach(i => { bones[nodes[i].name] = nodes[i]; });
    body.traverse(o => { o.userData.elmin = true; });
    return { body, bones, mesh };
  }

  function makeRod(material, radius = 0.0135) {
    const n = 132, sides = 8;
    const position = new Float32Array(n * (sides + 1) * 3);
    const normal = new Float32Array(n * (sides + 1) * 3);
    const uv = new Float32Array(n * (sides + 1) * 2);
    const index = [];
    for (let i = 0; i < n; i++) {
      for (let k = 0; k <= sides; k++) {
        uv[(i * (sides + 1) + k) * 2] = k / sides;
        uv[(i * (sides + 1) + k) * 2 + 1] = i / (n - 1) * 9;
        if (i < n - 1 && k < sides) {
          const a = i * (sides + 1) + k, b = a + sides + 1;
          index.push(a, b, a + 1, b, b + 1, a + 1);
        }
      }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(position, 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
    geometry.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
    geometry.setIndex(index);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const points = Array.from({ length: n }, () => V());
    const t = V(), e1 = V(), e2 = V(), off = V();
    const refresh = () => {
      e1.set(0.3, 0.9, 0.2);
      for (let i = 0; i < n; i++) {
        t.subVectors(points[Math.min(n - 1, i + 1)], points[Math.max(0, i - 1)]).normalize();
        e1.addScaledVector(t, -e1.dot(t)).normalize();
        e2.crossVectors(t, e1);
        for (let k = 0; k <= sides; k++) {
          const a = k / sides * TAU;
          off.copy(e1).multiplyScalar(Math.cos(a)).addScaledVector(e2, Math.sin(a));
          const o = (i * (sides + 1) + k) * 3;
          normal[o] = off.x; normal[o + 1] = off.y; normal[o + 2] = off.z;
          position[o] = points[i].x + off.x * radius;
          position[o + 1] = points[i].y + off.y * radius;
          position[o + 2] = points[i].z + off.z * radius;
        }
      }
      geometry.attributes.position.needsUpdate = true;
      geometry.attributes.normal.needsUpdate = true;
    };
    return { mesh, points, refresh, n };
  }

  const WRAP = TAU * 3;
  const ROD_LEN = 1.75;
  const ROD_STUB = 0.13;
  const coilX = (a) => a < Math.PI ? -0.075 + 0.085 * smooth(a / Math.PI) : 0.01 + (a - Math.PI) / (WRAP - Math.PI) * 0.17;
  const coilR = (a, x) => a < 2 ? lerp(0.03, 0.06, smooth(a / 2)) : 0.06 + Math.max(0, x) * 0.13;
  const COIL = (() => {
    const steps = 360, table = [0];
    const at = (a) => { const x = coilX(a), r = coilR(a, x); return [x, Math.cos(a) * r, Math.sin(a) * r]; };
    let prev = at(0);
    for (let i = 1; i <= steps; i++) {
      const p = at(i / steps * WRAP);
      table.push(table[i - 1] + Math.hypot(p[0] - prev[0], p[1] - prev[1], p[2] - prev[2]));
      prev = p;
    }
    return {
      lengthAt: (a) => { const f = clamp(a / WRAP) * steps, i = Math.min(steps - 1, Math.floor(f)); return lerp(table[i], table[i + 1], f - i); },
      angleAt: (s) => {
        let lo = 0, hi = steps;
        while (hi - lo > 1) { const m = (lo + hi) >> 1; if (table[m] <= s) lo = m; else hi = m; }
        return (lo + clamp((s - table[lo]) / Math.max(1e-6, table[hi] - table[lo]))) / steps * WRAP;
      }
    };
  })();

  function bendRod(rod, frame, angle, bow, slide) {
    const { wrist, axis, palm, side } = frame;
    const used = COIL.lengthAt(angle);
    const coilPoint = (a, out) => {
      const x = coilX(a), r = Math.max(coilR(a, x), slide > 0 ? 0.062 : 0);
      return out.copy(wrist).addScaledVector(axis, x - slide)
        .addScaledVector(palm, Math.cos(a) * r).addScaledVector(side, Math.sin(a) * r);
    };
    const start = coilPoint(0, V());
    const last = coilPoint(angle, V());
    const before = coilPoint(Math.max(0, angle - 0.05), V());
    const dir = angle > 0.05 ? last.clone().sub(before).normalize() : side.clone();
    const up = V().crossVectors(dir, axis).normalize();
    if (up.dot(V().copy(palm).multiplyScalar(Math.cos(angle)).addScaledVector(side, Math.sin(angle))) > 0) up.negate();
    const walker = last.clone();
    let walked = 0;
    const step = V();
    for (let i = 0; i < rod.n; i++) {
      const s = -ROD_STUB + i / (rod.n - 1) * ROD_LEN;
      if (s < 0) {
        rod.points[i].copy(start).addScaledVector(side, s).addScaledVector(palm, s * s * 1.5);
      } else if (s <= used) {
        coilPoint(COIL.angleAt(s), rod.points[i]);
      } else {
        const free = s - used;
        const turn = bow * (1 - Math.exp(-free / 0.3));
        step.copy(dir).multiplyScalar(Math.cos(turn)).addScaledVector(up, Math.sin(turn));
        walker.addScaledVector(step, free - walked);
        walked = free;
        rod.points[i].copy(walker);
      }
    }
    rod.refresh();
    return { used, dir };
  }

  function rodPointAt(rod, used, free, out) {
    const i = clamp((used + free + ROD_STUB) / ROD_LEN * (rod.n - 1), 0, rod.n - 1);
    const k = Math.min(rod.n - 2, Math.floor(i));
    return out.copy(rod.points[k]).lerp(rod.points[k + 1], i - k);
  }

  const BUNDLE_HALF = 0.81, BUNDLE_GRIP = 0.36, BUNDLE_FOLD = 1.54;
  const BUNDLE_ROD = 0.0145;
  const BUNDLE_RING = [0, 1, 2, 3, 4].map(i => {
    const a = (i + 0.25) / 5 * TAU;
    return { out: Math.cos(a) * 0.0225, front: Math.sin(a) * 0.0225, slip: [0.022, -0.016, 0.008, -0.026, 0.014][i] };
  });
  const makeBend = () => {
    const n = 160, ds = BUNDLE_HALF / n, width = 0.075;
    const X = new Float32Array(n + 1), Y = new Float32Array(n + 1);
    const top = Math.tanh(BUNDLE_HALF / width);
    let phi = -1;
    const angle = (s) => phi * Math.tanh(s / width) / top;
    const set = (value) => {
      if (Math.abs(value - phi) < 1e-5) return;
      phi = value;
      for (let i = 0; i < n; i++) {
        const a = angle((i + 0.5) * ds);
        X[i + 1] = X[i] + Math.cos(a) * ds;
        Y[i + 1] = Y[i] + Math.sin(a) * ds;
      }
    };
    const at = (s, out) => {
      const sign = s < 0 ? -1 : 1, d = Math.abs(s), k = Math.min(n - 1, Math.floor(d / ds)), t = d / ds - k;
      out.x = sign * lerp(X[k], X[k + 1], t);
      out.y = -lerp(Y[k], Y[k + 1], t);
      out.a = angle(s);
      return out;
    };
    return { set, at };
  };

  function makeBundle(material, bend) {
    const rust = material.clone();
    rust.color.multiplyScalar(1.5);
    const rods = BUNDLE_RING.map(() => makeRod(rust, BUNDLE_ROD));
    const wire = new THREE.MeshStandardMaterial({ color: 0x8d8f94, metalness: 0.7, roughness: 0.45 });
    const ring = new THREE.TorusGeometry(0.0375, 0.0032, 6, 22);
    const ties = [-0.662, -0.65, -0.2, -0.188, 0.188, 0.2, 0.65, 0.662].map(at => {
      const mesh = new THREE.Mesh(ring, wire);
      mesh.userData.at = at;
      return mesh;
    });
    const meshes = rods.map(r => r.mesh).concat(ties);
    const spot = { x: 0, y: 0, a: 0 }, dir = V();
    const show = (on) => meshes.forEach(m => { m.visible = on; });
    const draw = (f) => {
      bend.set(f.phi);
      rods.forEach((rod, i) => {
        const { out, front, slip } = BUNDLE_RING[i];
        for (let k = 0; k < rod.n; k++) {
          const q = lerp(BUNDLE_HALF, -BUNDLE_HALF, k / (rod.n - 1)) + slip;
          bend.at(q - out * bend.at(q, spot).a, spot);
          rod.points[k].copy(f.center)
            .addScaledVector(f.ex, spot.x + out * Math.sin(spot.a))
            .addScaledVector(f.eu, spot.y + out * Math.cos(spot.a))
            .addScaledVector(f.eb, front);
        }
        rod.refresh();
      });
      ties.forEach(tie => {
        bend.at(tie.userData.at, spot);
        dir.copy(f.ex).multiplyScalar(Math.cos(spot.a)).addScaledVector(f.eu, -Math.sin(spot.a));
        tie.position.copy(f.center).addScaledVector(f.ex, spot.x).addScaledVector(f.eu, spot.y);
        tie.quaternion.setFromUnitVectors(AZ, dir);
      });
      show(true);
    };
    show(false);
    return { meshes, show, draw, frame: null };
  }

  function makeRig(data, armsOnly) {
    const { body, bones, mesh } = instantiate(data, armsOnly);
    const rest = {}, cur = {};
    Object.keys(bones).forEach(name => {
      rest[name] = { q: bones[name].getWorldQuaternion(Q()), p: bones[name].getWorldPosition(V()), l: bones[name].quaternion.clone() };
      cur[name] = { q: rest[name].q.clone(), p: rest[name].p.clone() };
    });
    const hipsHome = bones.Hips.position.clone();
    const none = Q();
    const parentOf = (name) => cur[bones[name].parent.name];
    const place = (name) => {
      const p = parentOf(name);
      cur[name].p.copy(bones[name].position).applyQuaternion(p.q).add(p.p);
    };
    const turn = (name, q) => {
      const p = parentOf(name);
      cur[name].q.copy(q);
      bones[name].quaternion.copy(p ? p.q : none).invert().multiply(q);
    };
    const dirOf = (a, b) => rest[b].p.clone().sub(rest[a].p).normalize();

    const limb = (a, b, c, poleZ) => {
      const u = dirOf(a, b), f = dirOf(b, c), pole = V(0, 0, poleZ);
      const hu = V().crossVectors(pole, u).normalize(), hf = V().crossVectors(pole, f).normalize();
      return {
        a, b, c, l1: rest[a].p.distanceTo(rest[b].p), l2: rest[b].p.distanceTo(rest[c].p),
        ku: basis(u, hu).invert().multiply(rest[a].q), kf: basis(f, hf).invert().multiply(rest[b].q), bf: basis(f, hf).invert()
      };
    };

    const reach = (L, target, pole) => {
      place(L.a);
      const root = cur[L.a].p;
      const n = target.clone().sub(root);
      const len = clamp(n.length(), Math.abs(L.l1 - L.l2) + 0.04, (L.l1 + L.l2) * 0.996);
      n.normalize();
      const pp = pole.clone().addScaledVector(n, -pole.dot(n));
      if (pp.lengthSq() < 1e-5) pp.set(0, -1, 0.01).addScaledVector(n, n.y);
      pp.normalize();
      const ca = clamp((L.l1 * L.l1 + len * len - L.l2 * L.l2) / (2 * L.l1 * len), -1, 1);
      const elbow = root.clone().addScaledVector(n, L.l1 * ca).addScaledVector(pp, L.l1 * Math.sqrt(1 - ca * ca));
      const end = root.clone().addScaledVector(n, len);
      const hinge = V().crossVectors(pp, n).normalize();
      turn(L.a, basis(elbow.clone().sub(root), hinge).multiply(L.ku));
      place(L.b);
      const f = end.clone().sub(elbow).normalize();
      return { f, frame: basis(f, hinge), end };
    };

    const hand = (sideName, s) => {
      const f0 = dirOf(sideName + "Hand", sideName + "HandMiddle1");
      const lat = dirOf(sideName + "HandPinky1", sideName + "HandIndex1");
      const n0 = V().crossVectors(f0, lat).normalize();
      const curlDir = V(0, 0, 1).applyQuaternion(rest[sideName + "HandIndex1"].q);
      if (n0.dot(curlDir) < 0) n0.negate();
      const L = limb(sideName + "Arm", sideName + "ForeArm", sideName + "Hand", -1);
      const chains = FINGERS.map(f => [1, 2, 3].map(k => sideName + "Hand" + f + k));
      const thumb = [1, 2, 3].map(k => sideName + "HandThumb" + k);
      const kh = basis(f0, n0).invert().multiply(rest[sideName + "Hand"].q);
      return { L, n0, chains, thumb, kh, s, name: sideName, twist: s * 1.4 };
    };

    const solveArm = (H, target, pole, F, N, curl, point, straight) => {
      const L = H.L;
      const r = reach(L, target, pole);
      const n1 = H.n0.clone().applyQuaternion(r.frame.clone().multiply(L.bf));
      n1.addScaledVector(r.f, -n1.dot(r.f)).normalize();
      const n2 = N.clone().addScaledVector(r.f, -N.dot(r.f)).normalize();
      let a = Math.atan2(V().crossVectors(n1, n2).dot(r.f), n1.dot(n2));
      const mid = H.s * 1.4;
      while (a < mid - Math.PI) a += TAU;
      while (a > mid + Math.PI) a -= TAU;
      turn(L.b, Q().setFromAxisAngle(r.f, a * 0.55).multiply(r.frame).multiply(L.kf));
      place(L.c);
      const dir = F.clone().normalize().lerp(r.f, straight).normalize();
      turn(L.c, basis(dir, N).multiply(H.kh));
      H.chains.forEach((chain, i) => {
        const c = i === 0 ? curl * (1 - point) : curl;
        chain.forEach(b => bones[b].quaternion.copy(rest[b].l).multiply(Q().setFromAxisAngle(AX, c)));
      });
      H.thumb.forEach((b, i) => bones[b].quaternion.copy(rest[b].l)
        .multiply(i === 0 ? Q().setFromAxisAngle(AY, H.s * curl * 0.6) : Q().setFromAxisAngle(AX, curl * 0.65)));
      return r;
    };

    const right = hand("Right", -1), left = hand("Left", 1);
    const legs = armsOnly ? [] : [["Right", -1], ["Left", 1]].map(([n, s]) => ({ n, s, L: limb(n + "UpLeg", n + "Leg", n + "Foot", 1) }));

    const vec = (a) => V(a[0], a[1], a[2]);
    const solve = (p, leftHand) => {
      bones.Hips.position.copy(hipsHome).add(vec(p.hip));
      cur.Hips.p.copy(bones.Hips.position);
      const dh = turnOf(p.hipR), dc = turnOf(p.chest), dd = turnOf(p.head);
      turn("Hips", dh.clone().multiply(rest.Hips.q));
      [["Spine", 0.34], ["Spine1", 0.67], ["Spine2", 1]].forEach(([n, t]) => {
        place(n);
        turn(n, dh.clone().slerp(dc, t).multiply(rest[n].q));
      });
      place("Neck"); turn("Neck", dc.clone().slerp(dd, 0.5).multiply(rest.Neck.q));
      place("Head"); turn("Head", dd.clone().multiply(rest.Head.q));
      [["RightShoulder", -1, p.lift[0]], ["LeftShoulder", 1, p.lift[1]]].forEach(([n, s, k]) => {
        place(n);
        turn(n, dc.clone().multiply(Q().setFromAxisAngle(AZ, s * k)).multiply(Q().setFromAxisAngle(AY, -s * p.push[s < 0 ? 0 : 1])).multiply(rest[n].q));
      });
      const toBody = (a) => vec(a).sub(rest.Spine2.p).applyQuaternion(dc).add(cur.Spine2.p);
      const spin = (a) => vec(a).applyQuaternion(dc);

      const rn = spin(p.rn).normalize();
      const r = solveArm(right, toBody(p.rh), spin(p.rp), spin(p.rf), rn, p.rc[0], p.rc[1], p.rc[2]);
      const l = { target: toBody(p.lh), pole: spin(p.lp), f: spin(p.lf), n: spin(p.ln), curl: p.lc[0] };
      if (leftHand) {
        const axis = r.f.clone().negate();
        const palm = rn.clone().addScaledVector(r.f, -rn.dot(r.f)).normalize();
        leftHand(l, { wrist: cur.RightHand.p.clone(), axis, palm, side: V().crossVectors(r.f, palm).normalize() });
      }
      solveArm(left, l.target, l.pole, l.f, l.n.normalize(), l.curl, 0, p.lc[2]);

      const chest = { q: dc, from: rest.Spine2.p, to: cur.Spine2.p };
      legs.forEach(({ n, s, L }) => {
        const f = s < 0 ? p.rfoot : p.lfoot;
        const up = Math.max(0, f[3]);
        const yaw = Q().setFromAxisAngle(AY, f[4]);
        const target = V(f[0], f[1] + 0.17 * Math.sin(up), f[2] + 0.1 * (1 - Math.cos(up)));
        const knee = V(s * 0.3, 0, 1).applyQuaternion(yaw);
        if (p.lie) knee.lerp(V(s * 0.45, 1, 0), p.lie);
        const q = reach(L, target, knee);
        turn(L.b, q.frame.multiply(L.kf));
        place(L.c);
        turn(L.c, yaw.clone().multiply(Q().setFromAxisAngle(AX, f[3])).multiply(rest[L.c].q));
        const toe = n + "ToeBase";
        place(toe);
        turn(toe, yaw.clone().multiply(Q().setFromAxisAngle(AX, f[3] > 0 ? f[3] * 0.35 : f[3])).multiply(rest[toe].q));
      });
      return chest;
    };
    return { body, bones, mesh, solve, from: null };
  }

  const flip = (a) => [-a[0], a[1], a[2]];
  const IDLE = {
    hip: [0, -0.014, 0], hipR: [0, 0, 0], chest: [0, 0, 0], head: [0, 0, 0], lift: [0, 0], push: [0, 0],
    rh: [-0.385, 0.94, 0.02], rp: [-0.5, 0, -1], rf: [-0.02, -1, 0.14], rn: [1, 0, -0.25], rc: [0.5, 0, 0],
    lh: [0.385, 0.94, 0.02], lp: [0.5, 0, -1], lf: [0.02, -1, 0.14], ln: [-1, 0, -0.25], lc: [0.5, 0, 0],
    rfoot: [-0.21, 0.123, -0.05, 0, 0.2], lfoot: [0.21, 0.123, -0.05, 0, -0.2]
  };
  const KEYS = Object.keys(IDLE);
  const LOWER = ["hip", "hipR", "rfoot", "lfoot"];
  const copyPose = (p) => { const o = {}; KEYS.forEach(k => { o[k] = p[k].slice(); }); return o; };
  const blend = (out, to, t, keys = KEYS) => {
    keys.forEach(k => { if (to[k]) for (let i = 0; i < out[k].length; i++) out[k][i] = lerp(out[k][i], to[k][i], t); });
    return out;
  };

  const PUNCH_WIND = {
    hip: [-0.03, -0.06, -0.06], hipR: [0, -0.32, 0], chest: [-0.05, -0.68, 0.04], head: [0, -0.12, 0], lift: [0.05, 0.1],
    rh: [-0.37, 1.2, -0.07], rp: [-0.5, -0.3, -1], rf: [0.1, 0.1, 1], rn: [1, 0, 0], rc: [1.35, 0, 0.7],
    lh: [0.12, 1.37, 0.34], lp: [0.8, -0.7, 0], lf: [-0.25, 0.35, 0.9], ln: [-1, -0.2, 0], lc: [1.25, 0, 0.5],
    rfoot: [-0.23, 0.123, -0.27, 0.12, 0.1], lfoot: [0.17, 0.123, 0.17, 0, -0.35]
  };
  const PUNCH_HIT = {
    hip: [0.02, -0.08, 0.12], hipR: [0.05, 0.36, 0], chest: [0.16, 0.62, 0], head: [0.06, 0.1, 0], lift: [0.12, 0],
    rh: [-0.33, 1.37, 0.52], rp: [-0.6, -0.6, -0.2], rf: [-0.2, 0, 1], rn: [0.25, -1, 0], rc: [1.4, 0, 0.8],
    lh: [0.33, 1.17, 0.02], lp: [0.6, -0.2, -1], lf: [0, 0.15, 1], ln: [-1, 0, 0], lc: [1.25, 0, 0.5],
    rfoot: [-0.2, 0.123, -0.24, 0.6, 0.35], lfoot: [0.17, 0.123, 0.17, 0, -0.35]
  };
  const SLAM_WIND = {
    hip: [0, 0.0, -0.03], hipR: [-0.06, -0.12, 0], chest: [-0.26, -0.22, 0], head: [0.05, 0, 0], lift: [0.45, 0.05],
    rh: [-0.27, 1.88, -0.12], rp: [-1, 0, 0.35], rf: [0, 0.8, -0.6], rn: [1, 0, 0], rc: [1.4, 0, 0.6],
    lh: [0.24, 1.32, 0.34], lp: [0.9, -0.5, 0], lf: [-0.2, 0.2, 1], ln: [-0.7, -0.7, 0], lc: [0.6, 0, 0.3],
    rfoot: [-0.22, 0.123, -0.2, 0.25, 0.15], lfoot: [0.2, 0.123, 0.14, 0, -0.3]
  };
  const SLAM_HIT = {
    hip: [0, -0.19, 0.08], hipR: [0.3, 0.12, 0], chest: [0.72, 0.22, 0], head: [0.42, 0.05, 0], lift: [0, 0],
    rh: [-0.2, 1.12, 0.38], rp: [-0.9, -0.2, -0.4], rf: [0.05, -0.1, 1], rn: [1, -0.1, 0], rc: [1.4, 0, 0.8],
    lh: [0.44, 1.1, -0.12], lp: [0.7, 0, -1], lf: [0.3, -0.6, 0.5], ln: [-1, 0, 0], lc: [1.1, 0, 0.4],
    rfoot: [-0.23, 0.123, -0.24, 0.45, 0.2], lfoot: [0.2, 0.123, 0.17, 0, -0.3]
  };
  const POKE_WIND = {
    hip: [0, -0.03, -0.02], hipR: [0, -0.1, 0], chest: [0.05, -0.3, 0],
    rh: [-0.3, 1.2, 0.12], rp: [-0.6, -0.4, -1], rf: [0.05, -0.1, 1], rn: [0.7, -0.7, 0], rc: [1.35, 1, 0.5],
    lh: [0.36, 1.05, 0.06], lp: [0.6, 0, -1], lf: [0, -0.4, 1], ln: [-1, 0, 0], lc: [1.1, 0, 0.3]
  };
  const POKE_HIT = {
    hip: [0, -0.09, 0.09], hipR: [0.08, 0.2, 0], chest: [0.3, 0.38, 0], head: [0.2, 0.05, 0],
    rh: [-0.27, 1.17, 0.5], rp: [-0.7, -0.5, -0.4], rf: [-0.12, -0.3, 1], rn: [0.7, -0.7, 0], rc: [1.35, 1, 0.45],
    lh: [0.38, 1.06, -0.06], lp: [0.6, 0, -1], lf: [0, -0.2, 1], ln: [-1, 0, 0], lc: [1.1, 0, 0.3],
    rfoot: [-0.21, 0.123, -0.2, 0.4, 0.2], lfoot: [0.18, 0.123, 0.13, 0, -0.3]
  };
  const PULL_REACH = {
    hip: [0, -0.12, 0.05], hipR: [0.1, 0, 0], chest: [0.35, 0.1, 0], head: [0.05, 0, 0],
    rh: [-0.05, 1.16, 0.38], rp: [-0.8, -0.6, -0.3], rf: [0.1, 0, 1], rn: [0.8, -0.6, 0], rc: [1.25, 0, 0.6],
    lh: [0.08, 1.2, 0.42], lp: [0.8, -0.6, -0.3], lf: [-0.1, 0, 1], ln: [-0.8, -0.6, 0], lc: [1.25, 0, 0.6],
    rfoot: [-0.22, 0.123, -0.28, 0.1, 0.2], lfoot: [0.2, 0.123, 0.2, 0, -0.25]
  };
  const PULL_HEAVE = {
    hip: [0, -0.2, -0.2], hipR: [-0.2, 0, 0], chest: [-0.42, -0.12, 0], head: [-0.15, 0, 0], lift: [0.1, 0.1],
    rh: [-0.14, 1.08, 0.2], rp: [-0.8, -0.2, -1], rf: [0.15, 0.15, 1], rn: [0.8, -0.6, 0], rc: [1.35, 0, 0.6],
    lh: [0.12, 1.1, 0.26], lp: [0.8, -0.2, -1], lf: [-0.15, 0.15, 1], ln: [-0.8, -0.6, 0], lc: [1.35, 0, 0.6],
    rfoot: [-0.22, 0.123, -0.28, 0, 0.2], lfoot: [0.2, 0.123, 0.2, -0.12, -0.25]
  };
  const BAR_LOW = {
    hip: [0, -0.08, 0], hipR: [0.05, 0, 0], chest: [0.3, 0, 0], head: [0.25, 0, 0],
    rh: [-0.2, 1.0, 0.27], rp: [-0.9, -0.3, -0.5], rf: [0, -0.5, 1], rn: [0, -1, -0.4], rc: [1.2, 0, 1],
    lh: [0.22, 1.0, 0.27], lp: [0.9, -0.3, -0.5], lf: [0, -0.5, 1], ln: [0, -1, -0.4], lc: [1.2, 0, 0],
    rfoot: [-0.24, 0.123, -0.06, 0, 0.15], lfoot: [0.24, 0.123, 0.0, 0, -0.15]
  };
  const BAR_HOLD = {
    hip: [0, -0.05, 0], hipR: [0, -0.06, 0], chest: [0.02, -0.1, 0], head: [0.18, 0.02, 0], lift: [0.05, 0.05],
    rh: [-0.05, 1.29, 0.4], rp: [-0.4, -1, -0.1], rf: [0.2, 0, 1], rn: [0, -1, 0], rc: [1.4, 0, 1],
    lh: [0.2, 1.24, 0.28], lp: [0.9, -0.5, -0.2], lf: [0, 0, 1], ln: [0, -1, 0], lc: [1.25, 0, 0],
    rfoot: [-0.25, 0.123, -0.1, 0, 0.15], lfoot: [0.24, 0.123, 0.06, 0, -0.15]
  };
  const BAR_FLEX = {
    hip: [0.02, -0.02, 0.02], hipR: [0, 0.05, 0], chest: [-0.14, 0.12, -0.05], head: [-0.04, -0.5, 0], lift: [0.3, 0], push: [0, 0],
    rh: [-0.42, 1.68, 0.0], rp: [-1, -0.3, -0.1], rf: [0, 1, 0], rn: [1, 0, -0.25], rc: [1.4, 0, 1],
    lh: [0.31, 1.04, 0.1], lp: [1, 0.1, -0.5], lf: [-0.6, -0.5, 0.5], ln: [-0.6, 0, -0.7], lc: [1.3, 0, 0.2],
    rfoot: [-0.25, 0.123, -0.08, 0, 0.1], lfoot: [0.24, 0.123, 0.02, 0, -0.1]
  };
  const BAR_OFF = {
    hip: [0, -0.07, 0.02], hipR: [0.05, 0, 0], chest: [0.3, -0.04, 0], head: [0.34, 0, 0], lift: [0, 0], push: [0.35, 0.5],
    rh: [-0.11, 1.22, 0.41], rp: [-0.9, -0.5, -0.2], rf: [0.15, -0.2, 1], rn: [0, -1, 0], rc: [0.9, 0, 1],
    lh: [0.12, 1.22, 0.42], lp: [0.9, 0.1, 0.6], lf: [-0.4, -0.1, 1], ln: [-1, -0.3, 0], lc: [0.9, 0, 0],
    rfoot: [-0.25, 0.123, -0.1, 0, 0.15], lfoot: [0.24, 0.123, 0.06, 0, -0.15]
  };
  const VIEW_IDLE = {
    rh: [-0.2, 1.27, 0.33], rp: [-0.45, -1, -0.1], rf: [0.12, 0.1, 1], rn: [0.45, -0.9, 0.1], rc: [1.5, 0, 0.75],
    lh: [0.2, 1.27, 0.36], lp: [0.45, -1, -0.1], lf: [-0.12, 0.1, 1], ln: [-0.45, -0.9, 0.1], lc: [1.5, 0, 0.75]
  };

  const VIEW_DROP = 0.2;
  const VIEW_FOLD = [0, 0.1];
  const lerp3 = (a, b, k) => a.map((v, i) => lerp(v, b[i], k));

  const VIEW_FLEX = {
    rh: [-0.14, 1.5, 0.34], rp: [-0.8, -0.8, 0], rf: [0.1, 1, 0.1], rn: [0.7, 0, -0.7],
    lh: [0.3, 1.1, 0.2]
  };

  function track(out, keys, p, lower) {
    const from = copyPose(out);
    let a = 0;
    while (a < keys.length - 2 && p > keys[a + 1][0]) a++;
    const [t0, p0] = keys[a], [t1, p1, kind] = keys[a + 1];
    let t = clamp((p - t0) / (t1 - t0));
    t = kind === "hit" ? t * t * (2 - t) : smooth(t);
    const pose = copyPose(from);
    if (p0) blend(pose, p0, 1);
    const next = copyPose(from);
    if (p1) blend(next, p1, 1);
    blend(pose, next, t);
    KEYS.forEach(k => {
      const w = LOWER.includes(k) ? lower : 1;
      for (let i = 0; i < out[k].length; i++) out[k][i] = lerp(from[k][i], pose[k][i], w);
    });
  }

  const PUNCH = [[0, null], [0.2, PUNCH_WIND], [0.36, PUNCH_HIT, "hit"], [0.54, PUNCH_HIT], [1, null]];
  const SLAM = [[0, null], [0.28, SLAM_WIND], [0.46, SLAM_HIT, "hit"], [0.62, SLAM_HIT], [1, null]];
  const POKE = [[0, null], [0.16, POKE_WIND], [0.36, POKE_HIT, "hit"], [0.68, POKE_HIT], [1, null]];
  const PULL = [[0, PULL_REACH], [0.55, PULL_HEAVE], [0.75, PULL_HEAVE], [1, PULL_REACH]];

  function idlePose(p, t, view) {
    const breath = Math.sin(t * 1.9), sway = Math.sin(t * 0.62);
    p.hip[0] += sway * 0.018;
    p.hip[1] += -0.004 + breath * 0.002;
    p.hipR[2] += sway * 0.02;
    p.chest[0] += breath * 0.018 - 0.01;
    p.chest[2] -= sway * 0.018;
    p.head[1] += Math.sin(t * 0.37) * 0.16 + Math.sin(t * 0.91) * 0.05;
    p.head[0] += breath * 0.01;
    p.lift[0] += breath * 0.025; p.lift[1] += breath * 0.025;
    [p.rh, p.lh].forEach((h, i) => {
      h[1] += breath * 0.006;
      h[2] += Math.sin(t * 0.8 + i * 1.7) * 0.012;
    });
    if (view) return;
    const clench = Math.max(0, Math.sin(t * 0.45)) ** 6;
    p.rc[0] += clench * 0.8; p.lc[0] += clench * 0.8;
  }

  const CYCLE = 3.05;
  const STANCE = 0.52, FRONT = 0.285;
  const TRAVEL = STANCE * CYCLE * 1.8517 / HEIGHT;
  const PITCH = [[0, -0.26], [0.1, 0], [0.3, 0], [0.41, 0.28], [0.52, 0.72], [0.6, 0.86], [0.75, 0.36], [0.9, -0.16], [1, -0.26]];
  const PITCH_SLOPE = PITCH.map((_, i) => {
    const n = PITCH.length - 1;
    const rise = (k) => (PITCH[k + 1][1] - PITCH[k][1]) / (PITCH[k + 1][0] - PITCH[k][0]);
    const a = rise(i === 0 ? n - 1 : i - 1), b = rise(i === n ? 0 : i);
    return a * b <= 0 ? 0 : 2 * a * b / (a + b);
  });
  const hermite = (a, b, ma, mb, t) => {
    const t2 = t * t, t3 = t2 * t;
    return a * (2 * t3 - 3 * t2 + 1) + ma * (t3 - 2 * t2 + t) + b * (3 * t2 - 2 * t3) + mb * (t3 - t2);
  };

  function stride(phase) {
    const c = ((phase / TAU) % 1 + 1) % 1;
    let i = 0;
    while (i < PITCH.length - 2 && c > PITCH[i + 1][0]) i++;
    const [c0, a] = PITCH[i], [c1, b] = PITCH[i + 1], span1 = c1 - c0;
    const pitch = hermite(a, b, PITCH_SLOPE[i] * span1, PITCH_SLOPE[i + 1] * span1, (c - c0) / span1);
    const heel = Math.max(0, -pitch) * 0.05;
    if (c < STANCE) return [FRONT - TRAVEL * c / STANCE, 0.123 + heel, pitch];
    const t = (c - STANCE) / (1 - STANCE);
    const slope = -TRAVEL / STANCE * (1 - STANCE);
    const raise = Math.sin(Math.PI * Math.pow(t, 0.85));
    return [hermite(FRONT - TRAVEL, FRONT, slope * 0.7, slope, t), 0.123 + heel + raise * raise * 0.075, pitch];
  }

  function walkPose(ph) {
    const p = copyPose(IDLE);
    const c = Math.cos(ph), sn = Math.sin(ph);
    const r = stride(ph), l = stride(ph + Math.PI);
    p.rfoot = [-0.125, r[1], r[0], r[2], 0.2];
    p.lfoot = [0.125, l[1], l[0], l[2], -0.2];
    p.hip = [-sn * 0.02, -0.044 - Math.cos(ph * 2 - 0.35) * 0.012, 0];
    p.hipR = [0.03, c * 0.1, sn * 0.025];
    p.chest = [0.05, -c * 0.11, -sn * 0.018];
    p.head = [0.02, 0, 0];
    p.lift = [0.03, 0.03];
    const arm = (u) => ({
      h: [-lerp(0.41, 0.335, u), lerp(0.965, 1.02, u), lerp(-0.17, 0.25, u)],
      f: [lerp(0, 0.12, u), lerp(-1, -0.7, u), lerp(-0.1, 0.7, u)]
    });
    const swing = Math.cos(ph - 0.25) * 0.5;
    const a = arm(0.5 - swing), b = arm(0.5 + swing);
    p.rh = a.h; p.rf = a.f; p.rp = [-0.5, -0.1, -1]; p.rn = [1, 0, -0.2]; p.rc = [0.8, 0, 0.35];
    p.lh = flip(b.h); p.lf = flip(b.f); p.lp = [0.5, -0.1, -1]; p.ln = [-1, 0, -0.2]; p.lc = [0.8, 0, 0.35];
    return p;
  }

  const SQUAT = {
    hip: [0, -0.34, -0.17], hipR: [0.12, 0, 0], chest: [0.42, 0.06, 0], head: [0.12, 0, 0], lift: [0.12, 0.12],
    rh: [-0.45, 1.13, 0.2], rp: [-0.7, -0.4, -0.8], rf: [-0.25, -0.2, 1], rn: [0.4, -1, 0], rc: [0.35, 0, 0.3],
    lh: [0.44, 1.16, 0.18], lp: [0.7, -0.4, -0.8], lf: [0.25, -0.1, 1], ln: [-0.4, -1, 0], lc: [0.35, 0, 0.3],
    rfoot: [-0.22, 0.123, -0.03, 0, 0.15], lfoot: [0.22, 0.123, -0.03, 0, -0.15]
  };
  const SIT = {
    hip: [0, -0.64, -0.47], hipR: [-0.45, 0, 0], chest: [-0.4, 0.05, 0], head: [0.02, 0, 0], lift: [0.15, 0.15],
    rh: [-0.56, 1.08, -0.1], rp: [-0.8, -0.3, -0.6], rf: [-0.5, -0.8, 0.3], rn: [0.3, -0.5, 0.8], rc: [0.3, 0, 0.3],
    lh: [0.56, 1.1, -0.1], lp: [0.8, -0.3, -0.6], lf: [0.5, -0.8, 0.3], ln: [-0.3, -0.5, 0.8], lc: [0.3, 0, 0.3],
    rfoot: [-0.21, 0.123, 0.0, 0, 0.1], lfoot: [0.21, 0.123, 0.0, 0, -0.1]
  };
  const TIP = {
    hip: [0, -0.68, -0.5], hipR: [-1.2, 0, 0], chest: [-1.25, 0.02, 0], head: [-0.85, 0, 0], lift: [0.12, 0.12],
    rh: [-0.6, 1.12, -0.12], rp: [-0.7, -0.5, -0.2], rf: [-0.7, -0.7, 0], rn: [0.2, 0, 1], rc: [0.35, 0, 0.2],
    lh: [0.6, 1.14, -0.12], lp: [0.7, -0.5, -0.2], lf: [0.7, -0.7, 0], ln: [-0.2, 0, 1], lc: [0.35, 0, 0.2],
    rfoot: [-0.21, 0.123, 0.08, -0.2, 0.05], lfoot: [0.21, 0.123, 0.08, -0.2, -0.05]
  };
  const LIE = {
    hip: [0, -0.69, -0.48], hipR: [-1.5708, 0, 0], chest: [-1.5708, 0, 0], head: [-2.05, 0.06, 0], lift: [0.05, 0.05],
    rh: [-0.57, 1.05, -0.195], rp: [-0.8, -0.5, -0.12], rf: [-0.5, -0.85, 0], rn: [0.25, 0, 1], rc: [0.45, 0, 0.2],
    lh: [0.59, 1.08, -0.195], lp: [0.8, -0.5, -0.12], lf: [0.5, -0.85, 0], ln: [-0.25, 0, 1], lc: [0.45, 0, 0.2],
    rfoot: [-0.25, 0.123, 0.25, -1.4, 0], lfoot: [0.27, 0.123, 0.19, -1.2, 0]
  };
  const FALL = [[0, {}], [0.3, SQUAT], [0.56, SIT], [0.8, TIP], [1, LIE]].map(([at, pose]) => ({ at, pose: blend(copyPose(IDLE), pose, 1), slope: copyPose(IDLE) }));
  FALL.forEach((k, i) => KEYS.forEach(n => k.slope[n].forEach((_, j) => {
    const rise = (a, b) => (b.pose[n][j] - a.pose[n][j]) / (b.at - a.at);
    const l = i ? rise(FALL[i - 1], k) : 0, r = i < FALL.length - 1 ? rise(k, FALL[i + 1]) : l * 0.4;
    k.slope[n][j] = l * r <= 0 ? 0 : 2 * l * r / (l + r);
  })));

  function fallPose(live, d) {
    let i = 0;
    while (i < FALL.length - 2 && d > FALL[i + 1].at) i++;
    const a = FALL[i], b = FALL[i + 1], w = b.at - a.at, t = (d - a.at) / w, keep = 1 - span(d, 0, 0.24);
    const p = copyPose(IDLE);
    KEYS.forEach(k => p[k].forEach((rest, j) => {
      p[k][j] = hermite(a.pose[k][j], b.pose[k][j], a.slope[k][j] * w, b.slope[k][j] * w, t) + (live[k][j] - rest) * keep;
    }));
    [p.rfoot, p.lfoot].forEach(f => { const a = Math.max(0, -f[3]); f[1] += (0.123 * (Math.cos(a) - 1) + 0.083 * Math.sin(a)) * (1 - keep); });
    p.lie = span(d, 0.35, 0.85);
    return p;
  }

  function flinch(live, h, free, isView) {
    const p = copyPose(live);
    p.lie = live.lie;
    p.lift[0] += 0.24 * h; p.lift[1] += 0.24 * h;
    if (isView) {
      p.chest[0] -= 0.1 * h;
      [p.rh, p.lh].forEach(a => { a[1] += 0.05 * h; a[2] -= 0.06 * h; });
      return p;
    }
    p.hip[1] -= 0.03 * h; p.hip[2] -= 0.08 * h;
    p.hipR[0] -= 0.1 * h;
    p.chest[0] -= 0.36 * h; p.chest[1] += 0.1 * h;
    p.head[0] -= 0.6 * h; p.head[1] += 0.12 * h;
    [p.rh, p.lh].forEach((a, i) => { a[0] += (i ? 0.05 : -0.05) * h * free; a[1] += 0.05 * h * free; a[2] += 0.12 * h * free; });
    return p;
  }

  const DEG = TAU / 360;
  const WIND_START = 0.95, WIND_END = 4.25;
  const STROKES = (() => {
    const R = 60;
    const list = [
      [0.56, 0, 265, 5, -R], [0.42, 265, 265, -R, R],
      [0.66, 265, 625, R, -R], [0.42, 625, 625, -R, R],
      [0.66, 625, 985, R, -R], [0.4, 985, 985, -R, R],
      [0.28, 985, 1080, R, 15]
    ];
    const total = list.reduce((n, k) => n + k[0], 0);
    let at = 0;
    return list.map(([time, a0, a1, r0, r1]) => {
      const from = at;
      at += time / total;
      return { from, to: at, a0: a0 * DEG, a1: a1 * DEG, r0: r0 * DEG, r1: r1 * DEG, hold: a1 > a0 };
    });
  })();
  function wind(t) {
    const u = clamp((t - WIND_START) / (WIND_END - WIND_START));
    const k = STROKES.find(q => u <= q.to) || STROKES[STROKES.length - 1];
    const raw = clamp((u - k.from) / (k.to - k.from)), e = smooth(raw);
    const angle = lerp(k.a0, k.a1, e), roll = lerp(k.r0, k.r1, e);
    const rod = angle + roll;
    return {
      angle, roll, rod, raw, hold: k.hold,
      hand: k.hold ? rod : lerp(k.a0 + k.r0, k.a1 + k.r1 - TAU, e),
      effort: k.hold && t > WIND_START && t < WIND_END ? Math.sin(Math.PI * raw) : 0,
      since: k.hold ? 0 : raw * (k.to - k.from) * (WIND_END - WIND_START)
    };
  }

  function rebarPose(t) {
    const p = copyPose(IDLE);
    blend(p, BAR_LOW, 1);
    blend(p, BAR_HOLD, span(t, 0.12, 0.6));
    const strain = span(t, 0.55, 0.8) * (1 - span(t, 4.2, 4.5));
    const shake = Math.sin(t * 47) * 0.0035 * strain;
    const w = wind(t);
    const done = 1 - span(t, WIND_END, 4.5);
    const roll = w.roll * done;
    const c = Math.cos(w.hand), sn = Math.sin(w.hand), swing = -Math.cos(w.hand - 85 * DEG + Math.PI / 2);
    const right = 0.5 - 0.5 * c;
    p.push[1] += strain * 0.6 * right; p.push[0] += strain * 0.33;
    p.rh[0] += strain * (0.14 * right - 0.12); p.rh[1] += strain * 0.18; p.rh[2] += strain * 0.018;
    p.rh[0] += shake * 0.6 - w.effort * sn * 0.028;
    p.rh[1] += shake + strain * 0.02 + w.effort * c * 0.03;
    p.rf[0] = lerp(p.rf[0], 0.8, strain); p.rp = lerp3(p.rp, [-0.1, -1, -0.38], strain);
    p.rn = [0.92 * Math.sin(roll), -Math.cos(roll), -0.34 * Math.sin(roll)];
    p.chest[1] += strain * (-0.04 - 0.13 * swing);
    p.chest[0] += strain * (0.32 - 0.04 * c);
    p.chest[2] += strain * -0.035 * swing + shake * 3;
    p.lift[1] += strain * 0.12 * Math.max(0, sn);
    p.hip[0] -= strain * 0.018 * swing;
    p.hip[1] -= strain * (0.028 + 0.016 * w.effort);
    p.head[0] += strain * 0.1; p.head[1] -= strain * 0.06; p.head[2] = shake * 5 - strain * 0.03 * swing;
    const flex = span(t, 4.25, 4.55) * (1 - span(t, 4.85, 5.08));
    blend(p, BAR_OFF, span(t, 4.85, 5.08));
    if (t < 4.95) blend(p, BAR_FLEX, flex); else blend(p, BAR_FLEX, flex * (1 - span(t, 4.85, 5.08)));
    if (flex > 0) { p.rh[1] += Math.sin(t * 40) * 0.004 * flex; }
    return { p, angle: w.angle, roll, w, strain, flex };
  }

  function leftOnBar(rod, t, info) {
    return (l, frame) => {
      const { angle, strain, w, roll } = info;
      const slide = t > 5.1 ? smooth((t - 5.1) / (REBAR_RELEASE - 5.1)) * 0.36 : 0;
      const speed = (wind(t + 0.02).angle - wind(t - 0.02).angle) / 0.04;
      const test = span(t, 0.45, 0.75) * (1 - span(t, 0.92, 1.12));
      const spring = w.since > 0 ? Math.sin(w.since * 44) * Math.exp(-w.since * 11) * 0.1 : 0;
      const bow = test * (0.3 + Math.sin(t * 43) * 0.015) + clamp(-speed * 0.02, -0.26, 0.26) + spring + strain * 0.016 * Math.sin(t * 31);
      const visible = t < REBAR_RELEASE;
      rod.mesh.visible = visible;
      const { used } = bendRod(rod, frame, angle, bow, slide);

      const onBar = 1 - span(t, 4.24, 4.44);
      if (onBar > 0) {
        const palm = V().copy(frame.palm).multiplyScalar(Math.cos(roll)).addScaledVector(frame.side, -Math.sin(roll));
        const side = V().copy(frame.side).multiplyScalar(Math.cos(roll)).addScaledVector(frame.palm, Math.sin(roll));
        const h = w.hand, c = Math.cos(h), sn = Math.sin(h);
        const low = ((h % TAU) + TAU + 50 * DEG) % TAU / (270 * DEG);
        const far = smooth(clamp(low));
        const open = w.hold ? 0 : Math.sin(Math.PI * w.raw);
        const d = Math.min(ROD_LEN - ROD_STUB - used - 0.05, lerp(0.27, 0.1, far) + lerp(0.08, 0, span(t, 0.4, 0.95)) - open * 0.04);
        const x = coilX(angle), radius = coilR(angle, x);
        const point = V();
        if (w.hold) rodPointAt(rod, used, d, point);
        else point.copy(frame.wrist).addScaledVector(frame.axis, x)
          .addScaledVector(palm, c * radius).addScaledVector(side, sn * radius)
          .addScaledVector(side, c * d).addScaledVector(palm, -sn * d);
        const push = V().copy(side).multiplyScalar(-sn).addScaledVector(palm, -c);
        const f = frame.axis.clone().negate().multiplyScalar(0.9).addScaledVector(side, -0.9).normalize();
        push.addScaledVector(f, -push.dot(f)).normalize();
        point.addScaledVector(f, -0.085).addScaledVector(push, -0.03 - open * 0.02);
        l.target.lerp(point, onBar);
        l.f.lerp(f, onBar);
        l.n.lerp(push, onBar);
        l.pole.lerp(V(lerp(0.95, 0.6, far), lerp(-0.29, 0.5, far), lerp(0.59, 0.6, far)), onBar);
        l.curl = lerp(l.curl, lerp(1.3, 0.5, open), onBar);
      }
      l.target.z += 0.1 * Math.sin(Math.PI * clamp((t - 4.16) / 0.34));
      const grab = span(t, 4.9, 5.08) * (1 - span(t, REBAR_RELEASE, REBAR_RELEASE + 0.2));
      if (grab > 0) {
        const point = frame.wrist.clone().addScaledVector(frame.axis, 0.1 - slide).addScaledVector(frame.side, 0.09).addScaledVector(frame.palm, -0.03);
        const f = V(-0.75, 0, 0.6).normalize();
        l.target.lerp(point.addScaledVector(f, -0.07), grab);
        l.f.lerp(f, grab);
        l.n.lerp(V(-0.5, -0.4, -0.6).normalize(), grab);
      }
    };
  }

  function foldPose(f, bend) {
    const done = clamp((f.fold - 0.18) / 0.82), P = f.power, S = f.show, ask = f.ask;
    const phi = BUNDLE_FOLD * done + 0.13 * P * (1 - done);
    const lean = 0.08 + 0.15 * P + 0.05 * done - 0.16 * S - 0.1 * ask;
    const tilt = 0.12 - lean;
    const roll = 0.045 * P * f.side + Math.sin(f.time * 53) * 0.004 * P;
    const cr = Math.cos(roll), sr = Math.sin(roll), ct = Math.cos(tilt), st = Math.sin(tilt);
    const ex = V(cr, sr, 0), eu = V(-sr * ct, cr * ct, st), eb = V().crossVectors(ex, eu);
    const breath = Math.sin(f.time * 3.4) * (1 - P);
    const y = lerp(lerp(0.96, lerp(1.34, 1.24, done), f.raise) - 0.035 * P - 0.05 * ask + breath * 0.006, 1.27, S);
    const z = lerp(lerp(0.3, 0.38, f.raise) + 0.015 * P, 0.44, S);
    bend.set(phi);
    const spot = bend.at(BUNDLE_GRIP, { x: 0, y: 0, a: 0 });
    const center = V(0, y, z).addScaledVector(eu, -spot.y);
    const p = copyPose(IDLE);
    p.hip = [0, -0.035 - 0.035 * P + 0.03 * S, 0.01 * P];
    p.hipR = [-0.02 - 0.05 * P, 0, 0];
    p.chest = [lean + breath * 0.02, 0.05 * P * f.side, -0.03 * P * f.side + Math.sin(f.time * 47) * 0.004 * P];
    const word = span(f.tap, 0.26, 0.38) * (1 - span(f.tap, 0.66, 0.82)) + span(f.tap, 1.4, 1.5) * (1 - span(f.tap, 1.76, 1.95));
    const nod = ask * word * Math.sin(f.tap * 12);
    p.head = [0.12 + 0.16 * P - 0.2 * S - 0.2 * ask + nod * 0.09, 0.07 * P * f.side - 0.12 * ask, Math.sin(f.time * 41) * 0.012 * P + 0.13 * ask];
    const shrug = 0.06 + 0.2 * P + 0.05 * S + 0.2 * ask;
    p.lift = [shrug, shrug];
    p.push = [0.2 + 0.25 * P, 0.2 + 0.25 * P];
    p.rfoot = [-0.27, 0.123, -0.07, 0, 0.3];
    p.lfoot = [0.27, 0.123, 0.03, 0, -0.3];
    [-1, 1].forEach(side => {
      const a = spot.a * side;
      const grip = center.clone().addScaledVector(ex, spot.x * side).addScaledVector(eu, spot.y);
      const inward = ex.clone().multiplyScalar(-side * Math.cos(a)).addScaledVector(eu, Math.sin(a) * side);
      const press = ex.clone().multiplyScalar(-Math.sin(a)).addScaledVector(eu, -Math.cos(a));
      const reach = grip.clone().sub(V(side * 0.43, y - 0.14, 0.05)).normalize();
      reach.addScaledVector(inward, -reach.dot(inward)).normalize();
      const f1 = eb.clone().lerp(reach, 0.6).normalize();
      press.addScaledVector(f1, -press.dot(f1)).normalize();
      const wrist = grip.addScaledVector(f1, -0.085).addScaledVector(press, -0.046);
      const h = side < 0 ? "r" : "l";
      p[h + "h"] = wrist.toArray();
      p[h + "f"] = f1.toArray();
      p[h + "n"] = press.toArray();
      p[h + "p"] = [side * 0.95, lerp(-0.45 + 0.35 * P, -0.5, S), -0.25];
      p[h + "c"] = [1.12, 0, 0];
    });
    return { p, frame: { center, ex, eu, eb, phi } };
  }

  function holdBundle(bundle, fold, p, chest) {
    const f = fold.frame, g = fold.p;
    const shift = V(p.rh[0] - g.rh[0] + p.lh[0] - g.lh[0], p.rh[1] - g.rh[1] + p.lh[1] - g.lh[1], p.rh[2] - g.rh[2] + p.lh[2] - g.lh[2]).multiplyScalar(0.5);
    const spin = (v) => v.clone().applyQuaternion(chest.q);
    bundle.frame = {
      center: f.center.clone().add(shift).sub(chest.from).applyQuaternion(chest.q).add(chest.to),
      ex: spin(f.ex), eu: spin(f.eu), eb: spin(f.eb), phi: f.phi
    };
    bundle.draw(bundle.frame);
  }

  let assets = null, count = 0;
  const waiting = [];

  function hideOld(root, keep) {
    root.traverse(o => { if (o.isMesh && !o.userData.elmin) o.visible = false; });
    if (keep && keep.parent) keep.parent.remove(keep);
  }

  function makeAbi(local) {
    const bend = makeBend();
    const s = { time: local ? 0 : ++count * 2.7, last: 0, phase: 0, move: 0, rebar: 0, pull: 0, yaw: null, pos: V(), fold: null, hurt: 0 };
    let rigs = [], rods = [], bundles = [], root = null, metal = null, coil = null, fpRoot = null;
    let shirt = null, dyed = null, away = true;

    function paint() {
      if (!rigs.length) return;
      if (shirt !== null) {
        dyed = dyed || dye(assets.material);
        dyed.color.set(shirt);
      }
      rigs.forEach(r => { r.mesh.material = shirt === null ? assets.material : dyed.material; });
    }

    function tint(color) {
      shirt = color === undefined ? null : color;
      paint();
    }

    function build() {
      rigs = (local ? [false, true] : [false]).map(armsOnly => makeRig(assets, armsOnly));
      rigs.forEach(r => r.body.scale.setScalar(SIZE));
      if (local) rigs[1].body.rotation.y = Math.PI;
      paint();
    }

    function mount() {
      if (!assets) return;
      if (!rigs.length && (local || root)) build();
      if (!root) return;
      if (!rods.length) {
        rods = rigs.map(r => {
          const rod = makeRod(metal);
          rod.mesh.visible = false;
          r.body.add(rod.mesh);
          return rod;
        });
        bundles = rigs.map(r => {
          const bundle = makeBundle(metal, bend);
          bundle.meshes.forEach(m => { m.castShadow = true; m.frustumCulled = false; r.body.add(m); });
          r.body.traverse(o => { o.userData.elmin = true; });
          return bundle;
        });
      }
      if (local) hideOld(root, coil);
      root.add(rigs[0].body);
      if (fpRoot) {
        hideOld(fpRoot.root, fpRoot.fpRebarCoil);
        fpRoot.root.add(rigs[1].body);
      }
    }

    function settle(target, material) {
      root = target;
      metal = material;
      s.yaw = null;
      s.move = 0;
      s.fold = null;
      away = true;
      mount();
    }

    function attach(model, fp) {
      if (fp) fpRoot = fp;
      coil = model.rebarArmCoil;
      settle(model.root, model.rebarRings[0].material);
    }

    function detach() {
      root = null;
      s.fold = null;
      if (!rigs.length) return;
      rigs[0].body.removeFromParent();
      rigs[0].body.traverse(o => { if (o.isSkinnedMesh) o.skeleton.dispose(); else if (o.geometry) o.geometry.dispose(); });
    }

    function update(player, now) {
      if (!rigs.length || !player || !root || root !== player.root) return;
      if (!local) {
        if (!root.visible) { away = true; return; }
        if (away) {
          away = false;
          s.last = now;
          s.pos.copy(root.position);
          s.yaw = null;
          s.move = s.hurt = 0;
          rigs[0].from = null;
        }
      }
      const dt = Math.min(0.05, Math.max(0, (now - s.last) / 1000));
      s.last = now;
      s.time += dt;
      const down = clamp(+player.down || 0), fallen = down > 0;
      const blow = clamp(+player.hurt || 0);
      s.hurt = blow > s.hurt ? s.hurt + (blow - s.hurt) * (1 - Math.exp(-dt * 55)) : blow;
      const travelled = Math.hypot(root.position.x - s.pos.x, root.position.z - s.pos.z);
      s.pos.copy(root.position);
      const pace = dt > 0 && travelled < 1 && !fallen ? travelled / dt : 0;
      s.move += (smooth(clamp(pace / 3)) - s.move) * (1 - Math.exp(-dt * 8));
      if (s.move < 0.02 && pace < 0.1) s.phase = 0.6;
      s.phase += (travelled < 1 && !fallen ? travelled * (player.air > 0.15 && player.rise ? 0.2 : 1) : 0) / CYCLE * TAU;

      const ry = root.rotation.y;
      if (s.yaw === null) s.yaw = ry;
      let diff = ((ry - s.yaw + Math.PI) % TAU + TAU) % TAU - Math.PI;
      const attacking = player.attackTimer > 0 && !fallen;
      const quick = attacking ? 26 : 10;
      s.yaw += diff * (1 - Math.exp(-dt * quick));
      diff = ry - s.yaw;

      const pulling = (player.pullTimer || 0) > 0 && !fallen;
      s.pull += ((pulling ? 1 : 0) - s.pull) * (1 - Math.exp(-dt * 14));
      const wrapping = player.rebarAnimTimer > 0 && !fallen;
      if (fallen) s.fold = null;
      else if (player.rebarFailMode && !s.fold) s.fold = { time: 0, tap: 9, count: 0, seen: 0, power: 0, ask: 0, side: 1, fold: 0, show: 0, raise: 0, loose: 0, weight: 0 };
      const f = s.fold;
      if (f) {
        const power = player.rebarFailPower || 0, gone = player.rebarFailDropped || !player.rebarFailMode;
        if (!gone && power > f.seen + 0.3) {
          f.tap = f.count ? 0 : -0.35;
          f.count++;
          f.side = -f.side;
        }
        f.seen = power;
        f.time += dt;
        f.tap += dt;
        const stuck = f.count < 4;
        const effort = gone ? 0 : span(f.tap, -0.04, 0.14) * (1 - 0.92 * (stuck ? span(f.tap, 0.24, 0.5) : span(f.tap, 0.62, 1.2)));
        const ask = gone || f.count !== 3 ? 0 : span(f.tap, 0.24, 0.46) * (1 - span(f.tap, 1.84, 2.2));
        f.power += (effort - f.power) * (1 - Math.exp(-dt * 18));
        f.ask += (ask - f.ask) * (1 - Math.exp(-dt * 12));
        if (!gone) {
          const k = player.rebarFailShow || 0;
          f.fold = player.rebarFailProgress || 0;
          f.show = span(k, 0, 0.42) * (1 - span(k, 0.7, 1));
        } else f.loose += dt;
        f.raise = span(f.time, 0.08, 0.5);
        f.weight = span(f.time, 0, 0.26) * (1 - span(f.loose, 0.05, 0.55));
        if (f.loose > 0.56) s.fold = null;
      }
      s.rebar += ((wrapping ? 1 : 0) - s.rebar) * (1 - Math.exp(-dt * (wrapping ? 16 : 7)));
      const t = REBAR_TIME - player.rebarAnimTimer;

      const make = (isView) => {
        const p = copyPose(IDLE);
        if (isView) blend(p, VIEW_IDLE, 1);
        idlePose(p, s.time, isView);
        if (isView) {
          const bob = Math.sin(s.phase * 2) * 0.012 * s.move, sway = Math.cos(s.phase) * s.move;
          p.rh[1] += bob; p.lh[1] += bob;
          p.rh[2] -= sway * 0.045; p.lh[2] += sway * 0.045;
        } else blend(p, walkPose(s.phase), s.move);
        const lower = isView ? 1 : 1 - s.move;
        if (s.pull > 0.01) {
          const q = copyPose(p);
          track(q, PULL, pulling ? 1 - player.pullTimer / 0.6 : 1, 1);
          blend(p, q, s.pull);
          if (isView) { p.rh[1] += 0.2 * s.pull; p.lh[1] += 0.2 * s.pull; }
        }
        if (attacking && !wrapping) {
          const kind = player.attackType;
          const total = kind === "finger" ? 0.28 : 0.58;
          const k = clamp(1 - player.attackTimer / total);
          track(p, kind === "finger" ? POKE : kind === "groundFist" ? SLAM : PUNCH, k, lower);
          if (isView) {
            const c = Math.sin(Math.PI * clamp(k / 0.9));
            p.rh[0] = lerp(p.rh[0], -0.1, c * 0.8);
            p.rh[1] = Math.max(p.rh[1], lerp(1.3, kind === "groundFist" ? 1.24 : 1.4, c));
            p.rh[2] += c * 0.03;
            if (kind === "finger") {
              p.rf = lerp3(p.rf, [0.1, 0.32, 1], c);
              p.rn = lerp3(p.rn, [0.5, -0.9, 0.2], c);
              p.rc[2] = lerp(p.rc[2], 0.55, c);
            }
          }
        }
        return p;
      };

      const hold = wrapping ? s.rebar * (1 - span(t, 5.46, 5.88)) : 0;
      const run = (r, rod, bundle, isView) => {
        let p = make(isView);
        let left = null, lift = 0, fold = null;
        rod.mesh.visible = false;
        bundle.show(false);
        if (s.fold) {
          fold = foldPose(s.fold, bend);
          blend(p, fold.p, s.fold.weight, KEYS.filter(k => !LOWER.includes(k)));
          blend(p, fold.p, s.fold.weight * (1 - s.move), LOWER);
        } else if (s.rebar > 0.01 && wrapping) {
          const info = rebarPose(t);
          const w = hold;
          if (isView) blend(info.p, VIEW_FLEX, info.flex, Object.keys(VIEW_FLEX));
          blend(p, info.p, w, KEYS.filter(k => !LOWER.includes(k)));
          blend(p, info.p, w * (1 - s.move), LOWER);
          left = leftOnBar(rod, t, info);
          lift = w * (1 - info.flex);
        }
        const grip = fold ? s.fold.weight : hold;
        if (isView) {
          r.mesh.geometry.setDrawRange(0, wrapping || fold ? Infinity : assets.lowerArm);
          const drop = VIEW_DROP * (1 - grip);
          p.rh[1] += drop; p.lh[1] += drop;
          p.rp = lerp3(p.rp, [-0.4, -1, -0.15], 1 - grip);
          p.lp = lerp3(p.lp, [0.4, -1, -0.15], 1 - grip);
          p.hip = p.hip.map(v => v * 0.25);
          p.hipR = [0, 0, 0];
          p.chest = p.chest.map(v => v * 0.35);
          const strip = span(t, 4.85, 5.08);
          const up = fold ? VIEW_FOLD[0] * grip : lift * lerp(-0.12, 0.02, strip);
          const back = fold ? VIEW_FOLD[1] * grip : lift * lerp(0.15, 0.12, strip);
          r.body.position.set(0, (-1.5 - drop + up - span(down, 0, 0.4) * 1.1) * HEIGHT / 1.8517, -(0.1 + back) * HEIGHT / 1.8517);
        } else if (fallen) {
          p = fallPose(r.from || p, down);
          if (down > 0.5) r.from = null;
        } else r.from = p;
        const jolt = s.hurt * (1 - span(down, 0, 0.3));
        if (jolt > 0.001) p = flinch(p, jolt, 1 - grip, isView);
        const chest = r.solve(p, left);
        if (fold && !s.fold.loose && s.fold.weight > 0.5) holdBundle(bundle, fold, p, chest);
      };

      if (root.visible) {
        rigs[0].body.rotation.y = -diff;
        rigs[0].body.position.y = (player.air || 0) - root.position.y;
        run(rigs[0], rods[0], bundles[0], false);
      }
      if (fpRoot && fpRoot.root.visible) run(rigs[1], rods[1], bundles[1], true);
    }

    const shown = () => local && !root.visible ? 1 : 0;

    function handPoint(out) {
      if (!rigs.length || !root) return null;
      const r = rigs[shown()];
      r.bones.RightHandMiddle1.updateWorldMatrix(true, false);
      return out.setFromMatrixPosition(r.bones.RightHandMiddle1.matrixWorld);
    }

    function dropBundle(material) {
      const which = root ? shown() : 0, held = bundles.length ? bundles[which].frame : null;
      const bundle = makeBundle(material, bend);
      bundle.draw({ center: V(0, 0.38, 0), ex: V(1, 0, 0), eu: V(0, 1, 0), eb: V(0, 0, 1), phi: BUNDLE_FOLD });
      const inner = new THREE.Group(), group = new THREE.Group();
      bundle.meshes.forEach(m => { m.castShadow = true; m.frustumCulled = true; if (m.geometry.boundingSphere) m.geometry.computeBoundingSphere(); inner.add(m); });
      inner.scale.setScalar(SIZE);
      group.add(inner);
      if (held) {
        const { body } = rigs[which];
        body.updateWorldMatrix(true, false);
        group.position.copy(body.localToWorld(held.center.clone().addScaledVector(held.eu, -0.38)));
        group.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(held.ex, held.eu, held.eb))
          .premultiply(body.getWorldQuaternion(Q()));
      } else if (!local && root) {
        group.position.copy(root.localToWorld(V(0, 2.6, 1)));
        root.getWorldQuaternion(group.quaternion);
      }
      return group;
    }

    if (!assets) waiting.push(mount);
    return { attach, settle, detach, update, handPoint, dropBundle, tint };
  }

  function bentRebar(material) {
    const rod = makeRod(material);
    bendRod(rod, { wrist: V(0, -0.1, 0), axis: V(0, 1, 0), palm: V(1, 0, 0), side: V(0, 0, -1) }, WRAP, 0, 0.001);
    rod.mesh.geometry.scale(HEIGHT / 1.8517, HEIGHT / 1.8517, HEIGHT / 1.8517);
    return rod.mesh;
  }

  function straightRebar(material) {
    const rod = makeRod(material);
    for (let i = 0; i < rod.n; i++) {
      const u = i / (rod.n - 1);
      rod.points[i].set((u - 0.5) * 0.95, 0, 0);
    }
    rod.refresh();
    rod.mesh.geometry.scale(HEIGHT / 1.8517, HEIGHT / 1.8517, HEIGHT / 1.8517);
    return rod.mesh;
  }

  function actor() {
    const { settle, detach, update, handPoint, dropBundle, tint } = makeAbi(false);
    return { attach: settle, detach, update, handPoint, dropBundle, tint };
  }

  const { attach, update, handPoint, dropBundle, tint } = makeAbi(true);

  const ready = parse(URL_GLB).then(data => {
    assets = data;
    waiting.splice(0).forEach(mount => mount());
    return true;
  }).catch(err => {
    console.warn("elmin.glb", err);
    return false;
  });

  return { attach, update, handPoint, bentRebar, straightRebar, dropBundle, ready, actor, tint };
})();
