const canvas = document.getElementById("gameCanvas");
const ctx = canvas.getContext("2d");

const LOGICAL_WIDTH = 960;
const LOGICAL_HEIGHT = 540;
const MAX_DELTA_TIME = 0.05; // Clamp dt to 50ms to prevent large jumps on tab switch

const state = {
  elapsed: 0,
  fps: 0,
  ball: {
    x: LOGICAL_WIDTH / 2,
    y: LOGICAL_HEIGHT / 2,
    radius: 20,
    vx: 220,
    vy: 160,
  },
};

function setupCanvas() {
  const dpr = window.devicePixelRatio || 1;
  canvas.width = LOGICAL_WIDTH * dpr;
  canvas.height = LOGICAL_HEIGHT * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function update(dt) {
  state.elapsed += dt;

  const { ball } = state;
  ball.x += ball.vx * dt;
  ball.y += ball.vy * dt;

  if (ball.x - ball.radius < 0) {
    ball.x = ball.radius;
    ball.vx *= -1;
  } else if (ball.x + ball.radius > LOGICAL_WIDTH) {
    ball.x = LOGICAL_WIDTH - ball.radius;
    ball.vx *= -1;
  }

  if (ball.y - ball.radius < 0) {
    ball.y = ball.radius;
    ball.vy *= -1;
  } else if (ball.y + ball.radius > LOGICAL_HEIGHT) {
    ball.y = LOGICAL_HEIGHT - ball.radius;
    ball.vy *= -1;
  }
}

function render() {
  // Clear canvas
  ctx.fillStyle = "#1e293b";
  ctx.fillRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);

  // Subtle background grid
  ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
  ctx.lineWidth = 1;
  const gridSize = 40;
  for (let x = gridSize; x < LOGICAL_WIDTH; x += gridSize) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, LOGICAL_HEIGHT);
    ctx.stroke();
  }
  for (let y = gridSize; y < LOGICAL_HEIGHT; y += gridSize) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(LOGICAL_WIDTH, y);
    ctx.stroke();
  }

  // Animated test entity
  const { ball } = state;
  ctx.beginPath();
  ctx.arc(ball.x, ball.y, ball.radius, 0, Math.PI * 2);
  ctx.fillStyle = "#38bdf8";
  ctx.fill();
  ctx.lineWidth = 3;
  ctx.strokeStyle = "#bae6fd";
  ctx.stroke();

  // HUD
  ctx.fillStyle = "#94a3b8";
  ctx.font = "14px system-ui, -apple-system, sans-serif";
  ctx.fillText(`FPS: ${Math.round(state.fps)}`, 16, 28);
}

let lastTimestamp = 0;

function gameLoop(timestamp) {
  if (!lastTimestamp) {
    lastTimestamp = timestamp;
  }

  const rawDt = (timestamp - lastTimestamp) / 1000;
  lastTimestamp = timestamp;

  if (rawDt > 0) {
    state.fps = 1 / rawDt;
  }

  const dt = Math.min(rawDt, MAX_DELTA_TIME);
  update(dt);
  render();

  requestAnimationFrame(gameLoop);
}

setupCanvas();
window.addEventListener("resize", setupCanvas);
requestAnimationFrame(gameLoop);
