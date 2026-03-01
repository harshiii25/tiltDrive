let scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x0a0a2e, 10, 50);

let camera = new THREE.PerspectiveCamera(75, innerWidth/innerHeight, 0.1, 1000);
camera.position.set(0, 4, 8);
camera.lookAt(0, 0, -10);

let renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
document.body.appendChild(renderer.domElement);

// LIGHTING
let ambientLight = new THREE.AmbientLight(0x404040, 0.5);
scene.add(ambientLight);

let moonLight = new THREE.DirectionalLight(0x6666ff, 0.5);
moonLight.position.set(10, 20, 10);
moonLight.castShadow = true;
scene.add(moonLight);

// NEON CITY BACKGROUND
function createBuilding(x, z) {
  let height = 5 + Math.random() * 15;
  let building = new THREE.Mesh(
    new THREE.BoxGeometry(3, height, 3),
    new THREE.MeshStandardMaterial({ 
      color: 0x111122,
      emissive: 0x000022,
      roughness: 0.2
    })
  );
  building.position.set(x, height/2, z);
  building.castShadow = true;
  building.receiveShadow = true;
  
  // Windows
  for(let i=0; i<3; i++) {
    let windowLight = new THREE.Mesh(
      new THREE.PlaneGeometry(0.5, 0.5),
      new THREE.MeshBasicMaterial({ color: Math.random() > 0.5 ? 0xffff00 : 0x00ffff })
    );
    windowLight.position.set(x + (Math.random()-0.5)*2, 2 + i*3, z + 1.51);
    scene.add(windowLight);
  }
  
  return building;
}

let buildings = [];
for(let i=0; i<20; i++) {
  let b1 = createBuilding(-15, -i*20);
  let b2 = createBuilding(15, -i*20);
  scene.add(b1);
  scene.add(b2);
  buildings.push(b1, b2);
}

// ROAD with glowing edges
const roadGeo = new THREE.PlaneGeometry(12, 200);
const roadMat = new THREE.MeshStandardMaterial({ 
  color: 0x0a0a0a,
  roughness: 0.8 
});
const road1 = new THREE.Mesh(roadGeo, roadMat);
road1.rotation.x = -Math.PI/2;
road1.receiveShadow = true;
scene.add(road1);

const road2 = road1.clone();
road2.position.z = -200;
scene.add(road2);

// Road edges
function createRoadEdge(z) {
  let edge = new THREE.Mesh(
    new THREE.BoxGeometry(0.5, 0.1, 200),
    new THREE.MeshBasicMaterial({ color: 0x00ffff })
  );
  edge.position.set(-6, 0.05, z);
  scene.add(edge);
  
  let edge2 = edge.clone();
  edge2.position.set(6, 0.05, z);
  scene.add(edge2);
  
  return [edge, edge2];
}

let edges1 = createRoadEdge(0);
let edges2 = createRoadEdge(-200);

// LANE MARKINGS
let lanes = [];
for(let i=0; i<20; i++) {
  let dash = new THREE.Mesh(
    new THREE.PlaneGeometry(0.3, 6),
    new THREE.MeshBasicMaterial({ color: 0xffffff })
  );
  dash.rotation.x = -Math.PI/2;
  dash.position.set(0, 0.02, -i*15);
  scene.add(dash);
  lanes.push(dash);
}

// PLAYER CAR - Sporty design
const carGroup = new THREE.Group();

// Body
const carBody = new THREE.Mesh(
  new THREE.BoxGeometry(1.8, 0.6, 4),
  new THREE.MeshStandardMaterial({ 
    color: 0xff0066,
    metalness: 0.7,
    roughness: 0.2
  })
);
carBody.position.y = 0.5;
carBody.castShadow = true;
carGroup.add(carBody);

// Cabin
const cabin = new THREE.Mesh(
  new THREE.BoxGeometry(1.4, 0.5, 2),
  new THREE.MeshStandardMaterial({ 
    color: 0x111111,
    metalness: 0.9,
    roughness: 0.1
  })
);
cabin.position.set(0, 1, -0.5);
carGroup.add(cabin);

// Spoiler
const spoiler = new THREE.Mesh(
  new THREE.BoxGeometry(2, 0.1, 0.5),
  new THREE.MeshStandardMaterial({ color: 0xff0066 })
);
spoiler.position.set(0, 1.2, 1.8);
carGroup.add(spoiler);

