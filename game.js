// =============================================
// TILTDRIVE — Bright Sunny Day Racing Game
// MPU6050 + Buzzer + PIR + Servo + Relay
// Full Component Integration + Debug Logging
// =============================================

// ============ DEBUG LOGGING SYSTEM ============
const LOG_MAX = 80;
let logEntries = [];
let logPanel = null;
let logVisible = true;

function createLogPanel() {
  logPanel = document.createElement('div');
  logPanel.id = 'debugLog';
  logPanel.style.cssText = `
    position: fixed; bottom: 0; left: 0;
    width: 420px; max-height: 260px;
    background: rgba(0,0,0,0.88);
    color: #0f0; font: 11px 'Courier New', monospace;
    padding: 6px 10px; overflow-y: auto;
    z-index: 10000; border-top: 2px solid #0f0;
    border-right: 2px solid #0f0;
    pointer-events: auto; user-select: text;
    display: block;
  `;
  document.body.appendChild(logPanel);

  // Toggle button
  const toggleBtn = document.createElement('div');
  toggleBtn.textContent = '⚙ LOG';
  toggleBtn.style.cssText = `
    position: fixed; bottom: 264px; left: 0;
    background: #0f0; color: #000;
    padding: 3px 12px; font: bold 11px sans-serif;
    cursor: pointer; z-index: 10001;
    border-radius: 0 6px 0 0;
  `;
  toggleBtn.onclick = () => {
    logVisible = !logVisible;
    logPanel.style.display = logVisible ? 'block' : 'none';
    toggleBtn.style.bottom = logVisible ? '264px' : '0px';
  };
  document.body.appendChild(toggleBtn);
}

function log(msg, type = 'info') {
  const time = new Date().toLocaleTimeString('en-US', {
    hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit'
  });
  const ms = String(Date.now() % 1000).padStart(3, '0');
  const stamp = `${time}.${ms}`;

  const colors = {
    info:    '#0f0',     // green
    data:    '#888',     // grey  (high frequency — dimmed)
    event:   '#0ff',     // cyan
    cmd:     '#ff0',     // yellow
    error:   '#f44',     // red
    warn:    '#fa0',     // orange
    success: '#4f4',     // bright green
    serial:  '#aaf',     // light blue
    game:    '#f8f',     // pink
    hw:      '#ff8',     // hardware — gold
  };

  const color = colors[type] || colors.info;
  const prefix = `[${type.toUpperCase().padEnd(7)}]`;

  // Console
  const consoleMsg = `${stamp} ${prefix} ${msg}`;
  if (type === 'error') console.error(consoleMsg);
  else if (type === 'warn') console.warn(consoleMsg);
  else console.log(`%c${consoleMsg}`, `color: ${color}`);

  // Panel
  logEntries.push({ stamp, prefix, msg, color });
  if (logEntries.length > LOG_MAX) logEntries.shift();

  if (logPanel) {
    const line = document.createElement('div');
    line.style.color = color;
    line.style.borderBottom = '1px solid rgba(255,255,255,0.05)';
    line.style.padding = '1px 0';
    line.innerHTML = `<span style="color:#666">${stamp}</span> `
                   + `<span style="color:${color};font-weight:bold">${prefix}</span> `
                   + `${msg}`;
    logPanel.appendChild(line);

    // Auto-scroll
    logPanel.scrollTop = logPanel.scrollHeight;

    // Limit DOM nodes
    while (logPanel.childNodes.length > LOG_MAX) {
      logPanel.removeChild(logPanel.firstChild);
    }
  }
}

// Create log panel immediately
createLogPanel();
log('TiltDrive game initializing...', 'info');

// ============ SERIAL COMMUNICATION ============
let serialPort = null;
let serialReader = null;
let serialWriter = null;
let writerStream = null;
let isSerialConnected = false;

// Stats
let serialStats = {
  linesReceived: 0,
  dataFrames: 0,
  eventsReceived: 0,
  commandsSent: 0,
  errors: 0,
  lastDataTime: 0,
  lastDirection: 'CENTER',
  lastForward: 'STOP',
  lastNitro: 'NONE',
};

async function sendToArduino(command) {
  if (!serialWriter) {
    log(`Cannot send "${command}" — serial writer not available`, 'warn');
    return false;
  }
  try {
    const encoder = new TextEncoder();
    await serialWriter.write(encoder.encode(command + '\n'));
    serialStats.commandsSent++;
    log(`→ SENT: "${command}" (total sent: ${serialStats.commandsSent})`, 'cmd');
    return true;
  } catch (e) {
    log(`Failed to send "${command}": ${e.message}`, 'error');
    serialStats.errors++;
    return false;
  }
}

function processSerialLine(line) {
  line = line.trim();
  if (line.length === 0) return;

  serialStats.linesReceived++;

  // -------- DEBUG lines from Arduino --------
  if (line.startsWith('DBG:')) {
    const msg = line.substring(4);
    log(`🔧 ${msg}`, 'hw');
    return;
  }

  // -------- STATUS lines (periodic) --------
  if (line.startsWith('STATUS:')) {
    const statusData = line.substring(7);
    log(`📡 Status: ${statusData}`, 'hw');
    parseStatusLine(statusData);
    return;
  }

  // -------- EVENT lines from Arduino --------
  if (line.startsWith('EVT:')) {
    const event = line.substring(4);
    serialStats.eventsReceived++;
    log(`⚡ EVENT: ${event} (event #${serialStats.eventsReceived})`, 'event');

    switch (event) {
      case 'MPU_OK':
        log('✓ MPU6050 sensor confirmed working', 'success');
        updateHardwareStatus('mpu', true);
        break;

      case 'MPU_WARN':
        log('⚠ MPU6050 testConnection failed — checking data...', 'warn');
        break;

      case 'MPU_FAIL':
        log('✗ MPU6050 sensor FAILED — check wiring!', 'error');
        updateHardwareStatus('mpu', false);
        break;

      case 'CALIBRATING':
        log('⏳ Sensor calibrating — keep controller flat...', 'hw');
        showNotification('Keep controller flat...', 'info');
        break;

      case 'CALIBRATED':
        log('✓ Sensor calibration complete', 'success');
        showNotification('Calibrated!', 'success');
        break;

      case 'READY':
        log('✓ Arduino controller READY', 'success');
        updateHardwareStatus('arduino', true);
        showNotification('Controller Ready!', 'success');
        break;

      case 'PIR_READY':
        log('✓ PIR sensor warmed up and active', 'success');
        updateHardwareStatus('pir', true);
        break;

      case 'PLAYER_DETECTED':
        log('👤 PIR: Player detected!', 'hw');
        updateHardwareStatus('pir', true);
        handlePlayerDetected();
        break;

      case 'PLAYER_LEFT':
        log('👤 PIR: Player left', 'hw');
        handlePlayerLeft();
        break;

      case 'COUNTDOWN_DONE':
        log('🏁 Arduino countdown finished', 'hw');
        // Confirm buzzer and servo work (they did the countdown)
        updateHardwareStatus('buzzer', true);
        updateHardwareStatus('servo', true);
        break;

      default:
        log(`Unknown event: ${event}`, 'warn');
    }
    return;
  }

  // -------- DATA lines (tilt data) --------
  if (!line.includes(',')) {
    if (serialStats.linesReceived % 50 === 0) {
      log(`Unknown line: "${line}"`, 'warn');
    }
    return;
  }

  const parts = line.split(',');
  if (parts.length < 2) return;

  serialStats.dataFrames++;
  serialStats.lastDataTime = Date.now();

  if (serialStats.dataFrames === 5) {
  updateHardwareStatus('mpu', true);
  log('✓ MPU6050 confirmed working (data flowing)', 'success');
}

  // *** AUTO-DETECT MPU WORKING ***
  // If we're getting valid tilt data, MPU is working regardless of EVT:MPU_OK
  if (serialStats.dataFrames === 5) {
    // After 5 good frames, mark MPU as working
    updateHardwareStatus('mpu', true);
    log('✓ MPU6050 auto-detected working (data flowing)', 'success');
  }

  const direction = parts[0];
  const forwardState = parts[1];
  const nitroState = parts.length >= 3 ? parts[2] : 'NONE';

  const dirChanged = direction !== serialStats.lastDirection;
  const fwdChanged = forwardState !== serialStats.lastForward;
  const nitChanged = nitroState !== serialStats.lastNitro;

  if (dirChanged || fwdChanged || nitChanged) {
    log(`🎮 ${direction} | ${forwardState} | ${nitroState}`, 'data');
  }

  if (serialStats.dataFrames % 100 === 0) {
    log(`📊 Heartbeat: ${serialStats.dataFrames} frames | FPS: ${currentFPS}`, 'info');
  }

  serialStats.lastDirection = direction;
  serialStats.lastForward = forwardState;
  serialStats.lastNitro = nitroState;

  // Apply to game
  moveLeft = false;
  moveRight = false;
  moveForward = false;
  moveBackward = false;

  if (direction === 'LEFT')  moveLeft = true;
  if (direction === 'RIGHT') moveRight = true;
  if (forwardState === 'FORWARD') moveForward = true;
  if (forwardState === 'BACK')    moveBackward = true;

  if (nitroState === 'SHAKE') {
    log('🔥 SHAKE → NITRO!', 'game');
    activateNitro();
  }
}

