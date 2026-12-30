const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const LOGICAL_WIDTH = 960;
const LOGICAL_HEIGHT = 540;
const MAX_DELTA_TIME = 0.05;
const MAX_STEAM_PARTICLES = 180;
const MAX_SPARKS = 60;

const GROUND_Y = 420;
const GRAVITY = 1350;
const MOVE_SPEED = 250;
const MOVE_ACCEL = 1800;
const GROUND_FRICTION = 2100;
const AIR_DRAG = 900;
const JUMP_VELOCITY = -540;
const COYOTE_TIME = 0.1;
const JUMP_BUFFER_TIME = 0.1;

const keys = {
  left: false,
  right: false,
  jump: false,
};

const mouse = {
  x: 0,
  y: 0,
  hoveredContact: -1,
};

function createInitialCommutator() {
  return [
    { id: 0, label: "C1", active: true, angle: -Math.PI * 0.75 },
    { id: 1, label: "C2", active: false, angle: -Math.PI * 0.25 },
    { id: 2, label: "C3", active: true, angle: Math.PI * 0.25 },
    { id: 3, label: "C4", active: false, angle: Math.PI * 0.75 },
  ];
}

const state = {
  screen: "menu", // "menu" | "levelSelect" | "playing" | "paused" | "victory" | "gameover"
  level: 1,
  levelName: "Calm Basin",
  elapsed: 0,
  fps: 0,
  pressure: 0.25,
  stabilizeTimer: 0,
  menuButtons: [],
  embers: [],
  steamParticles: [],
  sparks: [],
  geysers: [
    {
      x: 275,
      y: GROUND_Y,
      maxHeight: 155,
      width: 28,
      phase: "charging",
      timer: 0,
      durations: { charging: 2.2, warning: 1.0, eruption: 1.8, cooldown: 1.6 },
    },
    {
      x: 595,
      y: 285,
      maxHeight: 135,
      width: 26,
      phase: "eruption",
      timer: 0.4,
      durations: { charging: 2.0, warning: 1.0, eruption: 1.7, cooldown: 1.8 },
    },
  ],
  gears: [
    { x: 790, y: 315, radius: 26, teeth: 10, speed: 1.1, angle: 0, color: "#64748b" },
    { x: 834, y: 342, radius: 18, teeth: 8, speed: -1.6, angle: 0.4, color: "#94a3b8" },
  ],
  pistonPhase: 0,
  platforms: [
    // Left stepped rocky ascent
    { x: 45, y: 355, width: 130, height: 22, style: "rock", safe: true },
    { x: 195, y: 290, width: 120, height: 20, style: "rock" },
    { x: 80, y: 225, width: 115, height: 20, style: "rock" },

    // Central elevated path & bridge
    { x: 355, y: 245, width: 165, height: 16, style: "metal", safe: true },
    { x: 555, y: 285, width: 130, height: 16, style: "metal" },

    // Right industrial deck & upper catwalk
    { x: 720, y: 290, width: 185, height: 16, style: "metal", safe: true },
    { x: 645, y: 215, width: 150, height: 14, style: "metal" },
  ],
  commutator: {
    cx: 865,
    cy: 86,
    radius: 44,
    rotorAngle: 0,
    contacts: createInitialCommutator(),
    brushes: { leftConnected: true, rightConnected: false },
    dcAligned: false,
    dcFlow: 0,
    powerBoost: false,
  },
  interactTarget: {
    x: 705,
    y: GROUND_Y,
    range: 56,
    isNear: false,
    message: "",
    messageTimer: 0,
  },
  player: {
    x: 480,
    y: GROUND_Y,
    vx: 0,
    vy: 0,
    width: 28,
    height: 48,
    facing: 1,
    onGround: true,
    coyoteTimer: 0,
    jumpBufferTimer: 0,
    hazardTimer: 0,
    animState: "idle",
    animTimer: 0,
    landTimer: 0,
  },
};

let audioCtx = null;

function ensureAudio() {
  if (!audioCtx) {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (AudioCtx) {
      audioCtx = new AudioCtx();
    }
  }
  if (audioCtx && audioCtx.state === "suspended") {
    audioCtx.resume();
  }
}

function playTone(freqStart, freqEnd, duration, type = "sine", gainVal = 0.08) {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const gain = audioCtx.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freqStart, now);
  osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
  gain.gain.setValueAtTime(gainVal, now);
  gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
  osc.connect(gain);
  gain.connect(audioCtx.destination);
  osc.start(now);
  osc.stop(now + duration);
}

function playJumpSound() {
  playTone(220, 480, 0.12, "triangle", 0.07);
}

function playSwitchSound(active) {
  playTone(active ? 520 : 320, active ? 780 : 210, 0.08, "square", 0.05);
}

function playHazardSound() {
  playTone(160, 75, 0.18, "sawtooth", 0.08);
}

