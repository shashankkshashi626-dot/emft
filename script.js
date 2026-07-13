/**
 * ==========================================================================
 * CRT Electron Beam Magnetic Field Simulator - Laboratory Engine
 * ==========================================================================
 */

// Global Constants for true physical calculations (in SI units)
const PHYS_E = 1.602176634e-19; // Elementary charge (C)
const PHYS_ME = 9.1093837e-31;  // Electron mass (kg)
const PHYS_MP = 1.67262192e-27;  // Proton mass (kg)
const PHYS_MU0 = 4 * Math.PI * 1e-7; // Free space permeability (H/m)

// Visually adjusted scale factors (illustrative for 2D screen display)
const VIS_MASS = {
  electron: 1.0,
  proton: 12.0,       // Scaled down from 1836 to keep trajectory on-screen
  alpha: 48.0,        // Scaled down relative to proton
  ion: 120.0          // Heavy positive ion
};

const VIS_CHARGE = {
  electron: -1.0,
  proton: 1.0,
  alpha: 2.0,
  ion: 1.0
};

const PARTICLE_COLORS = {
  electron: "#ff3b30", // Red
  proton: "#ff9500",   // Orange
  alpha: "#ffcc00",    // Amber
  ion: "#00f0ff"       // Cyan
};

/**
 * ==========================================================================
 * 1. PARTICLE CLASS
 * ==========================================================================
 */
class Particle {
  constructor(x, y, z, vx, vy, vz, charge, mass, type, brightness = 1.0) {
    this.x = x; // Physical coordinate (m)
    this.y = y; // Physical coordinate (m)
    this.z = z; // Physical coordinate (m)
    this.vx = vx; // Velocity x (m/s)
    this.vy = vy; // Velocity y (m/s)
    this.vz = vz; // Velocity z (m/s)
    this.charge = charge; // (dimensionless scale)
    this.mass = mass;     // (dimensionless scale)
    this.type = type;
    this.brightness = brightness; // Controls brightness on CRT screen
    this.history = []; // Array of {x, y, z} for trajectory trail
    this.active = true;
    this.age = 0;
    this.maxAge = 600; // Cap particle life to prevent leaks
  }

  update(dt, engine) {
    this.age++;
    if (this.age > this.maxAge) {
      this.active = false;
      return;
    }

    // Save position history for trail
    this.history.push({ x: this.x, y: this.y, z: this.z });
    if (this.history.length > 150) {
      this.history.shift();
    }

    // Physics Engine integration
    // 1. Acceleration inside Gun Region (x < 0.05m): Electrostatic field acceleration
    if (this.x < 0.05) {
      const progress = (this.x - 0.01) / 0.04;
      const speedFactor = Math.sqrt(0.01 + 0.99 * Math.max(0, Math.min(1, progress)));
      const visSpeed = 0.25 * Math.sqrt(engine.voltage / VIS_MASS[this.type]);
      this.vx = visSpeed * engine.v_init_x * speedFactor;
      this.vy = visSpeed * engine.v_init_y * speedFactor;
      this.vz = visSpeed * engine.v_init_z * speedFactor;
    }

    // 2. Acceleration inside Deflection Coils: Lorentz force F = q(v x B)
    let fx = 0, fy = 0, fz = 0;
    const inDeflectionRegion = (engine.mode === "cyclotron") || (this.x >= 0.11 && this.x <= 0.21);
    
    if (inDeflectionRegion && engine.mode !== "oscilloscope") {
      const sign = engine.reverseB ? -1 : 1;
      const B_x = engine.bx * 1e-3 * sign; // Tesla
      const B_y = engine.by * 1e-3 * sign; // Tesla
      const B_z = engine.bz * 1e-3 * sign; // Tesla
      
      // Map visual velocity to physical velocity to compute real physical force
      const speed_phys = engine.getEmitterVelocity();
      const speed_vis = 0.25 * Math.sqrt(engine.voltage / VIS_MASS[this.type]);
      const speed_ratio = speed_vis > 0 ? speed_phys / speed_vis : 0;
      
      const vx_phys = this.vx * speed_ratio;
      const vy_phys = this.vy * speed_ratio;
      const vz_phys = this.vz * speed_ratio;

      // 3D Lorentz force vector equations: F = q * (v x B)
      fx = this.charge * PHYS_E * (vy_phys * B_z - vz_phys * B_y);
      fy = this.charge * PHYS_E * (vz_phys * B_x - vx_phys * B_z);
      fz = this.charge * PHYS_E * (vx_phys * B_y - vy_phys * B_x);

      // Apply physical acceleration
      const m_phys = this.mass === VIS_MASS.electron ? PHYS_ME : PHYS_MP * (this.mass / VIS_MASS.proton);
      const ax = fx / m_phys;
      const ay = fy / m_phys;
      const az = fz / m_phys;
      
      // Scale visual acceleration
      const scale = 2.2e-17;
      
      // Save current visual speed magnitude to enforce energy conservation
      const speed = Math.sqrt(this.vx * this.vx + this.vy * this.vy + this.vz * this.vz);
      
      this.vx += ax * scale * dt;
      this.vy += ay * scale * dt;
      this.vz += az * scale * dt;
      
      // Re-normalize velocity to conserve speed magnitude
      const newSpeed = Math.sqrt(this.vx * this.vx + this.vy * this.vy + this.vz * this.vz);
      if (newSpeed > 0) {
        this.vx = (this.vx / newSpeed) * speed;
        this.vy = (this.vy / newSpeed) * speed;
        this.vz = (this.vz / newSpeed) * speed;
      }
    } 
    // Oscilloscope Electrostatic Deflection Plates deflection
    else if (this.x >= 0.08 && this.x <= 0.16 && engine.mode === "oscilloscope") {
      // Modulated deflecting electric fields
      const E_y = engine.oscilloscopeSignalY();
      const E_z = engine.oscilloscopeSignalX();
      
      // F_e = q * E
      fy = this.charge * PHYS_E * E_y * 1e5;
      fz = this.charge * PHYS_E * E_z * 1e5;

      const m_phys = this.mass === VIS_MASS.electron ? PHYS_ME : PHYS_MP * (this.mass / VIS_MASS.proton);
      const scale = 1e-12;
      
      this.vy += (fy / m_phys) * scale * dt;
      this.vz += (fz / m_phys) * scale * dt;
    }

    // Update positions
    this.x += this.vx * dt * 0.005;
    this.y += this.vy * dt * 0.005;
    this.z += this.vz * dt * 0.005;

    // Check boundary hits
    // If it hits the screen (x = 0.27m)
    if (this.x >= 0.27) {
      this.active = false;
      engine.registerImpact(this.y, this.z, this.brightness, this.type);
    }

    // Out of tube limits (glass collision)
    if (Math.abs(this.y) > 0.08 || Math.abs(this.z) > 0.08) {
      this.active = false;
    }
  }
}

/**
 * ==========================================================================
 * 2. PHYSICS ENGINE CLASS
 * ==========================================================================
 */
class PhysicsEngine {
  constructor() {
    this.particles = [];
    this.voltage = 1000;       // V (anode voltage)
    this.intensity = 0.5;      // Beam intensity 0..1
    this.reverseB = false;     // Field reverse toggle
    this.chargeType = "electron";
    this.mode = "experiment";
    this.timeScale = 1.0;
    this.time = 0;             // Running time in nanoseconds
    
    // 3D Magnetic Field components (in mT)
    this.bx = 0.0;
    this.by = 0.0;
    this.bz = 2.5;

    // Initial velocity tilt components (multipliers)
    this.v_init_x = 1.0;       // 100% initial scale
    this.v_init_y = 0.0;
    this.v_init_z = 0.0;

    // 3D Orbit Camera parameters
    this.camRotX = -0.4;
    this.camRotY = 0.65;
    this.camZoom = 1.0;
    this.camPanX = 0;
    this.camPanY = 0;

    this.impacts = [];         // Impacts list for phosphor screen decay
    
    // Helmholtz design settings
    this.coilTurns = 150;
    this.coilRadius = 0.05;    // 5 cm radius
    
    // Trigger callbacks
    this.onImpact = null;
  }