// ✅ REPLACE parseStatusLine:
function parseStatusLine(statusStr) {
  const parts = statusStr.split(',');
  parts.forEach(part => {
    const eq = part.indexOf('=');
    if (eq === -1) return;
    const key = part.substring(0, eq);
    const val = part.substring(eq + 1);

    switch(key) {
      case 'mpu':
        updateHardwareStatus('mpu', val === 'OK');
        break;
      case 'pir':
        if (val === 'WARM') {
          const el = document.getElementById('hw_pir');
          if (el) { el.innerHTML = '🟡 PIR (warming up)'; el.style.color = '#fa0'; }
        } else {
          updateHardwareStatus('pir', true);
          const el = document.getElementById('hw_pir');
          if (el) {
            el.innerHTML = val === 'YES'
              ? '🟢 PIR (player here)'
              : '🟢 PIR (no motion)';
            el.style.color = '#4f4';
          }
        }
        break;
      case 'relay':
        updateHardwareStatus('relay', true);
        const relEl = document.getElementById('hw_relay');
        if (relEl) {
          relEl.innerHTML = val === 'ON' ? '🟢 Relay (ON)' : '🟢 Relay (OFF)';
          relEl.style.color = '#4f4';
        }
        break;
      case 'servo':
        updateHardwareStatus('servo', true);
        const sEl = document.getElementById('hw_servo');
        if (sEl) {
          sEl.innerHTML = `🟢 Servo (${val}°)`;
          sEl.style.color = '#4f4';
        }
        break;
    }
  });
}

// ============ HARDWARE STATUS PANEL ============
let hwStatus = {
  arduino: false,
  mpu: false,
  pir: false,
  buzzer: '?',    // can't detect — assumed working
  servo: '?',     // can't detect — assumed working
  relay: '?',     // can't detect — assumed working
};

function createHardwarePanel() {
  const panel = document.createElement('div');
  panel.id = 'hwPanel';
  panel.style.cssText = `
    position: fixed; top: 10px; left: 10px;
    background: rgba(0,0,0,0.8);
    color: #fff; font: 12px 'Courier New', monospace;
    padding: 10px 14px; z-index: 9999;
    border: 1px solid #444; border-radius: 6px;
    min-width: 200px;
    pointer-events: none;
  `;
  panel.innerHTML = `
    <div style="color:#0ff;font-weight:bold;margin-bottom:6px;font-size:13px">
      ⚡ HARDWARE STATUS
    </div>
    <div id="hw_arduino">⬜ Arduino</div>
    <div id="hw_mpu">⬜ MPU6050</div>
    <div id="hw_pir">⬜ PIR Sensor</div>
    <div id="hw_buzzer">⬜ Buzzer</div>
    <div id="hw_servo">⬜ Servo</div>
    <div id="hw_relay">⬜ Relay</div>
    <div id="hw_serial" style="margin-top:6px;color:#888">
      Serial: Disconnected
    </div>
    <div id="hw_fps" style="color:#888">FPS: --</div>
  `;
  document.body.appendChild(panel);
}

function updateHardwareStatus(component, status) {
  hwStatus[component] = status;
  const el = document.getElementById(`hw_${component}`);
  if (!el) return;

  const names = {
    arduino: 'Arduino',
    mpu: 'MPU6050',
    pir: 'PIR Sensor',
    buzzer: 'Buzzer',
    servo: 'Servo',
    relay: 'Relay',
  };

  if (status === true) {
    el.innerHTML = `🟢 ${names[component]}`;
    el.style.color = '#4f4';
  } else if (status === false) {
    el.innerHTML = `🔴 ${names[component]}`;
    el.style.color = '#f44';
  } else {
    el.innerHTML = `🟡 ${names[component]} (assumed)`;
    el.style.color = '#fa0';
  }
}

function updateSerialStatus(connected, stats) {
  const el = document.getElementById('hw_serial');
  if (!el) return;
  if (connected) {
    el.innerHTML = `Serial: <span style="color:#4f4">Connected</span>`
      + ` | Rx:${stats.dataFrames} | Tx:${stats.commandsSent}`;
    el.style.color = '#aaa';
  } else {
    el.innerHTML = `Serial: <span style="color:#f44">Disconnected</span>`;
  }
}

createHardwarePanel();

// ============ NOTIFICATION SYSTEM ============
function showNotification(message, type = 'info') {
  const colors = {
    info: '#0af',
    success: '#4f4',
    warning: '#fa0',
    error: '#f44',
  };
  const notif = document.createElement('div');
  notif.style.cssText = `
    position: fixed; top: 50%; left: 50%;
    transform: translate(-50%, -50%) scale(0.8);
    background: rgba(0,0,0,0.85);
    color: ${colors[type] || '#fff'};
    font: bold 18px sans-serif;
    padding: 16px 32px;
    border: 2px solid ${colors[type] || '#fff'};
    border-radius: 10px;
    z-index: 10002;
    transition: all 0.3s ease;
    pointer-events: none;
  `;
  notif.textContent = message;
  document.body.appendChild(notif);

  requestAnimationFrame(() => {
    notif.style.transform = 'translate(-50%, -50%) scale(1)';
    notif.style.opacity = '1';
  });

  setTimeout(() => {
    notif.style.opacity = '0';
    notif.style.transform = 'translate(-50%, -60%) scale(0.8)';
    setTimeout(() => notif.remove(), 400);
  }, 2000);
}

// ============ PIR HANDLERS ============
let playerDetected = false;
let gamePausedByPIR = false;

function handlePlayerDetected() {
  playerDetected = true;
  log('Player detected — game ready to start', 'game');
  showNotification('👤 Player Detected — Welcome!', 'success');

  // If game was auto-paused, resume
  if (gamePausedByPIR && gameStarted && !gameOver) {
    gamePausedByPIR = false;
    log('Game auto-resumed (player returned)', 'game');
    showNotification('Game Resumed', 'info');
  }
}