function spawnSparks(x, y, count = 8) {
  for (let i = 0; i < count; i++) {
    if (state.sparks.length >= MAX_SPARKS) {
      state.sparks.shift();
    }
    const angle = Math.random() * Math.PI * 2;
    const speed = 60 + Math.random() * 140;
    state.sparks.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed - 40,
      life: 0,
      maxLife: 0.25 + Math.random() * 0.25,
    });
  }
}
function setupCanvas() {
  canvas.width = LOGICAL_WIDTH * dpr;
  canvas.height = LOGICAL_HEIGHT * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function initEmbers() {
  state.embers = [];
  for (let i = 0; i < 45; i++) {
    state.embers.push({
      x: Math.random() * LOGICAL_WIDTH,
      y: Math.random() * LOGICAL_HEIGHT,
      radius: 1 + Math.random() * 2.2,
      vy: -(12 + Math.random() * 26),
      vx: (Math.random() - 0.5) * 14,
      alpha: 0.3 + Math.random() * 0.6,
      hue: Math.random() > 0.35 ? 24 : 45, // orange or gold
    });
  }
}

function spawnSteam(x, y, count, speedScale = 1) {
  for (let i = 0; i < count; i++) {
    if (state.steamParticles.length >= MAX_STEAM_PARTICLES) {
      state.steamParticles.shift();
    }
    state.steamParticles.push({
      x: x + (Math.random() - 0.5) * 14,
      y,
      vx: (Math.random() - 0.5) * 36 * speedScale,
      vy: -(90 + Math.random() * 140) * speedScale,
      radius: 5 + Math.random() * 10,
      life: 0,
      maxLife: 0.9 + Math.random() * 0.9,
      tint: Math.random() > 0.25 ? "rgba(224, 242, 254," : "rgba(253, 224, 71,",
    });
  }
}

function updatePlayer(dt) {
  const p = state.player;
  const moveDir = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);

  // Horizontal acceleration and friction
  if (moveDir !== 0) {
    p.vx += moveDir * MOVE_ACCEL * dt;
    if (Math.abs(p.vx) > MOVE_SPEED) {
      p.vx = moveDir * MOVE_SPEED;
    }
    p.facing = moveDir;
  } else {
    const decel = (p.onGround ? GROUND_FRICTION : AIR_DRAG) * dt;
    if (Math.abs(p.vx) <= decel) {
      p.vx = 0;
    } else {
      p.vx -= Math.sign(p.vx) * decel;
    }
  }

  // Coyote time & jump buffer
  if (p.onGround) {
    p.coyoteTimer = COYOTE_TIME;
  } else {
    p.coyoteTimer = Math.max(0, p.coyoteTimer - dt);
  }

  if (p.jumpBufferTimer > 0) {
    p.jumpBufferTimer = Math.max(0, p.jumpBufferTimer - dt);
  }

  if (p.jumpBufferTimer > 0 && p.coyoteTimer > 0) {
    p.vy = JUMP_VELOCITY;
    p.onGround = false;
    p.coyoteTimer = 0;
    p.jumpBufferTimer = 0;
    p.landTimer = 0;
    playJumpSound();
  }

  // Variable jump height when releasing jump early
  if (!keys.jump && p.vy < -180) {
    p.vy += GRAVITY * 1.4 * dt;
  }

  // Apply gravity
  p.vy += GRAVITY * dt;

  const halfW = p.width / 2;

  // --- Horizontal movement & platform side collisions ---
  p.x += p.vx * dt;
  if (p.x < halfW + 8) {
    p.x = halfW + 8;
    p.vx = 0;
  } else if (p.x > LOGICAL_WIDTH - halfW - 8) {
    p.x = LOGICAL_WIDTH - halfW - 8;
    p.vx = 0;
  }

  for (const plat of state.platforms) {
    const overlapY = p.y > plat.y && p.y - p.height < plat.y + plat.height;
    if (!overlapY) continue;

    if (p.vx > 0 && p.x + halfW > plat.x && p.x - halfW < plat.x) {
      p.x = plat.x - halfW;
      p.vx = 0;
    } else if (p.vx < 0 && p.x - halfW < plat.x + plat.width && p.x + halfW > plat.x + plat.width) {
      p.x = plat.x + plat.width + halfW;
      p.vx = 0;
    }
  }

  // --- Vertical movement & platform top/bottom collisions ---
  const prevY = p.y;
  const wasOnGround = p.onGround;
  const impactVy = p.vy;
  p.y += p.vy * dt;
  p.onGround = false;

  for (const plat of state.platforms) {
    const overlapX = p.x + halfW > plat.x && p.x - halfW < plat.x + plat.width;
    if (!overlapX) continue;

    // Landing on top of platform
    if (p.vy >= 0 && prevY <= plat.y && p.y >= plat.y) {
      p.y = plat.y;
      p.vy = 0;
      p.onGround = true;
    } else if (p.vy < 0 && prevY - p.height >= plat.y + plat.height && p.y - p.height <= plat.y + plat.height) {
      // Hitting underside of platform
      p.y = plat.y + plat.height + p.height;
      p.vy = 0;
    }
  }

  // Ground collision
  if (p.y >= GROUND_Y) {
    p.y = GROUND_Y;
    p.vy = 0;
    p.onGround = true;
  }

  if (p.onGround && !wasOnGround && impactVy > 120) {
    p.landTimer = 0.14;
  }

  if (p.landTimer > 0) {
    p.landTimer = Math.max(0, p.landTimer - dt);
  }
  if (p.hazardTimer > 0) {
    p.hazardTimer = Math.max(0, p.hazardTimer - dt);
  }

  // Environmental hazard: hot mineral pool on ground (x: 295..485)
  if (p.onGround && p.y >= GROUND_Y - 2 && p.x > 305 && p.x < 475) {
    p.vy = -340;
    p.vx = p.x < 390 ? -220 : 220;
    p.onGround = false;
    p.hazardTimer = 0.35;
    playHazardSound();
    state.interactTarget.message = "Hazard: Superheated Pool!";
    state.interactTarget.messageTimer = 1.2;
  }

  // Check proximity to interactive console
  const target = state.interactTarget;
  target.isNear = Math.abs(p.x - target.x) <= target.range && Math.abs(p.y - target.y) < 10;
  if (target.messageTimer > 0) {
    target.messageTimer = Math.max(0, target.messageTimer - dt);
  }

  // Determine animation state
  let nextState = "idle";
  if (!p.onGround) {
    nextState = p.vy < 0 ? "jump" : "fall";
  } else if (p.landTimer > 0) {
    nextState = "land";
  } else if (Math.abs(p.vx) > 15) {
    nextState = "walk";
  }

  if (nextState !== p.animState) {
    p.animState = nextState;
    p.animTimer = 0;
  } else {
    p.animTimer += dt;
  }
}

function loadLevel(levelNum) {
  state.level = levelNum;
  const p = state.player;
  p.x = 120;
  p.y = GROUND_Y;
  p.vx = 0;
  p.vy = 0;
  p.facing = 1;
  p.onGround = true;
  p.animState = "idle";
  p.animTimer = 0;
  p.landTimer = 0;
  p.hazardTimer = 0;

  state.commutator.contacts = createInitialCommutator();
  state.commutator.brushes = { leftConnected: true, rightConnected: false };
  state.commutator.dcAligned = false;
  state.commutator.dcFlow = 0;
  state.commutator.powerBoost = false;
  state.pressure = 0.25;
  state.stabilizeTimer = 0;

  if (levelNum === 1) {
    state.levelName = "Calm Basin";
    state.platforms = [
      { x: 95, y: 355, width: 145, height: 20, style: "rock", safe: true },
      { x: 325, y: 310, width: 165, height: 18, style: "metal", safe: true },
      { x: 560, y: 340, width: 135, height: 18, style: "rock", safe: true },
      { x: 720, y: 290, width: 185, height: 16, style: "metal", safe: true },
    ];
    state.geysers = [
      {
        x: 275,
        y: GROUND_Y,
        maxHeight: 145,
        width: 28,
        phase: "charging",
        timer: 0,
        durations: { charging: 2.6, warning: 1.2, eruption: 1.6, cooldown: 2.0 },
      },
    ];
  } else {
    state.levelName = "Twin Vent Basin";
    state.platforms = [
      // Lower lane
      { x: 55, y: 355, width: 135, height: 20, style: "rock", safe: true },
      { x: 350, y: 345, width: 165, height: 18, style: "metal" },
      { x: 560, y: 340, width: 135, height: 18, style: "rock" },

      // Upper lane (split path)
      { x: 185, y: 275, width: 125, height: 18, style: "rock" },
      { x: 365, y: 225, width: 165, height: 16, style: "metal", safe: true },
      { x: 565, y: 255, width: 130, height: 16, style: "metal" },

      // Right industrial deck
      { x: 720, y: 290, width: 185, height: 16, style: "metal", safe: true },
    ];
    state.geysers = [
      {
        x: 275,
        y: GROUND_Y,
        maxHeight: 155,
        width: 28,
        phase: "charging",
        timer: 0,
        durations: { charging: 1.9, warning: 0.9, eruption: 1.8, cooldown: 1.3 },
      },
      {
        x: 460,
        y: 345,
        maxHeight: 115,
        width: 24,
        phase: "warning",
        timer: 0.2,
        durations: { charging: 1.8, warning: 0.9, eruption: 1.6, cooldown: 1.4 },
      },
      {
        x: 615,
        y: 255,
        maxHeight: 125,
        width: 26,
        phase: "eruption",
        timer: 0.4,
        durations: { charging: 1.8, warning: 0.9, eruption: 1.7, cooldown: 1.5 },
      },
    ];
  }
}