  // Get current physical magnetic field strength magnitude in Teslas
  getBField() {
    const current_mag = Math.sqrt(this.bx * this.bx + this.by * this.by + this.bz * this.bz);
    // Helmholtz formula: current_mag maps to equivalent coil current
    const factor = Math.pow(0.8, 1.5);
    const B = factor * (PHYS_MU0 * this.coilTurns * current_mag) / this.coilRadius;
    return B;
  }

  // Deflecting component along z
  getEffectiveBField() {
    const sign = this.reverseB ? -1 : 1;
    return this.bz * 1e-3 * sign; // return Bz in Tesla
  }

  // Compute standard velocity v = sqrt(2qV/m) in m/s
  getEmitterVelocity() {
    const q_phys = PHYS_E * Math.abs(VIS_CHARGE[this.chargeType]);
    const m_phys = this.chargeType === "electron" ? PHYS_ME : PHYS_MP * (VIS_MASS[this.chargeType] / VIS_MASS.proton);
    return Math.sqrt((2 * q_phys * this.voltage) / m_phys);
  }

  // Oscilloscope Mode Signal Modulators
  oscilloscopeSignalY() {
    // Generate sine or sawtooth wave based on running time
    const t = this.time * 0.05;
    const type = document.getElementById("mode-select").value;
    
    if (type === "oscilloscope") {
      // Draw Lissajous curve or sine wave. Let's make it a sine wave vertically.
      return Math.sin(t) * 15.0; 
    }
    return 0;
  }

  oscilloscopeSignalX() {
    const t = this.time * 0.05;
    const type = document.getElementById("mode-select").value;
    
    if (type === "oscilloscope") {
      // Circle Lissajous: Cosine signal horizontally.
      return Math.cos(t * 1.0) * 15.0;
    }
    return 0;
  }

  registerImpact(y, z, brightness, type) {
    // Store landing coordinate for CRT screen. Screen is y-z plane.
    this.impacts.push({
      y: y,
      z: z,
      intensity: brightness,
      age: 0,
      type: type,
      time: this.time
    });

    if (this.onImpact) {
      this.onImpact();
    }
  }

  reset() {
    this.particles = [];
    this.impacts = [];
    this.time = 0;
  }

  emitParticle() {
    if (this.intensity === 0) return;

    // Trigger emission rate based on intensity slider
    // Rate: more intensity = emit more frequently.
    // In code, we handle this by inserting particles on updates.
    const v0 = this.getEmitterVelocity();
    
    // Convert physical velocity magnitude to simulator coordinate velocity
    // E.g., physical speed of 1.8e7 m/s maps to visual speed of 4px/frame
    const visSpeed = 0.25 * Math.sqrt(this.voltage / VIS_MASS[this.chargeType]);
    
    // Add tiny random dispersion to keep beam looking natural
    const disp = 0.001;
    const vx = 0.1 * visSpeed * this.v_init_x; 
    const vy = 0.1 * visSpeed * this.v_init_y + (Math.random() - 0.5) * disp;
    const vz = 0.1 * visSpeed * this.v_init_z + (Math.random() - 0.5) * disp;

    // Electron gun aperture is at x=0.05, let's start at cathode x=0
    const p = new Particle(
      0.01,                            // x (cathode is at x=0.01)
      (Math.random() - 0.5) * 0.002,   // y slight variance
      0.0,                             // z
      vx, vy, vz,
      VIS_CHARGE[this.chargeType],
      VIS_MASS[this.chargeType],
      this.chargeType,
      this.intensity
    );
    
    this.particles.push(p);
  }

  update(dt) {
    const actualDt = dt * this.timeScale;
    this.time += actualDt * 0.15; // Increments clock in nanoseconds

    // Continuous Emitter
    // Higher intensity slider means more electrons per step
    const emitChance = this.intensity * 2.0; 
    for (let i = 0; i < emitChance; i++) {
      if (Math.random() < 0.6) {
        this.emitParticle();
      }
    }

    // Special Modes Trajectory Modifiers
    if (this.mode === "cyclotron") {
      // In Cyclotron mode, the magnetic field is uniform and spans the whole tube.
      // We override particles position updates to curve in circular tracks in the center.
      // Inject particle in the center if empty
      if (this.particles.length === 0) {
        const p = new Particle(
          0.16, 0.0, 0.0, // Center
          1.5, 1.5, 0.0,  // Initial circular push
          VIS_CHARGE[this.chargeType],
          VIS_MASS[this.chargeType],
          this.chargeType,
          this.intensity
        );
        this.particles.push(p);
      }
    }

    // Raster Scan Mode logic
    if (this.mode === "scan") {
      // Sweep B field vertically and horizontally like standard TV deflection
      // Vert sweep: 60Hz sawtooth
      // Horiz sweep: high freq sawtooth
      const vertSweep = (Math.sin(this.time * 0.02) * 6);
      const horizSweep = (Math.sin(this.time * 0.4) * 6);
      
      // Inject particles
      this.emitParticle();

      // Override current particle deflection
      this.particles.forEach(p => {
        if (p.x >= 0.11 && p.x <= 0.21) {
          // Accelerate particle transversally
          p.vy = vertSweep * 0.2;
          p.vz = horizSweep * 0.2;
        }
      });
    }

    // Update existing particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.update(actualDt, this);
      if (!p.active) {
        this.particles.splice(i, 1);
      }
    }

    // Decay phosphor impacts on screen
    for (let i = this.impacts.length - 1; i >= 0; i--) {
      const imp = this.impacts[i];
      imp.age += actualDt;
      if (imp.age > 120) { // Screen decay window
        this.impacts.splice(i, 1);
      }
    }
  }
}

/**
 * ==========================================================================
 * 3. TUBE RENDERER CLASS (MAIN SIMULATION CANVAS)
 * ==========================================================================
 */
class TubeRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const newWidth = Math.floor(rect.width);
    const newHeight = Math.floor(rect.height);
    
    // Only resize canvas drawing buffer if layout dimensions actually changed!
    // This prevents infinite reflow resize loops on high-DPI scaling screens.
    if (this.width === newWidth && this.height === newHeight) {
      return;
    }
    
    this.width = newWidth;
    this.height = newHeight;
    this.canvas.width = this.width * window.devicePixelRatio;
    this.canvas.height = this.height * window.devicePixelRatio;
    this.ctx.scale(window.devicePixelRatio, window.devicePixelRatio);
  }

  // 3D projection conversion math
  project3D(x, y, z, engine) {
    // Offset the physical coordinates relative to the pivot origin at tube center
    const dx = x - 0.135;
    const dy = y;
    const dz = z;

    // Rotate Y (azimuth camera angle)
    const x1 = dx * Math.cos(engine.camRotY) - dz * Math.sin(engine.camRotY);
    const z1 = dx * Math.sin(engine.camRotY) + dz * Math.cos(engine.camRotY);

    // Rotate X (elevation camera angle)
    const y2 = dy * Math.cos(engine.camRotX) - z1 * Math.sin(engine.camRotX);
    const z2 = dy * Math.sin(engine.camRotX) + z1 * Math.cos(engine.camRotX);

    // Physical to visual scale translation
    const scale = 2200 * engine.camZoom;
    const sx = this.width / 2 + x1 * scale + engine.camPanX;
    const sy = this.height / 2 - y2 * scale + engine.camPanY;

    return { x: sx, y: sy, depth: z2 };
  }

  draw3DLoop(ctx, engine, x, r, color, lineWidth = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let a = 0; a <= 2 * Math.PI + 0.15; a += Math.PI / 16) {
      const cy = r * Math.cos(a);
      const cz = r * Math.sin(a);
      const pt = this.project3D(x, cy, cz, engine);
      if (a === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
  }

  draw3DLoopXZ(ctx, engine, cx, cy, cz, r, color, lineWidth = 1) {
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    for (let a = 0; a <= 2 * Math.PI + 0.15; a += Math.PI / 16) {
      const x_c = cx + r * Math.cos(a);
      const z_c = cz + r * Math.sin(a);
      const pt = this.project3D(x_c, cy, z_c, engine);
      if (a === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
  }

  draw3DLine(ctx, engine, x1, y1, z1, x2, y2, z2, color, lineWidth = 1) {
    const p1 = this.project3D(x1, y1, z1, engine);
    const p2 = this.project3D(x2, y2, z2, engine);
    ctx.strokeStyle = color;
    ctx.lineWidth = lineWidth;
    ctx.beginPath();
    ctx.moveTo(p1.x, p1.y);
    ctx.lineTo(p2.x, p2.y);
    ctx.stroke();
  }

  draw3DQuad(ctx, engine, p1, p2, p3, p4, strokeColor, fillColor) {
    const pt1 = this.project3D(p1.x, p1.y, p1.z, engine);
    const pt2 = this.project3D(p2.x, p2.y, p2.z, engine);
    const pt3 = this.project3D(p3.x, p3.y, p3.z, engine);
    const pt4 = this.project3D(p4.x, p4.y, p4.z, engine);

    ctx.beginPath();
    ctx.moveTo(pt1.x, pt1.y);
    ctx.lineTo(pt2.x, pt2.y);
    ctx.lineTo(pt3.x, pt3.y);
    ctx.lineTo(pt4.x, pt4.y);
    ctx.closePath();

    if (fillColor) {
      ctx.fillStyle = fillColor;
      ctx.fill();
    }
    if (strokeColor) {
      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }

  draw3DAxesCorner(ctx, engine) {
    const cx = 65;
    const cy = 370;
    const length = 35;
    
    const projectUnit = (ux, uy, uz) => {
      let x1 = ux * Math.cos(engine.camRotY) - uz * Math.sin(engine.camRotY);
      let z1 = ux * Math.sin(engine.camRotY) + uz * Math.cos(engine.camRotY);
      let y2 = uy * Math.cos(engine.camRotX) - z1 * Math.sin(engine.camRotX);
      return {
        x: cx + x1 * length,
        y: cy - y2 * length
      };
    };
    
    const xEnd = projectUnit(1, 0, 0);
    const yEnd = projectUnit(0, 1, 0);
    const zEnd = projectUnit(0, 0, 1);
    
    drawArrow(ctx, cx, cy, xEnd.x, xEnd.y, "#ff3b30", "X (Gun)");
    drawArrow(ctx, cx, cy, yEnd.x, yEnd.y, "#34c759", "Y (Deflect)");
    drawArrow(ctx, cx, cy, zEnd.x, zEnd.y, "#008cff", "Z (Sweep)");
  }

  draw(engine, options) {
    const ctx = this.ctx;
    ctx.clearRect(0, 0, this.width, this.height);

    // 1. Draw Technical Grid
    if (options.showGrid) {
      ctx.strokeStyle = "rgba(255, 255, 255, 0.02)";
      ctx.lineWidth = 1;
      for (let x = 0; x < this.width; x += 40) {
        ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, this.height); ctx.stroke();
      }
      for (let y = 0; y < this.height; y += 40) {
        ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(this.width, y); ctx.stroke();
      }
    }

    // 2. Draw CRT Glass Envelope
    ctx.shadowBlur = 0;
    const glassColor = "rgba(255, 255, 255, 0.05)";
    const glassBorder = "rgba(255, 255, 255, 0.12)";
    
    // Draw cross section loops in 3D
    this.draw3DLoop(ctx, engine, 0.0, 0.03, glassBorder, 1);
    this.draw3DLoop(ctx, engine, 0.05, 0.03, glassBorder, 0.5);
    this.draw3DLoop(ctx, engine, 0.10, 0.03, glassBorder, 0.5);
    this.draw3DLoop(ctx, engine, 0.16, 0.03, glassBorder, 0.5);
    this.draw3DLoop(ctx, engine, 0.22, 0.03, glassBorder, 1);
    this.draw3DLoop(ctx, engine, 0.27, 0.085, "rgba(57, 255, 20, 0.25)", 2.0); // Screen bezel glow

    // Connect loops with longitudinal lines
    const angles = [0, Math.PI / 2, Math.PI, 3 * Math.PI / 2];
    angles.forEach(a => {
      const cy = Math.cos(a);
      const cz = Math.sin(a);
      this.draw3DLine(ctx, engine, 0.0, cy * 0.03, cz * 0.03, 0.22, cy * 0.03, cz * 0.03, glassBorder, 1);
      this.draw3DLine(ctx, engine, 0.22, cy * 0.03, cz * 0.03, 0.27, cy * 0.085, cz * 0.085, glassBorder, 1);
    });

    // 3. Draw Gun
    this.drawGunComponents3D(ctx, engine);

    // 4. Draw Deflection Hardware
    this.drawDeflectionHardware3D(ctx, engine);

    // 5. Draw 3D Magnetic Field Lines
    if (options.showField && engine.mode !== "oscilloscope") {
      this.drawFieldVectors3D(ctx, engine);
    }

    // 6. Draw Trails
    if (options.showTrails) {
      this.drawTrails3D(ctx, engine);
    }

    // 7. Draw Particles
    if (options.showParticles) {
      this.drawParticles3D(ctx, engine);
    }

    // 8. Draw Gizmo
    this.draw3DAxesCorner(ctx, engine);
  }

  drawGunComponents3D(ctx, engine) {
    ctx.save();
    const pulseStrength = 0.7 + Math.sin(Date.now() * 0.005) * 0.3;
    ctx.strokeStyle = `rgba(255, 125, 0, ${pulseStrength * engine.intensity})`;
    ctx.lineWidth = 3;
    ctx.shadowColor = "rgba(255, 100, 0, 0.8)";
    ctx.shadowBlur = 8;

    ctx.beginPath();
    let first = true;
    for (let x = 0.002; x <= 0.012; x += 0.001) {
      const theta = (x - 0.002) * 500;
      const cy = 0.004 * Math.sin(theta);
      const cz = 0.004 * Math.cos(theta);
      const pt = this.project3D(x, cy, cz, engine);
      if (first) { ctx.moveTo(pt.x, pt.y); first = false; }
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
    ctx.restore();

    this.draw3DLoop(ctx, engine, 0.015, 0.008, "#8e8e93", 1.5);
    this.draw3DLoop(ctx, engine, 0.02, 0.008, "#c7c7cc", 1);
    this.draw3DLine(ctx, engine, 0.015, 0.008, 0, 0.02, 0.008, 0, "#8e8e93", 1);

    this.draw3DLoop(ctx, engine, 0.025, 0.012, "#55555c", 2);

    this.draw3DLoop(ctx, engine, 0.04, 0.01, "#3a3a3c", 2.5);
    this.draw3DLoop(ctx, engine, 0.045, 0.01, "#3a3a3c", 1.5);
  }

  drawDeflectionHardware3D(ctx, engine) {
    const plateColor = "rgba(100, 100, 110, 0.3)";
    const plateOutline = "#48484a";
    
    // Top Plate
    this.draw3DQuad(ctx, engine,
      {x: 0.08, y: 0.015, z: -0.012},
      {x: 0.12, y: 0.015, z: -0.012},
      {x: 0.12, y: 0.015, z: 0.012},
      {x: 0.08, y: 0.015, z: 0.012},
      plateOutline, plateColor
    );
    // Bottom Plate
    this.draw3DQuad(ctx, engine,
      {x: 0.08, y: -0.015, z: -0.012},
      {x: 0.12, y: -0.015, z: -0.012},
      {x: 0.12, y: -0.015, z: 0.012},
      {x: 0.08, y: -0.015, z: 0.012},
      plateOutline, plateColor
    );

    // Left Plate
    this.draw3DQuad(ctx, engine,
      {x: 0.13, y: -0.015, z: 0.015},
      {x: 0.17, y: -0.015, z: 0.015},
      {x: 0.17, y: 0.015, z: 0.015},
      {x: 0.13, y: 0.015, z: 0.015},
      plateOutline, plateColor
    );
    // Right Plate
    this.draw3DQuad(ctx, engine,
      {x: 0.13, y: -0.015, z: -0.015},
      {x: 0.17, y: -0.015, z: -0.015},
      {x: 0.17, y: 0.015, z: -0.015},
      {x: 0.13, y: 0.015, z: -0.015},
      plateOutline, plateColor
    );

    // Coils parallel to XZ plane
    const coilOutline = "#d27d2d";
    this.draw3DLoopXZ(ctx, engine, 0.16, 0.04, 0.0, 0.02, coilOutline, 3);
    this.draw3DLoopXZ(ctx, engine, 0.16, 0.043, 0.0, 0.02, coilOutline, 1);
    this.draw3DLoopXZ(ctx, engine, 0.16, -0.04, 0.0, 0.02, coilOutline, 3);
    this.draw3DLoopXZ(ctx, engine, 0.16, -0.043, 0.0, 0.02, coilOutline, 1);
  }

  drawFieldVectors3D(ctx, engine) {
    const sign = engine.reverseB ? -1 : 1;
    const bx = engine.bx * sign;
    const by = engine.by * sign;
    const bz = engine.bz * sign;
    const b_mag = Math.sqrt(bx*bx + by*by + bz*bz);
    
    if (b_mag === 0) return;

    const dx = (bx / b_mag) * 0.015;
    const dy = (by / b_mag) * 0.015;
    const dz = (bz / b_mag) * 0.015;

    ctx.save();
    ctx.strokeStyle = "rgba(0, 140, 255, 0.55)";
    ctx.fillStyle = "rgba(0, 140, 255, 0.55)";

    const xGrid = [0.13, 0.16, 0.19];
    const yGrid = [-0.02, 0.0, 0.02];
    const zGrid = [-0.01, 0.01];

    xGrid.forEach(x => {
      yGrid.forEach(y => {
        zGrid.forEach(z => {
          const start = this.project3D(x, y, z, engine);
          const end = this.project3D(x + dx, y + dy, z + dz, engine);
          drawArrow(ctx, start.x, start.y, end.x, end.y, "rgba(0, 140, 255, 0.4)");
        });
      });
    });
    ctx.restore();
  }

  drawParticles3D(ctx, engine) {
    ctx.save();
    engine.particles.forEach(p => {
      const pos = this.project3D(p.x, p.y, p.z, engine);
      const color = PARTICLE_COLORS[p.type];
      const r = p.type === "alpha" ? 5 : 3.5;

      const grad = ctx.createRadialGradient(pos.x - r/3, pos.y - r/3, r/8, pos.x, pos.y, r);
      grad.addColorStop(0, "#ffffff");
      grad.addColorStop(0.2, color);
      grad.addColorStop(1, "rgba(0,0,0,0)");

      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(pos.x, pos.y, r * 1.5, 0, 2 * Math.PI);
      ctx.fill();
    });
    ctx.restore();
  }

  // Compute the reference trajectory of the beam dynamically
  computeReferenceTrajectory(engine) {
    const points = [];
    let x = 0.01;
    let y = 0.0;
    let z = 0.0;
    
    const q_scale = VIS_CHARGE[engine.chargeType];
    const m_scale = VIS_MASS[engine.chargeType];
    const q_phys = PHYS_E * q_scale; // preserves sign!
    const m_phys = engine.chargeType === "electron" ? PHYS_ME : PHYS_MP * (m_scale / VIS_MASS.proton);
    
    const visSpeed = 0.25 * Math.sqrt(engine.voltage / m_scale);
    let vx = visSpeed * engine.v_init_x;
    let vy = visSpeed * engine.v_init_y;
    let vz = visSpeed * engine.v_init_z;
    
    const dt = 0.4;
    const maxSteps = 500;
    const scale = 2.2e-17;
    const sign = engine.reverseB ? -1 : 1;
    const B_x = engine.bx * 1e-3 * sign;
    const B_y = engine.by * 1e-3 * sign;
    const B_z = engine.bz * 1e-3 * sign;

    const speed_phys = engine.getEmitterVelocity();
    const speed_ratio = visSpeed > 0 ? speed_phys / visSpeed : 0;

    points.push({ x, y, z });
    
    for (let step = 0; step < maxSteps; step++) {
      // 1. Acceleration inside Gun Region
      if (x < 0.05) {
        const progress = (x - 0.01) / 0.04;
        const speedFactor = Math.sqrt(0.01 + 0.99 * Math.max(0, Math.min(1, progress)));
        vx = visSpeed * engine.v_init_x * speedFactor;
        vy = visSpeed * engine.v_init_y * speedFactor;
        vz = engine.mode === "oscilloscope" ? 0 : visSpeed * engine.v_init_z * speedFactor;
      }
      
      // 2. Deflection
      const inDeflectionRegion = (engine.mode === "cyclotron") || (x >= 0.11 && x <= 0.21);
      
      if (inDeflectionRegion && engine.mode !== "oscilloscope") {
        const vx_phys = vx * speed_ratio;
        const vy_phys = vy * speed_ratio;
        const vz_phys = vz * speed_ratio;

        const fx = q_phys * (vy_phys * B_z - vz_phys * B_y);
        const fy = q_phys * (vz_phys * B_x - vx_phys * B_z);
        const fz = q_phys * (vx_phys * B_y - vy_phys * B_x);

        const ax = fx / m_phys;
        const ay = fy / m_phys;
        const az = fz / m_phys;

        const speed = Math.sqrt(vx * vx + vy * vy + vz * vz);
        vx += ax * scale * dt;
        vy += ay * scale * dt;
        vz += az * scale * dt;

        const newSpeed = Math.sqrt(vx * vx + vy * vy + vz * vz);
        if (newSpeed > 0) {
          vx = (vx / newSpeed) * speed;
          vy = (vy / newSpeed) * speed;
          vz = (vz / newSpeed) * speed;
        }
      } 
      else if (x >= 0.08 && x <= 0.16 && engine.mode === "oscilloscope") {
        const E_y = engine.oscilloscopeSignalY();
        const E_z = engine.oscilloscopeSignalX();
        const fy = q_phys * E_y * 1e5;
        const fz = q_phys * E_z * 1e5;

        vy += (fy / m_phys) * 1e-12 * dt;
        vz += (fz / m_phys) * 1e-12 * dt;
      }
      
      x += vx * dt * 0.005;
      y += vy * dt * 0.005;
      z += vz * dt * 0.005;
      
      points.push({ x, y, z });
      
      if (x >= 0.27 || Math.abs(y) > 0.085 || Math.abs(z) > 0.085) {
        break;
      }
    }
    
    return points;
  }

  drawTrails3D(ctx, engine) {
    const points = this.computeReferenceTrajectory(engine);
    if (points.length < 2) return;
    
    ctx.save();
    const color = PARTICLE_COLORS[engine.chargeType];
    
    // 1. Draw thick outer glow path
    ctx.strokeStyle = color;
    ctx.lineWidth = engine.chargeType === "alpha" ? 8.0 : 6.0;
    ctx.globalAlpha = 0.18;
    ctx.beginPath();
    let pt = this.project3D(points[0].x, points[0].y, points[0].z, engine);
    ctx.moveTo(pt.x, pt.y);
    for (let i = 1; i < points.length; i++) {
      pt = this.project3D(points[i].x, points[i].y, points[i].z, engine);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();

    // 2. Draw sharp inner core path
    ctx.lineWidth = engine.chargeType === "alpha" ? 3.0 : 2.0;
    ctx.globalAlpha = 0.85;
    ctx.beginPath();
    pt = this.project3D(points[0].x, points[0].y, points[0].z, engine);
    ctx.moveTo(pt.x, pt.y);
    for (let i = 1; i < points.length; i++) {
      pt = this.project3D(points[i].x, points[i].y, points[i].z, engine);
      ctx.lineTo(pt.x, pt.y);
    }
    ctx.stroke();
    ctx.restore();
  }
}

/**
 * ==========================================================================
 * 4. CRT SCREEN RENDERER CLASS (PHOSPHOR DISPLAY)
 * ==========================================================================
 */
class ScreenRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d");
    this.width = canvas.width;
    this.height = canvas.height;
    
    // Center point
    this.cx = this.width / 2;
    this.cy = this.height / 2;
  }

  draw(engine, options) {
    const ctx = this.ctx;

    // Apply Phosphor persistence decay filter
    // Draws a highly transparent dark overlay to slowly fade out previous frame impacts
    ctx.fillStyle = "rgba(1, 18, 2, 0.09)";
    ctx.fillRect(0, 0, this.width, this.height);

    // Draw calibration reticle grid
    this.drawReticle(ctx);

    // Draw active impact spots
    ctx.save();
    engine.impacts.forEach(imp => {
      // Map physical coordinate deflection (y, z) to screen pixels (cx, cy)
      // Max displacement physically is approx 0.08m
      const screenY = this.cy - (imp.y / 0.08) * 90;
      const screenX = this.cx - (imp.z / 0.08) * 90;
      
      const fade = Math.max(0, 1 - imp.age / 120);
      const color = PARTICLE_COLORS[imp.type];
      
      // Phosphor green impact glow (classic CRT)
      ctx.shadowColor = "var(--color-screen)";
      ctx.shadowBlur = 8 * fade * imp.intensity;
      ctx.fillStyle = `rgba(57, 255, 20, ${fade * imp.intensity})`;
      
      ctx.beginPath();
      ctx.arc(screenX, screenY, 3 * imp.intensity, 0, 2 * Math.PI);
      ctx.fill();
    });
    ctx.restore();
  }

  drawReticle(ctx) {
    ctx.strokeStyle = "rgba(57, 255, 20, 0.15)";
    ctx.lineWidth = 1;
    
    // Central crosshair
    ctx.beginPath();
    ctx.moveTo(0, this.cy);
    ctx.lineTo(this.width, this.cy);
    ctx.moveTo(this.cx, 0);
    ctx.lineTo(this.cx, this.height);
    ctx.stroke();

    // Concentric grids
    ctx.beginPath();
    ctx.arc(this.cx, this.cy, 30, 0, 2 * Math.PI);
    ctx.arc(this.cx, this.cy, 60, 0, 2 * Math.PI);
    ctx.arc(this.cx, this.cy, 90, 0, 2 * Math.PI);
    ctx.stroke();

    // Small tick marks
    ctx.fillStyle = "rgba(57, 255, 20, 0.3)";
    ctx.font = "6px 'Share Tech Mono'";
    for (let x = 10; x < this.width; x += 10) {
      if (x % 50 === 0) {
        ctx.fillRect(x, this.cy - 3, 1, 6);
      }
    }
    for (let y = 10; y < this.height; y += 10) {
      if (y % 50 === 0) {
        ctx.fillRect(this.cx - 3, y, 6, 1);
      }
    }
  }
}

/**
 * ==========================================================================
 * 5. RIGHT HAND RULE 3D RENDERER
 * ==========================================================================
 */


/**
 * ==========================================================================
 * 6. AUDIO CONTROLLER CLASS (WEB AUDIO API SYNTHESIS)
 * ==========================================================================
 */
class AudioController {
  constructor() {
    this.ctx = null;
    this.humOsc = null;
    this.humGain = null;
    this.whistleOsc = null;
    this.whistleGain = null;
    this.active = false;
  }

  init() {
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      
      // 1. CRT Low Frequency Hum (60 Hz + 120 Hz)
      this.humOsc = this.ctx.createOscillator();
      this.humOsc.type = "sine";
      this.humOsc.frequency.setValueAtTime(60, this.ctx.currentTime);
      
      this.humGain = this.ctx.createGain();
      this.humGain.gain.setValueAtTime(0, this.ctx.currentTime);
      
      this.humOsc.connect(this.humGain);
      this.humGain.connect(this.ctx.destination);
      this.humOsc.start();

      // 2. High frequency transformer whistle (Audible 8 kHz flyback simulator)
      this.whistleOsc = this.ctx.createOscillator();
      this.whistleOsc.type = "triangle";
      this.whistleOsc.frequency.setValueAtTime(8000, this.ctx.currentTime);
      
      this.whistleGain = this.ctx.createGain();
      this.whistleGain.gain.setValueAtTime(0, this.ctx.currentTime);
      
      this.whistleOsc.connect(this.whistleGain);
      this.whistleGain.connect(this.ctx.destination);
      this.whistleOsc.start();

      this.active = true;
    } catch (e) {
      console.warn("Web Audio API not supported", e);
    }
  }

  setHumLevel(intensity) {
    if (!this.active || !this.humGain) return;
    // Scale hum and whistle based on beam intensity slider
    const targetHum = intensity * 0.04;
    const targetWhistle = intensity * 0.003;
    
    this.humGain.gain.setTargetAtTime(targetHum, this.ctx.currentTime, 0.1);
    this.whistleGain.gain.setTargetAtTime(targetWhistle, this.ctx.currentTime, 0.1);
  }

  playRelayClick() {
    if (!this.active || !this.ctx) return;
    // Play a mechanical clicking sound
    const clickOsc = this.ctx.createOscillator();
    const clickGain = this.ctx.createGain();
    
    clickOsc.type = "triangle";
    clickOsc.frequency.setValueAtTime(900, this.ctx.currentTime);
    clickOsc.frequency.exponentialRampToValueAtTime(100, this.ctx.currentTime + 0.04);
    
    clickGain.gain.setValueAtTime(0.08, this.ctx.currentTime);
    clickGain.gain.exponentialRampToValueAtTime(0.001, this.ctx.currentTime + 0.04);
    
    clickOsc.connect(clickGain);
    clickGain.connect(this.ctx.destination);
    
    clickOsc.start();
    clickOsc.stop(this.ctx.currentTime + 0.05);
  }

  suspend() {
    if (this.ctx) this.ctx.suspend();
  }

  resume() {
    if (this.ctx) this.ctx.resume();
  }
}

/**
 * ==========================================================================
 * 7. QUIZ / CHALLENGE MANAGER CLASS
 * ==========================================================================
 */
class QuizManager {
  constructor(cardId, feedbackId, questionId, nextBtnId) {
    this.card = document.getElementById(cardId);
    this.feedback = document.getElementById(feedbackId);
    this.question = document.getElementById(questionId);
    this.nextBtn = document.getElementById(nextBtnId);
    
    this.activeQuestion = null;
    this.initEvents();
    this.generateNext();
  }

  initEvents() {
    // Bind option buttons
    this.card.querySelectorAll(".challenge-opt-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        const answer = btn.getAttribute("data-answer");
        this.verifyAnswer(answer, btn);
      });
    });

    this.nextBtn.addEventListener("click", () => {
      this.generateNext();
    });
  }

  generateNext() {
    // Reset statuses
    this.feedback.style.display = "none";
    this.card.className = "challenge-card";
    this.card.querySelectorAll(".challenge-opt-btn").forEach(b => b.className = "challenge-opt-btn");

    // Randomize quiz variables
    const particles = ["Electron", "Proton", "Alpha Particle"];
    const fields = ["Into the Screen (⊗)", "Out of the Screen (⊙)"];
    
    const p = particles[Math.floor(Math.random() * particles.length)];
    const f = fields[Math.floor(Math.random() * fields.length)];
    
    this.activeQuestion = {
      particle: p,
      field: f,
      // Calculate correct deflection path:
      // Electron q < 0, Proton q > 0, Alpha q > 0
      // Into screen = -z, Out of screen = +z
      // Velocity is along +x (going right)
      // Result: F = q * (v x B)
      getAnswer: () => {
        const isPositive = p !== "Electron";
        const isInto = f.includes("Into");
        
        if (isPositive) {
          return isInto ? "up" : "down";
        } else {
          return isInto ? "down" : "up";
        }
      }
    };

    this.question.innerHTML = `A <strong>${p}</strong> enters a magnetic field directed <strong>${f}</strong> while traveling to the right. Which direction will it deflect?`;
  }

  verifyAnswer(answer, clickedBtn) {
    const correct = this.activeQuestion.getAnswer();
    this.feedback.style.display = "block";
    
    // Highlight choice
    if (answer === correct) {
      this.card.classList.add("correct");
      this.feedback.innerText = "Correct! Your prediction matches the Lorentz Force RHR.";
      this.feedback.style.color = "var(--color-velocity)";
      clickedBtn.classList.add("active");
    } else {
      this.card.classList.add("wrong");
      this.feedback.innerText = `Incorrect. Lorentz cross product dictates it must deflect ${correct.toUpperCase()}.`;
      this.feedback.style.color = "var(--color-electron)";
      clickedBtn.classList.add("active");
    }
  }
}

