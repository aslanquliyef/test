// ABİ — 3D Strongman Action-Arcade Game (Three.js)
(() => {
  const I18N = window.ABI_I18N;
  let currentLang = "az";
  let selectedMissionIdx = 0;

  // --- WebAudio Procedural SFX, Background Music & Mute State ---
  let isMuted = localStorage.getItem("abi_muted") === "1";
  let isMusicMuted = localStorage.getItem("abi_bgm_muted") === "1";
  const bgmAudio = new Audio("bgm.mp3");
  bgmAudio.loop = true;
  bgmAudio.volume = 0.08;
  let bgmStarted = false;
  let bgmGain = null;

  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  let audioCtx = null;
  let fxLevel = 1;
  function atLevel(level, run) {
    fxLevel = level;
    try { run(); } finally { fxLevel = 1; }
  }
  function ensureAudio() {
    if (!audioCtx && AudioCtx) audioCtx = new AudioCtx();
    if (audioCtx && audioCtx.state !== "running") audioCtx.resume().catch(() => {});
    if (audioCtx && !bgmGain && bgmAudio.volume > 0.5) {
      bgmGain = audioCtx.createGain();
      bgmGain.gain.value = 0.08;
      audioCtx.createMediaElementSource(bgmAudio).connect(bgmGain);
      bgmGain.connect(audioCtx.destination);
    }
    if ((!bgmStarted || (coop.active && bgmAudio.paused)) && !isMuted && !isMusicMuted) {
      bgmStarted = true;
      bgmAudio.play().catch(() => { bgmStarted = false; });
    }
  }
  function playTone(freq, endFreq, dur, type = "sine", vol = 0.25) {
    if (isMuted || !audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), audioCtx.currentTime + dur);
    gain.gain.setValueAtTime(vol * fxLevel, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + dur);
  }
  const sfx = {
    melonPoke: () => { playTone(260, 95, 0.14, "triangle", 0.32); playTone(540, 180, 0.09, "sine", 0.22); },
    melonPop: () => { playTone(320, 75, 0.24, "sawtooth", 0.38); playTone(760, 200, 0.16, "sine", 0.24); },
    waterSplash: () => {
      playTone(480, 920, 0.14, "sine", 0.25);
      setTimeout(() => playTone(680, 220, 0.22, "triangle", 0.22), 45);
      setTimeout(() => playTone(340, 140, 0.18, "sine", 0.18), 95);
    },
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
  const clips = {};
  if (navigator.audioSession) navigator.audioSession.type = "playback";

  function soundStart(buffer, level) {
    const data = buffer.getChannelData(0);
    let peak = 0;
    for (let i = 0; i < data.length; i++) peak = Math.max(peak, Math.abs(data[i]));
    let i = 0;
    while (i < data.length && Math.abs(data[i]) < peak * level) i++;
    return Math.max(0, i / buffer.sampleRate - 0.015);
  }

  async function loadClip(name, files, level) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    for (const file of files) {
      try {
        const res = await fetch(file);
        if (!res.ok) continue;
        const bytes = await res.arrayBuffer();
        const buffer = await new Promise((ok, fail) => {
          const job = new Offline(1, 1, 44100).decodeAudioData(bytes, ok, fail);
          if (job) job.catch(fail);
        });
        clips[name] = { buffer, offset: level ? soundStart(buffer, level) : 0 };
        return;
      } catch (_) { }
    }
  }
  loadClip("abi", ["abi.mp3", "abi.wav"], 0.1);
  loadClip("doorHit", ["door_hit.mp3"], 0.8);
  loadClip("doorBreak", ["door_break.mp3"], 0.8);
  loadClip("rebar", ["rebar.mp3"]);
  loadClip("neden", ["neden.mp3"], 0.25);

  function playClip(name, volume) {
    if (isMuted) return false;
    const clip = clips[name];
    if (!clip || !audioCtx) return false;
    const now = audioCtx.currentTime;
    const source = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    source.buffer = clip.buffer;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(volume * fxLevel, now + 0.004);
    source.connect(gain);
    gain.connect(audioCtx.destination);
    source.start(now, clip.offset);
    return true;
  }

  let foldParts = [];
  function stopFoldSound() {
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    foldParts.forEach(({ source, gain }) => {
      gain.gain.cancelScheduledValues(now);
      gain.gain.setTargetAtTime(0, now, 0.012);
      try { source.stop(now + 0.06); } catch (_) { }
    });
    foldParts = [];
  }
  const BEND_GRUNT = 0.28;
  function playFoldSound(asks, delay) {
    const own = fxLevel === 1;
    if (own) stopFoldSound();
    const clip = clips.neden;
    if (isMuted || !clip || !audioCtx) return;
    const at = audioCtx.currentTime + delay;
    const rest = clip.buffer.duration - clip.offset;
    const end = at + (asks ? rest : Math.min(BEND_GRUNT, rest));
    const source = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    source.buffer = clip.buffer;
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(fxLevel, at + 0.006);
    gain.gain.setValueAtTime(fxLevel, end - 0.06);
    gain.gain.linearRampToValueAtTime(0, end);
    source.connect(gain);
    gain.connect(audioCtx.destination);
    source.start(at, clip.offset);
    source.stop(end);
    if (own) foldParts.push({ source, gain });
  }

  let struggleSource = null;
  function playRebarSlice(startFrac, durSec) {
    if (isMuted || !audioCtx) return;
    const clip = clips.rebar;
    if (!clip) return;
    const own = fxLevel === 1;
    if (own && struggleSource) {
      try { struggleSource.stop(); } catch (_) {}
      struggleSource = null;
    }
    const now = audioCtx.currentTime;
    const offset = Math.min(clip.buffer.duration - 0.08, Math.max(0, startFrac * clip.buffer.duration));
    const playDur = Math.min(durSec, clip.buffer.duration - offset);
    if (playDur <= 0.02) return;

    const source = audioCtx.createBufferSource();
    const gain = audioCtx.createGain();
    source.buffer = clip.buffer;
    gain.gain.setValueAtTime(0, now);
    gain.gain.linearRampToValueAtTime(1.1 * fxLevel, now + 0.015);
    gain.gain.setValueAtTime(1.1 * fxLevel, now + Math.max(0.02, playDur - 0.05));
    gain.gain.linearRampToValueAtTime(0, now + playDur);
    source.connect(gain);
    gain.connect(audioCtx.destination);
    source.start(now, offset, playDur);
    if (own) struggleSource = source;
  }

  function playRebarAudio() {
    if (!playClip("rebar", 1.22)) sfx.rebarBend();
  }

  function playDoorHitAudio() {
    if (!playClip("doorHit", 0.95)) sfx.hit();
  }

  function playDoorBreakAudio() {
    if (!playClip("doorBreak", 1)) sfx.shatter();
  }

  function playAbiVoice() {
    if (isMuted) return;
    if (playClip("abi", 0.9) || fxLevel < 1) return;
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

  // --- Planar-Projected 1024x1024 Elmin Face & Bump Maps (Zero Sphere UV Distortion) ---
  function makeElminHeadMaps() {
    const size = 1024;
    const c = document.createElement("canvas");
    c.width = size; c.height = size;
    const ctx = c.getContext("2d");

    const bc = document.createElement("canvas");
    bc.width = size; bc.height = size;
    const bctx = bc.getContext("2d");

    // Base bald skin tone matching Elmin's photo (#d29370)
    ctx.fillStyle = "#d29370";
    ctx.fillRect(0, 0, size, size);
    bctx.fillStyle = "#808080";
    bctx.fillRect(0, 0, size, size);

    const map = new THREE.CanvasTexture(c);
    map.colorSpace = THREE.SRGBColorSpace;
    const bumpMap = new THREE.CanvasTexture(bc);

    // Load elmin.jpg and place ONLY his face/head in the center (u,v in 0.14..0.86) with smooth skin-tone edge blend
    const img = new Image();
    img.onload = () => {
      const W = img.width;
      const H = img.height;

      // Pure skin border (for back/sides of bald skull)
      ctx.fillStyle = "#d29370";
      ctx.fillRect(0, 0, size, size);

      // Subtle warm highlight at top-center of bald scalp
      const scalp = ctx.createRadialGradient(512, 220, 20, 512, 240, 220);
      scalp.addColorStop(0, "rgba(255, 224, 200, 0.35)");
      scalp.addColorStop(1, "rgba(210, 147, 112, 0)");
      ctx.fillStyle = scalp;
      ctx.fillRect(0, 0, size, size);

      // Exact head crop from elmin.jpg (pure face, no wall background)
      const sx = W * 0.365;
      const sy = H * 0.088;
      const sw = W * 0.27;
      const sh = H * 0.242;

      const tmp = document.createElement("canvas");
      tmp.width = 720; tmp.height = 760;
      const tctx = tmp.getContext("2d");
      tctx.drawImage(img, sx, sy, sw, sh, 0, 0, 720, 760);

      // Elliptical alpha feather so face blends seamlessly into the bald skin tone
      tctx.globalCompositeOperation = "destination-in";
      const mask = tctx.createRadialGradient(360, 380, 190, 360, 380, 355);
      mask.addColorStop(0, "rgba(0,0,0,1)");
      mask.addColorStop(0.72, "rgba(0,0,0,0.9)");
      mask.addColorStop(1, "rgba(0,0,0,0)");
      tctx.fillStyle = mask;
      tctx.fillRect(0, 0, 720, 760);

      ctx.drawImage(tmp, 512 - 360, 512 - 380);
      map.needsUpdate = true;

      // Subtle skin pore & stubble bump on the face area
      bctx.drawImage(tmp, 512 - 360, 512 - 380);
      bumpMap.needsUpdate = true;
    };
    img.src = "elmin.jpg";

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
  AbiWorld.setup(renderer, scene, camera, hemiLight, dirLight);
  const rustyRebarMat = AbiWorld.rebarMaterial();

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
  let waterJugs = [];
  let rebarPickups = [];
  let droppedRebars = [];
  let particles = [];
  let shockwaves = [];
  let truckObj = null;
  let towRope = null;
  let missionProgress = {};
  let missionTimer = null;
  const RACE_TIME = 300, GRAVITY = 23, LEAP = 10.6, CITY_PACE = 8.2, HOLD = 3;
  const city = () => window.AbiCity.city;
  let race = localStorage.getItem("abi_race") === "1", marks = [0, 0, 0, 0], loading = false;
  let camYaw = 0, camPitch = 0.2, lookedAt = -1e9, camReach = 12.5, mapTick = 0;
  let rebarStruggle = { active: false, progress: 0, target: 0 };
  let score = 0;
  let shakeTime = 0;
  let pendingHits = [];
  let closeUp = 0;
  const walkVel = { x: 0, z: 0 };
  const camRig = { focus: null, last: new THREE.Vector3(), offset: new THREE.Vector3() };
  let calloutTimer = null;
  let roomMenu = false;
  let modalMode = "";

  // --- Build Elmin Mehdiyev 3D Character (Sculpted 145 KG Body Matching Reference Photos) ---
  function buildElminModel() {
    const root = new THREE.Group();

    const skinMat = new THREE.MeshStandardMaterial({ color: 0xd29370, roughness: 0.56 });
    const shirtMat = new THREE.MeshStandardMaterial({ color: 0x262930, roughness: 0.72, metalness: 0.05 });
    const pantsMat = new THREE.MeshStandardMaterial({ color: 0x16181e, roughness: 0.86 });
    const shoeMat = new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.75 });
    const soleMat = new THREE.MeshStandardMaterial({ color: 0x2b2d35, roughness: 0.9 });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xf1f3f5 });

    // Sculpted Heavy-Set Track Pants Legs + Rounded Black Athletic Sneakers (matching 0°/90°/180°)
    function makeLeg(sideX) {
      const legPivot = new THREE.Group();
      legPivot.position.set(sideX, 1.38, 0);

      // Thick strongman thigh tapering to ankle
      const thigh = new THREE.Mesh(new THREE.CylinderGeometry(0.39, 0.29, 0.72, 16), pantsMat);
      thigh.position.y = -0.34;
      thigh.scale.set(1.05, 1, 1.08);
      thigh.castShadow = true;
      legPivot.add(thigh);

      const calf = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.21, 0.64, 16), pantsMat);
      calf.position.y = -0.96;
      calf.castShadow = true;
      legPivot.add(calf);

      // Rounded black athletic sneaker
      const shoeGroup = new THREE.Group();
      shoeGroup.position.set(0, -1.27, 0.08);
      const shoeUpper = new THREE.Mesh(new THREE.SphereGeometry(0.24, 14, 12), shoeMat);
      shoeUpper.scale.set(0.95, 0.62, 1.55);
      shoeUpper.castShadow = true;
      const shoeSole = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.09, 0.68), soleMat);
      shoeSole.position.y = -0.09;
      shoeGroup.add(shoeUpper, shoeSole);
      legPivot.add(shoeGroup);

      return legPivot;
    }

    const leftLeg = makeLeg(0.45);
    const rightLeg = makeLeg(-0.45);
    root.add(leftLeg, rightLeg);

    // Sculpted Heavy-Set Strongman Torso (matching 0°/45°/90°/180° barrel chest, round belly & broad upper back)
    const torso = new THREE.Group();
    torso.position.set(0, 2.25, 0);

    const torsoGeo = new THREE.CylinderGeometry(0.98, 0.94, 1.68, 28, 16);
    const tPos = torsoGeo.attributes.position;
    for (let i = 0; i < tPos.count; i++) {
      let x = tPos.getX(i);
      let y = tPos.getY(i); // -0.84 .. +0.84
      let z = tPos.getZ(i);

      // Normalized vertical height: 0 = bottom hip, 1 = top shoulders
      const h = (y + 0.84) / 1.68;

      // Broad shoulders at top, thick round midsection, slight taper at hip waistband
      const widthCurve = 0.96 + Math.sin(h * Math.PI) * 0.2 + (h > 0.7 ? (h - 0.7) * 0.35 : 0);
      x *= widthCurve;

      // Front-to-back depth: strong barrel chest + round strongman belly in front (+Z), broad upper back (-Z)
      z *= 0.82;
      if (z > 0) {
        const bellyBump = Math.exp(-Math.pow((h - 0.38) / 0.32, 2)) * 0.26;
        const chestBump = Math.exp(-Math.pow((h - 0.76) / 0.2, 2)) * 0.14;
        z += (bellyBump + chestBump) * (z / 0.82);
      } else {
        // Broad upper back arch (seen in 90° & 180° views)
        const backArch = Math.exp(-Math.pow((h - 0.72) / 0.28, 2)) * 0.16;
        z -= backArch * (-z / 0.82);
      }

      tPos.setXYZ(i, x, y, z);
    }
    torsoGeo.computeVertexNormals();
    const chest = new THREE.Mesh(torsoGeo, shirtMat);
    chest.castShadow = true;
    torso.add(chest);

    // Massive Trapezius Slope (wide, high traps connecting seamlessly into neck & head)
    const trapsGeo = new THREE.CylinderGeometry(0.46, 0.96, 0.44, 20);
    trapsGeo.scale(1.22, 1, 0.85);
    const traps = new THREE.Mesh(trapsGeo, shirtMat);
    traps.position.set(0, 0.88, -0.02);
    traps.castShadow = true;
    torso.add(traps);

    // White athletic swoosh-style emblem on left chest (+X) matching photo
    const chestLogo = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.065, 0.04), whiteMat);
    chestLogo.position.set(0.46, 0.38, 0.88);
    chestLogo.rotation.z = 0.24;
    torso.add(chestLogo);

    // Horizontal upper-back t-shirt seam (seen in 180° back view)
    const backSeam = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 0.025, 0.04),
      new THREE.MeshStandardMaterial({ color: 0x1a1c22, roughness: 0.9 })
    );
    backSeam.position.set(0, 0.56, -0.82);
    torso.add(backSeam);

    // Thick, Short Strongman Neck (forward-set into traps like 90° side profile)
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.5, 0.32, 18), skinMat);
    neck.scale.set(1.04, 1, 1.08);
    neck.position.set(0, 0.98, 0.07);
    torso.add(neck);

    // Sculpted 3D Head with Planar Front-Projection UVs (zero sphere stretching!)
    const headGroup = new THREE.Group();
    headGroup.position.set(0, 1.36, 0.14);

    const headGeo = new THREE.SphereGeometry(0.49, 56, 42);
    const posAttr = headGeo.attributes.position;
    const uvAttr = headGeo.attributes.uv;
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

      if (y > 0.15) {
        x *= 0.96;
      }

      // Front face anatomical sculpting (+Z)
      if (z > 0.18) {
        const browDist = Math.hypot((Math.abs(x) - 0.12) * 1.1, (y - 0.14) * 2.2);
        if (browDist < 0.22) z += (1 - browDist / 0.22) * 0.035;

        const eyeDist = Math.hypot((Math.abs(x) - 0.145) * 1.4, (y - 0.055) * 1.9);
        if (eyeDist < 0.14) z -= (1 - eyeDist / 0.14) * 0.036;

        const cheekDist = Math.hypot((Math.abs(x) - 0.22) * 1.2, (y + 0.04) * 1.5);
        if (cheekDist < 0.18) z += (1 - cheekDist / 0.18) * 0.028;

        const noseDist = Math.hypot(x * 2.4, (y - 0.0) * 1.4);
        if (noseDist < 0.18) {
          const nosePull = Math.pow(1 - noseDist / 0.18, 1.3);
          z += nosePull * 0.082;
          if (y < 0.01) x *= 1.07;
        }

        const chinDist = Math.hypot(x * 1.5, (y + 0.3) * 1.8);
        if (chinDist < 0.18) z += (1 - chinDist / 0.18) * 0.03;
      }

      posAttr.setXYZ(i, x, y, z);

      // Planar Front-Projection UV: maps front face directly without sphere stretching,
      // and clamps back/sides to pure bald skin border!
      if (z > 0.02) {
        const u = THREE.MathUtils.clamp(0.5 + (x / 0.49) * 0.34, 0.08, 0.92);
        const v = THREE.MathUtils.clamp(0.5 + (y / 0.54) * 0.36, 0.08, 0.92);
        uvAttr.setXY(i, u, v);
      } else {
        uvAttr.setXY(i, 0.03, 0.03);
      }
    }
    headGeo.computeVertexNormals();
    uvAttr.needsUpdate = true;

    const skullMat = new THREE.MeshStandardMaterial({
      map: elminHeadMaps.map,
      bumpMap: elminHeadMaps.bumpMap,
      bumpScale: 0.008,
      roughness: 0.48,
      metalness: 0.03
    });
    const skull = new THREE.Mesh(headGeo, skullMat);
    skull.castShadow = true;
    headGroup.add(skull);

    // Sculpted 3D Ears
    const earGeo = new THREE.SphereGeometry(0.095, 12, 12);
    earGeo.scale(0.38, 1.0, 0.65);
    const lEar = new THREE.Mesh(earGeo, skinMat);
    lEar.position.set(-0.48, -0.02, -0.02);
    const rEar = new THREE.Mesh(earGeo, skinMat);
    rEar.position.set(0.48, -0.02, -0.02);
    headGroup.add(lEar, rEar);

    torso.add(headGroup);

    // Massive Thick Strongman Arms & Forearms (matching 0°/90° photos)
    function makeArm(side) {
      const armPivot = new THREE.Group();
      armPivot.position.set(side * 1.32, 0.56, 0);

      const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.41, 16, 14), shirtMat);
      shoulder.scale.set(1.05, 1.0, 1.08);
      shoulder.position.set(0, -0.06, 0);
      shoulder.castShadow = true;
      armPivot.add(shoulder);

      const sleeve = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.33, 0.28, 16), shirtMat);
      sleeve.position.set(0, -0.22, 0);
      armPivot.add(sleeve);

      const bicep = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.29, 0.5, 16), skinMat);
      bicep.position.set(0, -0.5, 0);
      bicep.castShadow = true;
      armPivot.add(bicep);

      const elbow = new THREE.Mesh(new THREE.SphereGeometry(0.28, 12, 10), skinMat);
      elbow.position.set(0, -0.74, 0.02);
      armPivot.add(elbow);

      const forearm = new THREE.Mesh(new THREE.CylinderGeometry(0.29, 0.22, 0.54, 16), skinMat);
      forearm.position.set(0, -0.98, 0.06);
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
    const m = AbiWorld.melon();
    m.group.position.copy(pos);
    m.group.rotation.y = pos.x * 0.7 + pos.z;
    worldGroup.add(m.group);
    AbiWorld.solid(pos.x, pos.z, 0.65, 0.65);
    melons.push({ ...m, pos: pos.clone(), hits: 0, maxHits: 3, wobble: 0, broken: false });
  }

  function addWatermelonHole(m, strikerPos, hitIndex) {
    const dir = strikerPos.clone().sub(m.pos);
    dir.y = 0;
    if (dir.lengthSq() < 0.001) dir.set(0, 0, 1);
    dir.normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), (hitIndex - 1) * 0.5 - m.group.rotation.y);
    m.melonGroup.add(AbiWorld.melonHole(hitIndex, dir, [0.12, -0.1, 0.02][hitIndex % 3]));
  }

  function spawnDoor(pos) {
    const built = AbiWorld.door();
    built.group.position.copy(pos);
    worldGroup.add(built.group);
    const d = { ...built, pos: pos.clone(), hits: 0, maxHits: 3, wobble: 0, broken: false };
    AbiWorld.solid(pos.x, pos.z, 1.8, 0.35, () => !d.broken);
    [-2.35, 2.35].forEach(x => AbiWorld.solid(pos.x + x, pos.z, 0.6, 0.6));
    doors.push(d);
  }

  function addDoorCrackHole(d, hitIndex) {
    d.panelGroup.add(AbiWorld.doorHole(hitIndex));
  }

  function spawnConcrete(pos, tier = 2) {
    const c = { g: 0, wait: 0, group: AbiWorld.concrete(tier), pos: pos.clone(), hits: 0, maxHits: tier, tier, wobble: 0, broken: false };
    c.group.position.copy(pos);
    worldGroup.add(c.group);
    c.solid = AbiWorld.solid(pos.x, pos.z, 0.95, 0.6, () => !c.broken, c.group.userData.height);
    concretes.push(c);
  }

  function addConcreteCracks(c) {
    AbiWorld.concreteCracks(c.group);
  }

  function spawnWaterJug(pos) {
    const j = AbiWorld.waterJug();
    j.group.position.copy(pos);
    worldGroup.add(j.group);
    AbiWorld.solid(pos.x, pos.z, 0.6, 0.6, null, 2);
    waterJugs.push({ ...j, pos: pos.clone(), hits: 0, maxHits: 1, broken: false });
  }

  function spawnRebarPickup(pos, thick = false, unbendable = false) {
    const g = AbiWorld.pickup(thick);
    g.position.copy(pos);
    g.rotation.y = pos.x * 0.4;
    worldGroup.add(g);
    rebarPickups.push({ g: 0, wait: 0, group: g, pos: pos.clone(), thick, unbendable, collected: false, used: false, by: -1 });
  }

  function spawnHeavyTruck(pos) {
    const t = AbiWorld.truck();
    t.group.position.copy(pos);
    worldGroup.add(t.group);

    const ropeGeo = new THREE.CylinderGeometry(0.055, 0.055, 1, 8);
    ropeGeo.rotateX(Math.PI / 2);
    towRope = new THREE.Mesh(ropeGeo, AbiWorld.ropeMaterial());
    towRope.castShadow = true;
    towRope.visible = false;
    worldGroup.add(towRope);

    return { ...t, startX: pos.x, progress: 0, pulled: false, solid: AbiWorld.solid(pos.x + 0.2, pos.z, 6, 1.95) };
  }

  function trimDropped() {
    while (droppedRebars.length > 12) {
      const old = droppedRebars.shift().mesh;
      worldGroup.remove(old);
      old.traverse(o => { if (o.geometry) o.geometry.dispose(); });
    }
  }

  function spawnDroppedBentRebar(pos, fwd, yaw = player.root.rotation.y, body = ElminRig) {
    const g = ElminRig.bentRebar(rustyRebarMat);
    const hand = body.handPoint(new THREE.Vector3());
    g.position.copy(hand || pos.clone().add(new THREE.Vector3(0, 2.0, 0))).addScaledVector(fwd, 0.35);
    g.rotation.set(Math.PI / 2, 0, -yaw);
    worldGroup.add(g);
    droppedRebars.push({
      mesh: g,
      vel: new THREE.Vector3(fwd.x * 2.6, 1.2, fwd.z * 2.6),
      rotVel: (Math.random() - 0.5) * 6,
      landed: false
    });
    trimDropped();
  }

  function spawnDroppedFoldedBundle(pos, fwd, body = ElminRig) {
    const g = body.dropBundle(rustyRebarMat);
    worldGroup.add(g);
    const right = new THREE.Vector3(fwd.z, 0, -fwd.x), up = new THREE.Vector3(0, 1, 0);
    const lying = new THREE.Matrix4().makeBasis(right.negate(), fwd.clone(), up);
    droppedRebars.push({
      mesh: g,
      vel: new THREE.Vector3(fwd.x * 2.4, -1.2, fwd.z * 2.4),
      rotVel: 0,
      landed: false,
      lying: new THREE.Quaternion().setFromRotationMatrix(lying)
    });
    trimDropped();
  }

  function spawnDroppedStraightRebar(pos, fwd) {
    const g = ElminRig.straightRebar(rustyRebarMat);
    const hand = ElminRig.handPoint(new THREE.Vector3());
    g.position.copy(hand || pos.clone().add(new THREE.Vector3(0, 2.0, 0))).addScaledVector(fwd, 0.4);
    g.rotation.set(0, -player.root.rotation.y, 0);
    worldGroup.add(g);
    droppedRebars.push({
      mesh: g,
      vel: new THREE.Vector3(fwd.x * 2.2, 1.0, fwd.z * 2.2),
      rotVel: (Math.random() - 0.5) * 3,
      landed: false,
      flat: true
    });
  }

  // --- Particle & Shockwave FX ---
  function spawnBurst(pos, color, count = 16, speed = 7) {
    AbiWorld.burst(pos, color, count, speed);
  }

  function spawnShockwave(pos, color = 0xffc43d) {
    AbiWorld.dust(pos, color !== 0xd90429);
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

    const totalRebars = player.rebarCharges + player.thickRebarCharges;
    const rebarPct = Math.min(100, (totalRebars / 3) * 100);
    document.getElementById("hud-rebar-bar").style.width = rebarPct + "%";
    document.getElementById("hud-rebar-val").textContent = player.thickRebarCharges > 0
      ? `${player.rebarCharges} + ${player.thickRebarCharges}★`
      : totalRebars;

    const timerBox = document.getElementById("hud-timer-box");
    if (missionTimer !== null) {
      timerBox.classList.remove("hidden");
      document.getElementById("hud-timer-lbl").textContent = t.timerLabel;
      document.getElementById("hud-timer-val").textContent = Math.max(0, Math.ceil(missionTimer));
      timerBox.classList.toggle("urgent", missionTimer <= 15);
    } else {
      timerBox.classList.add("hidden");
    }

    const struggleEl = document.getElementById("struggle-wrap");
    if (rebarStruggle.active) {
      struggleEl.classList.remove("hidden");
      const isFail = rebarStruggle.mode === "foldFail";
      document.getElementById("struggle-lbl").textContent = isFail ? t.foldFailPrompt : t.strugglePrompt;
      const pct = isFail ? (rebarStruggle.foldProg || 0) : rebarStruggle.progress;
      document.getElementById("struggle-fill").style.width = Math.min(100, pct * 100) + "%";
    } else {
      struggleEl.classList.add("hidden");
    }

    const pill = document.getElementById("rebar-active-pill");
    pill.textContent = t.rebarActive;
    pill.classList.toggle("hidden", player.rebarTimer <= 0);

    const m = t.missions[selectedMissionIdx];
    document.getElementById("hud-mission-title").textContent = selectedMissionIdx > 4 ? m.title : `${t.missionLabel} ${m.id}: ${m.title}`;
    document.getElementById("act-pull").classList.toggle("hidden", !truckObj);
    document.getElementById("hud").classList.toggle("five", !!truckObj);
    document.getElementById("map-box").classList.toggle("hidden", !city());
    document.getElementById("lbl-pc-jump").textContent = t.btnJump;
    document.getElementById("lbl-mob-jump").textContent = t.btnJump.replace(/\s*\[.*\]/, "");

    const objEl = document.getElementById("hud-objectives");
    objEl.innerHTML = "";
    const rows = [];
    if (selectedMissionIdx === 0) {
      rows.push([m.objMelons, `${missionProgress.melons}/${missionProgress.melonsTotal}`, missionProgress.melons >= missionProgress.melonsTotal]);
      rows.push([m.objJugs, `${missionProgress.jugs}/${missionProgress.jugsTotal}`, missionProgress.jugs >= missionProgress.jugsTotal]);
      rows.push([m.objDoors, `${missionProgress.doors}/${missionProgress.doorsTotal}`, missionProgress.doors >= missionProgress.doorsTotal]);
    } else if (selectedMissionIdx === 1) {
      rows.push([m.objRebars, `${missionProgress.rebarsUsed}/${missionProgress.rebarsTotal}`, missionProgress.rebarsUsed >= missionProgress.rebarsTotal]);
      rows.push([m.objConcrete, `${missionProgress.concretes}/${missionProgress.concretesTotal}`, missionProgress.concretes >= missionProgress.concretesTotal]);
    } else if (selectedMissionIdx === 2) {
      rows.push([m.objConcrete, `${missionProgress.concretes}/${missionProgress.concretesTotal}`, missionProgress.concretes >= missionProgress.concretesTotal]);
      rows.push([m.objTruck, `${Math.floor(truckObj ? truckObj.progress : 0)}%`, truckObj && truckObj.pulled]);
    } else if (selectedMissionIdx === 3) {
      rows.push([m.objMelons, `${missionProgress.melons}/${missionProgress.melonsTotal}`, missionProgress.melons >= missionProgress.melonsTotal]);
      rows.push([m.objJugs, `${missionProgress.jugs}/${missionProgress.jugsTotal}`, missionProgress.jugs >= missionProgress.jugsTotal]);
      rows.push([m.objRebars, `${missionProgress.rebarsUsed}/${missionProgress.rebarsTotal}`, missionProgress.rebarsUsed >= missionProgress.rebarsTotal]);
      rows.push([m.objConcrete, `${missionProgress.concretes}/${missionProgress.concretesTotal}`, missionProgress.concretes >= missionProgress.concretesTotal]);
    } else if (selectedMissionIdx > 4) {
      rows.push([m.objConcrete, missionProgress.concretes || 0, false]);
      rows.push([m.objRebars, missionProgress.rebarsUsed || 0, false]);
    } else {
      rows.push([m.objRebars, `${missionProgress.rebarsUsed}/${missionProgress.rebarsTotal}`, missionProgress.rebarsUsed >= missionProgress.rebarsTotal]);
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
    waterJugs = [];
    rebarPickups = [];
    droppedRebars = [];
    particles = [];
    shockwaves = [];
    truckObj = null;
    towRope = null;
    missionTimer = idx === 3 ? 90 : idx > 4 && race ? RACE_TIME : null;
    if (idx > 4) score = 0;
    marks = [0, 0, 0, 0];
    rebarStruggle = { active: false, progress: 0, target: 0 };

    pendingHits = [];
    roomMenu = false;
    closeUp = 0;
    walkVel.x = walkVel.z = 0;
    camRig.focus = null;
    AbiWorld.mission(idx, worldGroup);

    // Spawn Player (Elmin Mehdiyev)
    const model = buildElminModel();
    const at = spawnAt(coop.slot);
    model.root.position.set(at.x, 0, at.z);
    model.root.rotation.y = at.yaw;
    camYaw = at.yaw - Math.PI;
    camPitch = 0.2;
    camReach = 12.5;
    worldGroup.add(model.root);
    window.ElminRig?.attach(model, fpRig);
    coop.enter(worldGroup);
    coop.reveal(true);
    AbiWorld.warmUp(idx, camera);
    coop.reveal(false);
    fpYaw = at.yaw;
    fpPitch = -0.1;
    player = {
      ...model,
      hp: 120, maxHp: 120,
      speed: idx > 4 ? CITY_PACE : 4.6,
      air: 0, rise: 0,
      rebarCharges: idx === 0 ? 1 : 0,
      thickRebarCharges: 0,
      thickQueue: [],
      rebarFailMode: false,
      rebarFailPower: 0,
      rebarFailProgress: 0,
      rebarFailDropped: false,
      rebarFailShow: 0,
      rebarTapCd: 0,
      rebarTimer: 0,
      rebarAnimTimer: 0,
      attackTimer: 0,
      attackType: null,
      fingerCd: 0,
      fistCd: 0,
      walkPhase: 0,
      taps: 0,
      tapGap: 0,
      askTimer: 0,
      hurt: 0,
      down: 0,
      downTime: null,
      safeTimer: 0,
      pulledAt: -1e9
    };
    syncCameraModeVisuals();

    if (idx > 4) {
      city().places.forEach(([x, z], i) => {
        const at = new THREE.Vector3(x, 0, z);
        if (i % 2) spawnConcrete(at, 2 + (i >> 1) % 3);
        else spawnRebarPickup(at, true, (i >> 1) % 5 === 4);
      });
      missionProgress = { concretes: 0, rebarsUsed: 0 };
    } else if (idx === 0) {
      // MISSION 1: Bazaar & Neighborhood (Melons + Water Jugs + 3-Hit Doors)
      [[-6, 6], [6, 6], [-9, -2], [9, -2], [0, -10]].forEach(([x, z]) => spawnWatermelon(new THREE.Vector3(x, 0, z)));
      [[-3, 8], [3, 8], [0, -3]].forEach(([x, z]) => spawnWaterJug(new THREE.Vector3(x, 0, z)));
      spawnDoor(new THREE.Vector3(-4, 0, 0));
      spawnDoor(new THREE.Vector3(4, 0, -6));
      missionProgress = {
        melons: 0, melonsTotal: 5,
        jugs: 0, jugsTotal: 3,
        doors: 0, doorsTotal: 2
      };
    } else if (idx === 1) {
      // MISSION 2: Construction Site (1 Unbendable + 2 Bendable Thick Rebars + 2/3-Hit Concrete)
      spawnRebarPickup(new THREE.Vector3(-10, 0, 8), true, true);
      spawnRebarPickup(new THREE.Vector3(10, 0, 2), true, false);
      spawnRebarPickup(new THREE.Vector3(0, 0, -6), true, false);
      spawnConcrete(new THREE.Vector3(-5, 0, 3), 2);
      spawnConcrete(new THREE.Vector3(5, 0, 3), 2);
      spawnConcrete(new THREE.Vector3(-5, 0, -5), 3);
      spawnConcrete(new THREE.Vector3(5, 0, -5), 3);
      missionProgress = {
        rebarsUsed: 0, rebarsTotal: 1,
        concretes: 0, concretesTotal: 4
      };
    } else if (idx === 2) {
      // MISSION 3: Freight Terminal (1 Unbendable + 1 Bendable Thick Rebar + 3/4-Hit Concrete + Truck)
      spawnRebarPickup(new THREE.Vector3(-7, 0, 8), true, true);
      spawnRebarPickup(new THREE.Vector3(7, 0, 8), true, false);
      spawnConcrete(new THREE.Vector3(-5, 0, 4), 3);
      spawnConcrete(new THREE.Vector3(0, 0, 4), 4);
      spawnConcrete(new THREE.Vector3(5, 0, 4), 3);
      truckObj = spawnHeavyTruck(new THREE.Vector3(0, 0, -2));
      missionProgress = {
        concretes: 0, concretesTotal: 3
      };
    } else if (idx === 3) {
      // MISSION 4: Pehlevan Arena (90s Timed Show: Melons + Jugs + 1 Unbendable + 2 Bendable Thick Rebars + 3-Hit Concrete)
      [[-7, 6], [7, 6], [-8, -5], [8, -5]].forEach(([x, z]) => spawnWatermelon(new THREE.Vector3(x, 0, z)));
      [[-4, 8], [4, 8], [-4, -1], [4, -1]].forEach(([x, z]) => spawnWaterJug(new THREE.Vector3(x, 0, z)));
      spawnRebarPickup(new THREE.Vector3(0, 0, 8), true, true);
      spawnRebarPickup(new THREE.Vector3(-8, 0, 2), true, false);
      spawnRebarPickup(new THREE.Vector3(0, 0, -9), true, false);
      spawnConcrete(new THREE.Vector3(-6, 0, -10), 3);
      spawnConcrete(new THREE.Vector3(0, 0, -12), 3);
      spawnConcrete(new THREE.Vector3(6, 0, -10), 3);
      missionProgress = {
        melons: 0, melonsTotal: 4,
        jugs: 0, jugsTotal: 4,
        rebarsUsed: 0, rebarsTotal: 1,
        concretes: 0, concretesTotal: 3
      };
    } else {
      // MISSION 5: Final Trial (1 Unbendable + 1 Bendable Thick Rebar + 4-Hit Concrete + Extra-Heavy Rig)
      spawnRebarPickup(new THREE.Vector3(-8, 0, 9), true, true);
      spawnRebarPickup(new THREE.Vector3(8, 0, 9), true, false);
      spawnConcrete(new THREE.Vector3(-5, 0, 4), 4);
      spawnConcrete(new THREE.Vector3(0, 0, 5), 4);
      spawnConcrete(new THREE.Vector3(5, 0, 4), 4);
      truckObj = spawnHeavyTruck(new THREE.Vector3(0, 0, -2));
      missionProgress = {
        rebarsUsed: 0, rebarsTotal: 1,
        concretes: 0, concretesTotal: 3
      };
    }

    document.getElementById("pull-prompt").classList.add("hidden");
    updateHUD();
  }

  function spawnAt(slot) {
    const c = city(), side = [0, -2.8, 2.8, -5.6][slot] || 0;
    if (!c) return { x: side, z: 14, yaw: Math.PI };
    return { x: c.home[0] - Math.cos(c.yaw) * side, z: c.home[1] + Math.sin(c.yaw) * side, yaw: c.yaw };
  }

  // --- Endless City Rules ---
  function earn(points, who = coop.slot) {
    if (!city()) { score += points; return; }
    marks[who] += points;
    if (who === coop.slot) score = marks[who];
  }

  const slotsOf = (k) => k ? rebarPickups : concretes;

  function place(k, i, g, x, z, quiet) {
    const o = slotsOf(k)[i];
    if (!o) return;
    if (k) {
      const held = player.thickQueue.indexOf(i);
      if (held >= 0) {
        player.thickQueue.splice(held, 1);
        player.thickRebarCharges = Math.max(0, player.thickRebarCharges - 1);
      }
      Object.assign(o, { collected: false, used: false, by: -1, asked: 0, leftAt: 0 });
    } else {
      AbiWorld.mend(o.group);
      Object.assign(o, { hits: 0, broken: false, wobble: 0 });
      o.solid.x = x;
      o.solid.z = z;
    }
    o.g = g;
    o.wait = 0;
    o.pos.set(x, 0, z);
    o.group.position.copy(o.pos);
    o.group.visible = true;
    if (!quiet && player.root.position.distanceTo(o.pos) < 60) AbiWorld.dust(o.pos, true);
  }

  function findSpot() {
    const c = city(), people = [player.root.position, ...coop.places()];
    const taken = [...concretes.filter(o => !o.broken), ...rebarPickups.filter(o => !o.used)];
    for (let t = 0; t < 70; t++) {
      const p = people[Math.floor(Math.random() * people.length)], a = Math.random() * Math.PI * 2, d = 18 + Math.random() * (t < 40 ? 70 : 200);
      const x = Math.round(p.x + Math.cos(a) * d), z = Math.round(p.z + Math.sin(a) * d);
      if (!c.free(x, z) || people.some(q => Math.hypot(q.x - x, q.z - z) < 14)) continue;
      if (!taken.some(o => Math.hypot(o.pos.x - x, o.pos.z - z) < 12)) return [x, z];
    }
    return null;
  }

  function recycle(dt) {
    if (!city() || coop.guest || gameState !== "playing") return;
    [0, 1].forEach(k => slotsOf(k).forEach((o, i) => {
      if (!(k ? o.used : o.broken)) return;
      o.wait += dt;
      if (o.wait < 5) return;
      const spot = findSpot();
      if (!spot) { o.wait = 4; return; }
      place(k, i, o.g + 1, spot[0], spot[1]);
      coop.placed(k, i, o.g, spot[0], spot[1]);
    }));
  }

  const layout = () => [
    concretes.map(o => [o.pos.x, o.pos.z, o.g, o.hits]),
    rebarPickups.map(o => [o.pos.x, o.pos.z, o.g, o.used ? 2 : o.collected ? 1 : 0, o.by])
  ];

  function setLayout(list) {
    [0, 1].forEach(k => (Array.isArray(list && list[k]) ? list[k] : []).forEach((e, i) => {
      const o = slotsOf(k)[i];
      if (!o || !Array.isArray(e) || !e.every(Number.isFinite)) return;
      place(k, i, e[2], e[0], e[1], true);
      if (k) {
        o.collected = e[3] > 0;
        o.used = e[3] > 1;
        o.by = e[4];
        o.group.visible = !o.collected;
      } else {
        o.hits = Math.min(o.maxHits, Math.max(0, e[3]));
        o.broken = o.hits >= o.maxHits;
        o.group.visible = !o.broken;
        if (o.hits && !o.broken) addConcreteCracks(o);
      }
    }));
  }

  function jump() {
    if (gameState !== "playing" || roomMenu || rebarStruggle.active || player.rebarAnimTimer > 0 || player.downTime !== null || player.air > player.ground + 0.05 || player.rise > 0) return;
    player.rise = LEAP;
    sfx.whoosh();
  }

  function fall(dt) {
    const p = player.root.position, ground = AbiWorld.floor(p.x, p.z, player.air);
    player.ground = ground;
    if (player.rise > 0 || player.air > ground) {
      player.rise -= GRAVITY * dt;
      player.air += player.rise * dt;
      if (player.air <= ground && player.rise <= 0) {
        if (player.rise < -8) AbiWorld.dust(new THREE.Vector3(p.x, ground, p.z), true);
        player.air = ground;
        player.rise = 0;
      }
    } else player.air = ground;
  }

  const mapCanvas = document.getElementById("map"), mapPen = mapCanvas.getContext("2d");
  function drawMap() {
    const c = city();
    if (!c || mapTick++ % 4) return;
    const S = mapCanvas.width, R = S / 2, g = mapPen, k = R / 105, me = player.root.position, turn = cameraMode === "1p" ? fpYaw - Math.PI : camYaw;
    const cos = Math.cos(turn), sin = Math.sin(turn);
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, S, S);
    g.save();
    g.beginPath(); g.arc(R, R, R - 3, 0, Math.PI * 2); g.clip();
    g.fillStyle = "#8f8876"; g.fillRect(0, 0, S, S);
    g.translate(R, R); g.rotate(turn); g.scale(k, k); g.translate(-me.x - c.full, -me.z - c.full);
    g.drawImage(c.chart, 0, 0);
    g.restore();
    const dot = (x, z, edge) => {
      let dx = (x - me.x) * k, dz = (z - me.z) * k, u = dx * cos - dz * sin, v = dx * sin + dz * cos;
      const d = Math.hypot(u, v), max = R - 12;
      if (d > max) { if (!edge) return null; u *= max / d; v *= max / d; }
      return [R + u, R + v];
    };
    const near = (list, live) => list.filter(live).reduce((b, o) => { const d = Math.hypot(o.pos.x - me.x, o.pos.z - me.z); return !b || d < b.d ? { o, d } : b; }, null);
    [[concretes, o => !o.broken, "#ffffff"], [rebarPickups, o => !o.collected, "#ff7a2f"]].forEach(([list, live, color], bar) => {
      const first = near(list, live);
      list.filter(live).forEach(o => {
        const p = dot(o.pos.x, o.pos.z, first && first.o === o);
        if (!p) return;
        g.fillStyle = color; g.strokeStyle = "#10151f"; g.lineWidth = 2.5;
        g.beginPath();
        if (bar) g.arc(p[0], p[1], 6, 0, Math.PI * 2); else g.rect(p[0] - 5.5, p[1] - 5.5, 11, 11);
        g.stroke(); g.fill();
      });
    });
    const arrow = (x, y, a, color, size) => {
      g.save(); g.translate(x, y); g.rotate(a);
      g.beginPath(); g.moveTo(0, -size); g.lineTo(size * 0.75, size * 0.8); g.lineTo(0, size * 0.4); g.lineTo(-size * 0.75, size * 0.8); g.closePath();
      g.lineWidth = 4; g.strokeStyle = "#10151f"; g.stroke(); g.fillStyle = color; g.fill(); g.restore();
    };
    coop.mates().forEach(m => { const p = dot(m.x, m.z, true); arrow(p[0], p[1], Math.PI - m.yaw + turn, m.color, 12); });
    arrow(R, R, Math.PI - player.root.rotation.y + turn, "#ffc43d", 14);
    g.lineWidth = 5; g.strokeStyle = "rgba(255,196,61,0.75)";
    g.beginPath(); g.arc(R, R, R - 3, 0, Math.PI * 2); g.stroke();
  }

  // --- Player Abilities ---
  function getForwardVec() {
    const dir = new THREE.Vector3(0, 0, 1);
    dir.applyAxisAngle(new THREE.Vector3(0, 1, 0), player.root.rotation.y);
    return dir;
  }

  const occupied = () => gameState !== "playing" || roomMenu || rebarStruggle.active || player.rebarAnimTimer > 0 || player.downTime !== null;

  function doFingerBurst() {
    if (occupied() || player.fingerCd > 0) return;
    ensureAudio();
    player.fingerCd = 0.28;
    player.attackTimer = 0.28;
    player.attackType = "finger";
    playAbiVoice();
    coop.act("finger");
    queueHit(0.1, resolveFinger);
  }

  function queueHit(t, run) {
    pendingHits.push({ t, run });
  }

  function resolveFinger() {
    const pPos = player.root.position;
    const fwd = getForwardVec();
    const hitCenter = pPos.clone().addScaledVector(fwd, 2.0);
    const dmg = player.rebarTimer > 0 ? 36 : 20;

    melons.forEach((m, i) => {
      if (!m.broken && m.pos.distanceTo(hitCenter) < 2.7) strike("melon", i);
    });
    coop.punch("finger", fwd);

    // Hit Enemies
    enemies.forEach(e => {
      if (e.hp > 0 && e.mesh.position.distanceTo(hitCenter) < 2.7) {
        damageEnemy(e, dmg, fwd.clone().multiplyScalar(5));
      }
    });
    updateHUD();
  }

  function doHeavyFist() {
    if (occupied() || player.fistCd > 0) return;
    ensureAudio();
    player.fistCd = 0.65;
    player.attackTimer = 0.58;
    const reach = player.root.position.clone().addScaledVector(getForwardVec(), 2.3);
    const slam = concretes.some(c => !c.broken && c.pos.distanceTo(reach) < 3.0);
    player.attackType = slam ? "groundFist" : "fist";
    coop.act(player.attackType);
    queueHit(slam ? 0.27 : 0.21, resolveFist);
  }

  function resolveFist() {
    const pPos = player.root.position;
    const fwd = getForwardVec();
    const hitCenter = pPos.clone().addScaledVector(fwd, 2.3);
    let hitSomething = false;
    let hitDustTarget = false;
    doors.forEach((d, i) => {
      if (d.broken || d.pos.distanceTo(hitCenter) >= 3.2) return;
      hitSomething = hitDustTarget = true;
      strike("door", i);
    });
    waterJugs.forEach((j, i) => {
      if (j.broken || j.pos.distanceTo(hitCenter) >= 2.7) return;
      hitSomething = true;
      strike("jug", i);
    });
    concretes.forEach((c, i) => {
      if (c.broken || c.pos.distanceTo(hitCenter) >= 3.0) return;
      hitSomething = hitDustTarget = true;
      strike("concrete", i);
    });
    if (coop.punch("fist", fwd)) hitSomething = true;

    if (hitDustTarget) {
      spawnShockwave(hitCenter, player.rebarTimer > 0 ? 0xffc43d : 0xd90429);
    } else if (!hitSomething) {
      sfx.whoosh();
    }
    updateHUD();
  }

  const breakables = { melon: () => melons, door: () => doors, jug: () => waterJugs, concrete: () => concretes };

  function strike(kind, i) {
    applyStrike(kind, i, player.root.position, 1, coop.slot);
    coop.struck(kind, i);
  }

  function applyStrike(kind, i, from, level, who) {
    const o = breakables[kind]()[i];
    if (!o || o.broken) return;
    const t = I18N[currentLang], own = level === 1;
    const at = (y) => o.pos.clone().add(new THREE.Vector3(0, y, 0));
    const fx = (run) => { if (level > 0) atLevel(level, run); };
    const say = (text) => { if (own || (level > 0 && o.broken)) showCallout(text); };
    o.hits++;
    o.broken = o.hits >= o.maxHits;
    if (kind === "melon") {
      o.wobble = 0.45;
      addWatermelonHole(o, from, o.hits - 1);
      if (!o.broken) {
        score += 50;
        fx(() => { sfx.melonPoke(); spawnBurst(at(1.42), 0xef233c, 9, 5); });
        say(`${t.calloutMelonHit} (${o.hits}/${o.maxHits})`);
      } else {
        o.melonGroup.visible = false;
        missionProgress.melons++;
        score += 200;
        if (own) shakeTime = 0.14;
        fx(() => {
          sfx.melonPop();
          spawnBurst(at(1.42), 0xef233c, 26, 9);
          spawnBurst(at(1.42), 0x2b7a2b, 14, 7);
          spawnBurst(at(1.42), 0x111111, 8, 6);
        });
        say(t.calloutMelonBurst);
      }
    } else if (kind === "door") {
      o.wobble = 0.35;
      if (!o.broken) {
        addDoorCrackHole(o, o.hits - 1);
        score += 75;
        fx(() => { playDoorHitAudio(); spawnBurst(at(2.6), 0x7f4f24, 10, 6); });
        say(`${t.calloutDoorHit} (${o.hits}/${o.maxHits})`);
      } else {
        o.panelGroup.visible = false;
        o.stubs.visible = true;
        missionProgress.doors++;
        score += 300;
        if (own) shakeTime = 0.25;
        fx(() => { playDoorBreakAudio(); spawnBurst(at(2.6), 0x7f4f24, 30, 11); spawnBurst(at(2.6), 0xa47148, 14, 8); });
        say(t.calloutDoor);
      }
    } else if (kind === "jug") {
      o.jugParts.forEach(p => { p.visible = false; });
      missionProgress.jugs = (missionProgress.jugs || 0) + 1;
      score += 150;
      if (own) shakeTime = 0.08;
      fx(() => { playDoorBreakAudio(); spawnBurst(at(1.35), 0x2ec4ff, 36, 10); });
      say(t.calloutJug);
    } else {
      o.wobble = 0.28;
      if (!o.broken) {
        if (o.hits === 1 || !city()) addConcreteCracks(o);
        earn(75, who);
        fx(() => { playDoorHitAudio(); spawnBurst(at(0.7), 0x8d99ae, 10, 6); });
        say(`${t.calloutConcreteHit} (${o.hits}/${o.maxHits})`);
      } else {
        o.group.visible = false;
        missionProgress.concretes++;
        earn(250 + o.maxHits * 50, who);
        if (own) shakeTime = 0.24;
        fx(() => { playDoorBreakAudio(); spawnBurst(at(0.7), 0x8d99ae, 28, 10); spawnBurst(at(0.7), 0x5c626d, 12, 8); });
        say(`${t.calloutConcrete} (${o.maxHits}/${o.maxHits})`);
      }
    }
  }

  function takePickup(i, mine) {
    const r = rebarPickups[i];
    r.collected = true;
    r.group.visible = false;
    if (!city()) score += r.thick ? 150 : 100;
    if (mine) {
      if (r.thick) {
        player.thickRebarCharges = Math.min(3, player.thickRebarCharges + 1);
        player.thickQueue.push(i);
        showCallout(I18N[currentLang].calloutThickPicked);
      } else {
        player.rebarCharges = Math.min(3, player.rebarCharges + 1);
      }
      sfx.rebar();
    }
    updateHUD();
  }

  function returnPickup(i) {
    const r = rebarPickups[i];
    const held = player.thickQueue.indexOf(i);
    if (held >= 0) {
      player.thickQueue.splice(held, 1);
      player.thickRebarCharges = Math.max(0, player.thickRebarCharges - 1);
      r.leftAt = performance.now();
    }
    if (rebarStruggle.active && rebarStruggle.pickup === i) {
      rebarStruggle.active = false;
      Object.assign(player, { rebarAnimTimer: 0, rebarFailMode: false, rebarFailPower: 0, rebarFailProgress: 0, rebarFailShow: 0 });
      r.leftAt = performance.now();
    }
    r.collected = false;
    r.by = -1;
    r.group.visible = true;
    if (!city()) score -= r.thick ? 150 : 100;
    updateHUD();
  }

  function bendDone(i, counts, who) {
    const r = rebarPickups[i];
    if (!r || r.used) return;
    r.used = true;
    r.group.visible = false;
    if (counts || city()) {
      missionProgress.rebarsUsed = (missionProgress.rebarsUsed || 0) + 1;
      earn(counts ? 350 : 500, who);
    }
    updateHUD();
  }

  function truckDone() {
    truckObj.pulled = true;
    if (towRope) towRope.visible = false;
    if (!coop.guest) score += 500;
    sfx.victory();
    showCallout(I18N[currentLang].calloutTruck);
    updateHUD();
  }

  const pullStep = () => selectedMissionIdx === 4 ? 8 : 12;

  function hurtPlayer(dmg, x, z) {
    if (player.downTime !== null || player.safeTimer > 0) return false;
    const safe = rebarStruggle.active || player.rebarAnimTimer > 0;
    player.hp = Math.max(safe ? 1 : 0, player.hp - dmg);
    player.hurt = 1;
    if (!safe && dmg > 1) { walkVel.x += x * 5; walkVel.z += z * 5; }
    shakeTime = Math.max(shakeTime, dmg > 1 ? 0.12 : 0.05);
    if (player.hp <= 0) {
      player.downTime = 0;
      player.attackTimer = 0;
      player.pullTimer = 0;
      pendingHits = [];
    }
    updateHUD();
    return player.downTime !== null;
  }

  const REBAR_ANIM_DURATION = 5.9;
  const BUNDLE_SHOW = 1.1;

  function pushRebar(helper) {
    if (!rebarStruggle.active || player.tapGap > 0 || (helper ? player.askTimer > 0 : player.rebarTapCd > 0)) return false;
    if (rebarStruggle.mode === "foldFail") {
      if (rebarStruggle.giveUpTimer > 0 || rebarStruggle.showTimer > 0 || rebarStruggle.attempts >= rebarStruggle.maxAttempts) return false;
      if (!helper) player.rebarTapCd = 1.0;
      rebarStruggle.attempts++;
      rebarStruggle.power = 1.0;
      player.rebarFailPower = 1.0;
      if (rebarStruggle.attempts <= 3) {
        rebarStruggle.foldTarget = rebarStruggle.attempts * 0.06;
        if (rebarStruggle.attempts === 3) player.rebarTapCd = player.askTimer = 1.95;
      } else {
        rebarStruggle.foldTarget = Math.min(1, 0.18 + (rebarStruggle.attempts - 3) * 0.28);
      }
      playFoldSound(rebarStruggle.attempts === 3, 0);
      shakeTime = 0.05;
    } else {
      if (!helper) player.rebarTapCd = 1.0;
      rebarStruggle.target = Math.min(1, rebarStruggle.target + 0.18);
      playRebarSlice(rebarStruggle.progress * 0.88, 0.85);
      shakeTime = 0.04;
    }
    player.taps++;
    player.tapGap = 0.32;
    updateHUD();
    return true;
  }

  function doRebarWrap() {
    if (gameState !== "playing" || roomMenu || player.downTime !== null) return;
    ensureAudio();
    if (rebarStruggle.active) {
      pushRebar(false);
      return;
    }
    if (coop.help()) return;

    if (player.rebarAnimTimer > 0) return;
    if (player.thickRebarCharges <= 0 && player.rebarCharges <= 0) {
      showCallout(I18N[currentLang].calloutNoRebar);
      return;
    }

    const isThick = player.thickRebarCharges > 0;
    if (isThick) {
      player.thickRebarCharges--;
      player.rebarTapCd = 1.0;
      const pickup = player.thickQueue.length ? player.thickQueue.shift() : -1;
      const isUnbendable = pickup >= 0 && rebarPickups[pickup].unbendable;
      player.taps++;
      player.tapGap = 0.32;
      player.askTimer = 0;
      if (isUnbendable) {
        rebarStruggle = { active: true, mode: "foldFail", pickup, attempts: 1, maxAttempts: 6, power: 1.0, foldProg: 0.04, foldVel: 0, foldTarget: 0.06, showTimer: 0, giveUpTimer: 0 };
        player.rebarFailMode = true;
        player.rebarFailPower = 1.0;
        player.rebarFailProgress = 0.04;
        player.rebarFailDropped = false;
        player.rebarFailShow = 0;
        player.rebarTimer = 0;
        player.rebarTapCd = player.askTimer = 1.35;
        playFoldSound(false, 0.35);
        showCallout(I18N[currentLang].foldFailPrompt);
      } else {
        rebarStruggle = { active: true, mode: "bend", pickup, progress: 0.12, target: 0.22 };
        player.rebarAnimTimer = REBAR_ANIM_DURATION * 0.88;
        player.rebarDropped = false;
        player.rebarTimer = 0;
        playRebarSlice(0.0, 0.85);
        showCallout(I18N[currentLang].strugglePrompt);
      }
    } else {
      player.rebarCharges--;
      player.rebarAnimTimer = REBAR_ANIM_DURATION;
      player.rebarDropped = false;
      player.rebarTimer = 10.0 + REBAR_ANIM_DURATION;
      missionProgress.rebarsUsed = (missionProgress.rebarsUsed || 0) + 1;
      coop.act("wrap");
      playRebarAudio();
      spawnShockwave(player.root.position, 0xb55428);
      showCallout(I18N[currentLang].calloutRebar);
    }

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
    updateHUD();
  }

  function doPullAction() {
    if (occupied() || !truckObj || truckObj.progress >= 100 || player.pullTimer > 0.15) return;
    if (player.root.position.distanceTo(truckObj.group.position) < 7.5) {
      ensureAudio();
      const hook = truckObj.group.position.clone().add(truckObj.hook);
      if (cameraMode === "3p") player.root.rotation.y = Math.atan2(hook.x - player.root.position.x, hook.z - player.root.position.z);
      player.pullTimer = 0.6;
      truckObj.progress = Math.min(100, truckObj.progress + pullStep());
      player.pulledAt = performance.now();
      coop.pulled();
      sfx.pull();
      shakeTime = 0.08;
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
    if (gameState !== "playing" || coop.guest || selectedMissionIdx > 4) return;
    let won = false;
    if (selectedMissionIdx === 0) {
      won = missionProgress.melons >= missionProgress.melonsTotal &&
        missionProgress.jugs >= missionProgress.jugsTotal &&
        missionProgress.doors >= missionProgress.doorsTotal;
    } else if (selectedMissionIdx === 1) {
      won = missionProgress.rebarsUsed >= missionProgress.rebarsTotal &&
        missionProgress.concretes >= missionProgress.concretesTotal;
    } else if (selectedMissionIdx === 2) {
      won = missionProgress.concretes >= missionProgress.concretesTotal &&
        truckObj && truckObj.pulled;
    } else if (selectedMissionIdx === 3) {
      won = missionProgress.melons >= missionProgress.melonsTotal &&
        missionProgress.jugs >= missionProgress.jugsTotal &&
        missionProgress.rebarsUsed >= missionProgress.rebarsTotal &&
        missionProgress.concretes >= missionProgress.concretesTotal;
    } else {
      won = missionProgress.rebarsUsed >= missionProgress.rebarsTotal &&
        missionProgress.concretes >= missionProgress.concretesTotal &&
        truckObj && truckObj.pulled;
    }
    if (won) endMission("victory");
  }

  function endMission(how) {
    gameState = how;
    roomMenu = false;
    if (how === "victory" || how === "finish") sfx.victory();
    if (how === "finish") {
      const key = "abi_best_" + selectedMissionIdx;
      if (score > (Number(localStorage.getItem(key)) || 0)) localStorage.setItem(key, score);
    }
    coop.ended(how);
    openModal(how);
  }

  function syncCameraModeVisuals() {
    const is1p = cameraMode === "1p";
    if (player) player.root.visible = !is1p || gameState === "menu";
    fpRig.root.visible = is1p && gameState === "playing";
    document.getElementById("crosshair").classList.toggle("hidden", !is1p || gameState !== "playing");
    if (!is1p && !(city() && gameState === "playing") && document.pointerLockElement === canvas) {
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
    updateToolLabels();
    updateHUD();
  }

  // --- Input Listeners ---
  window.addEventListener("keydown", (e) => {
    const k = e.key.toLowerCase();
    keys[k] = true;
    if (k === "escape" && (gameState === "playing" || gameState === "paused")) {
      togglePause();
    }
    if (gameState !== "playing" || roomMenu) return;
    if (k === "v") toggleCameraMode();
    if (k === "e" || k === "1" || k === "j") doFingerBurst();
    if (k === "2" || k === "k") { e.preventDefault(); doHeavyFist(); }
    if (k === " ") { e.preventDefault(); jump(); }
    if ((k === "3" || k === "l") && !e.repeat) doRebarWrap();
    if (k === "q") doPullAction();
  });
  window.addEventListener("keyup", (e) => { keys[e.key.toLowerCase()] = false; });
  window.addEventListener("blur", () => { Object.keys(keys).forEach(k => { keys[k] = false; }); });

  window.addEventListener("mousemove", (e) => {
    if (gameState === "playing" && cameraMode === "3p" && city() && document.pointerLockElement === canvas) {
      turnCamera(e.movementX * 0.0024, e.movementY * 0.002);
    }
    if (gameState === "playing" && cameraMode === "1p" && document.pointerLockElement === canvas) {
      fpYaw -= e.movementX * 0.0024;
      fpPitch = THREE.MathUtils.clamp(fpPitch - e.movementY * 0.002, -0.75, 0.55);
    }
  });

  function turnCamera(dx, dy) {
    camYaw -= dx;
    camPitch = THREE.MathUtils.clamp(camPitch + dy, 0.06, 1.1);
    lookedAt = performance.now();
  }

  canvas.addEventListener("mousedown", (e) => {
    if (gameState === "playing" && e.button === 0) {
      if ((cameraMode === "1p" || (city() && !roomMenu)) && document.pointerLockElement !== canvas) {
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
      } else if (t.identifier === lookTouchId && gameState === "playing" && (cameraMode === "1p" || city())) {
        const dx = t.clientX - lastLookX;
        const dy = t.clientY - lastLookY;
        lastLookX = t.clientX;
        lastLookY = t.clientY;
        if (cameraMode === "3p") {
          turnCamera(dx * 0.006, dy * 0.004);
          continue;
        }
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
    if (gameState === "playing" && (cameraMode === "1p" || city()) && lookTouchId === null) {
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

  const canFullscreen = !!(document.documentElement.requestFullscreen || document.documentElement.webkitRequestFullscreen);

  const isTouch = () => window.matchMedia("(pointer: coarse)").matches;

  function lieDown() {
    try { screen.orientation.lock("landscape").catch(() => { }); } catch (err) { return; }
  }

  function enterFullscreen() {
    if (!isTouch()) return;
    if (document.fullscreenElement || document.webkitFullscreenElement) { lieDown(); return; }
    const el = document.documentElement, ask = el.requestFullscreen || el.webkitRequestFullscreen;
    if (!ask) return;
    try { Promise.resolve(ask.call(el, { navigationUI: "hide" })).then(lieDown, () => { }); } catch (err) { return; }
  }

  function firstTouch(e) {
    window.removeEventListener("pointerup", firstTouch, true);
    if (e.pointerType !== "mouse" && !(e.target.closest && e.target.closest("a"))) enterFullscreen();
  }
  window.addEventListener("pointerup", firstTouch, true);

  const upright = window.matchMedia("(pointer: coarse) and (orientation: portrait)");
  document.getElementById("turn").addEventListener("click", enterFullscreen);

  function updateToolLabels() {
    const t = I18N[currentLang];
    const full = !!(document.fullscreenElement || document.webkitFullscreenElement);
    const set = (id, icon, label, state, on) => {
      const el = document.getElementById(id);
      el.querySelector(".tool-icon").textContent = icon;
      el.querySelector(".tool-label").textContent = label;
      el.querySelector(".tool-state").textContent = state;
      el.classList.toggle("off", !on);
    };
    set("tool-cam", "🎥", t.toolCam, cameraMode === "1p" ? t.toolCam1p : t.toolCam3p, true);
    set("tool-sound", isMuted ? "🔇" : "🔊", t.toolSound, isMuted ? t.toolOff : t.toolOn, !isMuted);
    set("tool-music", "🎵", t.toolMusic, isMuted || isMusicMuted ? t.toolOff : t.toolOn, !isMuted && !isMusicMuted);
    set("tool-full", "⛶", t.toolFull, full ? t.toolOn : t.toolOff, full);
    document.getElementById("tool-full").classList.toggle("hidden", !canFullscreen);
    document.getElementById("btn-menu").setAttribute("aria-label", t.toolMenu);
  }

  function updateFullscreenLabels() {
    const t = I18N[currentLang];
    const isFull = !!(document.fullscreenElement || document.webkitFullscreenElement);
    const lbl = isFull ? t.exitFullscreenBtn : t.fullscreenBtn;
    const b1 = document.getElementById("btn-fullscreen");
    const b2 = document.getElementById("btn-fullscreen-menu");
    if (b1) b1.textContent = lbl;
    if (b2) b2.textContent = lbl;
    updateToolLabels();
  }
  document.addEventListener("fullscreenchange", () => {
    updateFullscreenLabels();
    if (document.fullscreenElement && isTouch()) lieDown();
  });
  document.addEventListener("webkitfullscreenchange", updateFullscreenLabels);
  document.getElementById("btn-fullscreen").addEventListener("click", toggleFullscreen);
  document.getElementById("btn-fullscreen-menu").addEventListener("click", toggleFullscreen);

  function updateSoundLabels() {
    const t = I18N[currentLang];
    const lbl = isMuted ? t.soundOffBtn : t.soundOnBtn;
    const mLbl = (isMuted || isMusicMuted) ? t.musicOffBtn : t.musicOnBtn;
    const s1 = document.getElementById("btn-sound");
    const s2 = document.getElementById("btn-sound-menu");
    const m1 = document.getElementById("btn-music");
    const m2 = document.getElementById("btn-music-menu");
    if (s1) s1.textContent = lbl;
    if (s2) s2.textContent = lbl;
    if (m1) m1.textContent = mLbl;
    if (m2) m2.textContent = mLbl;
    updateToolLabels();
  }
  function syncBgmState() {
    if (isMuted || isMusicMuted) {
      bgmStarted = false;
      bgmAudio.pause();
    } else ensureAudio();
  }
  function toggleSound() {
    isMuted = !isMuted;
    localStorage.setItem("abi_muted", isMuted ? "1" : "0");
    if (isMuted && "speechSynthesis" in window) window.speechSynthesis.cancel();
    syncBgmState();
    updateSoundLabels();
  }
  function toggleMusic() {
    isMusicMuted = !isMusicMuted;
    localStorage.setItem("abi_bgm_muted", isMusicMuted ? "1" : "0");
    syncBgmState();
    updateSoundLabels();
  }
  document.getElementById("btn-sound").addEventListener("click", toggleSound);
  document.getElementById("btn-sound-menu").addEventListener("click", toggleSound);
  document.getElementById("btn-music").addEventListener("click", toggleMusic);
  document.getElementById("btn-music-menu").addEventListener("click", toggleMusic);

  function bindActionBtn(id, fn) {
    const el = document.getElementById(id);
    el.addEventListener("touchstart", (e) => { e.preventDefault(); fn(); }, { passive: false });
    el.addEventListener("click", fn);
  }
  bindActionBtn("act-finger", doFingerBurst);
  bindActionBtn("act-fist", doHeavyFist);
  bindActionBtn("act-rebar", doRebarWrap);
  bindActionBtn("act-pull", doPullAction);
  bindActionBtn("act-jump", jump);
  document.getElementById("btn-cam").addEventListener("click", toggleCameraMode);
  document.getElementById("btn-pause").addEventListener("click", togglePause);
  document.getElementById("btn-menu").addEventListener("click", togglePause);
  document.getElementById("tool-cam").addEventListener("click", toggleCameraMode);
  document.getElementById("tool-sound").addEventListener("click", toggleSound);
  document.getElementById("tool-music").addEventListener("click", toggleMusic);
  document.getElementById("tool-full").addEventListener("click", toggleFullscreen);

  function togglePause() {
    if (coop.active && gameState === "playing") {
      roomMenu = !roomMenu;
      if (roomMenu) { if (document.pointerLockElement === canvas) document.exitPointerLock(); openModal("paused"); }
      else document.getElementById("modal-overlay").classList.add("hidden");
      return;
    }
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
      <div>• ${t.ctrlJump}</div>
      <div>• ${t.ctrlFinger}</div>
      <div>• ${t.ctrlFist}</div>
      <div>• ${t.ctrlRebar}</div>
      <div>• ${t.ctrlPull}</div>
      <div>• ${t.ctrlCam}</div>
      <div>• ${t.ctrlRoom}</div>
    `;

    const grid = document.getElementById("mission-grid");
    grid.innerHTML = "";
    t.missions.forEach((m, i) => {
      const card = document.createElement("div");
      card.className = "mission-card" + (i === selectedMissionIdx ? " selected" : "");
      card.innerHTML = `
        <div class="mission-num">${i > 4 ? t.mapLabel : t.missionLabel} ${m.id}</div>
        <div class="mission-name">${m.title}</div>
        <div class="mission-desc">${m.desc}</div>
      `;
      card.onclick = () => {
        selectedMissionIdx = i;
        applyTranslations();
      };
      if (i === 5) {
        const head = document.createElement("div");
        head.className = "grid-head";
        head.textContent = t.mapsTitle;
        grid.appendChild(head);
      }
      grid.appendChild(card);
    });
    document.getElementById("loading-text").textContent = t.loadingCity;
    document.getElementById("turn-title").textContent = t.turnPhone;
    document.getElementById("turn-hint").textContent = t.turnHint;

    document.querySelectorAll(".lang-btn").forEach(btn => {
      btn.classList.toggle("active", btn.dataset.lang === currentLang);
    });

    updateFullscreenLabels();
    updateSoundLabels();
    coop.render();
    if (player) updateHUD();
    if (!document.getElementById("modal-overlay").classList.contains("hidden")) openModal(modalMode);
  }

  document.querySelectorAll(".lang-btn").forEach(btn => {
    btn.addEventListener("click", () => {
      currentLang = btn.dataset.lang;
      applyTranslations();
    });
  });

  document.getElementById("btn-start").addEventListener("click", () => {
    ensureAudio();
    enterFullscreen();
    const idx = selectedMissionIdx;
    whenShown(idx, () => beginMission(idx, 0));
  });

  function whenShown(idx, run) {
    if (loading) { setTimeout(() => whenShown(idx, run), 80); return; }
    if (idx < 5) { run(); return; }
    loading = true;
    const el = document.getElementById("loading");
    el.classList.remove("hidden");
    setTimeout(() => {
      try { run(); } finally { loading = false; el.classList.add("hidden"); }
    }, 60);
  }

  function paintRace(idx, may, change) {
    const t = I18N[currentLang];
    document.querySelectorAll(".race-pick").forEach(box => {
      box.classList.toggle("hidden", idx < 5);
      box.replaceChildren(...[[false, t.freeMode], [true, t.raceMode]].map(([on, label]) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "race-btn" + (on === race ? " on" : "");
        b.textContent = label;
        b.disabled = !may;
        b.addEventListener("click", () => {
          race = on;
          localStorage.setItem("abi_race", on ? "1" : "0");
          change();
        });
        return b;
      }));
    });
  }

  function beginMission(idx, points) {
    ["menu-overlay", "modal-overlay"].forEach(id => document.getElementById(id).classList.add("hidden"));
    document.getElementById("hud").classList.remove("hidden");
    score = points;
    gameState = "playing";
    loadMission(idx);
  }

  function openModal(mode) {
    const t = I18N[currentLang];
    modalMode = mode;
    if (document.pointerLockElement === canvas) document.exitPointerLock();
    syncCameraModeVisuals();
    const overlay = document.getElementById("modal-overlay");
    const titleEl = document.getElementById("modal-title");
    const descEl = document.getElementById("modal-desc");
    const actionsEl = document.getElementById("modal-actions");
    overlay.classList.remove("hidden");
    actionsEl.innerHTML = "";
    document.getElementById("modal-tools").classList.toggle("hidden", mode !== "paused");

    if (coop.modal(mode, titleEl, descEl, addModalBtn)) return;
    if (mode === "paused") {
      titleEl.textContent = t.pausedTitle;
      descEl.textContent = `${t.scoreLabel}: ${score}`;
      addModalBtn(t.resumeBtn, "btn-primary", () => togglePause());
      addModalBtn(t.restartBtn, "btn-secondary", () => {
        const idx = selectedMissionIdx;
        whenShown(idx, () => {
          overlay.classList.add("hidden");
          gameState = "playing";
          loadMission(idx);
        });
      });
      addModalBtn(t.menuBtn, "btn-secondary", returnToMenu);
    } else if (mode === "finish") {
      titleEl.textContent = t.raceOver;
      descEl.textContent = `${t.scoreLabel}: ${score}\n${t.bestLabel}: ${localStorage.getItem("abi_best_" + selectedMissionIdx) || score}`;
      addModalBtn(t.restartBtn, "btn-primary", () => { const idx = selectedMissionIdx; whenShown(idx, () => beginMission(idx, 0)); });
      addModalBtn(t.menuBtn, "btn-secondary", returnToMenu);
    } else if (mode === "gameover") {
      titleEl.textContent = t.gameOverTitle;
      descEl.textContent = t.gameOverDesc;
      addModalBtn(t.restartBtn, "btn-primary", () => {
        overlay.classList.add("hidden");
        gameState = "playing";
        loadMission(selectedMissionIdx);
      });
      addModalBtn(t.menuBtn, "btn-secondary", returnToMenu);
    } else if (mode === "victory") {
      const hasNext = selectedMissionIdx < 4;
      titleEl.textContent = hasNext ? t.victoryTitle : t.allClearTitle;
      descEl.textContent = (hasNext ? "" : t.allClearDesc + " ") + `${t.scoreLabel}: ${score}`;
      if (hasNext) {
        addModalBtn(t.nextMissionBtn, "btn-primary", () => {
          overlay.classList.add("hidden");
          gameState = "playing";
          loadMission(selectedMissionIdx + 1);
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
    if (player) Object.assign(player, { hurt: 0, down: 0, downTime: null, air: 0, rise: 0 });
    if (player && city()) player.root.position.set(city().home[0], 0, city().home[1]);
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

  function keepInside(p) {
    if (city()) return;
    p.x = THREE.MathUtils.clamp(p.x, -23, 23);
    p.z = THREE.MathUtils.clamp(p.z, -21, 21);
  }

  function orbit(dt, moving) {
    const here = player.root.position, now = performance.now();
    if (!camRig.focus) camRig.focus = new THREE.Vector3(here.x, player.air, here.z);
    const soft = 1 - Math.exp(-dt * 14);
    camRig.focus.x += (here.x - camRig.focus.x) * soft;
    camRig.focus.z += (here.z - camRig.focus.z) * soft;
    camRig.focus.y += (player.air * 0.7 - camRig.focus.y) * (1 - Math.exp(-dt * 8));
    if (moving && now - lookedAt > 1400 && document.pointerLockElement !== canvas) camYaw += Math.sin(player.root.rotation.y + Math.PI - camYaw) * dt * 0.9;
    const f = camRig.focus, sx = Math.sin(camYaw), cz = Math.cos(camYaw), flat = Math.cos(camPitch);
    const want = 12.5 - 4.6 * closeUp, wall = AbiCity.sight(f.x, f.z, sx, cz, want * flat + 1.4) - 1.4;
    const reach = Math.max(1.6, Math.min(want, wall / Math.max(0.2, flat)));
    camReach += (reach - camReach) * (reach < camReach ? 1 - Math.exp(-dt * 22) : 1 - Math.exp(-dt * 4));
    camera.position.set(f.x + sx * flat * camReach, f.y + 3 + Math.sin(camPitch) * camReach + (12.5 - camReach) * 0.12, f.z + cz * flat * camReach);
    camera.lookAt(f.x, f.y + 4, f.z);
  }

  // --- Main Loop ---
  const DOWN_TIME = 3, RISE_TIME = 0.9, FALL_TIME = 0.55;
  function lying(t) {
    const k = t < DOWN_TIME ? Math.min(1, t / FALL_TIME) : Math.max(0, 1 - (t - DOWN_TIME) / RISE_TIME);
    return t < DOWN_TIME ? k * k : k * k * (3 - 2 * k);
  }
  let lastTime = performance.now();
  function animate(now) {
    requestAnimationFrame(animate);
    const dt = upright.matches && gameState === "playing" && !coop.active ? 0 : Math.min(0.05, (now - lastTime) / 1000);
    lastTime = now;

    if (gameState === "playing" && player) {
      // Cooldowns & timers
      player.fingerCd = Math.max(0, player.fingerCd - dt);
      player.fistCd = Math.max(0, player.fistCd - dt);
      player.rebarTapCd = Math.max(0, (player.rebarTapCd || 0) - dt);
      player.tapGap = Math.max(0, player.tapGap - dt);
      player.askTimer = Math.max(0, player.askTimer - dt);
      player.safeTimer = Math.max(0, player.safeTimer - dt);
      player.hurt = Math.max(0, player.hurt - dt * 3.2);
      if (player.downTime !== null) {
        player.downTime += dt;
        player.down = lying(player.downTime);
        if (player.downTime >= DOWN_TIME && player.hp <= 0) {
          player.hp = player.maxHp;
          updateHUD();
        }
        if (player.downTime >= DOWN_TIME + RISE_TIME) {
          player.downTime = null;
          player.down = 0;
          player.safeTimer = 1.5;
        }
      }
      if (missionTimer !== null) {
        const prevSec = Math.ceil(missionTimer);
        missionTimer = Math.max(0, missionTimer - dt);
        if (Math.ceil(missionTimer) !== prevSec) updateHUD();
        if (missionTimer <= 0 && !coop.guest) {
          endMission(city() ? "finish" : "gameover");
          return;
        }
      }
      if (rebarStruggle.active) {
        if (rebarStruggle.mode === "foldFail") {
          if (rebarStruggle.giveUpTimer > 0) {
            rebarStruggle.giveUpTimer -= dt;
            rebarStruggle.power = Math.max(0, rebarStruggle.power - dt * 3);
            player.rebarFailPower = rebarStruggle.power;
            if (rebarStruggle.giveUpTimer <= 0) {
              rebarStruggle.active = false;
              player.rebarFailMode = false;
              player.rebarFailPower = 0;
              player.rebarFailProgress = 0;
              player.rebarFailShow = 0;
              updateHUD();
            }
          } else if (rebarStruggle.showTimer > 0) {
            rebarStruggle.showTimer -= dt;
            player.rebarFailShow = 1 - Math.max(0, rebarStruggle.showTimer) / BUNDLE_SHOW;
            if (rebarStruggle.showTimer <= 0) {
              rebarStruggle.giveUpTimer = 0.6;
              player.rebarFailDropped = true;
              spawnDroppedFoldedBundle(player.root.position, getForwardVec());
            }
          } else {
            // Smoothly fold the 5-rebar bundle over 5-6 attempts (1s cooldown between L taps)
            rebarStruggle.power = Math.max(0.1, rebarStruggle.power - dt * 1.3);
            rebarStruggle.foldVel += ((rebarStruggle.foldTarget - rebarStruggle.foldProg) * 42 - rebarStruggle.foldVel * 13) * dt;
            rebarStruggle.foldProg += rebarStruggle.foldVel * dt;
            player.rebarFailPower = rebarStruggle.power;
            player.rebarFailProgress = rebarStruggle.foldProg;
            document.getElementById("struggle-fill").style.width = Math.min(100, rebarStruggle.foldProg * 100) + "%";
            if (rebarStruggle.attempts >= rebarStruggle.maxAttempts && rebarStruggle.foldProg >= 0.985) {
              rebarStruggle.showTimer = BUNDLE_SHOW;
              bendDone(rebarStruggle.pickup, false);
              coop.bent(rebarStruggle.pickup, false);
              sfx.rebar();
              showCallout(I18N[currentLang].calloutUnbendable);
            }
          }
        } else {
          // Thick Rebar holds its current bend when you pause tapping [L] (no unbending!)
          rebarStruggle.progress += (rebarStruggle.target - rebarStruggle.progress) * (1 - Math.exp(-dt * 6));
          player.rebarAnimTimer = REBAR_ANIM_DURATION * (1 - rebarStruggle.progress * 0.88);
          document.getElementById("struggle-fill").style.width = Math.min(100, rebarStruggle.progress * 100) + "%";
          if (rebarStruggle.progress >= 0.96) {
            rebarStruggle.active = false;
            player.rebarAnimTimer = REBAR_ANIM_DURATION * 0.12;
            player.rebarTimer = 20.0;
            bendDone(rebarStruggle.pickup, true);
            coop.bent(rebarStruggle.pickup, true);
            playRebarSlice(0.86, 1.0);
            spawnShockwave(player.root.position, 0xffc43d);
            showCallout(I18N[currentLang].calloutThickRebar);
            updateHUD();
          }
        }
      }
      if (player.rebarTimer > 0) {
        player.rebarTimer -= dt;
        if (player.rebarTimer <= 0) {
          player.rebarTimer = 0;
          player.rebarArmCoil.visible = false;
          fpRig.fpRebarCoil.visible = false;
          updateHUD();
        }
      }

      pendingHits = pendingHits.filter(h => {
        h.t -= dt;
        if (h.t > 0) return true;
        h.run();
        return false;
      });
      player.pullTimer = Math.max(0, (player.pullTimer || 0) - dt);

      // Movement (3rd-Person vs 1st-Person, Keyboard + Virtual Joystick)
      let mx = 0, mz = 0;
      let moving = false;
      const hasJoy = Math.hypot(joyVec.x, joyVec.y) > 0.12;
      if (rebarStruggle.active || roomMenu || player.downTime !== null) {
        // Lock movement while thick rebar is half-bent on the arm
        mx = 0; mz = 0; moving = false;
      } else if (cameraMode === "1p") {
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
        if (city()) {
          const c = Math.cos(camYaw), s = Math.sin(camYaw);
          [mx, mz] = [c * mx + s * mz, c * mz - s * mx];
        }
      }

      const pace = moving ? player.speed / Math.max(1, Math.hypot(mx, mz)) : 0;
      const ease = 1 - Math.exp(-dt * (moving ? 7 : 10));
      walkVel.x += (mx * pace - walkVel.x) * ease;
      walkVel.z += (mz * pace - walkVel.z) * ease;
      const walking = moving || Math.hypot(walkVel.x, walkVel.z) > 0.12;
      if (walking) {
        player.root.position.x += walkVel.x * dt;
        player.root.position.z += walkVel.z * dt;
        keepInside(player.root.position);
        if (moving && cameraMode === "3p") {
          player.root.rotation.y = Math.atan2(mx, mz);
        }
        AbiWorld.collide(player.root.position, 0.7, player.air);
        player.walkPhase += dt * 11;
        player.leftLeg.rotation.x = Math.sin(player.walkPhase) * 0.55;
        player.rightLeg.rotation.x = -Math.sin(player.walkPhase) * 0.55;
      } else {
        player.leftLeg.rotation.x *= 0.85;
        player.rightLeg.rotation.x *= 0.85;
      }
      coop.separate(player.root.position, dt);
      fall(dt);
      recycle(dt);
      drawMap();

      // Arm attack / rebar bend / walk animations (3P + 1P)
      if (player.rebarAnimTimer > 0) {
        if (!rebarStruggle.active) {
          player.rebarAnimTimer = Math.max(0, player.rebarAnimTimer - dt);
        }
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
          const p = 1 - player.attackTimer / 0.58; // 0 -> 1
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
          const p = 1 - player.attackTimer / 0.58; // 0 -> 1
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

      player.root.position.y += player.air;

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
          if (city()) c.group.visible = c.pos.distanceTo(player.root.position) < 190;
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

      // Rebar Pickup collision (normal + thick hard-to-bend rebar)
      rebarPickups.forEach((r, i) => {
        if (r.collected) return;
        r.group.userData.ring.material.opacity = (r.thick ? 0.55 : 0.35) + Math.sin(now * (r.thick ? 0.008 : 0.004)) * 0.22;
        if (city()) r.group.visible = r.pos.distanceTo(player.root.position) < 190;
        if (r.pos.distanceTo(player.root.position) < 2.0 && player.downTime === null && !(city() && player.thickQueue.length >= HOLD)) {
          if (coop.active) coop.want(i);
          else takePickup(i, true);
        }
      });

      // Truck Pull prompt & Tow Rope
      if (truckObj && !truckObj.pulled) {
        const goal = truckObj.startX - (truckObj.progress / 100) * 10;
        const step = (goal - truckObj.group.position.x) * (1 - Math.exp(-dt * 3.2));
        truckObj.group.position.x += step;
        truckObj.solid.x += step;
        if (Math.abs(step) > 0.002 && player.root.position.distanceTo(truckObj.group.position) < 9) {
          if (!coop.active || now - player.pulledAt < 1500) {
            player.root.position.x = THREE.MathUtils.clamp(player.root.position.x + step, -23, 23);
            player.walkPhase += Math.abs(step) * 1.4;
          }
          AbiWorld.collide(player.root.position);
        }
        truckObj.wheels.forEach(w => { w.rotation.z -= step / 0.85; });
        if (truckObj.progress >= 100 && truckObj.group.position.x - goal < 0.2) truckDone();
      }
      if (truckObj && !truckObj.pulled) {
        const dist = player.root.position.distanceTo(truckObj.group.position);
        const prompt = document.getElementById("pull-prompt");
        if (dist < 7.5) {
          prompt.textContent = I18N[currentLang].pullPrompt;
          prompt.classList.remove("hidden");
          if (towRope) {
            towRope.visible = true;
            const pA = window.ElminRig?.handPoint(new THREE.Vector3()) || player.root.position.clone().add(new THREE.Vector3(0, 1.5, 0));
            const pB = truckObj.group.position.clone().add(truckObj.hook);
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
      if (coop.canHelp()) {
        const prompt = document.getElementById("pull-prompt");
        prompt.textContent = I18N[currentLang].room.helpPrompt;
        prompt.classList.remove("hidden");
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
        if (dr.lying) dr.mesh.quaternion.slerp(dr.lying, 1 - Math.exp(-dt * 8));
        else dr.mesh.rotation.z += dr.rotVel * dt;
        const floor = dr.lying ? 0.1 : 0.18;
        if (dr.mesh.position.y <= floor) {
          dr.mesh.position.y = floor;
          if (Math.abs(dr.vel.y) > 2.2) {
            dr.vel.y = -dr.vel.y * 0.32;
            dr.vel.x *= 0.5;
            dr.vel.z *= 0.5;
            sfx.rebar();
          } else {
            dr.landed = true;
            if (dr.lying) dr.mesh.quaternion.copy(dr.lying);
            else dr.mesh.rotation.set(0, dr.mesh.rotation.y, dr.flat ? 0 : Math.PI / 2);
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
        camRig.focus = null;
        camera.rotation.order = "YXZ";
        camera.position.set(
          player.root.position.x + (shakeTime > 0 ? (Math.random() - 0.5) * 0.25 : 0),
          3.65 + player.air - 2.75 * player.down + (shakeTime > 0 ? (Math.random() - 0.5) * 0.25 : 0),
          player.root.position.z
        );
        if (shakeTime > 0) shakeTime -= dt;
        camera.rotation.y = fpYaw + Math.PI;
        camera.rotation.x = fpPitch;
        camera.rotation.z = 0;
      } else {
        camera.rotation.order = "XYZ";
        const folding = player.rebarFailMode && !player.rebarFailDropped;
        closeUp += ((player.rebarAnimTimer > 0.35 || folding ? 1 : 0) - closeUp) * (1 - Math.exp(-dt * 3));
        if ((player.rebarAnimTimer > 0 || folding) && !moving) {
          const turn = Math.atan2(Math.sin(0.55 - player.root.rotation.y), Math.cos(0.55 - player.root.rotation.y));
          player.root.rotation.y += turn * (1 - Math.exp(-dt * 7));
        }
        const here = player.root.position;
        if (city()) {
          orbit(dt, moving);
        } else {
        if (!camRig.focus) {
          camRig.focus = here.clone().setY(0);
          camRig.last.copy(camRig.focus);
          camRig.offset.copy(camera.position).sub(camRig.focus);
        }
        if (dt > 0) {
          const rate = 6, fade = Math.exp(-rate * dt);
          ["x", "z"].forEach(k => {
            const lead = (here[k] - camRig.last[k]) / (rate * dt);
            camRig.focus[k] = here[k] - lead + (camRig.focus[k] - camRig.last[k] + lead) * fade;
            camRig.last[k] = here[k];
          });
          const settle = 1 - Math.exp(-5 * dt);
          camRig.offset.x += (0.9 * closeUp - camRig.offset.x) * settle;
          camRig.offset.y += (9.2 - 4.7 * closeUp - camRig.offset.y) * settle;
          camRig.offset.z += (12.2 - 4.9 * closeUp - camRig.offset.z) * settle;
        }
        camera.position.copy(camRig.focus).add(camRig.offset);
        camera.lookAt(camRig.focus.x, 1.8 + 0.75 * closeUp, camRig.focus.z);
        }
        if (shakeTime > 0) {
          shakeTime -= dt;
          camera.position.x += (Math.random() - 0.5) * 0.14;
          camera.position.y += (Math.random() - 0.5) * 0.14;
        }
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

    if (city() && player) AbiWorld.follow(player.root.position);
    window.ElminRig?.update(player, now);
    coop.update(dt, now);
    AbiWorld.update(gameState === "paused" ? 0 : dt, camera, !!player && (coop.moving || player.hurt > 0 || player.downTime !== null || player.attackTimer > 0 || player.rebarAnimTimer > 0 || player.rebarFailMode || player.pullTimer > 0 || player.rise !== 0 || Math.hypot(walkVel.x, walkVel.z) > 0.05));
    renderer.render(scene, camera);
  }

  const coop = window.AbiCoop({
    camera, keys, breakables, material: rustyRebarMat,
    text: () => I18N[currentLang],
    get player() { return player; },
    get state() { return gameState; },
    get mission() { return selectedMissionIdx; },
    get struggle() { return rebarStruggle; },
    get pickups() { return rebarPickups; },
    get truck() { return truckObj; },
    get progress() { return missionProgress; },
    get score() { return score; },
    set score(v) { score = v; },
    get timer() { return missionTimer; },
    set timer(v) { missionTimer = v; },
    get menuOpen() { return roomMenu; },
    showCallout, updateHUD, ensureAudio, enterFullscreen, atLevel, applyStrike, takePickup, returnPickup, bendDone, pullStep, truckDone,
    get race() { return race; },
    set race(v) { race = v; },
    get marks() { return marks; },
    setMarks(list, sure) {
      list.forEach((v, i) => { if (Number.isFinite(v) && i < 4 && (sure || i !== coop.slot || v > marks[i])) marks[i] = v; });
      score = marks[coop.slot];
    },
    city, spawnAt, place, layout, setLayout, recycle, whenShown, paintRace, keepInside,
    hurtPlayer, pushRebar, checkVictory, beginMission, endMission, returnToMenu, togglePause,
    free: () => !occupied(),
    selectMission(i) { selectedMissionIdx = i; applyTranslations(); },
    sounds: {
      abi: playAbiVoice, hit: playDoorHitAudio, wrap: playRebarAudio, slice: playRebarSlice, fold: playFoldSound,
      rebar: () => sfx.rebar(), pull: () => sfx.pull()
    },
    dust: (pos) => spawnShockwave(pos, 0xb55428),
    dropBent: spawnDroppedBentRebar,
    dropBundle: spawnDroppedFoldedBundle,
    is1p: () => cameraMode === "1p"
  });

  // Init
  applyTranslations();
  loadMission(0);
  requestAnimationFrame(animate);
})();