function handlePlayerLeft() {
  playerDetected = false;

  if (gameStarted && !gameOver) {
    gamePausedByPIR = true;
    log('Game auto-paused (player left)', 'game');
    showNotification('👤 Player Left — Game Paused', 'warning');
  }
}

// ============ THREE.JS SCENE SETUP ============
log('Setting up Three.js scene...', 'info');

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x87ceeb);
scene.fog = new THREE.Fog(0x87ceeb, 80, 300);

const camera = new THREE.PerspectiveCamera(70, innerWidth / innerHeight, 0.1, 600);
camera.position.set(0, 3.8, 7.5);
camera.lookAt(0, 1, -10);

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.4;
document.body.appendChild(renderer.domElement);

log('Renderer created', 'info');

// ============ BRIGHT DAYTIME LIGHTING ============
const sun = new THREE.DirectionalLight(0xfffde8, 2.8);
sun.position.set(-30, 80, 40);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.camera.near = 1;
sun.shadow.camera.far = 400;
sun.shadow.camera.left = -80;
sun.shadow.camera.right = 80;
sun.shadow.camera.top = 80;
sun.shadow.camera.bottom = -80;
sun.shadow.bias = -0.001;
scene.add(sun);

scene.add(new THREE.AmbientLight(0xffffff, 1.6));
scene.add(new THREE.HemisphereLight(0xb0d8ff, 0x88cc44, 0.8));

log('Lighting configured', 'info');

// ============ SKY ============
const skyMat = new THREE.ShaderMaterial({
  side: THREE.BackSide,
  uniforms: {
    topColor:    { value: new THREE.Color(0x1a7fd4) },
    bottomColor: { value: new THREE.Color(0xb8e0ff) },
  },
  vertexShader: `
    varying vec3 vPos;
    void main() {
      vPos = position;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0);
    }`,
  fragmentShader: `
    uniform vec3 topColor, bottomColor;
    varying vec3 vPos;
    void main() {
      float t = clamp((normalize(vPos).y + 0.1) / 1.1, 0.0, 1.0);
      gl_FragColor = vec4(mix(bottomColor, topColor, t), 1.0);
    }`
});
scene.add(new THREE.Mesh(new THREE.SphereGeometry(400, 24, 12), skyMat));

const sunDisc = new THREE.Mesh(
  new THREE.CircleGeometry(8, 32),
  new THREE.MeshBasicMaterial({ color: 0xfffacc })
);
sunDisc.position.set(-120, 180, -200);
scene.add(sunDisc);

// Clouds
function makeCloud(x, y, z) {
  const g = new THREE.Group();
  const cMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  [[0,0,0,3,1.8], [-3,0,0,2.2,1.4], [3,0,0,2.2,1.4], [-1.5,1,0,2,1.2], [1.5,1,0,2,1.2]].forEach(([cx,cy,cz,rx,ry]) => {
    const blob = new THREE.Mesh(new THREE.SphereGeometry(rx, 8, 6), cMat);
    blob.scale.set(1, ry/rx, 1);
    blob.position.set(cx, cy, cz);
    g.add(blob);
  });
  g.position.set(x, y, z);
  return g;
}
let clouds = [];
for (let i = 0; i < 12; i++) {
  const c = makeCloud(
    (Math.random() - 0.5) * 200,
    30 + Math.random() * 20,
    -i * 30 - 20
  );
  scene.add(c);
  clouds.push(c);
}

// ============ ROAD ============
const ROAD_W = 14;
const ROAD_LEN = 300;

const asphaltMat = new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.92 });
const road1 = new THREE.Mesh(new THREE.PlaneGeometry(ROAD_W, ROAD_LEN), asphaltMat);
road1.rotation.x = -Math.PI / 2;
road1.receiveShadow = true;
scene.add(road1);
const road2 = road1.clone();
road2.position.z = -ROAD_LEN;
scene.add(road2);

const grassMat = new THREE.MeshStandardMaterial({ color: 0x4caf50, roughness: 1.0 });
[-1, 1].forEach(side => {
  [0, -ROAD_LEN].forEach(zOff => {
    const sh = new THREE.Mesh(new THREE.PlaneGeometry(60, ROAD_LEN), grassMat);
    sh.rotation.x = -Math.PI / 2;
    sh.position.set(side * (ROAD_W / 2 + 30), -0.02, zOff);
    sh.receiveShadow = true;
    scene.add(sh);
  });
});

const edgeMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
let edgeLines = [];
function makeEdge(x, z) {
  const e = new THREE.Mesh(new THREE.PlaneGeometry(0.22, ROAD_LEN), edgeMat);
  e.rotation.x = -Math.PI / 2;
  e.position.set(x, 0.012, z);
  scene.add(e);
  edgeLines.push(e);
}
makeEdge(-ROAD_W / 2 + 0.1, 0); makeEdge(ROAD_W / 2 - 0.1, 0);
makeEdge(-ROAD_W / 2 + 0.1, -ROAD_LEN); makeEdge(ROAD_W / 2 - 0.1, -ROAD_LEN);

const yellowMat = new THREE.MeshBasicMaterial({ color: 0xf5c518 });
let dashLines = [];
for (let i = 0; i < 60; i++) {
  const d = new THREE.Mesh(new THREE.PlaneGeometry(0.15, 5), yellowMat);
  d.rotation.x = -Math.PI / 2;
  d.position.set(0, 0.011, -i * 10);
  scene.add(d);
  dashLines.push(d);
}

const laneDashMat = new THREE.MeshBasicMaterial({ color: 0xdddddd, transparent: true, opacity: 0.6 });
let laneDashes = [];
[-3.5, 3.5].forEach(lx => {
  for (let i = 0; i < 60; i++) {
    const d = new THREE.Mesh(new THREE.PlaneGeometry(0.12, 4), laneDashMat);
    d.rotation.x = -Math.PI / 2;
    d.position.set(lx, 0.011, -i * 10 - 5);
    scene.add(d);
    laneDashes.push(d);
  }
});

// Guardrails
let guardrails = [];
function makeGuardrail(x, z) {
  const g = new THREE.Group();
  const rail = new THREE.Mesh(
    new THREE.BoxGeometry(0.15, 0.4, ROAD_LEN),
    new THREE.MeshStandardMaterial({ color: 0xaaaaaa, metalness: 0.7, roughness: 0.3 })
  );
  rail.position.y = 0.5;
  g.add(rail);
  for (let p = 0; p < ROAD_LEN; p += 10) {
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(0.1, 0.85, 0.1),
      new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.5 })
    );
    post.position.set(0, 0.42, -ROAD_LEN / 2 + p);
    post.castShadow = true;
    g.add(post);
  }
  g.position.set(x, 0, z);
  scene.add(g);
  guardrails.push(g);
}
makeGuardrail(-ROAD_W / 2 - 0.3, 0);
makeGuardrail(ROAD_W / 2 + 0.3, 0);
makeGuardrail(-ROAD_W / 2 - 0.3, -ROAD_LEN);
makeGuardrail(ROAD_W / 2 + 0.3, -ROAD_LEN);

