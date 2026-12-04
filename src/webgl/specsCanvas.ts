// Interactive 3D Rotating Precision Silicon & Unibody Chassis Wireframe for SAMGROVE
export function initSpecsCanvas(canvas: HTMLCanvasElement | null): () => void {
  if (!canvas) return () => {};
  const ctx = canvas.getContext('2d');
  if (!ctx) return () => {};

  const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let angle = 0.45;
  const targetSpeed = 0.0065;
  let hoverBoost = 0;
  let rafId = 0;

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.floor(canvas.clientWidth * dpr);
    const h = Math.floor(canvas.clientHeight * dpr);
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };

  const onEnter = () => {
    hoverBoost = 0.016;
  };
  const onLeave = () => {
    hoverBoost = 0;
  };

  const parent = canvas.parentElement;
  parent?.addEventListener('pointerenter', onEnter);
  parent?.addEventListener('pointerleave', onLeave);
  window.addEventListener('resize', resize, { passive: true });
  resize();

  interface Vec3 {
    x: number;
    y: number;
    z: number;
  }

  // Open 11.4mm ultra-thin laptop wireframe vertices
  const baseCorners: Vec3[] = [
    { x: -1.0, y: 0.04, z: -0.65 },
    { x: 1.0, y: 0.04, z: -0.65 },
    { x: 1.0, y: 0.04, z: 0.65 },
    { x: -1.0, y: 0.04, z: 0.65 },
    { x: -1.0, y: -0.03, z: -0.65 },
    { x: 1.0, y: -0.03, z: -0.65 },
    { x: 1.0, y: -0.03, z: 0.65 },
    { x: -1.0, y: -0.03, z: 0.65 },
  ];

  // Angled OLED lid at 108 degrees
  const lidTilt = -0.32;
  const lidHeight = 1.25;
  const lidCorners: Vec3[] = [
    { x: -1.0, y: 0.05, z: -0.65 },
    { x: 1.0, y: 0.05, z: -0.65 },
    { x: 1.0, y: 0.05 + lidHeight, z: -0.65 + lidTilt },
    { x: -1.0, y: 0.05 + lidHeight, z: -0.65 + lidTilt },
  ];

  // Inner OLED display bezel
  const screenInset = 0.09;
  const screenCorners: Vec3[] = [
    { x: -1.0 + screenInset, y: 0.14, z: -0.65 + lidTilt * 0.07 },
    { x: 1.0 - screenInset, y: 0.14, z: -0.65 + lidTilt * 0.07 },
    { x: 1.0 - screenInset, y: 0.05 + lidHeight - screenInset, z: -0.65 + lidTilt * 0.93 },
    { x: -1.0 + screenInset, y: 0.05 + lidHeight - screenInset, z: -0.65 + lidTilt * 0.93 },
  ];

  const project = (v: Vec3, cx: number, cy: number, scale: number, rotY: number) => {
    const cosY = Math.cos(rotY);
    const sinY = Math.sin(rotY);
    const rx = v.x * cosY - v.z * sinY;
    const rz = v.x * sinY + v.z * cosY;

    const pitch = 0.34;
    const cosP = Math.cos(pitch);
    const sinP = Math.sin(pitch);
    const ry = v.y * cosP - rz * sinP;
    const fz = v.y * sinP + rz * cosP;

    const persp = 3.2 / (3.2 - fz * 0.6);
    return {
      x: cx + rx * scale * persp,
      y: cy - ry * scale * persp,
    };
  };

  const drawLoop = (pts: { x: number; y: number }[], stroke: string, width: number) => {
    ctx.beginPath();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    pts.forEach((p, idx) => {
      if (idx === 0) ctx.moveTo(p.x, p.y);
      else ctx.lineTo(p.x, p.y);
    });
    ctx.closePath();
    ctx.stroke();
  };

  const draw = () => {
    resize();
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    const strokeSilver = isDark
      ? 'rgba(212, 220, 232, 0.34)'
      : 'rgba(15, 23, 42, 0.28)';
    const strokeCobalt = isDark
      ? 'rgba(59, 130, 246, 0.9)'
      : 'rgba(29, 78, 216, 0.85)';

    const cx = w * 0.68;
    const cy = h * 0.48;
    const scale = Math.min(w, h) * 0.34;
    const lineW = Math.max(1.2, w / 460);

    if (!prefersReduced) {
      angle += targetSpeed + hoverBoost;
    }

    const pTop = baseCorners.slice(0, 4).map((v) => project(v, cx, cy, scale, angle));
    const pBot = baseCorners.slice(4, 8).map((v) => project(v, cx, cy, scale, angle));
    const pLid = lidCorners.map((v) => project(v, cx, cy, scale, angle));
    const pScreen = screenCorners.map((v) => project(v, cx, cy, scale, angle));

    // Base chassis
    drawLoop(pBot, strokeSilver, lineW);
    drawLoop(pTop, strokeSilver, lineW);
    for (let i = 0; i < 4; i++) {
      ctx.beginPath();
      ctx.strokeStyle = strokeSilver;
      ctx.lineWidth = lineW;
      ctx.moveTo(pTop[i].x, pTop[i].y);
      ctx.lineTo(pBot[i].x, pBot[i].y);
      ctx.stroke();
    }

    // Trackpad outline on chassis top
    const trackpadPts: Vec3[] = [
      { x: -0.36, y: 0.045, z: 0.18 },
      { x: 0.36, y: 0.045, z: 0.18 },
      { x: 0.36, y: 0.045, z: 0.56 },
      { x: -0.36, y: 0.045, z: 0.56 },
    ];
    const trackpad = trackpadPts.map((v) => project(v, cx, cy, scale, angle));
    drawLoop(trackpad, strokeCobalt, lineW * 1.1);

    // Lid & OLED panel
    drawLoop(pLid, strokeSilver, lineW * 1.15);
    drawLoop(pScreen, strokeCobalt, lineW * 1.35);

    if (!prefersReduced) {
      rafId = requestAnimationFrame(draw);
    }
  };

  rafId = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(rafId);
    parent?.removeEventListener('pointerenter', onEnter);
    parent?.removeEventListener('pointerleave', onLeave);
    window.removeEventListener('resize', resize);
  };
}