// Wheels
const wheelGeo = new THREE.CylinderGeometry(0.4, 0.4, 0.3, 16);
const wheelMat = new THREE.MeshStandardMaterial({ color: 0x111111 });
const positions = [[-0.9, 0.4, 1.2], [0.9, 0.4, 1.2], [-0.9, 0.4, -1.2], [0.9, 0.4, -1.2]];
positions.forEach(pos => {
  let wheel = new THREE.Mesh(wheelGeo, wheelMat);
  wheel.rotation.z = Math.PI/2;
  wheel.position.set(...pos);
  carGroup.add(wheel);
});

// Headlights
const headlightGeo = new THREE.ConeGeometry(0.3, 1, 8);
const headlightMat = new THREE.MeshBasicMaterial({ color: 0xffffaa });
const leftLight = new THREE.Mesh(headlightGeo, headlightMat);
leftLight.rotation.x = -Math.PI/2;
leftLight.position.set(-0.6, 0.5, -2.2);
carGroup.add(leftLight);

const rightLight = leftLight.clone();
rightLight.position.set(0.6, 0.5, -2.2);
carGroup.add(rightLight);

// Spotlight for headlights
let spotLight = new THREE.SpotLight(0xffffaa, 2, 30, Math.PI/6, 0.5, 1);
spotLight.position.set(0, 1, -1);
spotLight.target.position.set(0, 0, -10);
scene.add(spotLight);
scene.add(spotLight.target);

scene.add(carGroup);

// OBSTACLES - Traffic cones and barriers
let obstacles = [];
function spawnObstacle() {
  let type = Math.random() > 0.5 ? 'cone' : 'barrier';
  let obs;
  
  if(type === 'cone') {
    obs = new THREE.Group();
    let base = new THREE.Mesh(
      new THREE.CylinderGeometry(0.4, 0.1, 1, 8),
      new THREE.MeshStandardMaterial({ color: 0xff6600 })
    );
    base.position.y = 0.5;
    obs.add(base);
    
    let stripe = new THREE.Mesh(
      new THREE.CylinderGeometry(0.25, 0.15, 0.3, 8),
      new THREE.MeshStandardMaterial({ color: 0xffffff })
    );
    stripe.position.y = 0.5;
    obs.add(stripe);
  } else {
    obs = new THREE.Mesh(
      new THREE.BoxGeometry(2, 1.2, 0.5),
      new THREE.MeshStandardMaterial({ color: 0xcc0000 })
    );
    obs.position.y = 0.6;
  }
  
  obs.position.set((Math.floor(Math.random()*3)-1)*2.5, 0, -100);
  scene.add(obs);
  obstacles.push({ mesh: obs, type: type });
}
setInterval(spawnObstacle, 1500);

// PARTICLE SYSTEM for speed effect
let particles = [];
function createParticle() {
  let p = new THREE.Mesh(
    new THREE.BoxGeometry(0.1, 0.1, 0.5),
    new THREE.MeshBasicMaterial({ 
      color: 0x00ffff,
      transparent: true,
      opacity: 0.6
    })
  );
  p.position.set(
    (Math.random() - 0.5) * 10,
    Math.random() * 2,
    -20
  );
  scene.add(p);
  particles.push(p);
}

// GAME STATE
let moveLeft = false, moveRight = false, moveForward = false;
let speed = 0, maxSpeed = 0.8, score = 0, distance = 0;
let gameStarted = false;
let nitroActive = false;

// UI ELEMENTS
const scoreUI = document.getElementById("score");
const distUI = document.getElementById("distance");
const speedUI = document.getElementById("speedValue");
const needleUI = document.getElementById("needle");
const nitroUI = document.getElementById("nitro");
const hudUI = document.getElementById("hud");
const startScreenUI = document.getElementById("startScreen");

// SOUND
const bgm = document.getElementById("bgm");
const crashSound = document.getElementById("crash");
const engineSound = document.getElementById("engine");

// COUNTDOWN
async function startCountdown() {
  startScreenUI.style.display = 'none';
  hudUI.style.display = 'flex';
  
  const countdownUI = document.getElementById("countdown");
  countdownUI.style.display = 'block';
  
  for(let i of ['3', '2', '1', 'GO!']) {
    countdownUI.innerHTML = i;
    countdownUI.style.transform = 'translate(-50%, -50%) scale(1.5)';
    setTimeout(() => {
      countdownUI.style.transform = 'translate(-50%, -50%) scale(1)';
    }, 100);
    await delay(i === 'GO!' ? 500 : 800);
  }
  
  countdownUI.style.display = 'none';
  gameStarted = true;
  bgm.play();
  engineSound.play();
}

function delay(ms) { return new Promise(r => setTimeout(r, ms)); }