// ============ ENVIRONMENT ============
function makeTree(x, z) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(
    new THREE.CylinderGeometry(0.25, 0.35, 3.0, 8),
    new THREE.MeshStandardMaterial({ color: 0x6b3a1f, roughness: 1 })
  );
  trunk.position.y = 1.5; trunk.castShadow = true;
  g.add(trunk);
  const shades = [0x2d7a2d, 0x388e3c, 0x43a047, 0x33691e];
  [[2.6, 3.5, 2.5], [2.1, 3.0, 4.0], [1.6, 2.5, 5.2]].forEach(([rx, ry, py], li) => {
    const c = new THREE.Mesh(
      new THREE.ConeGeometry(rx, ry, 9),
      new THREE.MeshStandardMaterial({ color: shades[li % shades.length], roughness: 0.85 })
    );
    c.position.y = py; c.castShadow = true;
    g.add(c);
  });
  g.position.set(x, 0, z);
  return g;
}

let trees = [];
for (let i = 0; i < 100; i++) {
  const side = i % 2 === 0 ? -1 : 1;
  const tx = side * (10 + Math.random() * 22);
  const tz = -i * 6 - Math.random() * 4;
  const t = makeTree(tx, tz);
  scene.add(t);
  trees.push(t);
}

let signs = [];
function makeSign(x, z) {
  const g = new THREE.Group();
  const post = new THREE.Mesh(
    new THREE.CylinderGeometry(0.06, 0.06, 3.5, 8),
    new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.6 })
  );
  post.position.y = 1.75; post.castShadow = true;
  g.add(post);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.9, 0.9, 0.06),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 })
  );
  board.position.y = 3.7;
  const rim = new THREE.Mesh(
    new THREE.TorusGeometry(0.48, 0.07, 8, 24),
    new THREE.MeshStandardMaterial({ color: 0xdd0000, roughness: 0.4 })
  );
  rim.position.y = 3.7;
  g.add(board); g.add(rim);
  g.position.set(x, 0, z);
  scene.add(g);
  signs.push(g);
}

for (let i = 0; i < 8; i++) {
  makeSign(-ROAD_W / 2 - 1.2, -i * 60 - 30);
}

let lampPosts = [];
function makeLampPost(x, z) {
  const g = new THREE.Group();
  const pole = new THREE.Mesh(
    new THREE.CylinderGeometry(0.08, 0.1, 6, 8),
    new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.7, roughness: 0.4 })
  );
  pole.position.y = 3; pole.castShadow = true;
  g.add(pole);
  const arm = new THREE.Mesh(
    new THREE.BoxGeometry(1.2, 0.1, 0.1),
    new THREE.MeshStandardMaterial({ color: 0x888888, metalness: 0.7 })
  );
  arm.position.set(x > 0 ? -0.6 : 0.6, 6.1, 0);
  g.add(arm);
  const head = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.2, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x555555, roughness: 0.5 })
  );
  head.position.set(x > 0 ? -1.1 : 1.1, 6.0, 0);
  g.add(head);
  g.position.set(x, 0, z);
  scene.add(g);
  lampPosts.push(g);
}

for (let i = 0; i < 20; i++) {
  makeLampPost(-ROAD_W / 2 - 0.8, -i * 25);
  makeLampPost(ROAD_W / 2 + 0.8, -i * 25 - 12.5);
}

log('Environment loaded (trees, signs, lamps)', 'info');

// ============ PLAYER CAR ============
const carGroup = new THREE.Group();

const bodyMat   = new THREE.MeshStandardMaterial({ color: 0xcc2200, metalness: 0.82, roughness: 0.2 });
const bodyDark  = new THREE.MeshStandardMaterial({ color: 0xaa1800, metalness: 0.8,  roughness: 0.22 });
const darkMat   = new THREE.MeshStandardMaterial({ color: 0x111111, metalness: 0.3,  roughness: 0.7 });
const glassMat  = new THREE.MeshStandardMaterial({ color: 0x88aacc, transparent: true, opacity: 0.45, metalness: 0.9, roughness: 0.05 });
const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8d8d8, metalness: 1.0,  roughness: 0.04 });
const tireMat   = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9  });
const rimMat    = new THREE.MeshStandardMaterial({ color: 0xcccccc, metalness: 0.95, roughness: 0.06 });

const lowerBody = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.38, 4.4), bodyMat);
lowerBody.position.y = 0.44; lowerBody.castShadow = true; carGroup.add(lowerBody);

const upperBody = new THREE.Mesh(new THREE.BoxGeometry(1.6, 0.38, 2.2), bodyMat);
upperBody.position.set(0, 0.82, -0.25); upperBody.castShadow = true; carGroup.add(upperBody);

const windshield = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.45, 0.08), glassMat);
windshield.position.set(0, 0.92, -1.22); windshield.rotation.x = 0.38; carGroup.add(windshield);

const rearWin = new THREE.Mesh(new THREE.BoxGeometry(1.52, 0.38, 0.08), glassMat);
rearWin.position.set(0, 0.88, 0.78); rearWin.rotation.x = -0.32; carGroup.add(rearWin);

[-0.8, 0.8].forEach(x => {
  const sw = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.36, 1.0), glassMat);
  sw.position.set(x, 0.95, -0.25); carGroup.add(sw);
});

const hood = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.1, 1.6), bodyMat);
hood.position.set(0, 0.63, -1.82); hood.rotation.x = 0.07; carGroup.add(hood);

[-0.4, 0.4].forEach(x => {
  const vent = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.06, 0.5), darkMat);
  vent.position.set(x, 0.68, -1.9); carGroup.add(vent);
});

const trunkLid = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.1, 0.9), bodyMat);
trunkLid.position.set(0, 0.64, 1.62); trunkLid.rotation.x = -0.05; carGroup.add(trunkLid);

const spoiler = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.08, 0.5), bodyDark);
spoiler.position.set(0, 1.1, 2.0); carGroup.add(spoiler);
[-0.85, 0.85].forEach(x => {
  const sp = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.28, 0.1), chromeMat);
  sp.position.set(x, 0.96, 2.0); carGroup.add(sp);
});

[-1.05, 1.05].forEach(x => {
  const sk = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.18, 3.8), darkMat);
  sk.position.set(x, 0.3, 0); carGroup.add(sk);
});

const frontBumper = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.35, 0.2), bodyMat);
frontBumper.position.set(0, 0.35, -2.3); carGroup.add(frontBumper);

const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.06, 0.4), darkMat);
splitter.position.set(0, 0.18, -2.3); carGroup.add(splitter);

const diffuser = new THREE.Mesh(new THREE.BoxGeometry(2.1, 0.22, 0.3), darkMat);
diffuser.position.set(0, 0.22, 2.3); carGroup.add(diffuser);

[-0.45, 0.45].forEach(x => {
  const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.3, 10), chromeMat);
  pipe.rotation.x = Math.PI / 2; pipe.position.set(x, 0.28, 2.42); carGroup.add(pipe);
});

const hlLensMat = new THREE.MeshStandardMaterial({ color: 0xffffff, transparent: true, opacity: 0.85, metalness: 0.9, roughness: 0.05 });
[[-0.65, 0.45, -2.28], [0.65, 0.45, -2.28]].forEach(([hx, hy, hz]) => {
  const housing = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.22, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xdddddd, metalness: 0.5, roughness: 0.3 }));
  housing.position.set(hx, hy, hz); carGroup.add(housing);
  const lens = new THREE.Mesh(new THREE.BoxGeometry(0.44, 0.16, 0.06), hlLensMat);
  lens.position.set(hx, hy, hz - 0.08); carGroup.add(lens);
});