function restartGame() {
  loadLevel(state.level);
  state.screen = "playing";
  state.interactTarget.message = `Level ${state.level}: ${state.levelName} restarted`;
  state.interactTarget.messageTimer = 1.6;
}

function triggerInteraction() {
  if (!state.interactTarget.isNear) return;
  state.commutator.powerBoost = !state.commutator.powerBoost;
  state.interactTarget.message = state.commutator.powerBoost
    ? "Turbine Overdrive: ON"
    : "Turbine Overdrive: OFF";
  state.interactTarget.messageTimer = 2.0;
}

function update(dt) {
  state.elapsed += dt;
  if (state.screen !== "playing") {
    return;
  }

  const activeCount = state.commutator.contacts.filter((c) => c.active).length;
  const brushesConnected = state.commutator.brushes.leftConnected && state.commutator.brushes.rightConnected;
  const c = state.commutator.contacts;
  const hasOpposingPair = (c[0].active && c[2].active) || (c[1].active && c[3].active);
  state.commutator.dcAligned = brushesConnected && hasOpposingPair;
  const targetFlow = state.commutator.dcAligned ? 1 : 0;
  state.commutator.dcFlow += (targetFlow - state.commutator.dcFlow) * Math.min(1, dt * 6);

  // Pressure rises on electrical interruption, vents on restoration
  const pressureRate = state.commutator.dcAligned ? -0.22 : 0.14 * (state.level >= 2 ? 1.35 : 1);
  state.pressure = Math.max(0.05, Math.min(1, state.pressure + pressureRate * dt));

  // Victory & Game Over checks
  if (state.pressure >= 1.0) {
    state.screen = "gameover";
    playHazardSound();
    return;
  }
  if (state.commutator.dcAligned) {
    state.stabilizeTimer += dt;
    if (state.stabilizeTimer >= 2.5) {
      state.screen = "victory";
      playSwitchSound(true);
      return;
    }
  } else {
    state.stabilizeTimer = Math.max(0, state.stabilizeTimer - dt * 0.5);
  }

  const flowMultiplier = state.commutator.dcAligned ? 1 : 0.35;
  const levelMultiplier = state.level >= 2 ? 1.85 : 1.0;
  const speedMultiplier = (0.4 + activeCount * 0.3) * flowMultiplier * levelMultiplier * (state.commutator.powerBoost ? 1.6 : 1);
  state.pistonPhase += dt * 2.8 * speedMultiplier;
  state.commutator.rotorAngle = (state.commutator.rotorAngle + dt * 2.4 * speedMultiplier) % (Math.PI * 2);
  updatePlayer(dt);

  // Rotate industrial gears
  for (const gear of state.gears) {
    gear.angle += gear.speed * speedMultiplier * dt;
  }

  // Update ambient embers
  for (const e of state.embers) {
    e.x += (e.vx + Math.sin(state.elapsed * 1.5 + e.y * 0.02) * 8) * dt;
    e.y += e.vy * dt;
    if (e.y < -10) {
      e.y = LOGICAL_HEIGHT + 10;
      e.x = Math.random() * LOGICAL_WIDTH;
    }
    if (e.x < -10) e.x = LOGICAL_WIDTH + 10;
    if (e.x > LOGICAL_WIDTH + 10) e.x = -10;
  }

  // Update steam vents (charging -> warning -> eruption -> cooldown)
  const VENT_ORDER = ["charging", "warning", "eruption", "cooldown"];
  for (const v of state.geysers) {
    v.timer += dt;
    const phaseDur = v.durations[v.phase];
    if (v.timer >= phaseDur) {
      v.timer -= phaseDur;
      const nextIdx = (VENT_ORDER.indexOf(v.phase) + 1) % VENT_ORDER.length;
      v.phase = VENT_ORDER[nextIdx];
    }

    if (v.phase === "charging" && Math.random() < 0.12) {
      spawnSteam(v.x, v.y - 6, 1, 0.25);
    } else if (v.phase === "warning" && Math.random() < 0.45) {
      spawnSteam(v.x, v.y - 8, 1, 0.55);
    } else if (v.phase === "eruption") {
      spawnSteam(v.x, v.y - 10, 2, 1.35);

      // Temporarily block pathway: push player back if touching active steam column
      const p = state.player;
      const halfW = p.width / 2;
      const ventLeft = v.x - v.width / 2;
      const ventRight = v.x + v.width / 2;
      const ventTop = v.y - v.maxHeight;
      const overlapX = p.x + halfW > ventLeft && p.x - halfW < ventRight;
      const overlapY = p.y > ventTop && p.y - p.height < v.y;

      if (overlapX && overlapY) {
        const pushDir = p.x < v.x ? -1 : 1;
        p.vx = pushDir * 320;
        p.vy = Math.min(p.vy, -240);
        p.onGround = false;
        p.hazardTimer = 0.35;
        playHazardSound();
      }
    }
  }

  // Industrial smokestack vent
  if (Math.random() < 0.35) {
    spawnSteam(875, 198, 1, 0.4);
  }

  // Update steam particles
  for (let i = state.steamParticles.length - 1; i >= 0; i--) {
    const p = state.steamParticles[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      state.steamParticles.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy *= 0.985;
    p.radius += 10 * dt;
  }

  // Update electrical sparks
  if (state.commutator.dcAligned && Math.random() < 0.18) {
    spawnSparks(835 - 24, 248, 2);
  }
  for (let i = state.sparks.length - 1; i >= 0; i--) {
    const s = state.sparks[i];
    s.life += dt;
    if (s.life >= s.maxLife) {
      state.sparks.splice(i, 1);
      continue;
    }
    s.vy += 380 * dt;
    s.x += s.vx * dt;
    s.y += s.vy * dt;
  }
}

function drawSkyAndAtmosphere() {
  const skyGrad = ctx.createLinearGradient(0, 0, 0, GROUND_Y);
  skyGrad.addColorStop(0, "#160a2c");
  skyGrad.addColorStop(0.42, "#3b1747");
  skyGrad.addColorStop(0.76, "#88292f");
  skyGrad.addColorStop(1, "#d97706");
  ctx.fillStyle = skyGrad;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  // Atmospheric geothermal glow on horizon
  const sunGlow = ctx.createRadialGradient(480, GROUND_Y - 20, 20, 480, GROUND_Y - 20, 360);
  sunGlow.addColorStop(0, "rgba(251, 146, 60, 0.45)");
  sunGlow.addColorStop(0.5, "rgba(234, 88, 12, 0.18)");
  sunGlow.addColorStop(1, "rgba(234, 88, 12, 0)");
  ctx.fillStyle = sunGlow;
  ctx.fillRect(0, 0, LOGICAL_WIDTH, GROUND_Y);
}

function drawMountainLayer(points, fillStyle, glowColor) {
  ctx.beginPath();
  ctx.moveTo(0, GROUND_Y);
  for (const [px, py] of points) {
    ctx.lineTo(px, py);
  }
  ctx.lineTo(LOGICAL_WIDTH, GROUND_Y);
  ctx.closePath();
  ctx.fillStyle = fillStyle;
  ctx.fill();

  if (glowColor) {
    ctx.strokeStyle = glowColor;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }
}

function drawBackgroundMountains() {
  // Far volcanic peaks
  drawMountainLayer(
    [
      [0, 320],
      [110, 220],
      [210, 270],
      [340, 175],
      [455, 265],
      [580, 195],
      [710, 255],
      [840, 185],
      [960, 260],
    ],
    "#28133b",
    "rgba(251, 146, 60, 0.18)"
  );

  // Midground basalt ridges
  drawMountainLayer(
    [
      [0, 355],
      [85, 295],
      [190, 340],
      [295, 260],
      [410, 335],
      [525, 275],
      [645, 340],
      [770, 285],
      [890, 335],
      [960, 310],
    ],
    "#3a1c36",
    "rgba(245, 158, 11, 0.22)"
  );
}

function drawGeothermalPoolsAndGround() {
  // Base volcanic ground
  const groundGrad = ctx.createLinearGradient(0, GROUND_Y, 0, LOGICAL_HEIGHT);
  groundGrad.addColorStop(0, "#291b25");
  groundGrad.addColorStop(0.35, "#1c131a");
  groundGrad.addColorStop(1, "#0f0a0e");
  ctx.fillStyle = groundGrad;
  ctx.fillRect(0, GROUND_Y, LOGICAL_WIDTH, LOGICAL_HEIGHT - GROUND_Y);

  // Glowing magma veins in ground
  ctx.strokeStyle = "rgba(249, 115, 22, 0.55)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(40, GROUND_Y + 42);
  ctx.lineTo(130, GROUND_Y + 58);
  ctx.lineTo(220, GROUND_Y + 48);
  ctx.moveTo(420, GROUND_Y + 65);
  ctx.lineTo(520, GROUND_Y + 52);
  ctx.lineTo(610, GROUND_Y + 75);
  ctx.stroke();

  // Colorful turquoise mineral pool
  const shimmer = Math.sin(state.elapsed * 2.2) * 0.08 + 0.92;
  const poolGrad = ctx.createLinearGradient(300, GROUND_Y + 12, 480, GROUND_Y + 34);
  poolGrad.addColorStop(0, `rgba(20, 184, 166, ${shimmer})`);
  poolGrad.addColorStop(0.5, `rgba(34, 211, 238, ${shimmer})`);
  poolGrad.addColorStop(1, `rgba(245, 158, 11, ${shimmer * 0.85})`);

  ctx.beginPath();
  ctx.ellipse(390, GROUND_Y + 24, 95, 14, 0, 0, Math.PI * 2);
  ctx.fillStyle = poolGrad;
  ctx.fill();
  ctx.lineWidth = 2;
  ctx.strokeStyle = "#f59e0b";
  ctx.stroke();
}

function drawVolcanicRock(x, y, width, height, highlightColor = "#573b46") {
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width * 0.22, y - height * 0.85);
  ctx.lineTo(x + width * 0.58, y - height);
  ctx.lineTo(x + width * 0.88, y - height * 0.55);
  ctx.lineTo(x + width, y);
  ctx.closePath();

  const rockGrad = ctx.createLinearGradient(x, y - height, x, y);
  rockGrad.addColorStop(0, highlightColor);
  rockGrad.addColorStop(1, "#1e141b");
  ctx.fillStyle = rockGrad;
  ctx.fill();

  // Warm rim light on top-left edge
  ctx.strokeStyle = "rgba(251, 146, 60, 0.35)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(x + width * 0.22, y - height * 0.85);
  ctx.lineTo(x + width * 0.58, y - height);
  ctx.stroke();
}