// ANIMATION
let tilt = 0;
function animate() {
  requestAnimationFrame(animate);

  if(gameStarted) {
    // Car tilt animation
    if(moveLeft) tilt = THREE.MathUtils.lerp(tilt, 0.3, 0.1);
    else if(moveRight) tilt = THREE.MathUtils.lerp(tilt, -0.3, 0.1);
    else tilt = THREE.MathUtils.lerp(tilt, 0, 0.1);
    
    carGroup.rotation.z = tilt;
    carGroup.rotation.y = -tilt * 0.5;

    // Movement
    if(moveLeft) carGroup.position.x -= 0.15;
    if(moveRight) carGroup.position.x += 0.15;
    carGroup.position.x = Math.max(-4, Math.min(4, carGroup.position.x));

    // Speed with nitro
    let currentMax = nitroActive ? maxSpeed * 1.5 : maxSpeed;
    if(moveForward) speed += 0.02;
    else speed *= 0.97;
    speed = Math.min(speed, currentMax);

    // Camera follow with slight lag
    camera.position.x = THREE.MathUtils.lerp(camera.position.x, carGroup.position.x * 0.3, 0.05);
    spotLight.position.x = carGroup.position.x;

    // Road movement
    road1.position.z += speed;
    road2.position.z += speed;
    edges1.forEach(e => e.position.z += speed);
    edges2.forEach(e => e.position.z += speed);

    if(road1.position.z > 200) {
      road1.position.z = road2.position.z - 200;
      edges1.forEach(e => e.position.z = road2.position.z - 200);
    }
    if(road2.position.z > 200) {
      road2.position.z = road1.position.z - 200;
      edges2.forEach(e => e.position.z = road1.position.z - 200);
    }

    // Buildings
    buildings.forEach(b => {
      b.position.z += speed;
      if(b.position.z > 20) b.position.z -= 400;
    });

    // Lanes
    lanes.forEach(l => {
      l.position.z += speed;
      if(l.position.z > 10) l.position.z -= 300;
    });

    // Particles
    if(speed > 0.3 && Math.random() > 0.7) createParticle();
    particles.forEach((p, i) => {
      p.position.z += speed * 2;
      p.material.opacity -= 0.02;
      if(p.material.opacity <= 0) {
        scene.remove(p);
        particles.splice(i, 1);
      }
    });

    // Obstacles
    obstacles.forEach((o, i) => {
      o.mesh.position.z += speed;

      // Collision
      if(Math.abs(o.mesh.position.z) < 2 && Math.abs(o.mesh.position.x - carGroup.position.x) < 1.2) {
        crashSound.play();
        document.body.style.animation = 'shake 0.5s';
        setTimeout(() => {
          alert("💥 GAME OVER\nScore: " + Math.floor(score) + "\nDistance: " + Math.floor(distance) + "m");
          location.reload();
        }, 100);
      }

      if(o.mesh.position.z > 10) {
        scene.remove(o.mesh);
        obstacles.splice(i, 1);
        score += 100;
      }
    });

    // Score and distance
    score += speed * 10;
    distance += speed * 2;
    
    // Update UI
    scoreUI.innerHTML = Math.floor(score);
    distUI.innerHTML = Math.floor(distance);
    speedUI.innerHTML = Math.floor(speed * 200);
    needleUI.style.transform = `translateX(-50%) rotate(${-120 + (speed/maxSpeed) * 240}deg)`;
    
    // Nitro activation
    if(speed > maxSpeed * 0.9 && !nitroActive) {
      nitroActive = true;
      nitroUI.classList.add('active');
      setTimeout(() => {
        nitroActive = false;
        nitroUI.classList.remove('active');
      }, 3000);
    }

    // Engine pitch
    engineSound.playbackRate = 0.5 + speed * 2;
  }

  renderer.render(scene, camera);
}
animate();

// SERIAL
document.getElementById("connectBtn").addEventListener("click", async () => {
  try {
    const port = await navigator.serial.requestPort();
    await port.open({ baudRate: 9600 });

    startCountdown();

    const reader = port.readable.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while(true) {
      const { value, done } = await reader.read();
      if(done) break;

      buffer += decoder.decode(value);
      let lines = buffer.split("\n");
      buffer = lines.pop();

      for(let line of lines) {
        line = line.trim();
        let [dir, fwd] = line.split(",");

        moveLeft = dir === "LEFT";
        moveRight = dir === "RIGHT";
        moveForward = fwd === "FORWARD";
      }
    }
  } catch(e) {
    alert("Failed to connect: " + e.message);
  }
});

// Add shake animation
const style = document.createElement('style');
style.textContent = `
  @keyframes shake {
    0%, 100% { transform: translate(0, 0); }
    25% { transform: translate(-10px, 0); }
    75% { transform: translate(10px, 0); }
  }
`;
document.head.appendChild(style);