const tlMat = new THREE.MeshStandardMaterial({ color: 0xff1100, emissive: 0x660000, emissiveIntensity: 0.5, transparent: true, opacity: 0.9 });
[[-0.72, 0.5, 2.22], [0.72, 0.5, 2.22]].forEach(([tx, ty, tz]) => {
  const tl = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.16, 0.06), tlMat);
  tl.position.set(tx, ty, tz); carGroup.add(tl);
});

let wheelMeshes = [];
[[-1.1, 0.38, 1.35], [1.1, 0.38, 1.35], [-1.1, 0.38, -1.35], [1.1, 0.38, -1.35]].forEach(([wx, wy, wz]) => {
  const wg = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.4, 0.28, 20), tireMat);
  tire.rotation.z = Math.PI / 2; wg.add(tire);
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, 0.3, 10), rimMat);
  rim.rotation.z = Math.PI / 2; wg.add(rim);
  for (let s = 0; s < 5; s++) {
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.22, 0.04), rimMat);
    spoke.rotation.z = Math.PI / 2;
    spoke.rotation.y = (s / 5) * Math.PI * 2;
    spoke.position.set(0, 0.09, 0);
    wg.add(spoke);
  }
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.04, 14),
    new THREE.MeshStandardMaterial({ color: 0x999999, metalness: 0.9, roughness: 0.2 }));
  disc.rotation.z = Math.PI / 2; wg.add(disc);
  const caliper = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.18, 0.14),
    new THREE.MeshStandardMaterial({ color: 0xcc2200, metalness: 0.5, roughness: 0.5 }));
  caliper.position.set(0.18, 0.1, 0); wg.add(caliper);
  wg.position.set(wx, wy, wz); wg.castShadow = true;
  carGroup.add(wg);
  wheelMeshes.push(wg);
});

scene.add(carGroup);
log('Player car loaded', 'info');

// ============ OBSTACLES ============
let obstacles = [];

function spawnObstacle() {
  if (!gameStarted || gameOver) return;
  const laneX = [-3.5, 0, 3.5][Math.floor(Math.random() * 3)];
  const type = Math.random();
  const obs = new THREE.Group();

  if (type < 0.25) {
    const cMat = new THREE.MeshStandardMaterial({ color: 0xff5500, roughness: 0.5 });
    const wMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.4 });
    const base = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.42, 0.1, 12), cMat);
    base.position.y = 0.05;
    const body = new THREE.Mesh(new THREE.ConeGeometry(0.3, 1.1, 12), cMat);
    body.position.y = 0.65;
    const s1 = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.25, 0.13, 12), wMat);
    s1.position.y = 0.42;
    const s2 = new THREE.Mesh(new THREE.CylinderGeometry(0.13, 0.15, 0.1, 12), wMat);
    s2.position.y = 0.72;
    [base, body, s1, s2].forEach(m => { m.castShadow = true; obs.add(m); });
  } else if (type < 0.5) {
    const cMat = new THREE.MeshStandardMaterial({ color: 0xbbbbbb, roughness: 0.85 });
    const bar = new THREE.Mesh(new THREE.BoxGeometry(1.0, 1.0, 2.4), cMat);
    bar.position.y = 0.5;
    const sL = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.5, 2.4), cMat);
    sL.position.set(-0.6, 0.25, 0); sL.rotation.z = 0.4;
    const sR = sL.clone(); sR.position.x = 0.6; sR.rotation.z = -0.4;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(1.04, 0.1, 2.44),
      new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.3 }));
    stripe.position.y = 1.02;
    [bar, sL, sR, stripe].forEach(m => { m.castShadow = true; obs.add(m); });
  } else if (type < 0.7) {
    const rustMat = new THREE.MeshStandardMaterial({ color: 0x664422, roughness: 0.95 });
    const carBody = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.6, 3.8), rustMat);
    carBody.position.y = 0.55;
    const roof = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.4, 2.0), rustMat);
    roof.position.set(0, 1.0, -0.2);
    const tri = new THREE.Mesh(new THREE.ConeGeometry(0.4, 0.7, 3),
      new THREE.MeshStandardMaterial({ color: 0xff3300, roughness: 0.4 }));
    tri.position.set(0, 0.35, 2.8); tri.rotation.y = Math.PI;
    const triW = new THREE.Mesh(new THREE.ConeGeometry(0.33, 0.58, 3),
      new THREE.MeshStandardMaterial({ color: 0xffffff }));
    triW.position.set(0, 0.38, 2.78); triW.rotation.y = Math.PI;
    [carBody, roof, tri, triW].forEach(m => { m.castShadow = true; obs.add(m); });
  } else if (type < 0.85) {
    const bMat = new THREE.MeshStandardMaterial({ color: 0x222222, roughness: 0.7 });
    const yMat = new THREE.MeshStandardMaterial({ color: 0xffcc00, roughness: 0.4 });
    for (let b = 0; b < 3; b++) {
      const boll = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.18, 1.0, 10), bMat);
      boll.position.set((b - 1) * 1.5, 0.5, 0);
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.155, 0.12, 10), yMat);
      band.position.set((b - 1) * 1.5, 0.72, 0);
      const top = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 8), yMat);
      top.position.set((b - 1) * 1.5, 1.02, 0);
      [boll, band, top].forEach(m => { m.castShadow = true; obs.add(m); });
    }
  } else {
    const boxMat = new THREE.MeshStandardMaterial({ color: 0xc8a86b, roughness: 0.9 });
    const darkBoxMat = new THREE.MeshStandardMaterial({ color: 0xa8885b, roughness: 0.95 });
    [[0,0,0, 0.8,0.7,0.8], [-0.9,0,0.3, 0.6,0.6,0.5], [0.8,0,0.2, 0.7,0.5,0.6],
     [0,0.7,0.1, 0.75,0.65,0.75], [-0.3,0,-0.6, 0.5,0.8,0.5]].forEach(([bx,by,bz,sw,sh,sd], bi) => {
      const box = new THREE.Mesh(new THREE.BoxGeometry(sw, sh, sd), bi % 2 === 0 ? boxMat : darkBoxMat);
      box.position.set(bx, by + sh/2, bz);
      box.rotation.y = Math.random() * 0.5 - 0.25;
      box.castShadow = true;
      obs.add(box);
    });
  }

  obs.position.set(laneX, 0, -180);
  scene.add(obs);
  obstacles.push({ mesh: obs });
}

// ============ ONCOMING TRAFFIC ============
const oncomingColors = [0x2255cc, 0x22aa44, 0xddaa00, 0x884422, 0x555599, 0xcc4488];
function spawnOncomingCar() {
  if (!gameStarted || gameOver) return;
  const laneX = [-3.5, 0, 3.5][Math.floor(Math.random() * 3)];
  const g = new THREE.Group();
  const col = oncomingColors[Math.floor(Math.random() * oncomingColors.length)];
  const mat = new THREE.MeshStandardMaterial({ color: col, metalness: 0.7, roughness: 0.25 });
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.5, 4.0), mat);
  body.position.y = 0.55; body.castShadow = true; g.add(body);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.4, 2.1), mat);
  roof.position.set(0, 1.0, -0.1); roof.castShadow = true; g.add(roof);
  const hlMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffcc, emissiveIntensity: 2.0 });
  [[-0.6, 0.55, -2.05],[0.6, 0.55, -2.05]].forEach(([hx,hy,hz]) => {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.18, 0.06), hlMat);
    hl.position.set(hx, hy, hz); g.add(hl);
  });
  const tlMat2 = new THREE.MeshStandardMaterial({ color: 0xff1100, emissive: 0x880000, emissiveIntensity: 1.0 });
  [[-0.65, 0.56, 2.05],[0.65, 0.56, 2.05]].forEach(([tx,ty,tz]) => {
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.16, 0.06), tlMat2);
    tl.position.set(tx, ty, tz); g.add(tl);
  });
  const wt = new THREE.MeshStandardMaterial({ color: 0x111111, roughness: 0.9 });
  [[-1.05,0.38,1.2],[1.05,0.38,1.2],[-1.05,0.38,-1.2],[1.05,0.38,-1.2]].forEach(([wx,wy,wz]) => {
    const w = new THREE.Mesh(new THREE.CylinderGeometry(0.38, 0.38, 0.25, 14), wt);
    w.rotation.z = Math.PI / 2; w.position.set(wx, wy, wz); w.castShadow = true; g.add(w);
  });
  g.position.set(laneX, 0, -220);
  scene.add(g);
  oncomingCars.push({ mesh: g, passed: false });
}