function drawVolcanicRocks() {
  drawVolcanicRock(25, GROUND_Y + 8, 95, 52, "#5b3a47");
  drawVolcanicRock(140, GROUND_Y + 10, 90, 26, "#4d313d");
  drawVolcanicRock(250, GROUND_Y + 14, 65, 34, "#63414e");
  drawVolcanicRock(515, GROUND_Y + 12, 85, 44, "#593845");
  drawVolcanicRock(605, GROUND_Y + 14, 92, 24, "#4b303c");
}

function drawGear(gear) {
  ctx.save();
  ctx.translate(gear.x, gear.y);
  ctx.rotate(gear.angle);

  ctx.fillStyle = gear.color;
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 2;

  for (let i = 0; i < gear.teeth; i++) {
    const a = (i / gear.teeth) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.fillRect(-4, -gear.radius - 6, 8, 8);
    ctx.restore();
  }

  ctx.beginPath();
  ctx.arc(0, 0, gear.radius, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(0, 0, gear.radius * 0.35, 0, Math.PI * 2);
  ctx.fillStyle = "#1e293b";
  ctx.fill();
  ctx.restore();
}

function drawSingleCommutator(mx, my) {
  const rotorR = 24;
  const activeCount = state.commutator.contacts.filter((c) => c.active).length;
  const { brushes } = state.commutator;
  const isEnergized = activeCount > 0 && brushes.leftConnected && brushes.rightConnected;

  // Mounting frame & connection conduits
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(mx - 36, my - 30, 72, 68);
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 2;
  ctx.strokeRect(mx - 36, my - 30, 72, 68);

  // Rotating segmented copper rotor
  ctx.save();
  ctx.translate(mx, my);
  ctx.rotate(state.commutator.rotorAngle);

  const segments = 8;
  for (let i = 0; i < segments; i++) {
    const a0 = (i / segments) * Math.PI * 2;
    const a1 = ((i + 0.82) / segments) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    ctx.arc(0, 0, rotorR, a0, a1);
    ctx.closePath();
    ctx.fillStyle = i % 2 === 0 ? "#d97706" : "#b45309";
    ctx.fill();
  }

  // Inner shaft
  ctx.beginPath();
  ctx.arc(0, 0, 7, 0, Math.PI * 2);
  ctx.fillStyle = "#94a3b8";
  ctx.fill();
  ctx.restore();

  // Brush contacts (left & right) - slide outward when disconnected
  const leftOffset = brushes.leftConnected ? 0 : -8;
  const rightOffset = brushes.rightConnected ? 0 : 8;

  ctx.fillStyle = brushes.leftConnected ? "#22d3ee" : "#ef4444";
  ctx.fillRect(mx - rotorR - 10 + leftOffset, my - 6, 10, 12);
  ctx.fillStyle = brushes.rightConnected ? "#22d3ee" : "#ef4444";
  ctx.fillRect(mx + rotorR + rightOffset, my - 6, 10, 12);

  // Connection points (terminals)
  const terminals = [
    { x: mx - 32, y: my - 22 },
    { x: mx + 32, y: my - 22 },
  ];
  for (const term of terminals) {
    ctx.beginPath();
    ctx.arc(term.x, term.y, 4, 0, Math.PI * 2);
    ctx.fillStyle = isEnergized ? "#22d3ee" : "#475569";
    ctx.fill();
  }

  // Electrical spark arc at brushes when energized
  if (isEnergized && Math.sin(state.elapsed * 28) > 0.35) {
    ctx.strokeStyle = "#67e8f9";
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(mx - rotorR - 1, my - 3);
    ctx.lineTo(mx - rotorR + 4, my);
    ctx.lineTo(mx - rotorR - 1, my + 3);
    ctx.stroke();
  }

  // Glowing current lines when DC flow is active
  if (state.commutator.dcFlow > 0.15) {
    const alpha = state.commutator.dcFlow * (0.65 + Math.sin(state.elapsed * 12) * 0.25);
    ctx.strokeStyle = `rgba(34, 211, 238, ${alpha.toFixed(2)})`;
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(mx - 32, my - 22);
    ctx.lineTo(754, 226);
    ctx.lineTo(754, 315);
    ctx.moveTo(742, 340);
    ctx.lineTo(705, 340);
    ctx.lineTo(705, GROUND_Y - 38);
    ctx.stroke();
  }

  // Electrical indicator LEDs
  for (let i = 0; i < 4; i++) {
    const ledOn = state.commutator.contacts[i].active;
    ctx.fillStyle = ledOn ? "#22d3ee" : "#334155";
    ctx.fillRect(mx - 22 + i * 13, my + 28, 8, 5);
  }
}

function drawCommutatorMachine() {
  drawSingleCommutator(835, 248);
  if (state.level >= 2) {
    drawSingleCommutator(445, 185);
  }
}

function drawIndustrialMachinery() {
  // Main geothermal plant housing
  ctx.fillStyle = "#334155";
  ctx.fillRect(720, 290, 185, GROUND_Y - 290 + 8);
  ctx.strokeStyle = "#64748b";
  ctx.lineWidth = 2;
  ctx.strokeRect(720, 290, 185, GROUND_Y - 290 + 8);

  // Smokestack
  ctx.fillStyle = "#475569";
  ctx.fillRect(855, 200, 40, 90);
  ctx.fillStyle = "#f97316";
  ctx.fillRect(853, 212, 44, 8);

  // Horizontal pipes
  ctx.fillStyle = "#475569";
  ctx.fillRect(675, 350, 50, 16);
  ctx.fillRect(675, 350, 16, GROUND_Y - 350 + 6);

  // Pulsing energy core window
  const pulse = 0.65 + Math.sin(state.elapsed * 4) * 0.35;
  ctx.fillStyle = `rgba(34, 211, 238, ${pulse})`;
  ctx.fillRect(742, 315, 24, 52);
  ctx.strokeStyle = "#0891b2";
  ctx.strokeRect(742, 315, 24, 52);

  // Moving piston
  const pistonOffset = Math.sin(state.pistonPhase) * 12;
  ctx.fillStyle = "#94a3b8";
  ctx.fillRect(748, 382 + pistonOffset, 12, 28);

  // Rotating gears
  for (const gear of state.gears) {
    drawGear(gear);
  }

  // Interactive console next to plant
  const target = state.interactTarget;
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(target.x - 12, GROUND_Y - 38, 24, 38);
  ctx.strokeStyle = target.isNear ? "#38bdf8" : "#64748b";
  ctx.lineWidth = 2;
  ctx.strokeRect(target.x - 12, GROUND_Y - 38, 24, 38);

  ctx.fillStyle = state.commutator.powerBoost ? "#f97316" : "#22d3ee";
  ctx.fillRect(target.x - 7, GROUND_Y - 32, 14, 10);

  if (target.isNear) {
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(target.x - 42, GROUND_Y - 68, 84, 22);
    ctx.fillStyle = "#38bdf8";
    ctx.font = "12px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("[E] Interact", target.x, GROUND_Y - 53);
    ctx.textAlign = "left";
  }
}

function drawSteamVents() {
  for (const v of state.geysers) {
    const progress = v.timer / v.durations[v.phase];
    const shakeX = v.phase === "warning" ? Math.sin(state.elapsed * 45) * 2.5 : 0;

    // Vent nozzle base
    ctx.save();
    ctx.translate(v.x + shakeX, v.y);
    ctx.fillStyle = "#334155";
    ctx.fillRect(-16, -10, 32, 10);
    ctx.strokeStyle = "#64748b";
    ctx.lineWidth = 1.5;
    ctx.strokeRect(-16, -10, 32, 10);

    // Phase indicator core
    if (v.phase === "charging") {
      const glow = 0.3 + progress * 0.6;
      ctx.fillStyle = `rgba(245, 158, 11, ${glow})`;
      ctx.fillRect(-10, -8, 20 * progress, 5);
    } else if (v.phase === "warning") {
      const flash = Math.sin(state.elapsed * 22) > 0 ? 1 : 0.35;
      ctx.fillStyle = `rgba(239, 68, 68, ${flash})`;
      ctx.fillRect(-12, -9, 24, 6);

      // Warning ring
      ctx.strokeStyle = `rgba(248, 113, 113, ${flash * 0.8})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, -14, 12 + Math.sin(state.elapsed * 18) * 3, 0, Math.PI * 2);
      ctx.stroke();
    } else if (v.phase === "eruption") {
      ctx.fillStyle = "#38bdf8";
      ctx.fillRect(-12, -9, 24, 6);

      // Pressurized steam column blocking pathway
      const colGrad = ctx.createLinearGradient(0, 0, 0, -v.maxHeight);
      colGrad.addColorStop(0, "rgba(224, 242, 254, 0.85)");
      colGrad.addColorStop(0.6, "rgba(186, 230, 253, 0.55)");
      colGrad.addColorStop(1, "rgba(224, 242, 254, 0)");
      ctx.fillStyle = colGrad;
      ctx.fillRect(-v.width / 2, -v.maxHeight, v.width, v.maxHeight - 8);
    } else {
      // Cooldown
      ctx.fillStyle = `rgba(100, 116, 139, ${1 - progress * 0.6})`;
      ctx.fillRect(-10, -8, 20, 5);
    }

    ctx.restore();
  }
}

function drawParticles() {
  // Steam & geyser plumes
  for (const p of state.steamParticles) {
    const progress = p.life / p.maxLife;
    const alpha = (1 - progress) * 0.55;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
    ctx.fillStyle = `${p.tint} ${alpha.toFixed(3)})`;
    ctx.fill();
  }

  // Floating embers
  for (const e of state.embers) {
    ctx.beginPath();
    ctx.arc(e.x, e.y, e.radius, 0, Math.PI * 2);
    ctx.fillStyle = `hsla(${e.hue}, 95%, 62%, ${e.alpha})`;
    ctx.fill();
  }

  // Electrical sparks
  for (const s of state.sparks) {
    const alpha = 1 - s.life / s.maxLife;
    ctx.fillStyle = `rgba(103, 232, 249, ${alpha.toFixed(2)})`;
    ctx.fillRect(s.x - 1.5, s.y - 1.5, 3, 3);
  }
}

function drawPlayer() {
  const p = state.player;
  const t = p.animTimer;

  let scaleX = 1;
  let scaleY = 1;
  let bodyBob = 0;
  let leftLegAngle = 0;
  let rightLegAngle = 0;
  let leftArmAngle = 0;
  let rightArmAngle = 0;

  switch (p.animState) {
    case "idle": {
      bodyBob = Math.sin(t * 3.2) * 1.5;
      scaleY = 1 + Math.sin(t * 3.2) * 0.02;
      leftArmAngle = Math.sin(t * 3.2) * 0.06;
      rightArmAngle = -leftArmAngle;
      break;
    }
    case "walk": {
      const cycle = t * 12;
      bodyBob = -Math.abs(Math.sin(cycle)) * 3;
      leftLegAngle = Math.sin(cycle) * 0.55;
      rightLegAngle = -leftLegAngle;
      leftArmAngle = -Math.sin(cycle) * 0.45;
      rightArmAngle = -leftArmAngle;
      break;
    }
    case "jump": {
      scaleX = 0.9;
      scaleY = 1.12;
      leftLegAngle = 0.35;
      rightLegAngle = -0.2;
      leftArmAngle = -0.85;
      rightArmAngle = -0.7;
      break;
    }
    case "fall": {
      scaleX = 0.94;
      scaleY = 1.08;
      leftLegAngle = -0.2;
      rightLegAngle = 0.25;
      leftArmAngle = -1.25;
      rightArmAngle = 1.1;
      break;
    }
    case "land": {
      const squash = Math.sin((p.landTimer / 0.14) * Math.PI);
      scaleX = 1 + squash * 0.22;
      scaleY = 1 - squash * 0.18;
      bodyBob = squash * 4;
      leftLegAngle = 0.3;
      rightLegAngle = -0.3;
      leftArmAngle = 0.35;
      rightArmAngle = -0.35;
      break;
    }
  }

  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.scale(p.facing * scaleX, scaleY);
  ctx.translate(0, bodyBob);
  if (p.hazardTimer > 0 && Math.floor(p.hazardTimer * 20) % 2 === 0) {
    ctx.globalAlpha = 0.55;
  }

  // Backpack canister
  ctx.fillStyle = "#475569";
  ctx.fillRect(-13, -36, 7, 18);
  ctx.fillStyle = "#f97316";
  ctx.fillRect(-12, -33, 5, 5);

  // Back leg
  ctx.save();
  ctx.translate(-3, -16);
  ctx.rotate(rightLegAngle);
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(-3.5, 0, 7, 16);
  ctx.restore();

  // Front leg
  ctx.save();
  ctx.translate(3, -16);
  ctx.rotate(leftLegAngle);
  ctx.fillStyle = "#334155";
  ctx.fillRect(-3.5, 0, 7, 16);
  ctx.restore();

  // Torso
  ctx.fillStyle = "#0ea5e9";
  ctx.fillRect(-9, -36, 18, 22);
  ctx.fillStyle = "#e2e8f0";
  ctx.fillRect(-6, -32, 12, 5);

  // Head & glowing visor
  ctx.fillStyle = "#cbd5e1";
  ctx.beginPath();
  ctx.arc(0, -43, 9, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = "#22d3ee";
  ctx.fillRect(1, -46, 7, 5);

  // Back arm
  ctx.save();
  ctx.translate(-4, -33);
  ctx.rotate(rightArmAngle);
  ctx.fillStyle = "#0284c7";
  ctx.fillRect(-3, 0, 6, 14);
  ctx.restore();

  // Front arm
  ctx.save();
  ctx.translate(4, -33);
  ctx.rotate(leftArmAngle);
  ctx.fillStyle = "#38bdf8";
  ctx.fillRect(-3, 0, 6, 14);
  ctx.restore();

  ctx.restore();
}

function getContactPosition(contact) {
  const { cx, cy, radius } = state.commutator;
  return {
    x: cx + Math.cos(contact.angle) * radius,
    y: cy + Math.sin(contact.angle) * radius,
  };
}

function drawCommutatorPanel() {
  const { cx, cy, radius, contacts } = state.commutator;

  // Panel backing
  ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(cx - 82, cy - 68, 164, 146, 10);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "11px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText("COMMUTATOR CONTACTS", cx, cy - 50);

  // Commutator ring
  ctx.beginPath();
  ctx.arc(cx, cy, radius, 0, Math.PI * 2);
  ctx.strokeStyle = "#475569";
  ctx.lineWidth = 6;
  ctx.stroke();

  // Contact nodes
  for (const contact of contacts) {
    const pos = getContactPosition(contact);
    const isHovered = mouse.hoveredContact === contact.id;

    ctx.beginPath();
    ctx.arc(pos.x, pos.y, isHovered ? 13 : 11, 0, Math.PI * 2);
    ctx.fillStyle = contact.active ? "#22d3ee" : "#334155";
    ctx.fill();
    ctx.lineWidth = isHovered ? 2.5 : 1.5;
    ctx.strokeStyle = isHovered ? "#f8fafc" : "#64748b";
    ctx.stroke();

    ctx.fillStyle = contact.active ? "#0f172a" : "#cbd5e1";
    ctx.font = "bold 10px system-ui, -apple-system, sans-serif";
    ctx.fillText(contact.label, pos.x, pos.y + 3.5);
  }

  ctx.fillStyle = "#94a3b8";
  ctx.font = "10px system-ui, -apple-system, sans-serif";
  ctx.fillText("Click contacts | [1][2] Brushes", cx, cy + 68);

  // DC Flow status indicator
  ctx.fillStyle = state.commutator.dcAligned ? "#22d3ee" : "#f87171";
  ctx.font = "bold 10px system-ui, -apple-system, sans-serif";
  ctx.fillText(
    state.commutator.dcAligned ? "DC FLOW: STEADY" : "DC FLOW: INTERRUPTED",
    cx,
    cy + 55
  );
  ctx.textAlign = "left";
}

function drawPressureGauge() {
  const cx = LOGICAL_WIDTH / 2;
  const cy = 72;
  const r = 42;
  const startA = Math.PI;
  const endA = Math.PI * 2;

  // Gauge backing
  ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(cx - 64, 12, 128, 82, 10);
  ctx.fill();
  ctx.stroke();

  // Green (0-50%), Yellow (50-80%), Red (80-100%)
  const zones = [
    { from: 0, to: 0.5, color: "#22c55e" },
    { from: 0.5, to: 0.8, color: "#eab308" },
    { from: 0.8, to: 1.0, color: "#ef4444" },
  ];
  for (const z of zones) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, startA + z.from * Math.PI, startA + z.to * Math.PI);
    ctx.strokeStyle = z.color;
    ctx.lineWidth = 8;
    ctx.stroke();
  }

  // Needle
  const needleA = startA + state.pressure * (endA - startA);
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.lineTo(cx + Math.cos(needleA) * (r - 6), cy + Math.sin(needleA) * (r - 6));
  ctx.strokeStyle = "#f8fafc";
  ctx.lineWidth = 2.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, 4, 0, Math.PI * 2);
  ctx.fillStyle = "#f8fafc";
  ctx.fill();

  ctx.fillStyle = "#cbd5e1";
  ctx.font = "bold 10px system-ui, -apple-system, sans-serif";
  ctx.textAlign = "center";
  ctx.fillText(`PRESSURE ${Math.round(state.pressure * 100)}%`, cx, 88);
  ctx.textAlign = "left";
}

function drawHUD() {
  const { commutator, pressure, level } = state;
  const activeCount = commutator.contacts.filter((c) => c.active).length;
  const brushCount = (commutator.brushes.leftConnected ? 1 : 0) + (commutator.brushes.rightConnected ? 1 : 0);
  const progress = Math.min(1, (brushCount * 0.25) + (commutator.dcAligned ? 0.5 : activeCount * 0.1));

  // Top-left info & objective panel
  ctx.fillStyle = "rgba(15, 23, 42, 0.72)";
  ctx.strokeStyle = "#334155";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(12, 12, 330, 86, 8);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#e2e8f0";
  ctx.font = "bold 12px system-ui, -apple-system, sans-serif";
  ctx.fillText(`LVL ${level}: ${state.levelName.toUpperCase()}  |  FPS: ${Math.round(state.fps)}  |  ${state.player.animState.toUpperCase()}`, 22, 30);

  ctx.font = "11px system-ui, -apple-system, sans-serif";
  ctx.fillStyle = commutator.dcAligned ? "#22d3ee" : "#f87171";
  ctx.fillText(`DC: ${commutator.dcAligned ? "STEADY" : "INTERRUPTED"}`, 22, 47);

  ctx.fillStyle = "#fbbf24";
  const rotorSpeed = (2.4 * (0.4 + activeCount * 0.3) * (commutator.dcAligned ? 1 : 0.35) * (level >= 2 ? 1.85 : 1)).toFixed(1);
  ctx.fillText(`ROTOR: ${rotorSpeed} rad/s`, 155, 47);

  ctx.fillStyle = "#cbd5e1";
  const objectiveText = commutator.dcAligned
    ? "Objective: DC Flow Restored!"
    : "Objective: Connect brushes [1][2] & opposing contacts";
  ctx.fillText(objectiveText, 22, 64);

  // Machine progress bar
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(22, 73, 306, 8);
  ctx.fillStyle = commutator.dcAligned ? "#22d3ee" : "#f59e0b";
  ctx.fillRect(22, 73, 306 * progress, 8);

  // Visual pressure warnings
  if (pressure >= 0.8) {
    const flash = Math.sin(state.elapsed * 14) > 0 ? 0.85 : 0.35;
    ctx.strokeStyle = `rgba(239, 68, 68, ${flash})`;
    ctx.lineWidth = 6;
    ctx.strokeRect(3, 3, LOGICAL_WIDTH - 6, LOGICAL_HEIGHT - 6);

    ctx.fillStyle = `rgba(239, 68, 68, ${flash})`;
    ctx.font = "bold 13px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("WARNING: CRITICAL PRESSURE!", LOGICAL_WIDTH / 2, 112);
    ctx.textAlign = "left";
  } else if (pressure >= 0.5) {
    ctx.fillStyle = "#eab308";
    ctx.font = "bold 11px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText("CAUTION: PRESSURE RISING", LOGICAL_WIDTH / 2, 110);
    ctx.textAlign = "left";
  }

  if (state.interactTarget.messageTimer > 0) {
    ctx.fillStyle = "rgba(15, 23, 42, 0.85)";
    ctx.fillRect(LOGICAL_WIDTH / 2 - 115, 122, 230, 26);
    ctx.fillStyle = "#38bdf8";
    ctx.font = "12px system-ui, -apple-system, sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(state.interactTarget.message, LOGICAL_WIDTH / 2, 139);
    ctx.textAlign = "left";
  }
}

function drawPlatforms() {
  for (const plat of state.platforms) {
    if (plat.style === "rock") {
      // Rocky platform with jagged underside
      ctx.beginPath();
      ctx.moveTo(plat.x, plat.y);
      ctx.lineTo(plat.x + plat.width, plat.y);
      ctx.lineTo(plat.x + plat.width - 8, plat.y + plat.height);
      ctx.lineTo(plat.x + plat.width * 0.65, plat.y + plat.height + 5);
      ctx.lineTo(plat.x + plat.width * 0.35, plat.y + plat.height - 2);
      ctx.lineTo(plat.x + 10, plat.y + plat.height + 4);
      ctx.closePath();

      const rockGrad = ctx.createLinearGradient(plat.x, plat.y, plat.x, plat.y + plat.height);
      rockGrad.addColorStop(0, "#6b4254");
      rockGrad.addColorStop(0.3, "#452936");
      rockGrad.addColorStop(1, "#26171f");
      ctx.fillStyle = rockGrad;
      ctx.fill();

      ctx.strokeStyle = "rgba(251, 146, 60, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.stroke();
    } else {
      // Industrial steel catwalk with support struts
      ctx.fillStyle = "#334155";
      ctx.fillRect(plat.x, plat.y, plat.width, plat.height);

      // Top deck plate
      ctx.fillStyle = "#64748b";
      ctx.fillRect(plat.x, plat.y, plat.width, 4);

      // Guardrail posts
      ctx.strokeStyle = "rgba(148, 163, 184, 0.45)";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      for (let rx = plat.x + 8; rx < plat.x + plat.width - 4; rx += 28) {
        ctx.moveTo(rx, plat.y);
        ctx.lineTo(rx, plat.y - 10);
      }
      ctx.moveTo(plat.x + 8, plat.y - 10);
      ctx.lineTo(plat.x + plat.width - 8, plat.y - 10);
      ctx.stroke();

      ctx.strokeStyle = "#94a3b8";
      ctx.lineWidth = 1;
      ctx.strokeRect(plat.x, plat.y, plat.width, plat.height);
    }

    // Safe landing zone indicator
    if (plat.safe) {
      ctx.fillStyle = "#22d3ee";
      ctx.fillRect(plat.x + 8, plat.y + 1, 18, 3);
      ctx.fillRect(plat.x + plat.width - 26, plat.y + 1, 18, 3);
    }
  }
}

function drawOverlayMenu(title, subtitle, buttons) {
  ctx.fillStyle = "rgba(15, 23, 42, 0.78)";
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  ctx.textAlign = "center";
  ctx.fillStyle = "#f8fafc";
  ctx.font = "bold 34px system-ui, -apple-system, sans-serif";
  ctx.fillText(title, LOGICAL_WIDTH / 2, 165);

  ctx.fillStyle = "#94a3b8";
  ctx.font = "15px system-ui, -apple-system, sans-serif";
  ctx.fillText(subtitle, LOGICAL_WIDTH / 2, 200);

  state.menuButtons = [];
  const btnW = 240;
  const btnH = 44;
  const startY = 245;

  buttons.forEach((btn, idx) => {
    const x = LOGICAL_WIDTH / 2 - btnW / 2;
    const y = startY + idx * 58;
    const isHovered =
      mouse.x >= x && mouse.x <= x + btnW && mouse.y >= y && mouse.y <= y + btnH;

    state.menuButtons.push({ x, y, w: btnW, h: btnH, action: btn.action });

    ctx.fillStyle = isHovered ? "#0284c7" : "#1e293b";
    ctx.strokeStyle = isHovered ? "#38bdf8" : "#475569";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.roundRect(x, y, btnW, btnH, 8);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#f8fafc";
    ctx.font = "bold 15px system-ui, -apple-system, sans-serif";
    ctx.fillText(btn.label, LOGICAL_WIDTH / 2, y + 27);
  });

  ctx.textAlign = "left";
}

function render() {
  drawSkyAndAtmosphere();
  drawBackgroundMountains();
  drawGeothermalPoolsAndGround();
  drawVolcanicRocks();
  drawIndustrialMachinery();
  drawCommutatorMachine();
  drawPlatforms();
  drawSteamVents();
  drawPlayer();
  drawParticles();

  if (state.screen === "playing") {
    state.menuButtons = [];
    drawCommutatorPanel();
    drawPressureGauge();
    drawHUD();
  } else if (state.screen === "menu") {
    drawOverlayMenu("GEOTHERMAL COMMUTATOR", "Restore DC flow & manage steam pressure", [
      { label: "Start Game", action: () => { loadLevel(1); state.screen = "playing"; } },
      { label: "Level Select", action: () => { state.screen = "levelSelect"; } },
    ]);
  } else if (state.screen === "levelSelect") {
    drawOverlayMenu("SELECT LEVEL", "Choose your geothermal sector", [
      { label: "Level 1: Calm Basin", action: () => { loadLevel(1); state.screen = "playing"; } },
      { label: "Level 2: Twin Vent Basin", action: () => { loadLevel(2); state.screen = "playing"; } },
      { label: "Back", action: () => { state.screen = "menu"; } },
    ]);
  } else if (state.screen === "paused") {
    drawOverlayMenu("PAUSED", `Level ${state.level}: ${state.levelName}`, [
      { label: "Resume (P / Esc)", action: () => { state.screen = "playing"; } },
      { label: "Restart (R)", action: () => { restartGame(); } },
      { label: "Main Menu", action: () => { state.screen = "menu"; } },
    ]);
  } else if (state.screen === "victory") {
    const nextLabel = state.level === 1 ? "Next: Twin Vent Basin" : "Play Again";
    drawOverlayMenu("SYSTEM STABILIZED!", `Level ${state.level}: ${state.levelName} Cleared`, [
      { label: nextLabel, action: () => { loadLevel(state.level === 1 ? 2 : 1); state.screen = "playing"; } },
      { label: "Main Menu", action: () => { state.screen = "menu"; } },
    ]);
  } else if (state.screen === "gameover") {
    drawOverlayMenu("CRITICAL OVERPRESSURE", "Geothermal pressure reached 100%", [
      { label: "Instant Restart (R)", action: () => { restartGame(); } },
      { label: "Main Menu", action: () => { state.screen = "menu"; } },
    ]);
  }
}

let lastTimestamp = 0;

function gameLoop(timestamp) {
  if (!lastTimestamp) {
    lastTimestamp = timestamp;
  }

  const rawDt = (timestamp - lastTimestamp) / 1000;
  lastTimestamp = timestamp;

  if (rawDt > 0) {
    const instantFps = 1 / rawDt;
    state.fps = state.fps ? state.fps * 0.9 + instantFps * 0.1 : instantFps;
  }

  const dt = Math.min(rawDt, MAX_DELTA_TIME);
  update(dt);
  render();

  requestAnimationFrame(gameLoop);
}

function handleKey(e, isDown) {
  if (isDown) ensureAudio();
  switch (e.code) {
    case "ArrowLeft":
    case "KeyA":
      keys.left = isDown;
      break;
    case "ArrowRight":
    case "KeyD":
      keys.right = isDown;
      break;
    case "ArrowUp":
    case "KeyW":
    case "Space":
      if (isDown && !keys.jump) {
        state.player.jumpBufferTimer = JUMP_BUFFER_TIME;
      }
      keys.jump = isDown;
      if (isDown) e.preventDefault();
      break;
    case "KeyE":
    case "Enter":
      if (isDown && !e.repeat) {
        triggerInteraction();
      }
      break;
    case "KeyR":
      if (isDown && !e.repeat) {
        restartGame();
      }
      break;
    case "Escape":
    case "KeyP":
      if (isDown && !e.repeat) {
        if (state.screen === "playing") {
          state.screen = "paused";
        } else if (state.screen === "paused") {
          state.screen = "playing";
        }
      }
      break;
    case "Digit1":
      if (isDown && !e.repeat) {
        state.commutator.brushes.leftConnected = !state.commutator.brushes.leftConnected;
      }
      break;
    case "Digit2":
      if (isDown && !e.repeat) {
        state.commutator.brushes.rightConnected = !state.commutator.brushes.rightConnected;
      }
      break;
    case "KeyL":
      if (isDown && !e.repeat) {
        loadLevel(state.level === 1 ? 2 : 1);
        state.interactTarget.message = `Level ${state.level}: ${state.levelName}`;
        state.interactTarget.messageTimer = 1.5;
      }
      break;
  }
}

function getCanvasMousePos(e) {
  const rect = canvas.getBoundingClientRect();
  return {
    x: ((e.clientX - rect.left) / rect.width) * LOGICAL_WIDTH,
    y: ((e.clientY - rect.top) / rect.height) * LOGICAL_HEIGHT,
  };
}

function findHoveredContact(mx, my) {
  for (const contact of state.commutator.contacts) {
    const pos = getContactPosition(contact);
    const dx = mx - pos.x;
    const dy = my - pos.y;
    if (dx * dx + dy * dy <= 14 * 14) {
      return contact.id;
    }
  }
  return -1;
}

canvas.addEventListener("mousemove", (e) => {
  const pos = getCanvasMousePos(e);
  mouse.x = pos.x;
  mouse.y = pos.y;
  if (state.screen !== "playing") {
    const overBtn = state.menuButtons.some(
      (b) => pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h
    );
    canvas.style.cursor = overBtn ? "pointer" : "default";
    return;
  }
  mouse.hoveredContact = findHoveredContact(pos.x, pos.y);
  canvas.style.cursor = mouse.hoveredContact !== -1 ? "pointer" : "default";
});

canvas.addEventListener("mousedown", (e) => {
  ensureAudio();
  const pos = getCanvasMousePos(e);
  if (state.screen !== "playing") {
    const clickedBtn = state.menuButtons.find(
      (b) => pos.x >= b.x && pos.x <= b.x + b.w && pos.y >= b.y && pos.y <= b.y + b.h
    );
    if (clickedBtn) {
      playSwitchSound(true);
      clickedBtn.action();
    }
    return;
  }
  const hitId = findHoveredContact(pos.x, pos.y);
  if (hitId !== -1) {
    const contact = state.commutator.contacts[hitId];
    contact.active = !contact.active;
    playSwitchSound(contact.active);
    spawnSparks(835, 248, 6);
    return;
  }

  // Click left or right brush on the commutator machine
  const mx = 835;
  const my = 248;
  if (Math.abs(pos.y - my) <= 14) {
    if (pos.x >= mx - 44 && pos.x <= mx - 20) {
      state.commutator.brushes.leftConnected = !state.commutator.brushes.leftConnected;
      playSwitchSound(state.commutator.brushes.leftConnected);
      spawnSparks(mx - 24, my, 8);
    } else if (pos.x >= mx + 20 && pos.x <= mx + 44) {
      state.commutator.brushes.rightConnected = !state.commutator.brushes.rightConnected;
      playSwitchSound(state.commutator.brushes.rightConnected);
      spawnSparks(mx + 24, my, 8);
    }
  }
});

setupCanvas();
initEmbers();
loadLevel(1);
window.addEventListener("resize", setupCanvas);
window.addEventListener("blur", () => {
  keys.left = false;
  keys.right = false;
  keys.jump = false;
});
window.addEventListener("keydown", (e) => handleKey(e, true));
window.addEventListener("keyup", (e) => handleKey(e, false));
requestAnimationFrame(gameLoop);
