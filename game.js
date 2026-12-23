// ABİ — 3D Strongman Action-Arcade Game (Three.js)
(() => {
  const I18N = window.ABI_I18N;
  let currentLang = "az";
  let selectedMissionIdx = 0;

  // --- WebAudio Procedural SFX ---
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;
  function ensureAudio() {
    if (!audioCtx && AudioCtx) audioCtx = new AudioCtx();
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }
  function playTone(freq, endFreq, dur, type = "sine", vol = 0.25) {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), audioCtx.currentTime + dur);
    gain.gain.setValueAtTime(vol, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  }
  const sfx = {
    finger: () => { playTone(520, 140, 0.12, "triangle", 0.3); },
    melonPoke: () => { playTone(260, 95, 0.14, "triangle", 0.32); playTone(540, 180, 0.09, "sine", 0.22); },
    melonPop: () => { playTone(320, 75, 0.24, "sawtooth", 0.38); playTone(760, 200, 0.16, "sine", 0.24); },
    fist: () => { playTone(140, 38, 0.28, "sawtooth", 0.4); },
    whoosh: () => { playTone(260, 110, 0.14, "sine", 0.1); },
    shatter: () => { playTone(240, 45, 0.32, "square", 0.35); playTone(110, 30, 0.35, "sawtooth", 0.3); },
    rebar: () => { playTone(620, 980, 0.18, "triangle", 0.28); playTone(440, 880, 0.25, "sine", 0.22); },
    rebarBend: () => {
      playTone(130, 85, 0.35, "sawtooth", 0.28);
      setTimeout(() => playTone(210, 140, 0.25, "triangle", 0.26), 180);
      setTimeout(() => playTone(380, 260, 0.18, "square", 0.2), 420);
    },
    pull: () => { playTone(95, 65, 0.14, "sawtooth", 0.18); },
    hit: () => { playTone(180, 60, 0.15, "square", 0.25); },
    victory: () => {
      [523, 659, 784, 1046].forEach((f, i) => {
        setTimeout(() => playTone(f, f * 1.02, 0.25, "triangle", 0.24), i * 110);
      });
    }
  };

  // --- "Abi, abi, abi!", Rebar Bending & Door Smash Real Audio Players ---
  let customAbiAudio = null;
  let customRebarAudio = null;
  let customDoorHitAudio = null;
  let customDoorBreakAudio = null;
  (async () => {
    for (const fname of ["abi.mp3", "abi.wav"]) {
      try {
        const res = await fetch(fname, { method: "HEAD" });
        if (res.ok) {
          customAbiAudio = new Audio(fname);
          customAbiAudio.preload = "auto";
          break;
        }
      } catch (_) { }
    }
    const clips = [
      ["rebar.mp3", a => { customRebarAudio = a; }],
      ["door_hit.mp3", a => { customDoorHitAudio = a; }],
      ["door_break.mp3", a => { customDoorBreakAudio = a; }]
    ];
    for (const [fname, assign] of clips) {
      try {
        const res = await fetch(fname, { method: "HEAD" });
        if (res.ok) {
          const aud = new Audio(fname);
          aud.preload = "auto";
          assign(aud);
        }
      } catch (_) { }
    }
  })();

  function playRebarAudio() {
    if (customRebarAudio) {
      const clone = customRebarAudio.cloneNode();
      clone.volume = 0.95;
      clone.play().catch(() => { });
      return;
    }
    sfx.rebarBend();
  }

  function playDoorHitAudio() {
    if (customDoorHitAudio) {
      const clone = customDoorHitAudio.cloneNode();
      clone.volume = 0.95;
      clone.play().catch(() => { });
      return;
    }
    sfx.hit();
  }

  function playDoorBreakAudio() {
    if (customDoorBreakAudio) {
      const clone = customDoorBreakAudio.cloneNode();
      clone.volume = 1.0;
      clone.play().catch(() => { });
      return;
    }
    sfx.shatter();
  }

  function playAbiVoice() {
    if (customAbiAudio) {
      const clone = customAbiAudio.cloneNode();
      clone.volume = 0.9;
      clone.play().catch(() => { });
      return;
    }
    if ("speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utter = new SpeechSynthesisUtterance("Abi, abi, abi!");
      utter.lang = "tr-TR";
      utter.pitch = 0.62; // Deep strongman voice
      utter.rate = 1.45;
      utter.volume = 1.0;
      window.speechSynthesis.speak(utter);
    }
  }

  // --- High-Res 1024x1024 GTA-Style PBR Face & Bump Maps (Sculpted Strongman Likeness) ---
  function makeElminHeadMaps() {
    const size = 1024;
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    const ctx = c.getContext("2d");

    const bc = document.createElement("canvas");
    bc.width = size; bc.height = size;
    const bctx = bc.getContext("2d");

    // Base skin tone
    const skinGrad = ctx.createRadialGradient(512, 420, 60, 512, 512, 540);
    skinGrad.addColorStop(0, "#e1a580");
    skinGrad.addColorStop(0.55, "#d2936d");
    skinGrad.addColorStop(1, "#b87954");
    ctx.fillStyle = skinGrad;
    ctx.fillRect(0, 0, size, size);

    // Base neutral bump
    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, size, size);

    // Bald scalp subtle specular / warm crown
    const scalp = ctx.createRadialGradient(512, 190, 20, 512, 210, 240);
    scalp.addColorStop(0, "rgba(255, 226, 204, 0.45)");
    scalp.addColorStop(1, "rgba(210, 147, 109, 0)");
    ctx.fillStyle = scalp;
    ctx.fillRect(0, 0, size, 420);

    // Forehead creases (3 horizontal lines + vertical brow furrow)
    ctx.strokeStyle = "rgba(115, 60, 35, 0.25)";
    bctx.strokeStyle = "#525252";
    [255, 290, 325].forEach((y, idx) => {
      ctx.lineWidth = 3;
      bctx.lineWidth = 5;
      ctx.beginPath();
      ctx.moveTo(395 + idx * 10, y);
      ctx.quadraticCurveTo(512, y - 10, 629 - idx * 10, y);
      ctx.stroke();

      bctx.beginPath();
      bctx.moveTo(395 + idx * 10, y);
      bctx.quadraticCurveTo(512, y - 10, 629 - idx * 10, y);
      bctx.stroke();
    });

    // Furrowed glabella lines between eyebrows
    [496, 528].forEach(x => {
      ctx.lineWidth = 4;
      ctx.beginPath(); ctx.moveTo(x, 345); ctx.lineTo(x, 392); ctx.stroke();
      bctx.lineWidth = 6;
      bctx.beginPath(); bctx.moveTo(x, 345); bctx.lineTo(x, 392); bctx.stroke();
    });

    // Orbital socket shading & under-eye bags (strongman intensity)
    [418, 606].forEach(ex => {
      const eyeShade = ctx.createRadialGradient(ex, 438, 12, ex, 438, 56);
      eyeShade.addColorStop(0, "rgba(75, 36, 18, 0.45)");
      eyeShade.addColorStop(1, "rgba(75, 36, 18, 0)");
      ctx.fillStyle = eyeShade;
      ctx.beginPath(); ctx.ellipse(ex, 438, 60, 38, 0, 0, Math.PI * 2); ctx.fill();
    });

    // Nasolabial folds (nose-to-mouth creases seen in all 3 photos)
    ctx.strokeStyle = "rgba(105, 52, 28, 0.34)";
    ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(462, 525); ctx.quadraticCurveTo(426, 575, 424, 622); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(562, 525); ctx.quadraticCurveTo(598, 575, 600, 622); ctx.stroke();

    // Cheekbone highlights
    [358, 666].forEach(cx => {
      const cg = ctx.createRadialGradient(cx, 505, 10, cx, 505, 65);
      cg.addColorStop(0, "rgba(245, 195, 165, 0.3)");
      cg.addColorStop(1, "rgba(245, 195, 165, 0)");
      ctx.fillStyle = cg;
      ctx.beginPath(); ctx.arc(cx, 505, 65, 0, Math.PI * 2); ctx.fill();
    });

    // Short Salt-and-Pepper Stubble Beard & Mustache (crisp individual strokes)
    // Subtle dark base shadow under jaw
    const jawShadow = ctx.createLinearGradient(0, 560, 0, 860);
    jawShadow.addColorStop(0, "rgba(35, 28, 25, 0)");
    jawShadow.addColorStop(0.35, "rgba(35, 28, 25, 0.35)");
    jawShadow.addColorStop(1, "rgba(28, 22, 20, 0.55)");
    ctx.fillStyle = jawShadow;
    ctx.beginPath();
    ctx.moveTo(310, 520);
    ctx.quadraticCurveTo(400, 610, 512, 605);
    ctx.quadraticCurveTo(624, 610, 714, 520);
    ctx.lineTo(745, 860);
    ctx.lineTo(279, 860);
    ctx.closePath();
    ctx.fill();

    // Deterministic pseudo-random stubble hairs for crisp GTA-style texture
    let seed = 1337;
    function rand() { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }

    for (let i = 0; i < 3200; i++) {
      const rx = 310 + rand() * 404;
      const ry = 530 + rand() * 290;
      const dx = (rx - 512) / 202;
      // Follow jawline curve
      const minY = 545 + (1 - dx * dx) * 55;
      // Leave clean gap around nostrils/upper cheeks, and slightly lighter around mouth
      if (ry < minY) continue;
      if (Math.abs(rx - 512) < 52 && ry > 610 && ry < 648) continue; // lips

      const isGray = rand() < 0.34;
      ctx.strokeStyle = isGray ? "rgba(185, 180, 175, 0.65)" : "rgba(28, 23, 21, 0.72)";
      ctx.lineWidth = 1.6;
      const len = 4 + rand() * 5;
      const ang = Math.PI / 2 + (rand() - 0.5) * 0.45;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + Math.cos(ang) * len, ry + Math.sin(ang) * len);
      ctx.stroke();

      bctx.strokeStyle = "#b5b5b5";
      bctx.lineWidth = 2;
      bctx.beginPath();
      bctx.moveTo(rx, ry);
      bctx.lineTo(rx + Math.cos(ang) * len, ry + Math.sin(ang) * len);
      bctx.stroke();
    }

    // Mustache stubble (denser above upper lip)
    for (let i = 0; i < 420; i++) {
      const rx = 448 + rand() * 128;
      const ry = 582 + rand() * 26;
      ctx.strokeStyle = rand() < 0.25 ? "rgba(170,165,160,0.65)" : "rgba(26,22,20,0.8)";
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.moveTo(rx, ry);
      ctx.lineTo(rx + (rx < 512 ? -2 : 2), ry + 5);
      ctx.stroke();
    }

    // Realistic Lips
    ctx.fillStyle = "#a66052";
    ctx.beginPath();
    ctx.moveTo(462, 624);
    ctx.quadraticCurveTo(512, 613, 562, 624);
    ctx.quadraticCurveTo(512, 644, 462, 624);
    ctx.fill();
    ctx.strokeStyle = "rgba(65, 25, 20, 0.6)";
    ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(464, 625); ctx.lineTo(560, 625); ctx.stroke();

    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const bumpMap = new THREE.CanvasTexture(bc);
    return { map, bumpMap };
  }

  function makeEyeTexture() {
    const c = document.createElement("canvas");
    c.width = 128; c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#f4f0eb";
    ctx.fillRect(0, 0, 128, 128);
    // Iris centered at UV (0.5, 0.5)
    ctx.fillStyle = "#321f13";
    ctx.beginPath(); ctx.arc(64, 64, 24, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#0b0908";
    ctx.beginPath(); ctx.arc(64, 64, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.beginPath(); ctx.arc(57, 57, 4.5, 0, Math.PI * 2); ctx.fill();
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeWatermelonTexture() {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 128;
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#2b7a2b";
    ctx.fillRect(0, 0, 256, 128);
    ctx.fillStyle = "#144514";
    for (let x = 0; x < 256; x += 24) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.quadraticCurveTo(x + 8, 64, x, 128);
      ctx.lineTo(x + 11, 128);
      ctx.quadraticCurveTo(x + 19, 64, x + 11, 0);
      ctx.fill();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeRustyRebarTexture() {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    const ctx = c.getContext("2d");

    // Dark oxidized steel base
    ctx.fillStyle = "#3c3531";
    ctx.fillRect(0, 0, 256, 256);

    // Rusty patches (orange-brown / dark rust)
    let s = 42;
    function rnd() { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }
    for (let i = 0; i < 180; i++) {
      const x = rnd() * 256;
      const y = rnd() * 256;
      const r = 4 + rnd() * 18;
      ctx.fillStyle = rnd() < 0.55 ? "rgba(138, 60, 22, 0.55)" : "rgba(92, 42, 18, 0.65)";
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }

    // Diagonal construction rebar ribs
    ctx.strokeStyle = "rgba(30, 22, 18, 0.7)";
    ctx.lineWidth = 4;
    for (let y = -64; y < 320; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y + 48); ctx.stroke();
    }
    ctx.strokeStyle = "rgba(165, 84, 38, 0.45)";
    ctx.lineWidth = 2;
    for (let y = -62; y < 320; y += 16) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(256, y + 48); ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  function makeGridTexture(base, line) {
    const c = document.createElement("canvas");
    c.width = 256; c.height = 256;
    const ctx = c.getContext("2d");
    ctx.fillStyle = base;
    ctx.fillRect(0, 0, 256, 256);
    ctx.strokeStyle = line;
    ctx.lineWidth = 4;
    for (let i = 0; i <= 256; i += 64) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(256, i); ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  // --- Three.js Setup ---
  const canvas = document.getElementById("game-canvas");
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, window.innerWidth / window.innerHeight, 0.1, 200);
  scene.add(camera);

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  // Lights
  const hemiLight = new THREE.HemisphereLight(0xffffff, 0x3a3a4a, 0.85);
  scene.add(hemiLight);
  const dirLight = new THREE.DirectionalLight(0xfff2dc, 1.35);
  dirLight.position.set(18, 32, 20);
  dirLight.castShadow = true;
  dirLight.shadow.mapSize.set(2048, 2048);
  dirLight.shadow.camera.near = 2;
  dirLight.shadow.camera.far = 95;
  const d = 32;
  dirLight.shadow.camera.left = -d;
  dirLight.shadow.camera.right = d;
  dirLight.shadow.camera.top = d;
  dirLight.shadow.camera.bottom = -d;
  scene.add(dirLight);

  // Shared Textures & Materials
  const elminHeadMaps = makeElminHeadMaps();
  const eyeTex = makeEyeTexture();
  const melonTex = makeWatermelonTexture();
  const rustyRebarTex = makeRustyRebarTexture();
  const rustyRebarMat = new THREE.MeshStandardMaterial({
    map: rustyRebarTex,
    roughness: 0.78,
    metalness: 0.52
  });

  // --- Game State ---
  let gameState = "menu"; // menu | playing | paused | victory | gameover
  let cameraMode = "3p"; // "3p" | "1p"
  let fpYaw = Math.PI; // Facing -Z initially
  let fpPitch = -0.1;
  let worldGroup = new THREE.Group();
  scene.add(worldGroup);

  const keys = {};
  let player = null;
  let enemies = [];
  let melons = [];
  let doors = [];
  let concretes = [];
  let rebarPickups = [];
  let droppedRebars = [];
  let particles = [];
  let shockwaves = [];
  let truckObj = null;
  let towRope = null;
  let missionProgress = {};
  let score = 0;
  let shakeTime = 0;
  let calloutTimer = null;

  // --- Build Elmin Mehdiyev 3D Character (Matches Reference Photo: Bald, 145 KG Heavy-Set Build) ---
  function buildElminModel() {
    const root = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd59a77, roughness: 0.58 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: 0x23262d, roughness: 0.75 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x15171c, roughness: 0.85 });
    const bootMat = new THREE.MeshStandardMaterial({ color: 0x0f0f12, roughness: 0.9 });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xf1f3f5 });

    // Legs (heavy-set dark track pants)
    const legGeo = new THREE.CylinderGeometry(0.34, 0.27, 1.35, 14);
    const leftLeg = new THREE.Mesh(legGeo, pantsMat);
    leftLeg.position.set(-0.46, 0.75, 0);
    leftLeg.castShadow = true;
    const rightLeg = new THREE.Mesh(legGeo, pantsMat);
    rightLeg.position.set(0.46, 0.75, 0);
    rightLeg.castShadow = true;

    const bootGeo = new THREE.BoxGeometry(0.56, 0.3, 0.72);
    const lBoot = new THREE.Mesh(bootGeo, bootMat);
    lBoot.position.set(0, -0.62, 0.08);
    leftLeg.add(lBoot);
    const rBoot = new THREE.Mesh(bootGeo, bootMat);
    rBoot.position.set(0, -0.62, 0.08);
    rightLeg.add(rBoot);
    root.add(leftLeg, rightLeg);

    // Massive Heavy-Set Strongman Torso (matching photo's broad chest + solid midsection)
    const torso = new THREE.Group();
    torso.position.set(0, 2.25, 0);

    const chest = new THREE.Mesh(new THREE.CylinderGeometry(1.02, 0.98, 1.6, 18), shirtMat);
    chest.scale.set(1.18, 1, 0.82);
    chest.castShadow = true;
    torso.add(chest);

    // Heavy Trapezius slope
    const traps = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.86, 0.4, 16), shirtMat);
    traps.scale.set(1.22, 1, 0.8);
    traps.position.set(0, 0.85, 0);
    traps.castShadow = true;
    torso.add(traps);

    // Small white athletic emblem on left chest (matching photo)
    const chestLogo = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.07, 0.04), whiteMat);
    chestLogo.position.set(0.44, 0.36, 0.82);
    chestLogo.rotation.z = 0.22;
    torso.add(chestLogo);

    // Thick Strongman Neck (matching 90° & 180° turnaround: short, thick, forward-set)
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.46, 0.3, 16), skinMat);
    neck.position.set(0, 0.94, 0.06);
    torso.add(neck);

    // Sculpted GTA-Style 3D Head (forward-set like 90° side profile)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.36, 0.14);

    const headGeo = new THREE.SphereGeometry(0.49, 48, 36);
    // Rotate geometry so UV u=0.5 faces +Z before sculpting vertices!
    headGeo.rotateY(-Math.PI / 2);
    const posAttr = headGeo.attributes.position;
    for (let i = 0; i < posAttr.count; i++) {
      let x = posAttr.getX(i);
      let y = posAttr.getY(i);
      let z = posAttr.getZ(i);

      // Base strongman cranium proportions
      y *= 1.1;
      x *= 1.02;

      // Wide, heavy strongman jaw & cheeks in lower half
      if (y < 0.05 && z > -0.1) {
        const jawFactor = Math.min(1, (-y + 0.05) / 0.45);
        x *= 1 + jawFactor * 0.12;
        if (z > 0.1) z += jawFactor * 0.035;
      }

      // Slightly flatter forehead & cranium sides
      if (y > 0.15) {
        x *= 0.96;
      }

      // Front face anatomical sculpting (+Z)
      if (z > 0.18) {
        // Heavy furrowed brow ridge
        const browDist = Math.hypot((Math.abs(x) - 0.12) * 1.1, (y - 0.14) * 2.2);
        if (browDist < 0.22) {
          z += (1 - browDist / 0.22) * 0.038;
        }

        // Recessed orbital eye sockets
        const eyeDist = Math.hypot((Math.abs(x) - 0.145) * 1.4, (y - 0.055) * 1.9);
        if (eyeDist < 0.14) {
          z -= (1 - eyeDist / 0.14) * 0.042;
        }

        // Cheekbones
        const cheekDist = Math.hypot((Math.abs(x) - 0.22) * 1.2, (y + 0.04) * 1.5);
        if (cheekDist < 0.18) {
          z += (1 - cheekDist / 0.18) * 0.028;
        }

        // Broad strongman nose bridge & tip
        const noseDist = Math.hypot(x * 2.4, (y - 0.0) * 1.4);
        if (noseDist < 0.18) {
          const nosePull = Math.pow(1 - noseDist / 0.18, 1.3);
          z += nosePull * 0.088;
          if (y < 0.01) x *= 1.08; // slightly wider nostrils/tip
        }

        // Chin & lower lip fullness
        const chinDist = Math.hypot(x * 1.5, (y + 0.3) * 1.8);
        if (chinDist < 0.18) {
          z += (1 - chinDist / 0.18) * 0.032;
        }
      }

      posAttr.setXYZ(i, x, y, z);
    }
    headGeo.computeVertexNormals();

    const skullMat = new THREE.MeshStandardMaterial({
      map: elminHeadMaps.map,
      bumpMap: elminHeadMaps.bumpMap,
      bumpScale: 0.012,
      roughness: 0.46,
      metalness: 0.04
    });
    const skull = new THREE.Mesh(headGeo, skullMat);
    skull.castShadow = true;
    headGroup.add(skull);

    // Glossy 3D Eyeballs seated inside the sculpted eye sockets
    const eyeGeo = new THREE.SphereGeometry(0.062, 16, 14);
    eyeGeo.rotateY(-Math.PI / 2);
    const eyeMat = new THREE.MeshStandardMaterial({ map: eyeTex, roughness: 0.12, metalness: 0.05 });
    const lEye = new THREE.Mesh(eyeGeo, eyeMat);
    lEye.position.set(-0.145, 0.058, 0.415);
    const rEye = new THREE.Mesh(eyeGeo, eyeMat);
    rEye.position.set(0.145, 0.058, 0.415);
    headGroup.add(lEye, rEye);

    // Sculpted 3D Furrowed Eyebrows (dark, thick, intense)
    const browMat = new THREE.MeshStandardMaterial({ color: 0x1b1614, roughness: 0.85 });
    const browGeo = new THREE.BoxGeometry(0.15, 0.034, 0.045);
    const lBrow = new THREE.Mesh(browGeo, browMat);
    lBrow.position.set(-0.14, 0.135, 0.455);
    lBrow.rotation.z = -0.13;
    lBrow.rotation.y = -0.18;
    const rBrow = new THREE.Mesh(browGeo, browMat);
    rBrow.position.set(0.14, 0.135, 0.455);
    rBrow.rotation.z = 0.13;
    rBrow.rotation.y = 0.18;
    headGroup.add(lBrow, rBrow);

    // Sculpted 3D Ears
    const earGeo = new THREE.SphereGeometry(0.095, 12, 12);
    earGeo.scale(0.38, 1.0, 0.65);
    const lEar = new THREE.Mesh(earGeo, skinMat);
    lEar.position.set(-0.48, -0.02, -0.02);
    const rEar = new THREE.Mesh(earGeo, skinMat);
    rEar.position.set(0.48, -0.02, -0.02);
    headGroup.add(lEar, rEar);

    torso.add(headGroup);

    // Massive Thick Arms & Forearms with Visible 5-Finger Hands
    function makeArm(side) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 1.28, 0.58, 0);

      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.36, 14, 12), shirtMat);
      shoulder.position.set(0, -0.06, 0);
      shoulder.castShadow = true;
      armPivot.add(shoulder);

      const bicep = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.25, 0.56, 14), skinMat);
      bicep.position.set(0, -0.45, 0);
      bicep.castShadow = true;
      armPivot.add(bicep);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.2, 0.58, 14), skinMat);
      forearm.position.set(0, -0.94, 0.05);
      forearm.castShadow = true;
      armPivot.add(forearm);

      // Articulated Strongman Hand: Wrist + Sculpted Palm + Knuckles + 2-Joint Fingers
      const handGroup = new THREE.Group();
      handGroup.position.set(0, -1.22, 0.08);

      const wrist = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.17, 0.1, 12), skinMat);
      wrist.position.y = 0.08;
      handGroup.add(wrist);

      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.22, 0.2), skinMat);
      palm.castShadow = true;
      handGroup.add(palm);

      // Knuckle ridge & thumb muscle mound
      const knuckleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 0.31, 10), skinMat);
      knuckleBar.rotation.z = Math.PI / 2;
      knuckleBar.position.set(0, -0.1, 0.03);
      handGroup.add(knuckleBar);

      const innerDir = -side;
      const thumbMound = new THREE.Mesh(new THREE.SphereGeometry(0.085, 10, 8), skinMat);
      thumbMound.scale.set(0.85, 1.1, 0.9);
      thumbMound.position.set(innerDir * 0.13, -0.02, 0.05);
      handGroup.add(thumbMound);

      const fingerMat = new THREE.MeshStandardMaterial({ color: 0xc98b66, roughness: 0.56 });
      const nailMat = new THREE.MeshStandardMaterial({ color: 0xe6baa0, roughness: 0.35 });

      // 2-joint Thumb
      const thumbBase = new THREE.Group();
      thumbBase.position.set(innerDir * 0.17, -0.03, 0.07);
      thumbBase.rotation.set(0.55, 0, innerDir * -0.5);
      const tSeg1 = new THREE.Mesh(new THREE.CylinderGeometry(0.038, 0.042, 0.1, 8), fingerMat);
      tSeg1.position.y = -0.05;
      const tSeg2 = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.037, 0.09, 8), fingerMat);
      tSeg2.position.set(0, -0.12, 0.025);
      tSeg2.rotation.x = 0.45;
      thumbBase.add(tSeg1, tSeg2);
      handGroup.add(thumbBase);

      // 4 articulated 2-joint fingers (Index, Middle, Ring, Pinky)
      const fingerSpecs = [
        { x: innerDir * 0.11, len1: 0.13, len2: 0.11, rad: 0.036, name: "index" },
        { x: innerDir * 0.036, len1: 0.145, len2: 0.12, rad: 0.038, name: "middle" },
        { x: -innerDir * 0.036, len1: 0.135, len2: 0.11, rad: 0.036, name: "ring" },
        { x: -innerDir * 0.11, len1: 0.11, len2: 0.09, rad: 0.031, name: "pinky" }
      ];
      const fingers = {};
      fingerSpecs.forEach(spec => {
        const fPivot = new THREE.Group();
        fPivot.position.set(spec.x, -0.11, 0.04);

        const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(spec.rad * 0.92, spec.rad, spec.len1, 8), fingerMat);
        seg1.position.y = -spec.len1 * 0.5;
        seg1.castShadow = true;
        fPivot.add(seg1);

        const midJoint = new THREE.Group();
        midJoint.position.y = -spec.len1;
        const knuckle = new THREE.Mesh(new THREE.SphereGeometry(spec.rad * 0.95, 8, 8), fingerMat);
        midJoint.add(knuckle);

        const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(spec.rad * 0.8, spec.rad * 0.9, spec.len2, 8), fingerMat);
        seg2.position.y = -spec.len2 * 0.5;
        seg2.castShadow = true;
        midJoint.add(seg2);

        const tip = new THREE.Mesh(new THREE.SphereGeometry(spec.rad * 0.8, 8, 8), nailMat);
        tip.position.y = -spec.len2;
        midJoint.add(tip);

        // Curled into fist by default
        fPivot.rotation.x = 0.78;
        midJoint.rotation.x = 0.85;
        fPivot.add(midJoint);
        handGroup.add(fPivot);
        fingers[spec.name] = { pivot: fPivot, midJoint };
      });

      armPivot.add(handGroup);
      return { armPivot, handGroup, fingers };
    }

    // Character faces +Z: -X is character's RIGHT side, +X is character's LEFT side
    const leftArmObj = makeArm(1);
    const rightArmObj = makeArm(-1);
    const leftArm = leftArmObj.armPivot;
    const rightArm = rightArmObj.armPivot;
    const indexFingerObj = rightArmObj.fingers.index;

    // 3D Coiled Rusty Steel Rebar wrapped around Right Forearm + Protruding Tail!
    const rebarArmCoil = new THREE.Group();
    const rebarRings = [];
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.052, 8, 18), rustyRebarMat);
      ring.rotation.x = Math.PI / 2 + 0.18;
      ring.position.set(0, -0.76 - i * 0.13, 0.05);
      rebarArmCoil.add(ring);
      rebarRings.push(ring);
    }
    // Protruding straight tail of the rebar extending +X (from right forearm across to the left hand!)
    const rebarTailPivot = new THREE.Group();
    rebarTailPivot.position.set(0, -1.02, 0.16);
    const rebarTail = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.0, 10), rustyRebarMat);
    rebarTail.rotation.z = Math.PI / 2;
    rebarTail.position.x = 0.5;
    rebarTailPivot.add(rebarTail);
    rebarArmCoil.add(rebarTailPivot);

    rebarArmCoil.visible = false;
    rightArm.add(rebarArmCoil);

    torso.add(leftArm, rightArm);
    root.add(torso);

    return {
      root, torso, leftLeg, rightLeg, leftArm, rightArm,
      rebarArmCoil, rebarRings, rebarTailPivot, indexFingerObj
    };
  }

  // --- First-Person Arms Rig (attached to Camera) ---
  function buildFirstPersonRig() {
    const fpRoot = new THREE.Group();
    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd5966c, roughness: 0.58 });
    const fingerMat = new THREE.MeshStandardMaterial({ color: 0xc98b66, roughness: 0.56 });
    const nailMat = new THREE.MeshStandardMaterial({ color: 0xe6baa0, roughness: 0.35 });

    function makeFpArm(side) {
      const arm = new THREE.Group();
      arm.position.set(side * 0.42, -0.34, -0.58);
      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.14, 0.68, 14), skinMat);
      forearm.rotation.x = Math.PI / 2 - 0.2;
      arm.add(forearm);

      // Articulated First-Person Hand: Wrist + Palm + Knuckles + 2-Joint Fingers
      const hand = new THREE.Group();
      hand.position.set(0, 0.07, -0.34);

      const palm = new THREE.Mesh(new THREE.BoxGeometry(0.21, 0.14, 0.16), skinMat);
      hand.add(palm);

      const knuckleBar = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.2, 10), skinMat);
      knuckleBar.rotation.z = Math.PI / 2;
      knuckleBar.position.set(0, 0.02, -0.075);
      hand.add(knuckleBar);

      const innerDir = -side;
      const thumb = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.028, 0.13, 8), fingerMat);
      thumb.position.set(innerDir * 0.11, 0.01, -0.02);
      thumb.rotation.set(-0.65, 0, innerDir * -0.55);
      hand.add(thumb);

      const fingers = {};
      [
        { x: innerDir * 0.072, len1: 0.085, len2: 0.075, rad: 0.023, name: "index" },
        { x: innerDir * 0.024, len1: 0.095, len2: 0.08, rad: 0.024, name: "middle" },
        { x: -innerDir * 0.024, len1: 0.088, len2: 0.075, rad: 0.023, name: "ring" },
        { x: -innerDir * 0.072, len1: 0.072, len2: 0.06, rad: 0.02, name: "pinky" }
      ].forEach(spec => {
        const fp = new THREE.Group();
        fp.position.set(spec.x, 0.015, -0.075);

        const seg1 = new THREE.Mesh(new THREE.CylinderGeometry(spec.rad * 0.92, spec.rad, spec.len1, 8), fingerMat);
        seg1.rotation.x = Math.PI / 2;
        seg1.position.z = -spec.len1 * 0.5;
        fp.add(seg1);

        const mid = new THREE.Group();
        mid.position.z = -spec.len1;
        const kn = new THREE.Mesh(new THREE.SphereGeometry(spec.rad * 0.95, 8, 8), fingerMat);
        mid.add(kn);

        const seg2 = new THREE.Mesh(new THREE.CylinderGeometry(spec.rad * 0.8, spec.rad * 0.9, spec.len2, 8), fingerMat);
        seg2.rotation.x = Math.PI / 2;
        seg2.position.z = -spec.len2 * 0.5;
        mid.add(seg2);

        const tip = new THREE.Mesh(new THREE.SphereGeometry(spec.rad * 0.8, 8, 8), nailMat);
        tip.position.z = -spec.len2;
        mid.add(tip);

        fp.rotation.x = -0.85;
        mid.rotation.x = -0.9;
        fp.add(mid);
        hand.add(fp);
        fingers[spec.name] = { pivot: fp, midJoint: mid };
      });

      arm.add(hand);
      return { arm, fingers };
    }

    const fpLeftObj = makeFpArm(-1);
    const fpRightObj = makeFpArm(1);
    const leftArm = fpLeftObj.arm;
    const rightArm = fpRightObj.arm;
    const fpIndexFingerObj = fpRightObj.fingers.index;

    const fpRebarCoil = new THREE.Group();
    const fpRebarRings = [];
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.145, 0.028, 8, 18), rustyRebarMat);
      ring.position.set(0, -0.02 + i * 0.025, -0.08 - i * 0.07);
      fpRebarCoil.add(ring);
      fpRebarRings.push(ring);
    }
    const fpRebarTailPivot = new THREE.Group();
    fpRebarTailPivot.position.set(0.0, 0.08, -0.34);
    const fpRebarTail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 10), rustyRebarMat);
    fpRebarTail.rotation.z = Math.PI / 2;
    fpRebarTail.position.x = -0.5;
    fpRebarTailPivot.add(fpRebarTail);
    fpRebarCoil.add(fpRebarTailPivot);

    fpRebarCoil.visible = false;
    rightArm.add(fpRebarCoil);

    fpRoot.add(leftArm, rightArm);
    fpRoot.visible = false;
    camera.add(fpRoot);
    return { root: fpRoot, leftArm, rightArm, fpIndexFingerObj, fpRebarCoil, fpRebarRings, fpRebarTailPivot };
  }
  const fpRig = buildFirstPersonRig();

  // --- Enemy Builder ---
  function buildEnemy(type, pos) {
    const g = new THREE.Group();
    const isBoss = type === "boss";
    const scale = isBoss ? 1.32 : 0.92;
    const shirtColor = isBoss ? 0xb5179e : (type === "guard" ? 0x2b2d42 : 0xd90429);

    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.1 * scale, 1.3 * scale, 0.7 * scale),
      new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.7 })
    );
    body.position.y = 1.55 * scale;
    body.castShadow = true;

    const head = new THREE.Mesh(
      new THREE.BoxGeometry(0.58 * scale, 0.62 * scale, 0.58 * scale),
      new THREE.MeshStandardMaterial({ color: 0xe0ac69, roughness: 0.7 })
    );
    head.position.y = 2.55 * scale;
    head.castShadow = true;

    const legs = new THREE.Mesh(
      new THREE.BoxGeometry(0.9 * scale, 0.95 * scale, 0.5 * scale),
      new THREE.MeshStandardMaterial({ color: 0x1d1e22, roughness: 0.85 })
    );
    legs.position.y = 0.48 * scale;
    legs.castShadow = true;

    g.add(body, head, legs);
    g.position.copy(pos);
    worldGroup.add(g);

    const maxHp = isBoss ? 160 : 50;
    return {
      mesh: g,
      type,
      isBoss,
      hp: maxHp,
      maxHp,
      speed: isBoss ? 3.8 : 4.4,
      atkCd: 0,
      stun: 0,
      vel: new THREE.Vector3()
    };
  }

  // --- Interactive Objects ---
  function spawnWatermelon(pos) {
    const g = new THREE.Group();
    // Wooden crate underneath
    const crate = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.9, 1.2),
      new THREE.MeshStandardMaterial({ color: 0x8d5b2d, roughness: 0.9 })
    );
    crate.position.y = 0.45;
    crate.castShadow = true;
    crate.receiveShadow = true;

    const melonGroup = new THREE.Group();
    melonGroup.position.y = 1.42;

    const melon = new THREE.Mesh(
      new THREE.SphereGeometry(0.52, 22, 16),
      new THREE.MeshStandardMaterial({ map: melonTex, roughness: 0.35 })
    );
    melon.scale.set(1.0, 1.18, 1.0);
    melon.castShadow = true;
    melonGroup.add(melon);

    g.add(crate, melonGroup);
    g.position.copy(pos);
    worldGroup.add(g);
    melons.push({
      group: g,
      melonGroup,
      melon,
      pos: pos.clone(),
      hits: 0,
      maxHits: 3,
      wobble: 0,
      broken: false
    });
  }

  function addWatermelonHole(m, strikerPos, hitIndex) {
    // Compute direction from melon center toward Elmin, plus slight offset per hit so all 3 holes are distinct
    const dir = strikerPos.clone().sub(m.pos);
    dir.y = 0;
    if (dir.lengthSq() < 0.001) dir.set(0, 0, 1);
    dir.normalize();

    const angleOffset = (hitIndex - 1) * 0.48;
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), angleOffset);

    const holeGroup = new THREE.Group();

    // Deep glossy dark-crimson flesh cavity embedded into the melon
    const deepFlesh = new THREE.Mesh(
      new THREE.CylinderGeometry(0.11, 0.055, 0.18, 12),
      new THREE.MeshStandardMaterial({ color: 0x59020a, roughness: 0.15, metalness: 0.05 })
    );
    deepFlesh.rotation.x = Math.PI / 2;
    deepFlesh.position.z = -0.05;
    holeGroup.add(deepFlesh);

    // Wet bright-red inner pulp & 3 tiny black watermelon seeds
    const pulp = new THREE.Mesh(
      new THREE.SphereGeometry(0.085, 10, 8),
      new THREE.MeshStandardMaterial({ color: 0xc9182b, roughness: 0.18 })
    );
    pulp.scale.set(1.1, 1.1, 0.45);
    pulp.position.z = -0.02;
    holeGroup.add(pulp);

    const seedMat = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.3 });
    for (let s = 0; s < 3; s++) {
      const seed = new THREE.Mesh(new THREE.SphereGeometry(0.014, 6, 6), seedMat);
      seed.scale.set(0.7, 1.3, 0.5);
      seed.position.set((s - 1) * 0.035, (s % 2 === 0 ? 0.025 : -0.025), 0.015);
      holeGroup.add(seed);
    }

    // Jagged torn rind & pale-green inner-rind chunks around the rim
    const innerRindMat = new THREE.MeshStandardMaterial({ color: 0xd8f3dc, roughness: 0.65 });
    const outerRindMat = new THREE.MeshStandardMaterial({ color: 0x1b5e20, roughness: 0.55 });
    for (let i = 0; i < 6; i++) {
      const ang = (i / 6) * Math.PI * 2 + hitIndex * 0.5;
      const chunk = new THREE.Mesh(
        new THREE.BoxGeometry(0.065, 0.04, 0.05),
        i % 2 === 0 ? innerRindMat : outerRindMat
      );
      chunk.position.set(Math.cos(ang) * 0.115, Math.sin(ang) * 0.115, 0.01);
      chunk.rotation.z = ang;
      chunk.rotation.x = 0.35;
      holeGroup.add(chunk);
    }

    // Thin dark crack lines radiating out on the green skin
    const crackMat = new THREE.MeshBasicMaterial({ color: 0x0d2b0d });
    for (let c = 0; c < 3; c++) {
      const ang = c * 2.1 + hitIndex;
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.018, 0.18, 0.02), crackMat);
      crack.position.set(Math.cos(ang) * 0.15, Math.sin(ang) * 0.15, 0.005);
      crack.rotation.z = ang + Math.PI / 2;
      holeGroup.add(crack);
    }

    // Dripping red juice streak running down below the hole
    const dripMat = new THREE.MeshStandardMaterial({ color: 0xd90429, roughness: 0.15 });
    const drip = new THREE.Mesh(new THREE.BoxGeometry(0.028, 0.16, 0.02), dripMat);
    drip.position.set(0.01, -0.16, 0.005);
    holeGroup.add(drip);

    // Place embedded into the ellipsoid surface of the watermelon
    const heightOffsets = [0.14, -0.12, 0.02];
    const yOff = heightOffsets[hitIndex % 3];
    holeGroup.position.set(dir.x * 0.47, yOff, dir.z * 0.47);
    holeGroup.lookAt(dir.x * 2, yOff, dir.z * 2);
    m.melonGroup.add(holeGroup);
  }

  function spawnDoor(pos, rotY = 0) {
    const g = new THREE.Group();
    const frameMat = new THREE.MeshStandardMaterial({ color: 0x4a4e69, metalness: 0.4, roughness: 0.6 });
    const woodMat = new THREE.MeshStandardMaterial({ color: 0x7f4f24, roughness: 0.85 });

    const leftPost = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.6, 0.5), frameMat);
    leftPost.position.set(-1.6, 1.8, 0);
    const rightPost = new THREE.Mesh(new THREE.BoxGeometry(0.4, 3.6, 0.5), frameMat);
    rightPost.position.set(1.6, 1.8, 0);
    const topPost = new THREE.Mesh(new THREE.BoxGeometry(3.6, 0.4, 0.5), frameMat);
    topPost.position.set(0, 3.6, 0);

    const panelGroup = new THREE.Group();
    const doorPanel = new THREE.Mesh(new THREE.BoxGeometry(2.8, 3.4, 0.28), woodMat);
    doorPanel.position.set(0, 1.7, 0);
    doorPanel.castShadow = true;

    const lock = new THREE.Mesh(
      new THREE.BoxGeometry(0.45, 0.45, 0.38),
      new THREE.MeshStandardMaterial({ color: 0xffc43d, metalness: 0.7, roughness: 0.3 })
    );
    lock.position.set(0.8, 1.6, 0);
    doorPanel.add(lock);
    panelGroup.add(doorPanel);

    g.add(leftPost, rightPost, topPost, panelGroup);
    g.position.copy(pos);
    g.rotation.y = rotY;
    worldGroup.add(g);
    doors.push({
      group: g,
      panelGroup,
      panel: doorPanel,
      pos: pos.clone(),
      hits: 0,
      maxHits: 3,
      wobble: 0,
      broken: false
    });
  }

  function addDoorCrackHole(d, hitIndex) {
    // Cracked hole in the center of the door (visible from both front & back)
    const crackGroup = new THREE.Group();
    const holeMat = new THREE.MeshBasicMaterial({ color: 0x160c06 });
    const splinterMat = new THREE.MeshStandardMaterial({ color: 0xa47148, roughness: 0.9 });

    const holeW = 0.42 + hitIndex * 0.16;
    const holeH = 0.48 + hitIndex * 0.18;
    const holeCore = new THREE.Mesh(new THREE.BoxGeometry(holeW, holeH, 0.33), holeMat);
    crackGroup.add(holeCore);

    // Radiating crack lines around the hole
    for (let i = 0; i < 6; i++) {
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.65 + hitIndex * 0.22, 0.31), holeMat);
      crack.rotation.z = (i * Math.PI) / 3 + hitIndex * 0.35;
      crackGroup.add(crack);
    }

    // Splintered wood shards sticking out of the edges
    for (let i = 0; i < 4; i++) {
      const shard = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.36), splinterMat);
      const ang = (i * Math.PI) / 2 + 0.4;
      shard.position.set(Math.cos(ang) * (holeW * 0.55), Math.sin(ang) * (holeH * 0.55), 0);
      shard.rotation.z = ang;
      crackGroup.add(shard);
    }

    const offsetX = hitIndex === 0 ? -0.18 : 0.22;
    const offsetY = hitIndex === 0 ? 1.75 : 1.48;
    crackGroup.position.set(offsetX, offsetY, 0);
    d.panelGroup.add(crackGroup);
  }

  function spawnConcrete(pos) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color: 0x7c828d, roughness: 0.95 });
    for (let i = 0; i < 3; i++) {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 0.45, 1.0), mat);
      slab.position.y = 0.25 + i * 0.48;
      slab.rotation.y = (i % 2 === 0 ? 0.04 : -0.04);
      slab.castShadow = true;
      slab.receiveShadow = true;
      g.add(slab);
    }
    g.position.copy(pos);
    worldGroup.add(g);
    concretes.push({ group: g, pos: pos.clone(), hits: 0, maxHits: 2, wobble: 0, broken: false });
  }

  function addConcreteCracks(c) {
    const crackMat = new THREE.MeshBasicMaterial({ color: 0x1e2024 });
    for (let i = 0; i < 3; i++) {
      const crack = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.46, 1.06), crackMat);
      crack.position.set((i - 1) * 0.22, 0.25 + i * 0.48, 0);
      crack.rotation.z = (i % 2 === 0 ? 0.35 : -0.4);
      c.group.add(crack);
    }
    const centerHole = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.32, 1.08), crackMat);
    centerHole.position.set(0, 1.22, 0);
    c.group.add(centerHole);
  }

  function spawnRebarPickup(pos) {
    const g = new THREE.Group();
    for (let i = 0; i < 3; i++) {
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.065, 0.065, 1.65, 8), rustyRebarMat);
      rod.rotation.z = Math.PI / 2;
      rod.position.set(0, 0.7 + i * 0.14, (i - 1) * 0.12);
      rod.castShadow = true;
      g.add(rod);
    }
    // Subtle ground indicator ring so rusty rebar is easy to spot
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.75, 0.9, 24),
      new THREE.MeshBasicMaterial({ color: 0xffc43d, side: THREE.DoubleSide, transparent: true, opacity: 0.55 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.06;
    g.add(ring);

    g.position.copy(pos);
    worldGroup.add(g);
    rebarPickups.push({ group: g, pos: pos.clone(), collected: false });
  }

  function spawnHeavyTruck(pos) {
    const g = new THREE.Group();
    const cabMat = new THREE.MeshStandardMaterial({ color: 0xd62828, roughness: 0.5 });
    const trailerMat = new THREE.MeshStandardMaterial({ color: 0xe5e5e5, roughness: 0.65 });
    const wheelMat = new THREE.MeshStandardMaterial({ color: 0x1a1a1a, roughness: 0.9 });

    const trailer = new THREE.Mesh(new THREE.BoxGeometry(5.6, 3.1, 2.8), trailerMat);
    trailer.position.set(-1.4, 2.0, 0);
    trailer.castShadow = true;

    const cab = new THREE.Mesh(new THREE.BoxGeometry(2.4, 2.4, 2.7), cabMat);
    cab.position.set(2.7, 1.65, 0);
    cab.castShadow = true;

    const windshield = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 1.0, 2.2),
      new THREE.MeshStandardMaterial({ color: 0x48cae4, roughness: 0.2, metalness: 0.5 })
    );
    windshield.position.set(3.9, 2.05, 0);

    const wheelGeo = new THREE.CylinderGeometry(0.55, 0.55, 0.45, 16);
    wheelGeo.rotateX(Math.PI / 2);
    [[-3.2, 1.3], [-3.2, -1.3], [-0.4, 1.3], [-0.4, -1.3], [2.8, 1.3], [2.8, -1.3]].forEach(([wx, wz]) => {
      const w = new THREE.Mesh(wheelGeo, wheelMat);
      w.position.set(wx, 0.55, wz);
      g.add(w);
    });

    g.add(trailer, cab, windshield);
    g.position.copy(pos);
    worldGroup.add(g);

    // Tow Rope visual
    const ropeGeo = new THREE.CylinderGeometry(0.06, 0.06, 1, 8);
    ropeGeo.rotateX(Math.PI / 2);
    towRope = new THREE.Mesh(ropeGeo, new THREE.MeshStandardMaterial({ color: 0xffc43d }));
    towRope.visible = false;
    worldGroup.add(towRope);

    return { group: g, startX: pos.x, progress: 0, pulled: false };
  }

  function spawnDroppedBentRebar(pos, fwd) {
    const g = new THREE.Group();
    for (let i = 0; i < 4; i++) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.25, 0.05, 8, 18), rustyRebarMat);
      ring.rotation.x = Math.PI / 2 + 0.12;
      ring.position.y = i * 0.11;
      ring.castShadow = true;
      g.add(ring);
    }
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.55, 8), rustyRebarMat);
    tail.rotation.z = Math.PI / 2;
    tail.position.set(0.38, 0.2, 0);
    tail.castShadow = true;
    g.add(tail);

    const startPos = pos.clone().add(new THREE.Vector3(0, 2.0, 0)).addScaledVector(fwd, 0.9);
    g.position.copy(startPos);
    worldGroup.add(g);
    droppedRebars.push({
      mesh: g,
      vel: new THREE.Vector3(fwd.x * 2.2, 1.5, fwd.z * 2.2),
      rotVel: (Math.random() - 0.5) * 6,
      landed: false
    });
  }

  // --- Particle & Shockwave FX ---
  function spawnBurst(pos, color, count = 16, speed = 7) {
    const geo = new THREE.BoxGeometry(0.22, 0.22, 0.22);
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.6 });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(pos);
      m.position.y += 0.5;
      worldGroup.add(m);
      particles.push({
        mesh: m,
        vel: new THREE.Vector3(
          (Math.random() - 0.5) * speed * 2,
          Math.random() * speed + 2,
          (Math.random() - 0.5) * speed * 2
        ),
        life: 0.7 + Math.random() * 0.4
      });
    }
  }

  function spawnShockwave(pos, color = 0xffc43d) {
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.3, 0.65, 24),
      new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(pos.x, 0.12, pos.z);
    worldGroup.add(ring);
    shockwaves.push({ mesh: ring, life: 0.35, maxLife: 0.35 });
  }

  // --- Callout & HUD ---
  function showCallout(text) {
    const el = document.getElementById("callout");
    el.textContent = text;
    el.classList.add("show");
    clearTimeout(calloutTimer);
    calloutTimer = setTimeout(() => el.classList.remove("show"), 1300);
  }

  function updateHUD() {
    if (!player) return;
    const t = I18N[currentLang];
    document.getElementById("hud-hp-lbl").textContent = t.hpLabel;
    document.getElementById("hud-rebar-lbl").textContent = t.rebarLabel;
    document.getElementById("hud-score-lbl").textContent = t.scoreLabel;
    document.getElementById("hud-score-val").textContent = score;
    document.getElementById("btn-cam").textContent = cameraMode === "1p" ? t.cam1p : t.cam3p;
    document.getElementById("btn-pause").textContent = t.pauseBtn;

    document.getElementById("lbl-pc-finger").textContent = t.btnFinger;
    document.getElementById("lbl-pc-fist").textContent = t.btnFist;
    document.getElementById("lbl-pc-rebar").textContent = t.btnRebar;
    document.getElementById("lbl-pc-pull").textContent = t.btnPull;

    document.getElementById("lbl-mob-finger").textContent = t.btnFinger.replace(/\s*\[.*\]/, "");
    document.getElementById("lbl-mob-fist").textContent = t.btnFist.replace(/\s*\[.*\]/, "");
    document.getElementById("lbl-mob-rebar").textContent = t.btnRebar.replace(/\s*\[.*\]/, "");
    document.getElementById("lbl-mob-pull").textContent = t.btnPull.replace(/\s*\[.*\]/, "");

    const hpPct = Math.max(0, (player.hp / player.maxHp) * 100);
    document.getElementById("hud-hp-bar").style.width = hpPct + "%";
    document.getElementById("hud-hp-val").textContent = Math.ceil(player.hp);

    const rebarPct = Math.min(100, (player.rebarCharges / 3) * 100);
    document.getElementById("hud-rebar-bar").style.width = rebarPct + "%";
    document.getElementById("hud-rebar-val").textContent = player.rebarCharges;

    const pill = document.getElementById("rebar-active-pill");
    pill.textContent = t.rebarActive;
    pill.classList.toggle("hidden", player.rebarTimer <= 0);

    const m = t.missions[selectedMissionIdx];
    document.getElementById("hud-mission-title").textContent = `${t.missionLabel} ${m.id}: ${m.title}`;

    const objEl = document.getElementById("hud-objectives");
    objEl.innerHTML = "";
    const rows = [];
    if (selectedMissionIdx === 0) {
      rows.push([m.objMelons, `${missionProgress.melons}/${missionProgress.melonsTotal}`, missionProgress.melons >= missionProgress.melonsTotal]);
      rows.push([m.objDoors, `${missionProgress.doors}/${missionProgress.doorsTotal}`, missionProgress.doors >= missionProgress.doorsTotal]);
    } else if (selectedMissionIdx === 1) {
      rows.push([m.objRebars, `${missionProgress.rebarsUsed}/1`, missionProgress.rebarsUsed >= 1]);
      rows.push([m.objConcrete, `${missionProgress.concretes}/${missionProgress.concretesTotal}`, missionProgress.concretes >= missionProgress.concretesTotal]);
    } else {
      rows.push([m.objConcrete, `${missionProgress.concretes}/${missionProgress.concretesTotal}`, missionProgress.concretes >= missionProgress.concretesTotal]);
      rows.push([m.objTruck, `${Math.floor(truckObj ? truckObj.progress : 0)}%`, truckObj && truckObj.pulled]);
    }
    rows.forEach(([label, count, done]) => {
      const div = document.createElement("div");
      div.className = "obj-item" + (done ? " done" : "");
      div.innerHTML = `<span>${done ? "✓ " : "• "}${label}</span><b>${count}</b>`;
      objEl.appendChild(div);
    });
  }

  // --- Load Mission ---
  function loadMission(idx) {
    selectedMissionIdx = idx;
    scene.remove(worldGroup);
    worldGroup = new THREE.Group();
    scene.add(worldGroup);

    enemies = [];
    melons = [];
    doors = [];
    concretes = [];
    rebarPickups = [];
    droppedRebars = [];
    particles = [];
    shockwaves = [];
    truckObj = null;
    towRope = null;

    // Sky & Ground per mission
    const groundColors = [
      ["#5b4f41", "#463c30", 0x8ecae6], // Bazaar
      ["#4a4e54", "#35383d", 0xb8c4cc], // Construction
      ["#2b303a", "#1f232b", 0xf4a261]  // Freight Sunset
    ];
    const [gBase, gLine, skyCol] = groundColors[idx];
    scene.background = new THREE.Color(skyCol);
    scene.fog = new THREE.Fog(skyCol, 28, 72);

    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(70, 70),
      new THREE.MeshStandardMaterial({ map: makeGridTexture(gBase, gLine), roughness: 0.9 })
    );
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    worldGroup.add(ground);

    // Arena Boundary Walls (subtle low curbs)
    const wallMat = new THREE.MeshStandardMaterial({ color: 0x2b2d42, roughness: 0.85 });
    [
      [0, -24, 52, 1.5], [0, 24, 52, 1.5], [-26, 0, 1.5, 48], [26, 0, 1.5, 48]
    ].forEach(([x, z, w, d]) => {
      const wall = new THREE.Mesh(new THREE.BoxGeometry(w, 1.4, d), wallMat);
      wall.position.set(x, 0.7, z);
      wall.receiveShadow = true;
      worldGroup.add(wall);
    });

    // Spawn Player (Elmin Mehdiyev)
    const model = buildElminModel();
    model.root.position.set(0, 0, 14);
    model.root.rotation.y = Math.PI;
    worldGroup.add(model.root);
    fpYaw = Math.PI;
    fpPitch = -0.1;
    player = {
      ...model,
      hp: 120, maxHp: 120,
      speed: 8.2,
      rebarCharges: idx === 0 ? 1 : 0,
      rebarTimer: 0,
      rebarAnimTimer: 0,
      attackTimer: 0,
      attackType: null,
      fingerCd: 0,
      fistCd: 0,
      walkPhase: 0
    };
    syncCameraModeVisuals();

    if (idx === 0) {
      // MISSION 1: Bazaar & Neighborhood
      // Decorative Market Stalls
      [-12, 12].forEach(x => {
        const stall = new THREE.Mesh(new THREE.BoxGeometry(4, 2.6, 2.5), new THREE.MeshStandardMaterial({ color: 0xe76f51 }));
        stall.position.set(x, 1.3, -14);
        stall.castShadow = true;
        worldGroup.add(stall);
      });
      [[-6, 6], [6, 6], [-9, -2], [9, -2], [0, -10]].forEach(([x, z]) => spawnWatermelon(new THREE.Vector3(x, 0, z)));
      spawnDoor(new THREE.Vector3(-4, 0, 0));
      spawnDoor(new THREE.Vector3(4, 0, -6));
      missionProgress = {
        melons: 0, melonsTotal: 5,
        doors: 0, doorsTotal: 2
      };
    } else if (idx === 1) {
      // MISSION 2: Construction Site
      [[-10, 8], [10, 2], [0, -6]].forEach(([x, z]) => spawnRebarPickup(new THREE.Vector3(x, 0, z)));
      [[-5, 3], [5, 3], [-5, -5], [5, -5]].forEach(([x, z]) => spawnConcrete(new THREE.Vector3(x, 0, z)));
      // Decorative crane pillars
      [[-16, -12], [16, -12]].forEach(([x, z]) => {
        const pillar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 8, 2.2), new THREE.MeshStandardMaterial({ color: 0xfca311 }));
        pillar.position.set(x, 4, z);
        pillar.castShadow = true;
        worldGroup.add(pillar);
      });
      missionProgress = {
        rebarsUsed: 0,
        concretes: 0, concretesTotal: 4
      };
    } else {
      // MISSION 3: Freight Terminal (Smash Barriers + Pull Heavy Truck)
      [[-15, -6], [15, -6], [-15, 6], [15, 6]].forEach(([x, z]) => {
        const cont = new THREE.Mesh(
          new THREE.BoxGeometry(3.2, 3.0, 6.4),
          new THREE.MeshStandardMaterial({ color: x < 0 ? 0x1d3557 : 0x2a9d8f, roughness: 0.7 })
        );
        cont.position.set(x, 1.5, z);
        cont.castShadow = true;
        worldGroup.add(cont);
      });
      spawnRebarPickup(new THREE.Vector3(-7, 0, 8));
      spawnRebarPickup(new THREE.Vector3(7, 0, 8));
      spawnConcrete(new THREE.Vector3(-4, 0, 4));
      spawnConcrete(new THREE.Vector3(4, 0, 4));
      truckObj = spawnHeavyTruck(new THREE.Vector3(0, 0, -2));
      missionProgress = {
        concretes: 0, concretesTotal: 2
      };
    }

    document.getElementById("pull-prompt").classList.add("hidden");
    updateHUD();
  }

  // --- Player Abilities ---
  function getForwardVec() {
    const dir = new THREE.Vector3(0, 0, 1);
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), player.root.rotation.y);
    return dir;
  }

  function doFingerBurst() {
    if (gameState !== "playing" || player.fingerCd > 0) return;
    ensureAudio();
    player.fingerCd = 0.28;
    player.attackTimer = 0.26;
    player.attackType = "finger";
    sfx.finger();
    playAbiVoice();

    const pPos = player.root.position;
    const fwd = getForwardVec();
    const hitCenter = pPos.clone().addScaledVector(fwd, 2.0);
    const dmg = player.rebarTimer > 0 ? 36 : 20;

    // Pierce & Pop Watermelons (3 finger strikes -> 3 visible holes -> burst!)
    melons.forEach(m => {
      if (!m.broken && m.pos.distanceTo(hitCenter) < 2.7) {
        m.hits++;
        m.wobble = 0.45;
        addWatermelonHole(m, pPos, m.hits - 1);
        const burstOrigin = m.pos.clone().add(new THREE.Vector3(0, 1.3, 0));

        if (m.hits < m.maxHits) {
          score += 50;
          sfx.melonPoke();
          spawnBurst(burstOrigin, 0xef233c, 9, 5);
          showCallout(`${I18N[currentLang].calloutMelonHit} (${m.hits}/${m.maxHits})`);
        } else {
          m.broken = true;
          m.melonGroup.visible = false;
          missionProgress.melons++;
          score += 200;
          shakeTime = 0.14;
          sfx.melonPop();
          spawnBurst(burstOrigin, 0xef233c, 26, 9);
          spawnBurst(burstOrigin, 0x2b7a2b, 14, 7);
          spawnBurst(burstOrigin, 0x111111, 8, 6);
          showCallout(I18N[currentLang].calloutMelonBurst);
        }
      }
    });

    // Hit Enemies
    enemies.forEach(e => {
      if (e.hp > 0 && e.mesh.position.distanceTo(hitCenter) < 2.7) {
        damageEnemy(e, dmg, fwd.clone().multiplyScalar(5));
      }
    });
    updateHUD();
  }

  function doHeavyFist() {
    if (gameState !== "playing" || player.fistCd > 0) return;
    ensureAudio();
    player.fistCd = 0.65;
    player.attackTimer = 0.48;
    player.attackType = "fist";

    const pPos = player.root.position;
    const fwd = getForwardVec();
    const hitCenter = pPos.clone().addScaledVector(fwd, 2.3);
    const dmg = player.rebarTimer > 0 ? 68 : 35;

    let hitSomething = false;
    let hitConcrete = false;

    // Smash Doors (3 punches: first 2 create cracked holes in center, 3rd shatters!)
    doors.forEach(d => {
      if (!d.broken && d.pos.distanceTo(hitCenter) < 3.2) {
        hitSomething = true;
        d.hits++;
        d.wobble = 0.35;
        const woodCenter = d.pos.clone().add(new THREE.Vector3(0, 1.6, 0));

        if (d.hits < d.maxHits) {
          addDoorCrackHole(d, d.hits - 1);
          score += 75;
          playDoorHitAudio();
          spawnBurst(woodCenter, 0x7f4f24, 10, 6);
          showCallout(`${I18N[currentLang].calloutDoorHit} (${d.hits}/${d.maxHits})`);
        } else {
          d.broken = true;
          d.panelGroup.visible = false;
          missionProgress.doors++;
          score += 300;
          shakeTime = 0.25;
          playDoorBreakAudio();
          spawnBurst(woodCenter, 0x7f4f24, 30, 11);
          spawnBurst(woodCenter, 0xa47148, 14, 8);
          showCallout(I18N[currentLang].calloutDoor);
        }
      }
    });

    // Shatter Concrete (2 punches: 1st cracks, 2nd shatters with door_break sound!)
    concretes.forEach(c => {
      if (!c.broken && c.pos.distanceTo(hitCenter) < 3.0) {
        hitSomething = true;
        hitConcrete = true;
        c.hits++;
        c.wobble = 0.28;
        const blockCenter = c.pos.clone().add(new THREE.Vector3(0, 0.7, 0));

        if (c.hits < c.maxHits) {
          addConcreteCracks(c);
          score += 75;
          playDoorHitAudio();
          spawnBurst(blockCenter, 0x8d99ae, 10, 6);
          showCallout(`${I18N[currentLang].calloutConcreteHit} (${c.hits}/${c.maxHits})`);
        } else {
          c.broken = true;
          c.group.visible = false;
          missionProgress.concretes++;
          score += 250;
          shakeTime = 0.24;
          playDoorBreakAudio();
          spawnBurst(blockCenter, 0x8d99ae, 28, 10);
          spawnBurst(blockCenter, 0x5c626d, 12, 8);
          showCallout(I18N[currentLang].calloutConcrete);
        }
      }
    });

    if (hitConcrete) {
      player.attackType = "groundFist";
    }
    if (hitSomething) {
      spawnShockwave(hitCenter, player.rebarTimer > 0 ? 0xffc43d : 0xd90429);
    } else {
      sfx.whoosh();
    }
    updateHUD();
  }

  const REBAR_ANIM_DURATION = 5.9;

  function doRebarWrap() {
    if (gameState !== "playing" || player.rebarAnimTimer > 0) return;
    ensureAudio();
    if (player.rebarCharges <= 0) {
      showCallout(I18N[currentLang].calloutNoRebar);
      return;
    }
    player.rebarCharges--;
    player.rebarAnimTimer = REBAR_ANIM_DURATION;
    player.rebarDropped = false;
    player.rebarTimer = 10.0 + REBAR_ANIM_DURATION;
    player.rebarArmCoil.visible = true;
    player.rebarArmCoil.position.set(0, 0, 0);
    player.rebarTailPivot.visible = true;
    player.rebarTailPivot.scale.set(2.8, 1, 1);
    player.rebarRings.forEach(r => { r.visible = false; });
    fpRig.fpRebarCoil.visible = true;
    fpRig.fpRebarCoil.position.set(0, 0, 0);
    fpRig.fpRebarTailPivot.visible = true;
    fpRig.fpRebarTailPivot.scale.set(1.4, 1, 1);
    fpRig.fpRebarRings.forEach(r => { r.visible = false; });
    if (selectedMissionIdx === 1) missionProgress.rebarsUsed++;
    playRebarAudio();
    spawnShockwave(player.root.position, 0xb55428);
    showCallout(I18N[currentLang].calloutRebar);
    updateHUD();
  }

  function doPullAction() {
    if (gameState !== "playing" || !truckObj || truckObj.pulled) return;
    const dist = player.root.position.distanceTo(truckObj.group.position);
    if (dist < 7.5) {
      ensureAudio();
      truckObj.progress = Math.min(100, truckObj.progress + 12);
      truckObj.group.position.x = truckObj.startX - (truckObj.progress / 100) * 10;
      sfx.pull();
      shakeTime = 0.08;
      if (truckObj.progress >= 100) {
        truckObj.pulled = true;
        if (towRope) towRope.visible = false;
        score += 500;
        sfx.victory();
        showCallout(I18N[currentLang].calloutTruck);
      }
      updateHUD();
    }
  }

  function damageEnemy(e, dmg, knockback) {
    e.hp -= dmg;
    e.stun = 0.35;
    e.vel.copy(knockback);
    sfx.hit();
    spawnBurst(e.mesh.position.clone().add(new THREE.Vector3(0, 1.4, 0)), 0xff4d6d, 8, 5);
    if (e.hp <= 0) {
      e.mesh.visible = false;
      score += e.isBoss ? 600 : 120;
      if (selectedMissionIdx < 2) {
        missionProgress.enemies++;
      } else {
        if (e.isBoss) missionProgress.bossDead = true;
        else missionProgress.guards++;
      }
      spawnBurst(e.mesh.position.clone().add(new THREE.Vector3(0, 1.2, 0)), 0xffc43d, 16, 7);
    }
  }

  // --- Check Mission Victory ---
  function checkVictory() {
    if (gameState !== "playing") return;
    let won = false;
    if (selectedMissionIdx === 0) {
      won = missionProgress.melons >= missionProgress.melonsTotal &&
        missionProgress.doors >= missionProgress.doorsTotal;
    } else if (selectedMissionIdx === 1) {
      won = missionProgress.rebarsUsed >= 1 &&
        missionProgress.concretes >= missionProgress.concretesTotal;
    } else {
      won = missionProgress.concretes >= missionProgress.concretesTotal &&
        truckObj && truckObj.pulled;
    }
    if (won) {
      gameState = "victory";
      sfx.victory();
      openModal("victory");
    }
  }

  function syncCameraModeVisuals() {
    const is1p = cameraMode === "1p";
    if (player) player.root.visible = !is1p || gameState === "menu";
    fpRig.root.visible = is1p && gameState === "playing";
    document.getElementById("crosshair").classList.toggle("hidden", !is1p || gameState !== "playing");
    if (!is1p && document.pointerLockElement === canvas) {
      document.exitPointerLock();
    }
  }

  function toggleCameraMode() {
    cameraMode = cameraMode === "3p" ? "1p" : "3p";
    if (cameraMode === "1p" && player) {
      fpYaw = player.root.rotation.y;
      fpPitch = -0.08;
    }
    syncCameraModeVisuals();
    showCallout(cameraMode === "1p" ? I18N[currentLang].calloutCam1p : I18N[currentLang].calloutCam3p);
    updateHUD();
  }

  // --- Input Listeners ---
  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (k === "escape" && (gameState === "playing" || gameState === "paused")) {
      togglePause();
    }
    if (gameState !== "playing") return;
    if (k === "v") toggleCameraMode();
    if (k === "e" || k === "1" || k === "j") doFingerBurst();
    if (k === "2" || k === "k" || k === " ") { e.preventDefault(); doHeavyFist(); }
    if (k === "3" || k === "l") doRebarWrap();
    if (k === "q") doPullAction();
  });
  window.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });

  window.addEventListener("mousemove", (e) => {
    if (gameState === "playing" && cameraMode === "1p" && document.pointerLockElement === canvas) {
      fpYaw -= e.movementX * 0.0024;
      fpPitch = THREE.MathUtils.clamp(fpPitch - e.movementY * 0.002, -0.75, 0.55);
    }
  });

  canvas.addEventListener("mousedown", (e) => {
    if (gameState === "playing" && e.button === 0) {
      if (cameraMode === "1p" && document.pointerLockElement !== canvas) {
        canvas.requestPointerLock();
      }
      doHeavyFist();
    }
  });

  // --- Virtual Joystick & Fullscreen State ---
  const joyVec = { x: 0, y: 0 };
  let joyTouchId = null;
  let lookTouchId = null;
  let lastLookX = 0, lastLookY = 0;

  const joyEl = document.getElementById("touch-joystick");
  const joyKnob = document.getElementById("joystick-knob");
  const JOY_MAX = 40;

  joyEl.addEventListener("touchstart", (e) => {
    e.preventDefault();
    const t = e.changedTouches[0];
    joyTouchId = t.identifier;
    updateJoystick(t);
  }, { passive: false });

  window.addEventListener("touchmove", (e) => {
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) {
        updateJoystick(t);
      } else if (t.identifier === lookTouchId && gameState === "playing" && cameraMode === "1p") {
        const dx = t.clientX - lastLookX;
        const dy = t.clientY - lastLookY;
        lastLookX = t.clientX;
        lastLookY = t.clientY;
        fpYaw -= dx * 0.005;
        fpPitch = THREE.MathUtils.clamp(fpPitch - dy * 0.004, -0.75, 0.55);
      }
    }
  }, { passive: false });

  function resetJoystick(e) {
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) {
        joyTouchId = null;
        joyVec.x = 0; joyVec.y = 0;
        joyKnob.style.transform = "translate(0px, 0px)";
      }
      if (t.identifier === lookTouchId) {
        lookTouchId = null;
      }
    }
  }
  window.addEventListener("touchend", resetJoystick);
  window.addEventListener("touchcancel", resetJoystick);

  function updateJoystick(touch) {
    const rect = joyEl.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = touch.clientX - cx;
    let dy = touch.clientY - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > JOY_MAX) {
      dx = (dx / dist) * JOY_MAX;
      dy = (dy / dist) * JOY_MAX;
    }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    joyVec.x = dx / JOY_MAX;
    joyVec.y = dy / JOY_MAX;
  }

  canvas.addEventListener("touchstart", (e) => {
    if (gameState === "playing" && cameraMode === "1p" && lookTouchId === null) {
      const t = e.changedTouches[0];
      lookTouchId = t.identifier;
      lastLookX = t.clientX;
      lastLookY = t.clientY;
    }
  }, { passive: true });

  function toggleFullscreen() {
    const docEl = document.documentElement;
    if (!document.fullscreenElement && !document.webkitFullscreenElement) {
      if (docEl.requestFullscreen) docEl.requestFullscreen().catch(() => { });
      else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen();
    } else {
      if (document.exitFullscreen) document.exitFullscreen().catch(() => { });
      else if (document.webkitExitFullscreen) document.webkitExitFullscreen();
    }
  }

  function updateFullscreenLabels() {
    const t = I18N[currentLang];
    const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
    const lbl = isFull ? t.exitFullscreenBtn : t.fullscreenBtn;
    const b1 = document.getElementById("btn-fullscreen");
    const b2 = document.getElementById("btn-fullscreen-menu");
    if (b1) b1.textContent = lbl;
    if (b2) b2.textContent = lbl;
  }
  document.addEventListener("fullscreenchange", updateFullscreenLabels);
  document.addEventListener("webkitfullscreenchange", updateFullscreenLabels);
  document.getElementById("btn-fullscreen").addEventListener("click", toggleFullscreen);
  document.getElementById("btn-fullscreen-menu").addEventListener("click", toggleFullscreen);

  function bindActionBtn(id, fn) {
    const el = document.getElementById(id);
    el.addEventListener("touchstart", (e) => { e.preventDefault(); fn(); }, { passive: false });
    el.addEventListener("click", fn);
  }
  bindActionBtn("act-finger", doFingerBurst);
  bindActionBtn("act-fist", doHeavyFist);
  bindActionBtn("act-rebar", doRebarWrap);
  bindActionBtn("act-pull", doPullAction);
  document.getElementById("btn-cam").addEventListener("click", toggleCameraMode);
  document.getElementById("btn-pause").addEventListener("click", togglePause);

  function togglePause() {
    if (gameState === "playing") {
      gameState = "paused";
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      openModal("paused");
    } else if (gameState === "paused") {
      gameState = "playing";
      document.getElementById("modal-overlay").classList.add("hidden");
    }
    syncCameraModeVisuals();
  }

  // --- UI & Language Rendering ---
  function applyTranslations() {
    const t = I18N[currentLang];
    document.getElementById("ui-title").textContent = t.gameTitle;
    document.getElementById("ui-subtitle").textContent = t.gameSubtitle;
    document.getElementById("ui-badge").textContent = t.heroBadge;
    document.getElementById("btn-start").textContent = t.playBtn;
    document.getElementById("ui-ctrl-title").textContent = t.controlsTitle;
    document.getElementById("ui-ctrl-list").innerHTML = `
      <div>• ${t.ctrlMove}</div>
      <div>• ${t.ctrlFinger}</div>
      <div>• ${t.ctrlFist}</div>
      <div>• ${t.ctrlRebar}</div>
      <div>• ${t.ctrlPull}</div>
      <div>• ${t.ctrlCam}</div>
    `;

    const grid = document.getElementById("mission-grid");
    grid.innerHTML = "";
    t.missions.forEach((m, i) => {
      const card = document.createElement("div");
      card.className = "mission-card" + (i === selectedMissionIdx ? " selected" : "");
      card.innerHTML = `
        <div class="mission-num">${t.missionLabel} ${m.id}</div>
        <div class="mission-name">${m.title}</div>
        <div class="mission-desc">${m.desc}</div>
      `;
      card.onclick = () => {
        selectedMissionIdx = i;
        applyTranslations();
      };
      grid.appendChild(card);
    });

    document.querySelectorAll(".lang-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.lang === currentLang);
    });

    updateFullscreenLabels();
    if (player) updateHUD();
  }

  document.querySelectorAll(".lang-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      currentLang = btn.dataset.lang;
      applyTranslations();
    });
  });

  document.getElementById("btn-start").addEventListener("click", () => {
    ensureAudio();
    if (window.matchMedia("(pointer: coarse)").matches && !document.fullscreenElement) {
      const docEl = document.documentElement;
      if (docEl.requestFullscreen) docEl.requestFullscreen().catch(() => { });
      else if (docEl.webkitRequestFullscreen) docEl.webkitRequestFullscreen();
    }
    document.getElementById("menu-overlay").classList.add("hidden");
    document.getElementById("hud").classList.remove("hidden");
    score = 0;
    gameState = "playing";
    loadMission(selectedMissionIdx);
  });

  function openModal(mode) {
    const t = I18N[currentLang];
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    syncCameraModeVisuals();
    const overlay = document.getElementById("modal-overlay");
    const titleEl = document.getElementById("modal-title");
    const descEl = document.getElementById("modal-desc");
    const actionsEl = document.getElementById("modal-actions");
    overlay.classList.remove("hidden");
    actionsEl.innerHTML = "";

    if (mode === "paused") {
      titleEl.textContent = t.pausedTitle;
      descEl.textContent = `${t.scoreLabel}: ${score}`;
      addModalBtn(t.resumeBtn, "btn-primary", () => togglePause());
      addModalBtn(t.restartBtn, "btn-secondary", () => {
        overlay.classList.add("hidden");
        loadMission(selectedMissionIdx);
        gameState = "playing";
      });
      addModalBtn(t.menuBtn, "btn-secondary", returnToMenu);
    } else if (mode === "gameover") {
      titleEl.textContent = t.gameOverTitle;
      descEl.textContent = t.gameOverDesc;
      addModalBtn(t.restartBtn, "btn-primary", () => {
        overlay.classList.add("hidden");
        loadMission(selectedMissionIdx);
        gameState = "playing";
      });
      addModalBtn(t.menuBtn, "btn-secondary", returnToMenu);
    } else if (mode === "victory") {
      const hasNext = selectedMissionIdx < 2;
      titleEl.textContent = hasNext ? t.victoryTitle : t.allClearTitle;
      descEl.textContent = (hasNext ? "" : t.allClearDesc + " ") + `${t.scoreLabel}: ${score}`;
      if (hasNext) {
        addModalBtn(t.nextMissionBtn, "btn-primary", () => {
          overlay.classList.add("hidden");
          loadMission(selectedMissionIdx + 1);
          gameState = "playing";
        });
      }
      addModalBtn(t.menuBtn, "btn-secondary", returnToMenu);
    }
  }

  function addModalBtn(label, cls, fn) {
    const b = document.createElement("button");
    b.className = cls;
    b.textContent = label;
    b.onclick = fn;
    document.getElementById("modal-actions").appendChild(b);
  }

  function returnToMenu() {
    gameState = "menu";
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    syncCameraModeVisuals();
    document.getElementById("modal-overlay").classList.add("hidden");
    document.getElementById("hud").classList.add("hidden");
    document.getElementById("menu-overlay").classList.remove("hidden");
  }

  function setIndexFingerExtended(ext) {
    if (player && player.indexFingerObj) {
      player.indexFingerObj.pivot.rotation.x = ext ? -0.15 : 0.78;
      player.indexFingerObj.midJoint.rotation.x = ext ? 0.0 : 0.85;
    }
    if (fpRig && fpRig.fpIndexFingerObj) {
      fpRig.fpIndexFingerObj.pivot.rotation.x = ext ? 0.05 : -0.85;
      fpRig.fpIndexFingerObj.midJoint.rotation.x = ext ? 0.0 : -0.9;
    }
  }

  // --- Main Loop ---
  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (gameState === "playing" && player) {
      // Cooldowns & timers
      player.fingerCd = Math.max(0, player.fingerCd - dt);
      player.fistCd = Math.max(0, player.fistCd - dt);
      if (player.rebarTimer > 0) {
        player.rebarTimer -= dt;
        if (player.rebarTimer <= 0) {
          player.rebarTimer = 0;
          player.rebarArmCoil.visible = false;
          fpRig.fpRebarCoil.visible = false;
          updateHUD();
        }
      }

      // Movement (3rd-Person vs 1st-Person, Keyboard + Virtual Joystick)
      let mx = 0, mz = 0;
      let moving = false;
      const hasJoy = Math.hypot(joyVec.x, joyVec.y) > 0.12;
      if (cameraMode === "1p") {
        // Keyboard turn fallback in 1P mode
        if (keys["arrowleft"]) fpYaw += 2.2 * dt;
        if (keys["arrowright"]) fpYaw -= 2.2 * dt;

        let fwdInput = 0, strafeInput = 0;
        if (keys["w"] || keys["arrowup"]) fwdInput += 1;
        if (keys["s"] || keys["arrowdown"]) fwdInput -= 1;
        if (keys["a"]) strafeInput -= 1;
        if (keys["d"]) strafeInput += 1;
        if (hasJoy) {
          fwdInput -= joyVec.y;
          strafeInput += joyVec.x;
        }

        if (Math.hypot(fwdInput, strafeInput) > 0.05) {
          const sinY = Math.sin(fpYaw);
          const cosY = Math.cos(fpYaw);
          mx = fwdInput * sinY - strafeInput * cosY;
          mz = fwdInput * cosY + strafeInput * sinY;
          moving = true;
        }
        player.root.rotation.y = fpYaw;
      } else {
        if (keys["w"] || keys["arrowup"]) mz -= 1;
        if (keys["s"] || keys["arrowdown"]) mz += 1;
        if (keys["a"] || keys["arrowleft"]) mx -= 1;
        if (keys["d"] || keys["arrowright"]) mx += 1;
        if (hasJoy) {
          mx += joyVec.x;
          mz += joyVec.y;
        }
        moving = Math.hypot(mx, mz) > 0.05;
      }

      if (moving) {
        const len = Math.hypot(mx, mz);
        mx /= len; mz /= len;
        player.root.position.x = THREE.MathUtils.clamp(player.root.position.x + mx * player.speed * dt, -23, 23);
        player.root.position.z = THREE.MathUtils.clamp(player.root.position.z + mz * player.speed * dt, -21, 21);
        if (cameraMode === "3p") {
          player.root.rotation.y = Math.atan2(mx, mz);
        }
        player.walkPhase += dt * 11;
        player.leftLeg.rotation.x = Math.sin(player.walkPhase) * 0.55;
        player.rightLeg.rotation.x = -Math.sin(player.walkPhase) * 0.55;
      } else {
        player.leftLeg.rotation.x *= 0.85;
        player.rightLeg.rotation.x *= 0.85;
      }

      // Arm attack / rebar bend / walk animations (3P + 1P)
      if (player.rebarAnimTimer > 0) {
        player.rebarAnimTimer = Math.max(0, player.rebarAnimTimer - dt);
        const prog = 1 - player.rebarAnimTimer / REBAR_ANIM_DURATION; // 0 -> 1 over 5.9s
        setIndexFingerExtended(false);

        if (prog < 0.22) {
          // Stage 1: Hold long straight rebar out in front — right forearm on one end, left hand holding the other end!
          const k = prog / 0.22;
          const tremor = Math.sin(prog * 140) * 0.025 * k;
          player.rebarArmCoil.visible = true;
          player.rebarArmCoil.position.set(0, 0, 0);
          player.rebarRings.forEach(r => { r.visible = false; });
          player.rebarTailPivot.visible = true;
          player.rebarTailPivot.scale.set(2.8, 1, 1);
          player.rebarTailPivot.rotation.set(0, 0, tremor * 1.5);

          // Both arms extended forward (+Z) so rebar sits clearly in front of body between both hands
          player.rightArm.rotation.set(-1.42, 0, 0.05);
          player.leftArm.rotation.set(-1.42, 0, -0.05);
          player.torso.rotation.set(0.1 * k, 0, tremor * 1.5);
          player.root.position.y = -0.06 * k;

          fpRig.fpRebarCoil.visible = true;
          fpRig.fpRebarCoil.position.set(0, 0, 0);
          fpRig.fpRebarRings.forEach(r => { r.visible = false; });
          fpRig.fpRebarTailPivot.scale.set(1.4, 1, 1);
          fpRig.rightArm.position.set(0.45, -0.28 + tremor, -0.66);
          fpRig.rightArm.rotation.set(0.12, 0.15, 0.1);
          fpRig.leftArm.position.set(-0.48, -0.28 + tremor, -0.68);
        } else if (prog < 0.82) {
          // Stage 2: Wrap rebar continuously starting from right forearm; left hand guides the shortening end!
          const k = (prog - 0.22) / 0.60;
          const strain = Math.sin(prog * 150) * 0.02;
          const orbit = k * Math.PI * 8;

          player.rebarArmCoil.visible = true;
          player.rebarArmCoil.position.set(0, 0, 0);
          const ringsToShow = Math.min(4, Math.floor(k * 4.2) + 1);
          player.rebarRings.forEach((r, idx) => { r.visible = idx < ringsToShow; });

          // Long protruding straight tail shrinks from 2.8 -> 0.55 as it wraps onto the right forearm
          const tailLen = 2.8 - k * 2.25;
          player.rebarTailPivot.visible = true;
          player.rebarTailPivot.scale.set(tailLen, 1, 1);
          player.rebarTailPivot.rotation.set(0, Math.sin(orbit) * 0.2, -0.1 * k);

          player.rightArm.rotation.set(-1.38, 0.1, 0.22);
          player.leftArm.rotation.set(-1.4 + Math.sin(orbit) * 0.2, 0, -0.05 - k * 0.55 + Math.cos(orbit) * 0.2);
          player.torso.rotation.set(0.16, 0.12, strain);
          player.root.position.y = -0.1;

          fpRig.fpRebarCoil.visible = true;
          fpRig.fpRebarCoil.position.set(0, 0, 0);
          fpRig.fpRebarRings.forEach((r, idx) => { r.visible = idx < ringsToShow; });
          fpRig.fpRebarTailPivot.scale.set(1.4 - k * 1.0, 1, 1);
          fpRig.rightArm.position.set(0.28, -0.26 + strain, -0.66);
          fpRig.rightArm.rotation.set(0.15, 0.28, 0.2);
          fpRig.leftArm.position.set(-0.48 + k * 0.34 + Math.cos(orbit) * 0.12, -0.26 + Math.sin(orbit) * 0.1, -0.7);
        } else {
          // Stage 3: Slide the bent rebar coil off the forearm and toss/drop it onto the ground!
          const k = (prog - 0.82) / 0.18;
          player.root.position.y = -0.1 * (1 - k);
          player.torso.rotation.set(0.18 * (1 - k), 0.16 * (1 - k), 0);

          // Pull coil down off the forearm toward the fist
          player.rebarArmCoil.position.set(0, -0.55 * k, 0.08 * k);
          fpRig.fpRebarCoil.position.set(0, -0.15 * k, -0.35 * k);

          player.rightArm.rotation.set(-1.18 + k * 0.6, 0.25 * (1 - k), 0.52 * (1 - k));
          player.leftArm.rotation.set(-1.2 + k * 0.8, 0, -0.22 * (1 - k));
          fpRig.rightArm.position.set(0.16 + 0.24 * k, -0.26 - 0.08 * k, -0.66 + 0.08 * k);
          fpRig.rightArm.rotation.set(0.15 * (1 - k), 0.35 * (1 - k), 0.25 * (1 - k));
          fpRig.leftArm.position.set(-0.2 - 0.2 * k, -0.26 - 0.08 * k, -0.7 + 0.12 * k);

          if (k >= 0.55 && !player.rebarDropped) {
            player.rebarDropped = true;
            player.rebarArmCoil.visible = false;
            fpRig.fpRebarCoil.visible = false;
            spawnDroppedBentRebar(player.root.position, getForwardVec());
            sfx.rebar();
          }
        }
      } else if (player.attackTimer > 0) {
        player.root.position.y = 0;
        player.torso.rotation.x = 0;
        player.attackTimer -= dt;
        if (player.attackType === "finger") {
          player.rightArm.rotation.set(-1.55, 0, 0);
          player.leftArm.rotation.set(0.25, 0, 0);
          setIndexFingerExtended(true); // Extend index finger straight out!
          fpRig.rightArm.position.set(0.32, -0.22, -0.88);
          fpRig.leftArm.position.set(-0.42, -0.36, -0.58);
        } else if (player.attackType === "groundFist") {
          setIndexFingerExtended(false);
          // 3-phase Top-to-Bottom Overhead Right-Fist Concrete Slam!
          const p = 1 - player.attackTimer / 0.48; // 0 -> 1
          if (p < 0.32) {
            // Phase 1: Raise right fist high above head, lean torso back
            const k = p / 0.32;
            player.rightArm.rotation.set(-2.95 * k, 0, -0.15 * k);
            player.leftArm.rotation.set(-0.65 * k, 0, 0.25 * k);
            player.torso.rotation.set(-0.18 * k, -0.15 * k, 0);
            player.root.position.y = 0.05 * k;
            fpRig.rightArm.position.set(0.36, -0.34 + 0.52 * k, -0.58 + 0.12 * k);
            fpRig.rightArm.rotation.set(0.45 * k, 0, -0.15 * k);
            fpRig.leftArm.position.set(-0.42, -0.38, -0.54);
          } else if (p < 0.62) {
            // Phase 2: Explosive downward slam onto concrete blocks!
            const k = (p - 0.32) / 0.30;
            const slam = Math.sin(k * Math.PI * 0.5);
            player.rightArm.rotation.set(-2.95 + 2.45 * slam, 0, -0.15 + 0.32 * slam);
            player.leftArm.rotation.set(-0.65 + 0.2 * slam, 0, 0.25);
            player.torso.rotation.set(-0.18 + 0.62 * slam, -0.15 + 0.35 * slam, 0);
            player.root.position.y = 0.05 - 0.24 * slam;
            fpRig.rightArm.position.set(0.36 - 0.14 * slam, 0.18 - 0.72 * slam, -0.46 - 0.48 * slam);
            fpRig.rightArm.rotation.set(0.45 - 1.15 * slam, 0.18 * slam, -0.15 + 0.3 * slam);
            fpRig.leftArm.position.set(-0.44, -0.42, -0.52);
          } else {
            // Phase 3: Recover to standing stance
            const k = (p - 0.62) / 0.38;
            player.rightArm.rotation.set(-0.5 * (1 - k), 0, 0.17 * (1 - k));
            player.leftArm.rotation.set(-0.45 * (1 - k), 0, 0.25 * (1 - k));
            player.torso.rotation.set(0.44 * (1 - k), 0.2 * (1 - k), 0);
            player.root.position.y = -0.19 * (1 - k);
            fpRig.rightArm.position.set(0.22 + 0.2 * k, -0.54 + 0.2 * k, -0.94 + 0.36 * k);
            fpRig.rightArm.rotation.set(-0.7 * (1 - k), 0.18 * (1 - k), 0.15 * (1 - k));
            fpRig.leftArm.position.set(-0.42, -0.34, -0.58);
          }
        } else {
          setIndexFingerExtended(false);
          // 3-phase Right-Handed Strongman Power Punch: Wind-up -> Explosive Strike -> Recovery
          const p = 1 - player.attackTimer / 0.48; // 0 -> 1
          if (p < 0.25) {
            // Phase 1: Pull right shoulder & fist back, twist torso right
            const k = p / 0.25;
            player.rightArm.rotation.set(0.75 * k, 0, -0.28 * k);
            player.leftArm.rotation.set(-0.95 * k, 0, 0.35 * k);
            player.torso.rotation.set(-0.08 * k, -0.52 * k, 0);
            fpRig.rightArm.position.set(0.42 + 0.16 * k, -0.34 - 0.06 * k, -0.58 + 0.18 * k);
            fpRig.rightArm.rotation.set(0, 0, -0.25 * k);
            fpRig.leftArm.position.set(-0.42, -0.38, -0.54);
          } else if (p < 0.58) {
            // Phase 2: Explosive forward lunge & torso snap
            const k = (p - 0.25) / 0.33;
            const snap = Math.sin(k * Math.PI * 0.5);
            player.rightArm.rotation.set(0.75 - 2.52 * snap, 0, -0.28 + 0.52 * snap);
            player.leftArm.rotation.set(-0.95 + 0.55 * snap, 0, 0.35);
            player.torso.rotation.set(0.22 * snap, -0.52 + 1.15 * snap, 0);
            fpRig.rightArm.position.set(0.58 - 0.38 * snap, -0.4 + 0.24 * snap, -0.4 - 0.72 * snap);
            fpRig.rightArm.rotation.set(-0.18 * snap, 0.32 * snap, -0.25 + 0.45 * snap);
            fpRig.leftArm.position.set(-0.44, -0.4, -0.52);
          } else {
            // Phase 3: Smooth follow-through & recovery to stance
            const k = (p - 0.58) / 0.42;
            player.rightArm.rotation.set(-1.77 * (1 - k), 0, 0.24 * (1 - k));
            player.leftArm.rotation.set(-0.4 * (1 - k), 0, 0.35 * (1 - k));
            player.torso.rotation.set(0.22 * (1 - k), 0.63 * (1 - k), 0);
            fpRig.rightArm.position.set(0.2 + 0.22 * k, -0.16 - 0.18 * k, -1.12 + 0.54 * k);
            fpRig.rightArm.rotation.set(-0.18 * (1 - k), 0.32 * (1 - k), 0.2 * (1 - k));
            fpRig.leftArm.position.set(-0.42, -0.34, -0.58);
          }
        }
      } else {
        player.root.position.y = 0;
        setIndexFingerExtended(false);
        player.torso.rotation.set(0, player.torso.rotation.y * 0.85, 0);
        player.leftArm.rotation.set(moving ? -Math.sin(player.walkPhase) * 0.45 : 0, 0, 0);
        player.rightArm.rotation.set(moving ? Math.sin(player.walkPhase) * 0.45 : 0, 0, 0);

        const bob = moving ? Math.sin(player.walkPhase) * 0.035 : Math.sin(now * 0.003) * 0.01;
        fpRig.leftArm.position.set(-0.42, -0.34 + bob, -0.58);
        fpRig.rightArm.position.set(0.42, -0.34 - bob, -0.58);
        fpRig.rightArm.rotation.set(0, 0, 0);
      }

      // Door shudder wobble after punch
      doors.forEach(d => {
        if (!d.broken && d.wobble > 0) {
          d.wobble = Math.max(0, d.wobble - dt);
          d.panelGroup.rotation.x = Math.sin(d.wobble * 48) * 0.1 * (d.wobble / 0.35);
        } else if (!d.broken) {
          d.panelGroup.rotation.x = 0;
        }
      });

      // Concrete shudder wobble after punch
      concretes.forEach(c => {
        if (!c.broken && c.wobble > 0) {
          c.wobble = Math.max(0, c.wobble - dt);
          c.group.rotation.z = Math.sin(c.wobble * 50) * 0.08 * (c.wobble / 0.28);
        } else if (!c.broken) {
          c.group.rotation.z = 0;
        }
      });

      // Watermelon wobble animation after finger strike
      melons.forEach(m => {
        if (!m.broken && m.wobble > 0) {
          m.wobble = Math.max(0, m.wobble - dt);
          m.melonGroup.rotation.z = Math.sin(m.wobble * 42) * 0.22 * (m.wobble / 0.45);
          m.melonGroup.rotation.x = Math.cos(m.wobble * 36) * 0.16 * (m.wobble / 0.45);
        } else if (!m.broken) {
          m.melonGroup.rotation.set(0, 0, 0);
        }
      });

      // Rebar Pickup collision
      rebarPickups.forEach(r => {
        if (!r.collected) {
          r.group.rotation.y += dt * 2;
          if (r.pos.distanceTo(player.root.position) < 2.0) {
            r.collected = true;
            r.group.visible = false;
            player.rebarCharges = Math.min(3, player.rebarCharges + 1);
            score += 100;
            sfx.rebar();
            updateHUD();
          }
        }
      });

      // Truck Pull prompt & Tow Rope
      if (truckObj && !truckObj.pulled) {
        const dist = player.root.position.distanceTo(truckObj.group.position);
        const prompt = document.getElementById("pull-prompt");
        if (dist < 7.5) {
          prompt.textContent = I18N[currentLang].pullPrompt;
          prompt.classList.remove("hidden");
          if (towRope) {
            towRope.visible = true;
            const pA = player.root.position.clone().add(new THREE.Vector3(0, 1.5, 0));
            const pB = truckObj.group.position.clone().add(new THREE.Vector3(0, 1.2, 0));
            towRope.position.copy(pA).lerp(pB, 0.5);
            towRope.scale.set(1, 1, pA.distanceTo(pB));
            towRope.lookAt(pB);
          }
        } else {
          prompt.classList.add("hidden");
          if (towRope) towRope.visible = false;
        }
      } else {
        document.getElementById("pull-prompt").classList.add("hidden");
      }

      // Enemies AI
      enemies.forEach(e => {
        if (e.hp <= 0) return;
        if (e.stun > 0) {
          e.stun -= dt;
          e.mesh.position.addScaledVector(e.vel, dt);
          e.vel.multiplyScalar(0.88);
          return;
        }
        e.atkCd = Math.max(0, e.atkCd - dt);
        const toPlayer = player.root.position.clone().sub(e.mesh.position);
        const dist = toPlayer.length();
        if (dist > 1.8) {
          toPlayer.normalize();
          e.mesh.position.addScaledVector(toPlayer, e.speed * dt);
          e.mesh.rotation.y = Math.atan2(toPlayer.x, toPlayer.z);
        } else if (e.atkCd <= 0) {
          e.atkCd = e.isBoss ? 1.0 : 1.3;
          const rawDmg = e.isBoss ? 14 : 7;
          const finalDmg = player.rebarTimer > 0 ? rawDmg * 0.4 : rawDmg;
          player.hp -= finalDmg;
          sfx.hit();
          updateHUD();
          if (player.hp <= 0) {
            player.hp = 0;
            gameState = "gameover";
            openModal("gameover");
          }
        }
      });

      // Dropped bent rebar physics (falls to ground and bounces once)
      droppedRebars.forEach(dr => {
        if (dr.landed) return;
        dr.vel.y -= 18 * dt;
        dr.mesh.position.addScaledVector(dr.vel, dt);
        dr.mesh.rotation.z += dr.rotVel * dt;
        if (dr.mesh.position.y <= 0.18) {
          dr.mesh.position.y = 0.18;
          if (Math.abs(dr.vel.y) > 2.2) {
            dr.vel.y = -dr.vel.y * 0.32;
            dr.vel.x *= 0.5;
            dr.vel.z *= 0.5;
            sfx.rebar();
          } else {
            dr.landed = true;
            dr.mesh.rotation.z = Math.PI / 2;
          }
        }
      });

      // Particles & Shockwaves
      for (let i = particles.length - 1; i >= 0; i--) {
        const p = particles[i];
        p.life -= dt;
        p.vel.y -= 18 * dt;
        p.mesh.position.addScaledVector(p.vel, dt);
        p.mesh.rotation.x += dt * 6;
        if (p.life <= 0) {
          worldGroup.remove(p.mesh);
          particles.splice(i, 1);
        }
      }
      for (let i = shockwaves.length - 1; i >= 0; i--) {
        const s = shockwaves[i];
        s.life -= dt;
        const prog = 1 - s.life / s.maxLife;
        s.mesh.scale.setScalar(1 + prog * 5.5);
        s.mesh.material.opacity = 0.85 * (1 - prog);
        if (s.life <= 0) {
          worldGroup.remove(s.mesh);
          shockwaves.splice(i, 1);
        }
      }

      // Camera Update (1st-Person vs 3rd-Person)
      if (cameraMode === "1p") {
        camera.rotation.order = "YXZ";
        camera.position.set(
          player.root.position.x + (shakeTime > 0 ? (Math.random() - 0.5) * 0.25 : 0),
          3.65 + (shakeTime > 0 ? (Math.random() - 0.5) * 0.25 : 0),
          player.root.position.z
        );
        if (shakeTime > 0) shakeTime -= dt;
        camera.rotation.y = fpYaw + Math.PI;
        camera.rotation.x = fpPitch;
        camera.rotation.z = 0;
      } else {
        camera.rotation.order = "XYZ";
        const targetCam = new THREE.Vector3(
          player.root.position.x,
          9.2,
          player.root.position.z + 12.2
        );
        if (shakeTime > 0) {
          shakeTime -= dt;
          targetCam.x += (Math.random() - 0.5) * 0.6;
          targetCam.y += (Math.random() - 0.5) * 0.6;
        }
        camera.position.lerp(targetCam, 0.1);
        camera.lookAt(player.root.position.x, 1.8, player.root.position.z);
      }

      checkVictory();
    } else if (gameState === "menu" && player) {
      // Orbit around Elmin on the menu so his face & build are clearly visible
      const t = now * 0.0004;
      const px = player.root.position.x;
      const pz = player.root.position.z;
      camera.position.set(px + Math.sin(t) * 6.5, 4.4, pz + Math.cos(t) * 6.5);
      camera.lookAt(px, 2.7, pz);
    }

    renderer.render(scene, camera);
  }

  // Init
  applyTranslations();
  loadMission(0);
  requestAnimationFrame(animate);
})();