// ============ NITRO ============
function activateNitro() {
  if (nitroCooldown > 0 || !gameStarted || gameOver) return;
  nitroActive = true;
  nitroFrames = NITRO_DURATION;
  nitroCooldown = NITRO_COOLDOWN;
  updateNitroHUD();
  log('🚀 NITRO ACTIVATED!', 'game');

  renderer.domElement.style.transition = 'filter 0.05s';
  renderer.domElement.style.filter = 'hue-rotate(160deg) brightness(1.3)';
  setTimeout(() => { renderer.domElement.style.filter = ''; }, 120);
}

function updateNitroHUD() {
  const btn = document.getElementById('nitroBtn');
  const bar = document.getElementById('nitroBar');
  if (!btn || !bar) return;
  const pct = Math.max(0, 1 - nitroCooldown / NITRO_COOLDOWN);
  bar.style.width = (pct * 100) + '%';
  bar.style.background = pct === 1 ? '#00aaff' : '#cc4400';
  btn.style.opacity = pct === 1 ? '1' : '0.5';
}

// ============ EXHAUST SMOKE ============
let exhaustParticles = [];
function spawnExhaust() {
  const p = new THREE.Mesh(
    new THREE.SphereGeometry(0.1, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xaaaaaa, transparent: true, opacity: 0.25 })
  );
  p.position.set(
    carGroup.position.x + (Math.random() - 0.5) * 0.5,
    0.3, carGroup.position.z + 2.5
  );
  scene.add(p);
  exhaustParticles.push({ mesh: p, life: 1.0, vy: 0.016 + Math.random() * 0.018, vx: (Math.random() - 0.5) * 0.018 });
}

// ============ GAME STATE ============
let moveLeft = false, moveRight = false, moveForward = false, moveBackward = false;
let speed = 0, maxSpeed = 0.65, score = 0, distance = 0;
let gameStarted = false, gameOver = false;
let carTargetX = 0, tilt = 0, frameCount = 0;

// Nitro
let nitroCooldown = 0;
const NITRO_DURATION = 80;
const NITRO_COOLDOWN = 300;
let nitroActive = false;
let nitroFrames = 0;

// Near-miss
let nearMissTriggered = new Set();
let closecallTimer = 0;

// Lane multiplier
let scoreMultiplier = 1;
let multiplierFlashTimer = 0;

// Oncoming traffic
let oncomingCars = [];

// FPS counter
let fpsFrames = 0;
let fpsLastTime = performance.now();
let currentFPS = 0;

const scoreUI   = document.getElementById("score");
const distUI    = document.getElementById("distance");
const speedUI   = document.getElementById("speedValue");
const needleUI  = document.getElementById("needle");
const hudUI     = document.getElementById("hud");
const startUI   = document.getElementById("startScreen");
const gameOverUI= document.getElementById("gameOver");
const finalScUI = document.getElementById("finalScore");

const bgm         = document.getElementById("bgm");
const crashSound  = document.getElementById("crash");
const engineSound = document.getElementById("engine");

log('Game state initialized', 'info');

// ============ SERIAL HEALTH MONITOR ============
let serialHealthInterval = null;

function startSerialHealthMonitor() {
  serialHealthInterval = setInterval(() => {
    const now = Date.now();
    const elapsed = now - serialStats.lastDataTime;

    // Update hardware panel
    updateSerialStatus(isSerialConnected, serialStats);

    // Update FPS display
    const fpsEl = document.getElementById('hw_fps');
    if (fpsEl) fpsEl.textContent = `FPS: ${currentFPS} | Data: ${serialStats.dataFrames}`;

    // Check if data is still flowing
    if (isSerialConnected && serialStats.lastDataTime > 0) {
      if (elapsed > 2000) {
        log(`⚠ No serial data for ${(elapsed/1000).toFixed(1)}s — check connection!`, 'warn');
      }
    }

    // Check if PIR-paused
    if (gamePausedByPIR) {
      const pauseEl = document.getElementById('closeCall');
      // We'll handle the visual in animate()
    }
  }, 3000);
}

// ============ COUNTDOWN ============
async function startCountdown() {
  log('Starting countdown sequence...', 'game');
  startUI.style.display = 'none';
  hudUI.style.display = 'flex';

  // Tell Arduino to play 3-2-1-GO sound
  sendToArduino('GAMESTART');

  const cdUI = document.getElementById("countdown");
  cdUI.style.display = 'block';
  for (let label of ['3', '2', '1', 'GO!']) {
    cdUI.textContent = label;
    log(`Countdown: ${label}`, 'game');
    cdUI.style.transform = 'translate(-50%,-50%) scale(1.3)';
    setTimeout(() => { cdUI.style.transform = 'translate(-50%,-50%) scale(1)'; }, 120);
    await delay(label === 'GO!' ? 500 : 800);
  }
  cdUI.style.display = 'none';
  gameStarted = true;

  log('🏁 GAME STARTED!', 'game');

  // Mark buzzer/servo/relay as working (since GAMESTART triggers them)
  updateHardwareStatus('buzzer', true);
  updateHardwareStatus('servo', true);
  updateHardwareStatus('relay', true);

  try { bgm.play(); engineSound.play(); } catch(e) {
    log('Audio autoplay blocked by browser', 'warn');
  }
}
function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

// ============ GAME OVER ============
// ✅ REPLACE your triggerGameOver with this:
function triggerGameOver() {
  if (gameOver) return;
  gameOver = true;
  gameStarted = false;

  log(`💥 GAME OVER! Score: ${Math.floor(score)} | Distance: ${Math.floor(distance)}m`, 'game');

  // Send ONLY gameover — Arduino handles crash sounds + sad melody + servo + relay
  sendToArduino('GAMEOVER');

  try { crashSound.play(); bgm.pause(); engineSound.pause(); } catch(e) {}

  renderer.domElement.style.transition = 'filter 0.15s';
  renderer.domElement.style.filter = 'brightness(2) saturate(0)';
  setTimeout(() => { renderer.domElement.style.filter = ''; }, 300);

  finalScUI.textContent = Math.floor(score).toLocaleString();
  document.getElementById("finalDist").textContent = Math.floor(distance) + "m";
  setTimeout(() => { gameOverUI.style.display = 'flex'; }, 500);
}

// ============ CRASH (hit obstacle but not game over yet — for future use) ============