/**
 * ==========================================================================
 * 8. UI & MAIN CONTROLLER
 * ==========================================================================
 */
class UIController {
  constructor() {
    this.engine = new PhysicsEngine();
    this.renderer = new TubeRenderer(document.getElementById("sim-canvas"));
    this.screen = new ScreenRenderer(document.getElementById("crt-screen"));
    this.audio = new AudioController();
    this.quiz = new QuizManager("quiz-card", "quiz-feedback", "quiz-question", "quiz-next-btn");

    this.isPaused = false;
    this.lastFrameTime = performance.now();
    this.fpsCount = 0;
    this.fpsTimer = 0;
    this.currentFps = 60;
    
    // Recording state
    this.mediaRecorder = null;
    this.recordedChunks = [];
    this.isRecording = false;
    this.telemetryTick = 0;

    this.initListeners();
    this.applyModePreset(); // Initial preset setup
    
    // Connect screen impact hook for flash trigger
    this.engine.onImpact = () => {
      // Audio sizzle / crackle overlay if needed
    };

    // Run animation loop
    this.loop();
  }

  resetCamera() {
    this.engine.camRotX = -0.4;
    this.engine.camRotY = 0.65;
    this.engine.camZoom = 1.0;
    this.engine.camPanX = 0;
    this.engine.camPanY = 0;
  }