// ============ ANIMATION LOOP ============
function animate() {
  requestAnimationFrame(animate);
  frameCount++;

  // FPS calculation
  fpsFrames++;
  const fpsNow = performance.now();
  if (fpsNow - fpsLastTime >= 1000) {
    currentFPS = fpsFrames;
    fpsFrames = 0;
    fpsLastTime = fpsNow;
  }

  // ===== PIR PAUSE CHECK =====
  if (gamePausedByPIR && gameStarted && !gameOver) {
    // Show pause overlay
    renderer.render(scene, camera);
    return; // Skip game logic — effectively paused
  }

  if (gameStarted && !gameOver) {
    // ===== DRIVING PHYSICS =====
    if (moveForward) {
      speed += 0.02;
    } else if (moveBackward) {
      speed -= 0.03;
    } else {
      speed -= 0.01;
    }

    speed = Math.max(0, Math.min(speed, maxSpeed));
    maxSpeed = Math.min(0.65 + distance * 0.00015, 1.1);

    let steerStrength = 0.055 + speed * 0.08;

    if (moveLeft)  carTargetX -= steerStrength;
    if (moveRight) carTargetX += steerStrength;

    carTargetX = Math.max(-4.5, Math.min(4.5, carTargetX));

    carGroup.position.x = THREE.MathUtils.lerp(carGroup.position.x, carTargetX, 0.07);

    const tiltTarget = moveLeft ? 0.18 : moveRight ? -0.18 : 0;
    tilt = THREE.MathUtils.lerp(tilt, tiltTarget, 0.06);
    carGroup.rotation.z = tilt;
    carGroup.rotation.y = -tilt * 0.4;

    wheelMeshes.forEach(w => { w.rotation.x += speed * 2.5; });

    camera.position.x = THREE.MathUtils.lerp(camera.position.x, carGroup.position.x * 0.22, 0.05);

    // Scroll road
    [road1, road2].forEach(r => { r.position.z += speed; });
    edgeLines.forEach(e => { e.position.z += speed; });
    guardrails.forEach(g => { g.position.z += speed; });

    [road1, road2].forEach((r, i) => {
      if (r.position.z > ROAD_LEN / 2) r.position.z = (i === 0 ? road2 : road1).position.z - ROAD_LEN;
    });
    guardrails.forEach(g => { if (g.position.z > ROAD_LEN / 2) g.position.z -= ROAD_LEN * 2; });
    edgeLines.forEach(e => { if (e.position.z > ROAD_LEN / 2) e.position.z -= ROAD_LEN * 2; });

    dashLines.forEach(d => { d.position.z += speed; if (d.position.z > 10) d.position.z -= 600; });
    laneDashes.forEach(d => { d.position.z += speed; if (d.position.z > 10) d.position.z -= 600; });

    trees.forEach(t => { t.position.z += speed; if (t.position.z > 20) t.position.z -= 620; });
    signs.forEach(s => { s.position.z += speed; if (s.position.z > 20) s.position.z -= 500; });
    lampPosts.forEach(l => { l.position.z += speed; if (l.position.z > 20) l.position.z -= 520; });

    clouds.forEach(c => {
      c.position.z += speed * 0.05;
      c.position.x -= speed * 0.08;
      if (c.position.z > 60) c.position.z -= 400;
    });

    // Exhaust
    if (frameCount % 4 === 0) spawnExhaust();
    exhaustParticles.forEach((p, i) => {
      p.mesh.position.z += speed * 0.3;
      p.mesh.position.y += p.vy;
      p.mesh.position.x += p.vx;
      p.mesh.scale.multiplyScalar(1.05);
      p.life -= 0.045;
      p.mesh.material.opacity = p.life * 0.25;
      if (p.life <= 0) { scene.remove(p.mesh); exhaustParticles.splice(i, 1); }
    });

    // Nitro
    if (nitroActive) {
      nitroFrames--;
      maxSpeed = Math.min(maxSpeed + 0.012, 1.6);
      speed = Math.min(speed + 0.04, 1.6);
      if (nitroFrames <= 0) {
        nitroActive = false;
        maxSpeed = Math.min(0.65 + distance * 0.00015, 1.1);
        log('Nitro ended', 'game');
      }
    }
    if (nitroCooldown > 0) { nitroCooldown--; }
    if (frameCount % 6 === 0) updateNitroHUD();

    // Lane multiplier
    const absX = Math.abs(carGroup.position.x);
    const newMult = absX > 2.8 ? 2 : 1;
    if (newMult !== scoreMultiplier) {
      scoreMultiplier = newMult;
      multiplierFlashTimer = 60;
      const mEl = document.getElementById('multDisplay');
      if (mEl) { mEl.textContent = scoreMultiplier + 'x'; mEl.style.color = scoreMultiplier > 1 ? '#ffaa00' : '#ffffff'; }
    }
    if (multiplierFlashTimer > 0) {
      multiplierFlashTimer--;
      const mEl = document.getElementById('multDisplay');
      if (mEl) mEl.style.opacity = (Math.sin(multiplierFlashTimer * 0.3) * 0.4 + 0.7).toString();
    }

    // ===== OBSTACLES =====
    for (let i = obstacles.length - 1; i >= 0; i--) {
      const o = obstacles[i];
      o.mesh.position.z += speed;
      const dz = o.mesh.position.z - carGroup.position.z;
      const dx = Math.abs(o.mesh.position.x - carGroup.position.x);

      if (Math.abs(dz) < 2.8 && dx < 1.5) {
        log(`💥 Hit obstacle at lane ${o.mesh.position.x.toFixed(1)}`, 'game');  // tell Arduino → buzzer crash + servo shake
        triggerGameOver();    // then game over
        break;
      }

      if (!nearMissTriggered.has(i) && dz > 0 && dz < 4 && dx > 1.5 && dx < 3.2) {
        nearMissTriggered.add(i);
        score += 500 * scoreMultiplier;
        log(`🎯 Near miss! +${500 * scoreMultiplier} pts`, 'game');
        showCloseCall();
      }

      if (o.mesh.position.z > 15) {
        scene.remove(o.mesh);
        obstacles.splice(i, 1);
        nearMissTriggered.delete(i);
        score += 200 * scoreMultiplier;
      }
    }

    // ===== ONCOMING TRAFFIC =====
    for (let i = oncomingCars.length - 1; i >= 0; i--) {
      const o = oncomingCars[i];
      o.mesh.position.z += speed * 1.8 + 0.3;
      const dz = Math.abs(o.mesh.position.z - carGroup.position.z);
      const dx = Math.abs(o.mesh.position.x - carGroup.position.x);

      if (dz < 2.5 && dx < 1.6) {
        log(`💥 Head-on collision with oncoming car!`, 'game');
        triggerGameOver();
        break;
      }

      if (!o.passed && o.mesh.position.z > carGroup.position.z && dx > 1.6 && dx < 3.5) {
        o.passed = true;
        score += 800 * scoreMultiplier;
        log(`🎯 Oncoming near miss! +${800 * scoreMultiplier} pts`, 'game');
        showCloseCall();
      }

      if (o.mesh.position.z > 20) { scene.remove(o.mesh); oncomingCars.splice(i, 1); }
    }

    // Close call timer
    if (closecallTimer > 0) {
      closecallTimer--;
      if (closecallTimer === 0) {
        const el = document.getElementById('closeCall');
        if (el) el.style.display = 'none';
      }
    }

    // ===== SCORE & HUD =====
    score += speed * 10 * scoreMultiplier;
    distance += speed * 2;

    scoreUI.textContent  = Math.floor(score).toLocaleString();
    distUI.textContent   = Math.floor(distance);
    speedUI.textContent  = Math.floor(speed * 220);
    needleUI.style.transform = `translateX(-50%) rotate(${-120 + (speed / maxSpeed) * 240}deg)`;
    try { engineSound.playbackRate = 0.6 + speed * 1.8; } catch(e) {}

    // ===== MILESTONE LOGGING =====
    if (Math.floor(distance) % 500 === 0 && Math.floor(distance) > 0 && frameCount % 30 === 0) {
      log(`📍 Distance: ${Math.floor(distance)}m | Score: ${Math.floor(score)} | Speed: ${Math.floor(speed * 220)}km/h`, 'game');
    }
  }

  renderer.render(scene, camera);
}
animate();