  initListeners() {
    // Sliders
    const bindSlider = (id, targetField, valId, divider = 1, isPercent = false, unit = "") => {
      const slider = document.getElementById(id);
      slider.addEventListener("input", (e) => {
        const val = parseFloat(e.target.value);
        this.engine[targetField] = val / divider;
        
        let displayVal = `${val}${unit}`;
        if (isPercent) displayVal = `${val}%`;
        
        document.getElementById(valId).innerText = displayVal;

        if (targetField === "intensity") {
          this.audio.setHumLevel(this.engine.intensity / 100);
        }
        
        this.audio.playRelayClick();
      });
    };

    bindSlider("voltage-slider", "voltage", "voltage-val", 1, false, " V");
    bindSlider("intensity-slider", "intensity", "intensity-val", 1, true);
    bindSlider("bx-slider", "bx", "bx-val", 1, false, " mT");
    bindSlider("by-slider", "by", "by-val", 1, false, " mT");
    bindSlider("bz-slider", "bz", "bz-val", 1, false, " mT");
    bindSlider("vx-slider", "v_init_x", "vx-val", 100, true);
    bindSlider("vy-slider", "v_init_y", "vy-val", 100, true);
    bindSlider("vz-slider", "v_init_z", "vz-val", 100, true);

    // Orbit Camera interaction listeners
    const canvas = document.getElementById("sim-canvas");
    let isDragging = false;
    let lastX = 0;
    let lastY = 0;

    canvas.addEventListener("contextmenu", (e) => e.preventDefault()); // Allow right-click pan

    canvas.addEventListener("mousedown", (e) => {
      isDragging = true;
      lastX = e.clientX;
      lastY = e.clientY;
    });

    window.addEventListener("mousemove", (e) => {
      if (!isDragging) return;
      const dx = e.clientX - lastX;
      const dy = e.clientY - lastY;
      lastX = e.clientX;
      lastY = e.clientY;

      // Update active cam preset selection
      document.querySelectorAll(".cam-btn").forEach(btn => btn.classList.remove("active"));

      if (e.buttons === 2) {
        // Right Mouse Button: Pan camera
        this.engine.camPanX += dx;
        this.engine.camPanY += dy;
      } else {
        // Left Mouse Button: Rotate camera
        this.engine.camRotY += dx * 0.006;
        this.engine.camRotX = Math.max(-Math.PI / 2 + 0.05, Math.min(Math.PI / 2 - 0.05, this.engine.camRotX + dy * 0.006));
      }
    });

    window.addEventListener("mouseup", () => {
      isDragging = false;
    });

    canvas.addEventListener("wheel", (e) => {
      e.preventDefault();
      // Zoom camera
      this.engine.camZoom = Math.max(0.2, Math.min(6.0, this.engine.camZoom * Math.pow(1.15, -e.deltaY * 0.0015)));
    });

    canvas.addEventListener("dblclick", () => {
      // Reset camera to default view
      this.resetCamera();
      document.getElementById("cam-isometric").classList.add("active");
    });

    // Camera preset overlay buttons
    const bindCamBtn = (id, rx, ry, zoom, panX, panY) => {
      const btn = document.getElementById(id);
      btn.addEventListener("click", () => {
        document.querySelectorAll(".cam-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        this.engine.camRotX = rx;
        this.engine.camRotY = ry;
        this.engine.camZoom = zoom;
        this.engine.camPanX = panX;
        this.engine.camPanY = panY;
        this.audio.playRelayClick();
      });
    };

    bindCamBtn("cam-isometric", -0.4, 0.65, 1.0, 0, 0);
    bindCamBtn("cam-top", -Math.PI / 2, 0.0, 1.0, 0, 0);
    bindCamBtn("cam-front", 0.0, Math.PI / 2, 1.0, 0, 0);
    bindCamBtn("cam-side", 0.0, 0.0, 1.0, 0, 0);
    
    document.getElementById("cam-reset").addEventListener("click", () => {
      this.resetCamera();
      document.querySelectorAll(".cam-btn").forEach(b => b.classList.remove("active"));
      document.getElementById("cam-isometric").classList.add("active");
      this.audio.playRelayClick();
    });

    // Charge selectors (Pills)
    document.getElementById("charge-selector").querySelectorAll(".pill-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.getElementById("charge-selector").querySelectorAll(".pill-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        this.engine.chargeType = btn.getAttribute("data-type");
        this.audio.playRelayClick();
      });
    });

    // Preset Modes Dropdown
    document.getElementById("mode-select").addEventListener("change", (e) => {
      this.engine.mode = e.target.value;
      this.applyModePreset();
      this.audio.playRelayClick();
    });

    // Playback Buttons
    const playPauseBtn = document.getElementById("play-pause-btn");
    const playIcon = document.getElementById("play-icon");
    const pauseIcon = document.getElementById("pause-icon");

    playPauseBtn.addEventListener("click", () => {
      this.isPaused = !this.isPaused;
      if (this.isPaused) {
        playIcon.style.display = "block";
        pauseIcon.style.display = "none";
        playPauseBtn.classList.remove("active");
        this.audio.suspend();
      } else {
        playIcon.style.display = "none";
        pauseIcon.style.display = "block";
        playPauseBtn.classList.add("active");
        this.audio.resume();
      }
      this.audio.playRelayClick();
    });

    document.getElementById("step-btn").addEventListener("click", () => {
      if (this.isPaused) {
        this.engine.update(1.0);
      }
      this.audio.playRelayClick();
    });

    document.getElementById("reset-btn").addEventListener("click", () => {
      this.engine.reset();
      this.audio.playRelayClick();
    });

    // Speed Scale factor Buttons
    document.querySelector(".speed-scale").querySelectorAll(".speed-btn").forEach(btn => {
      btn.addEventListener("click", () => {
        document.querySelector(".speed-scale").querySelectorAll(".speed-btn").forEach(b => b.classList.remove("active"));
        btn.classList.add("active");
        this.engine.timeScale = parseFloat(btn.getAttribute("data-speed"));
        this.audio.playRelayClick();
      });
    });

    // Toggle Checkboxes
    const bindToggle = (id, targetKey) => {
      document.getElementById(id).addEventListener("change", (e) => {
        this.audio.playRelayClick();
      });
    };
    bindToggle("toggle-grid");
    bindToggle("toggle-field");
    bindToggle("toggle-trail");
    bindToggle("toggle-particles");

    document.getElementById("toggle-reverse").addEventListener("change", (e) => {
      this.engine.reverseB = e.target.checked;
      this.audio.playRelayClick();
    });

    // Audio Enable Hook
    document.getElementById("audio-btn").addEventListener("click", (e) => {
      const btn = e.target;
      if (!this.audio.active) {
        this.audio.init();
        this.audio.setHumLevel(this.engine.intensity);
        btn.innerText = "Audio: ON";
        btn.classList.add("active");
      } else {
        this.audio.suspend();
        // Toggle active status
        this.audio.active = false;
        btn.innerText = "Audio: OFF";
        btn.classList.remove("active");
      }
    });

    // Export Screenshots / Recording
    document.getElementById("screenshot-btn").addEventListener("click", () => this.exportCompositeScreenshot());
    document.getElementById("record-btn").addEventListener("click", () => this.toggleWebMRecording());

    // Window Resize Support
    window.addEventListener("resize", () => {
      this.renderer.resize();
    });
  }

  applyModePreset() {
    const mode = this.engine.mode;
    const headerMode = document.getElementById("header-mode-status");
    
    // Select sliders
    const bxSlider = document.getElementById("bx-slider");
    const bySlider = document.getElementById("by-slider");
    const bzSlider = document.getElementById("bz-slider");
    
    // Reset initial velocities Tilt to 100%, 0%, 0%
    this.engine.v_init_x = 1.0;
    this.engine.v_init_y = 0.0;
    this.engine.v_init_z = 0.0;
    document.getElementById("vx-slider").value = 100;
    document.getElementById("vy-slider").value = 0;
    document.getElementById("vz-slider").value = 0;
    document.getElementById("vx-val").innerText = "100%";
    document.getElementById("vy-val").innerText = "0%";
    document.getElementById("vz-val").innerText = "0%";

    // Set camera to isometric default
    this.resetCamera();
    document.querySelectorAll(".cam-btn").forEach(b => b.classList.remove("active"));
    document.getElementById("cam-isometric").classList.add("active");

    switch (mode) {
      case "no-field":
        headerMode.innerText = "Mode 1: No Field";
        this.engine.bx = 0.0;
        this.engine.by = 0.0;
        this.engine.bz = 0.0;
        break;
      case "weak-field":
        headerMode.innerText = "Mode 2: Weak Field";
        this.engine.bx = 0.0;
        this.engine.by = 0.0;
        this.engine.bz = 1.6;
        break;
      case "medium-field":
        headerMode.innerText = "Mode 3: Medium Field";
        this.engine.bx = 0.0;
        this.engine.by = 0.0;
        this.engine.bz = 4.5;
        break;
      case "strong-field":
        headerMode.innerText = "Mode 4: Strong Field";
        this.engine.bx = 0.0;
        this.engine.by = 0.0;
        this.engine.bz = 9.0;
        break;
      case "reverse-field":
        headerMode.innerText = "Mode 5: Reverse Field";
        this.engine.bx = 0.0;
        this.engine.by = 0.0;
        this.engine.bz = -5.0;
        this.engine.reverseB = true;
        document.getElementById("toggle-reverse").checked = true;
        break;
      case "cyclotron":
        headerMode.innerText = "Mode 6: Cyclotron";
        this.engine.bx = 0.0;
        this.engine.by = 0.0;
        this.engine.bz = 4.0;
        // Tilt camera slightly for cyclotron circular overview
        this.engine.camRotX = -Math.PI / 2 + 0.1;
        this.engine.camRotY = 0.0;
        document.querySelectorAll(".cam-btn").forEach(b => b.classList.remove("active"));
        document.getElementById("cam-top").classList.add("active");
        break;
      case "oscilloscope":
        headerMode.innerText = "Mode 7: Oscilloscope";
        this.engine.bx = 0.0;
        this.engine.by = 0.0;
        this.engine.bz = 0.0;
        break;
      case "scan":
        headerMode.innerText = "Mode 8: Scan Raster";
        this.engine.bx = 0.0;
        this.engine.by = 0.0;
        this.engine.bz = 0.0;
        break;
      default:
        headerMode.innerText = "Free Experiment";
        break;
    }

    // Synchronize UI sliders
    bxSlider.value = this.engine.bx;
    bySlider.value = this.engine.by;
    bzSlider.value = this.engine.bz;
    document.getElementById("bx-val").innerText = `${this.engine.bx.toFixed(1)} mT`;
    document.getElementById("by-val").innerText = `${this.engine.by.toFixed(1)} mT`;
    document.getElementById("bz-val").innerText = `${this.engine.bz.toFixed(1)} mT`;
  }

  // Generate Laboratory Composite Screenshot
  exportCompositeScreenshot() {
    this.audio.playRelayClick();

    // Create an offscreen composite canvas
    const compCanvas = document.createElement("canvas");
    compCanvas.width = 1120;
    compCanvas.height = 560;
    const ctx = compCanvas.getContext("2d");

    // Draw tech background
    ctx.fillStyle = "#050507";
    ctx.fillRect(0, 0, compCanvas.width, compCanvas.height);
    
    // Draw header/decorations
    ctx.fillStyle = "rgba(255,255,255,0.02)";
    ctx.fillRect(0, 0, compCanvas.width, 50);
    ctx.strokeStyle = "rgba(255,255,255,0.06)";
    ctx.beginPath();
    ctx.moveTo(0, 50); ctx.lineTo(compCanvas.width, 50);
    ctx.stroke();

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 14px 'Share Tech Mono'";
    ctx.fillText("CRT ELECTRON BEAM MAGNETIC DEFLECTION SIMULATOR - LAB DATA", 25, 30);

    // Render tube onto composite
    ctx.drawImage(document.getElementById("sim-canvas"), 25, 75, 700, 390);
    
    // Draw CRT face screen onto composite
    ctx.fillStyle = "#0f0f12";
    ctx.strokeStyle = "rgba(255,255,255,0.1)";
    ctx.fillRect(750, 75, 345, 390);
    ctx.strokeRect(750, 75, 345, 390);

    // Overlay screen canvas inside center of right sub-box
    ctx.drawImage(document.getElementById("crt-screen"), 822, 120, 200, 200);
    
    // Write Telemetry values on bottom composite
    ctx.fillStyle = "rgba(255,255,255,0.4)";
    ctx.font = "11px 'Share Tech Mono'";
    
    ctx.fillText(`Accelerating Voltage: ${this.engine.voltage} V`, 775, 350);
    ctx.fillText(`Coil Field Strength: ${(this.engine.getBField() * 1000).toFixed(2)} mT`, 775, 370);
    ctx.fillText(`Particle Specie: ${this.engine.chargeType.toUpperCase()}`, 775, 390);
    ctx.fillText(`Interaction Angle: ${this.engine.angle}°`, 775, 410);

    const r_val = this.engine.getEffectiveBField() === 0 ? "Infinity" : `${(this.engine.getEmitterVelocity() / (VIS_CHARGE[this.engine.chargeType] * 100)).toFixed(2)} cm`;
    ctx.fillText(`Theoretical Radius: ${r_val}`, 775, 430);

    // Download PNG
    const link = document.createElement("a");
    link.download = `crt_lab_report_${Date.now()}.png`;
    link.href = compCanvas.toDataURL("image/png");
    link.click();
  }

  // Handle Video WebM recorder toggle
  toggleWebMRecording() {
    this.audio.playRelayClick();
    const btn = document.getElementById("record-btn");

    if (this.isRecording) {
      // Stop recording
      this.mediaRecorder.stop();
      this.isRecording = false;
      btn.innerText = "Record";
      btn.classList.remove("recording");
    } else {
      // Start recording tube canvas
      this.recordedChunks = [];
      const stream = document.getElementById("sim-canvas").captureStream(60);
      
      try {
        this.mediaRecorder = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp9" });
      } catch (e) {
        // Fallback for Safari/unsupported VP9 browsers
        this.mediaRecorder = new MediaRecorder(stream);
      }

      this.mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) this.recordedChunks.push(e.data);
      };

      this.mediaRecorder.onstop = () => {
        const blob = new Blob(this.recordedChunks, { type: "video/webm" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = `crt_trajectory_record_${Date.now()}.webm`;
        link.click();
      };

      this.mediaRecorder.start();
      this.isRecording = true;
      btn.innerText = "Recording...";
      btn.classList.add("recording");
    }
  }

  // Update readouts on left dashboard
  updateLiveCalculations() {
    const speed = this.engine.getEmitterVelocity();
    const bx_t = this.engine.bx * 1e-3;
    const by_t = this.engine.by * 1e-3;
    const bz_t = this.engine.bz * 1e-3;
    const B = Math.sqrt(bx_t*bx_t + by_t*by_t + bz_t*bz_t);
    const q_val = VIS_CHARGE[this.engine.chargeType];
    const m_val = VIS_MASS[this.engine.chargeType];
    
    // Compute actual 3D force magnitude: F = q * |v x B|
    // For theoretical calculations, we use initial velocity components
    const vx_init = speed * this.engine.v_init_x;
    const vy_init = speed * this.engine.v_init_y;
    const vz_init = speed * this.engine.v_init_z;
    
    const fx_init = PHYS_E * Math.abs(q_val) * (vy_init * bz_t - vz_init * by_t);
    const fy_init = PHYS_E * Math.abs(q_val) * (vz_init * bx_t - vx_init * bz_t);
    const fz_init = PHYS_E * Math.abs(q_val) * (vx_init * by_t - vy_init * bx_t);
    const force_phys = Math.sqrt(fx_init*fx_init + fy_init*fy_init + fz_init*fz_init);
    
    document.getElementById("calc-force").innerText = `${(force_phys * 1e15).toFixed(2)} fN`;

    // Radius of curvature: r = mv / qB_perp
    // B_perp = |v x B| / v
    const v_mag = Math.sqrt(vx_init*vx_init + vy_init*vy_init + vz_init*vz_init);
    const B_perp = v_mag > 0 ? (force_phys / (PHYS_E * Math.abs(q_val) * v_mag)) : 0;
    
    if (B_perp === 0) {
      document.getElementById("calc-radius").innerText = "∞ (Straight)";
    } else {
      const radius_phys = (m_val * PHYS_ME * v_mag) / (PHYS_E * Math.abs(q_val) * B_perp);
      document.getElementById("calc-radius").innerText = `${(radius_phys * 100).toFixed(2)} cm`;
    }

    // Kinetic energy in eV
    document.getElementById("calc-ke").innerText = `${(this.engine.voltage / 1000).toFixed(2)} keV`;

    // Cyclotron Frequency
    if (B === 0) {
      document.getElementById("calc-freq").innerText = "0.00 MHz";
    } else {
      const m_phys = this.engine.chargeType === "electron" ? PHYS_ME : PHYS_MP * (m_val / VIS_MASS.proton);
      const freq = (PHYS_E * Math.abs(q_val) * B) / (2 * Math.PI * m_phys);
      document.getElementById("calc-freq").innerText = `${(freq / 1e6).toFixed(2)} MHz`;
    }

    // Canvas Telemetry overlays
    document.getElementById("telemetry-time").innerText = `${this.engine.time.toFixed(2)} ns`;
    document.getElementById("telemetry-count").innerText = this.engine.particles.length;
    document.getElementById("telemetry-fps").innerText = this.currentFps;
    
    document.getElementById("telemetry-vel").innerText = `${speed.toExponential(2)} m/s`;
    document.getElementById("telemetry-field").innerText = `${(B * 1000).toFixed(2)} mT`;
    document.getElementById("header-field-status").innerText = `${(B * 1000).toFixed(2)} mT`;
  }

  // Animation ticks loop
  loop() {
    requestAnimationFrame(() => this.loop());

    const now = performance.now();
    const elapsed = now - this.lastFrameTime;
    const dt = Math.min(elapsed / 16.666, 4.0); // normalize dt to 60fps, cap slow spikes
    this.lastFrameTime = now;

    // Track FPS
    this.fpsCount++;
    this.fpsTimer += elapsed;
    if (this.fpsTimer >= 1000) {
      this.currentFps = this.fpsCount;
      this.fpsCount = 0;
      this.fpsTimer = 0;
    }

    if (!this.isPaused) {
      this.engine.update(dt);
    }

    const toggles = {
      showGrid: document.getElementById("toggle-grid").checked,
      showField: document.getElementById("toggle-field").checked,
      showTrails: document.getElementById("toggle-trail").checked,
      showParticles: document.getElementById("toggle-particles").checked
    };

    this.renderer.draw(this.engine, toggles);
    this.screen.draw(this.engine, toggles);
    
    this.telemetryTick++;
    if (this.telemetryTick >= 10) { // Throttle telemetry updates to 6 Hz for visual stability
      this.updateLiveCalculations();
      this.telemetryTick = 0;
    }
  }
}

// Start simulation when content is ready
window.addEventListener("DOMContentLoaded", () => {
  window.app = new UIController();
});

// Arrow Draw helper
function drawArrow(ctx, fromX, fromY, toX, toY, color, label, size = 6) {
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2.2;
  
  ctx.beginPath();
  ctx.moveTo(fromX, fromY);
  ctx.lineTo(toX, toY);
  ctx.stroke();
  
  // Arrowhead
  const angle = Math.atan2(toY - fromY, toX - fromX);
  ctx.beginPath();
  ctx.moveTo(toX, toY);
  ctx.lineTo(toX - size * Math.cos(angle - Math.PI / 6), toY - size * Math.sin(angle - Math.PI / 6));
  ctx.lineTo(toX - size * Math.cos(angle + Math.PI / 6), toY - size * Math.sin(angle + Math.PI / 6));
  ctx.closePath();
  ctx.fill();

  // Label text offset
  if (label) {
    ctx.font = "bold 9px 'Share Tech Mono'";
    ctx.fillStyle = "#fff";
    ctx.shadowColor = "#000";
    ctx.shadowBlur = 4;
    ctx.fillText(label, toX + 5 * Math.cos(angle), toY + 5 * Math.sin(angle) + 3);
    ctx.shadowBlur = 0;
  }
}