log('Animation loop started', 'info');

// ============ CLOSE CALL HUD ============
function showCloseCall() {
  const el = document.getElementById('closeCall');
  if (!el) return;
  el.style.display = 'block';
  el.style.opacity = '1';
  el.style.transform = 'translate(-50%, -50%) scale(0.5)';
  setTimeout(() => { el.style.transform = 'translate(-50%, -50%) scale(0.5)'; }, 100);
  closecallTimer = 90;
}

// ============ SPAWN SCHEDULING ============
let spawnDelay = 1800;
function scheduleSpawn() {
  if (gameOver) return;
  spawnObstacle();
  spawnDelay = Math.max(700, 1800 - distance * 0.05);
  setTimeout(scheduleSpawn, spawnDelay);
}
setTimeout(scheduleSpawn, 3000);

let oncomingDelay = 3500;
function scheduleOncoming() {
  if (gameOver) return;
  spawnOncomingCar();
  oncomingDelay = Math.max(1200, 3500 - distance * 0.04);
  setTimeout(scheduleOncoming, oncomingDelay);
}
setTimeout(scheduleOncoming, 5000);

// ============ SERIAL CONNECTION ============
document.getElementById("connectBtn").addEventListener("click", async () => {
  log('Connect button clicked...', 'serial');

  try {
    serialPort = await navigator.serial.requestPort();
    log('Serial port selected', 'serial');

    await serialPort.open({ baudRate: 9600 });
    isSerialConnected = true;
    log('✓ Serial port opened at 9600 baud', 'success');

    updateSerialStatus(true, serialStats);
    updateHardwareStatus('arduino', true);

    // Setup writer
    if (serialPort.writable) {
      writerStream = serialPort.writable.getWriter();
      serialWriter = writerStream;
      log('✓ Serial writer ready', 'success');

      // *** KEY FIX: Tell Arduino browser just connected ***
      // This makes Arduino resend MPU status, PIR status, etc.
      setTimeout(async () => {
        await sendToArduino('HELLO');
        log('Sent HELLO to Arduino — requesting status resend', 'cmd');
      }, 1000);  // Wait 1 second for connection to stabilize
    }

    startSerialHealthMonitor();
    startCountdown();

    setTimeout(async () => {
      await sendToArduino('HELLO');
      log('Sent HELLO — Arduino will resend status', 'cmd');
      }, 1500);

    // Setup reader
    const reader = serialPort.readable.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    log('✓ Serial reader active', 'serial');

    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        log('Serial reader closed', 'warn');
        isSerialConnected = false;
        updateSerialStatus(false, serialStats);
        break;
      }

      buffer += decoder.decode(value);
      let lines = buffer.split("\n");
      buffer = lines.pop();

      for (let line of lines) {
        processSerialLine(line);
      }
    }
  } catch (e) {
    log(`Serial FAILED: ${e.message}`, 'error');
    serialStats.errors++;
    isSerialConnected = false;
    updateSerialStatus(false, serialStats);
    alert("Failed to connect: " + e.message);
  }
});


// ============ RESTART ============
document.getElementById("restartBtn")?.addEventListener("click", () => {
  log('🔄 RESTARTING GAME...', 'game');

  gameOver = false;
  gameStarted = false;
  score = 0;
  distance = 0;
  speed = 0;
  spawnDelay = 1800;
  carTargetX = 0;
  carGroup.position.x = 0;
  gamePausedByPIR = false;

  obstacles.forEach(o => scene.remove(o.mesh));
  obstacles = [];
  oncomingCars.forEach(o => scene.remove(o.mesh));
  oncomingCars = [];
  nearMissTriggered.clear();

  nitroActive = false;
  nitroFrames = 0;
  nitroCooldown = 0;
  scoreMultiplier = 1;
  closecallTimer = 0;

  const mEl = document.getElementById('multDisplay');
  if (mEl) { mEl.textContent = '1x'; mEl.style.color = '#ffffff'; }
  const ccEl = document.getElementById('closeCall');
  if (ccEl) ccEl.style.display = 'none';
  updateNitroHUD();

  gameOverUI.style.display = 'none';

  // Tell Arduino to recalibrate
sendToArduino('CALIBRATE');
setTimeout(() => {
  startCountdown();  // this sends GAMESTART inside
}, 800);
  setTimeout(scheduleSpawn, 3000);
  setTimeout(scheduleOncoming, 5000);

  log('Game state reset complete', 'game');
});

// ============ KEYBOARD (fallback) ============
window.addEventListener("keydown", e => {
  if (e.key === "ArrowLeft")  moveLeft = true;
  if (e.key === "ArrowRight") moveRight = true;
  if (e.key === "ArrowUp")    moveForward = true;
  if (e.key === "ArrowDown")  moveBackward = true;
  if (e.key === " ")          activateNitro();

  // Debug keyboard shortcuts
  if (e.key === 'h' || e.key === 'H') {
    sendToArduino('HORN');
    log('🔊 Horn (H key)', 'cmd');
  }
  if (e.key === 'c' || e.key === 'C') {
    sendToArduino('CALIBRATE');
    log('Recalibrate (C key)', 'cmd');
  }
  if (e.key === 'l' || e.key === 'L') {
    logVisible = !logVisible;
    if (logPanel) logPanel.style.display = logVisible ? 'block' : 'none';
  }

  // *** NEW: Component test shortcuts ***
  if (e.key === '1') {
    sendToArduino('TEST_BUZZER');
    log('🔧 Testing buzzer (key 1)', 'cmd');
  }
  if (e.key === '2') {
    sendToArduino('TEST_SERVO');
    log('🔧 Testing servo (key 2)', 'cmd');
  }
  if (e.key === '3') {
    sendToArduino('TEST_RELAY');
    log('🔧 Testing relay (key 3)', 'cmd');
  }
  if (e.key === '4') {
    sendToArduino('TEST_PIR');
    log('🔧 Testing PIR (key 4)', 'cmd');
  }
  if (e.key === '5') {
    sendToArduino('TEST_ALL');
    log('🔧 Testing ALL components (key 5)', 'cmd');
  }
  if (e.key === '0') {
    sendToArduino('STATUS');
    log('📡 Requesting status (key 0)', 'cmd');
  }
});

window.addEventListener("keyup", e => {
  if (e.key === "ArrowLeft")  moveLeft = false;
  if (e.key === "ArrowRight") moveRight = false;
  if (e.key === "ArrowUp")    moveForward = false;
  if (e.key === "ArrowDown")  moveBackward = false;
});

// ============ WINDOW RESIZE ============
window.addEventListener("resize", () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  log('Window resized', 'info');
});

// ============ FINAL STATUS ============
log('═══════════════════════════════════', 'info');
log('TiltDrive fully loaded', 'success');
log('Components: MPU6050 + Buzzer + PIR + Servo + Relay', 'hw');
log('Press "Connect" to link Arduino', 'info');
log('Keyboard shortcuts:', 'info');
log('  H = Horn  |  C = Calibrate  |  L = Toggle log', 'info');
log('  Arrows = Drive  |  Space = Nitro', 'info');
log('═══════════════════════════════════', 'info');