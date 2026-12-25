const ALWAYS = () =>
  !!globalThis.TOGGLE_ALWAYS_TICK ||
  /[?&]capture=1\b/.test(globalThis.location?.search || '') ||
  !/\[native code\]/.test(String(globalThis.requestAnimationFrame));

class ToggleBase extends HTMLElement {
  static W = 360;
  static H = 220;
  static observedAttributes = ['checked'];

  constructor() {
    super();
    this.root = this.attachShadow({ mode: 'open' });
    this.scale = 1;
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this._raf = 0;
    this._last = 0;
    this._visible = false;
    this._wakeUntil = 0;
  }

  template() { return ''; }
  render(_on, _instant) {}
  tick(_t, _dt) {}
  onResize() {}

  connectedCallback() {
    if (!this._built) {
      const { W, H } = this.constructor;
      if (!this.hasAttribute('role')) this.setAttribute('role', 'switch');
      if (!this.hasAttribute('tabindex')) this.setAttribute('tabindex', '0');
      this.setAttribute('aria-checked', String(this.checked));

      this.root.innerHTML = `
        <style>
          :host {
            display: block;
            position: relative;
            overflow: hidden;
            contain: content;
            outline: none;
            -webkit-tap-highlight-color: transparent;
            user-select: none;
          }
          :host(:focus-visible) {
            box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.55);
          }
          .tg-stage {
            position: absolute;
            left: 50%;
            top: 50%;
            width: ${W}px;
            height: ${H}px;
            transform: translate(-50%, -50%) scale(var(--s, 1));
            transform-origin: 50% 50%;
          }
          [data-hit] { cursor: pointer; }
        </style>
        <div class="tg-stage">${this.template()}</div>`;
      this.stage = this.root.querySelector('.tg-stage');
      this.root.addEventListener('click', (e) => {
        if (e.composedPath().some((n) => n instanceof Element && n.hasAttribute('data-hit'))) {
          this.toggle();
        }
      });
      this.addEventListener('keydown', (e) => {
        if (e.code === 'Space' || e.code === 'Enter') {
          e.preventDefault();
          this.toggle();
        }
      });
      this._built = true;
      this.setup?.();
      this.render(this.checked, true);
    }
    this._ro = new ResizeObserver(() => this._fit());
    this._ro.observe(this);
    this._fit();
    const loop = (t) => {
      const dt = this._last ? Math.min(t - this._last, 64) : 16;
      this._last = t;
      this.tick(t, dt);
      if (!ALWAYS() && !this._visible && t >= this._wakeUntil) {
        this._raf = 0;
        return;
      }
      this._raf = requestAnimationFrame(loop);
    };
    this._loop = loop;
    if (ALWAYS()) this._start();
    else {
      this._io = new IntersectionObserver(
        ([e]) => {
          this._visible = e.isIntersecting;
          if (this._visible) this._start();
          else if (performance.now() >= this._wakeUntil) this._stop();
        },
        { rootMargin: '140px' }
      );
      this._io.observe(this);
    }
  }

  _start() {
    if (!this._raf) {
      this._last = 0;
      this._raf = requestAnimationFrame(this._loop);
    }
  }

  _stop() {
    cancelAnimationFrame(this._raf);
    this._raf = 0;
  }

  disconnectedCallback() {
    this._stop();
    this._io?.disconnect();
    this._ro?.disconnect();
    this._last = 0;
  }

  _fit() {
    const { W, H } = this.constructor;
    const r = this.getBoundingClientRect();
    if (!r.width || !r.height) return;
    const nextScale = Math.min(r.width / W, r.height / H) * (parseFloat(this.getAttribute('fill')) || 0.82);
    if (this._fitted && Math.abs(nextScale - this.scale) < 1e-4) return;
    this._fitted = true;
    this.scale = nextScale;
    this.style.setProperty('--s', this.scale);
    this.onResize();
    this.tick(performance.now(), 0);
  }

  get checked() { return this.hasAttribute('checked'); }
  set checked(v) { this.toggleAttribute('checked', !!v); }

  attributeChangedCallback(name, oldV, newV) {
    if (name === 'checked' && this._built && (oldV === null) !== (newV === null)) {
      this.setAttribute('aria-checked', String(this.checked));
      this.render(this.checked, false);
      this._wakeUntil = performance.now() + 3000;
      this._start();
      this.dispatchEvent(new CustomEvent('change', { detail: { checked: this.checked }, bubbles: true }));
    }
  }

  toggle() { this.checked = !this.checked; }

  $(sel) { return this.root.querySelector(sel); }
  $$(sel) { return [...this.root.querySelectorAll(sel)]; }

  sizeCanvas(cv, w, h) {
    const k = Math.max(0.5, this.scale * this.dpr);
    const nw = Math.max(1, Math.round(w * k));
    const nh = Math.max(1, Math.round(h * k));
    if (cv.width !== nw) cv.width = nw;
    if (cv.height !== nh) cv.height = nh;
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    const ctx = cv.getContext('2d');
    ctx.setTransform(k, 0, 0, k, 0, 0);
    return ctx;
  }
}

function pill(c, x, y, w, h) {
  const r = h / 2;
  c.beginPath();
  c.moveTo(x + r, y);
  c.lineTo(x + w - r, y);
  c.arc(x + w - r, y + r, r, -Math.PI / 2, Math.PI / 2);
  c.lineTo(x + r, y + h);
  c.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5);
  c.closePath();
}

const ease = {
  outCubic: (x) => 1 - Math.pow(1 - x, 3),
  inCubic: (x) => x * x * x,
  inOutCubic: (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2),
  inOutSine: (x) => -(Math.cos(Math.PI * clamp(x)) - 1) / 2,
  outQuint: (x) => 1 - Math.pow(1 - x, 5),
  outBack: (x, s = 1.70158) => 1 + (s + 1) * Math.pow(x - 1, 3) + s * Math.pow(x - 1, 2),
  outElastic: (x) => {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    return Math.pow(2, -10 * x) * Math.sin((x * 10 - 0.75) * ((2 * Math.PI) / 3)) + 1;
  },
  spring: (pos, vel, target, dt, k = 170, d = 18) => {
    const s = dt / 1000;
    const a = -k * (pos - target) - d * vel;
    vel += a * s;
    pos += vel * s;
    return [pos, vel];
  },
};

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a, b, t) => a + (b - a) * t;
const sm = (a, b, x) => {
  const u = clamp((x - a) / (b - a));
  return u * u * (3 - 2 * u);
};
const bell = (a, b, x) => (x <= a || x >= b ? 0 : Math.sin((Math.PI * (x - a)) / (b - a)));

function rng(seed) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BX = 15, BY = 30, BW = 330, BH = 160, BR = 80;
const TX = 30, TY = 45, TW = 300, TH = 130, R = 65;
const CY = TY + TH / 2;
const KX0 = TX + R;
const KX1 = TX + TW - R;
const PAD = 60;
const CW = 360 + PAD * 2;
const CH = 220 + PAD * 2;

const BRIDGE_Y = 156;
const HAMMER_REST_Y = 127;
const TAU = Math.PI * 2;

const h1 = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
};

const mixRGB = (a, b, u) =>
  `rgb(${Math.round(lerp(a[0], b[0], u))},${Math.round(lerp(a[1], b[1], u))},${Math.round(lerp(a[2], b[2], u))})`;

function profile(d1, dm, d3, endSlope = 0) {
  const T = d1 + dm + d3;
  const vm = 0.5 / dm;
  const herm = (u, p0, p1, m0, m1) => {
    const u2 = u * u;
    const u3 = u2 * u;
    return (
      (2 * u3 - 3 * u2 + 1) * p0 +
      (u3 - 2 * u2 + u) * m0 +
      (-2 * u3 + 3 * u2) * p1 +
      (u3 - u2) * m1
    );
  };
  const at = (tau) => {
    const u = clamp(tau, 0, T);
    if (u < d1) return herm(u / d1, 0, 0.25, 0, vm * d1);
    if (u < d1 + dm) return 0.25 + (u - d1) * vm;
    return herm((u - d1 - dm) / d3, 0.75, 1, vm * d3, endSlope * 0.25);
  };
  const inv = (p) => {
    let a = 0;
    let b = T;
    for (let i = 0; i < 32; i++) {
      const m = (a + b) / 2;
      if (at(m) < p) a = m;
      else b = m;
    }
    return (a + b) / 2;
  };
  return { T, at, inv };
}

const PON = profile(360, 880, 480, 0);
const POFF = profile(280, 800, 420, 0);

const RUNES = [
  [[-0.24, -0.5, -0.24, 0.5], [-0.24, -0.24, 0.34, 0, -0.24, 0.24]],
  [[-0.24, -0.5, -0.24, 0.5], [-0.24, -0.44, 0.32, -0.14], [-0.24, -0.06, 0.32, 0.24]],
  [[-0.26, -0.5, -0.26, 0.5], [-0.26, -0.48, 0.28, -0.18, -0.26, 0.04], [-0.04, -0.04, 0.34, 0.5]],
  [[-0.26, -0.48, 0.26, -0.06, -0.24, 0.08, 0.28, 0.48]],
  [[0, -0.5, 0, 0.5], [-0.36, -0.14, 0, -0.5, 0.36, -0.14]],
  [[0, -0.5, 0, 0.5], [-0.36, -0.44, 0, -0.04, 0.36, -0.44]],
  [[-0.32, 0.5, 0.32, -0.12, 0, -0.5, -0.32, -0.12, 0.32, 0.5]],
  [[0, -0.44, 0, 0.44], [0, -0.44, 0.32, -0.2], [0, 0.44, -0.32, 0.2]],
  [[-0.3, -0.46, -0.3, 0.46, 0.3, -0.46, 0.3, 0.46, -0.3, -0.46]],
];

const BEZEL_RUNES = Array.from({ length: 7 }, (_, i) => ({
  x: lerp(BX + 96, BX + BW - 96, i / 6),
  glyphTop: RUNES[(i + 2) % RUNES.length],
  glyphBot: RUNES[(i + 5) % RUNES.length],
}));

const BIFROST_SPECTRUM = [
  [255, 52, 92],
  [255, 140, 38],
  [255, 226, 72],
  [44, 236, 152],
  [46, 234, 255],
  [66, 132, 255],
  [172, 92, 255],
];

const SCENE = (() => {
  const rand = rng(0x54484f52);

  const buildRidge = (x0, x1, steps, baseY, amp, valleyCenter, valleyWidth, valleyDepth, seedOff) => {
    const pts = [];
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const x = lerp(x0, x1, u);
      const macro =
        Math.sin(u * Math.PI * 2.1 + seedOff) * 0.42 +
        Math.sin(u * Math.PI * 5.3 + seedOff * 1.9) * 0.28 +
        Math.cos(u * Math.PI * 11.7 + seedOff * 2.7) * 0.16 +
        Math.sin(u * Math.PI * 23.1 + seedOff * 4.1) * 0.08 +
        (h1(i * 3.7 + seedOff * 19.1) - 0.5) * 0.12;
      const dv = (x - valleyCenter) / valleyWidth;
      const valley = Math.exp(-dv * dv) * valleyDepth;
      const y = baseY - macro * amp + valley;
      pts.push([x, y]);
    }
    return pts;
  };

  const farRidge = buildRidge(-18, TW + 18, 46, 62, 22, 150, 56, 24, 1.3);
  const midLeft = buildRidge(-18, 134, 26, 77, 17, 138, 34, 28, 3.8);
  midLeft.push([142, 108]);
  const midRight = [[158, 108], ...buildRidge(166, TW + 18, 26, 75, 18, 162, 34, 28, 6.4)];
  const foreLeft = [
    [-16, 114], [10, 99], [24, 102], [38, 96], [52, 104], [64, 113], [74, 122],
  ];
  const foreRight = [
    [TW - 74, 122], [TW - 64, 112], [TW - 50, 102], [TW - 36, 95], [TW - 22, 101], [TW - 8, 97], [TW + 16, 114],
  ];

  const makeSnowDrifts = (ridge, minH, count, seedOff) => {
    const drifts = [];
    for (let i = 2; i < ridge.length - 2; i++) {
      const p0 = ridge[i - 1], p1 = ridge[i], p2 = ridge[i + 1];
      if (p1[1] < p0[1] && p1[1] <= p2[1] && p1[1] < minH) {
        const spanL = 6 + h1(i * 4.3 + seedOff) * 11;
        const spanR = 5 + h1(i * 7.1 + seedOff) * 9;
        const drop = 11 + h1(i * 2.9 + seedOff) * 14;
        drifts.push({
          sx: p1[0], sy: p1[1],
          lx: p1[0] - spanL, ly: p1[1] + drop * 0.72,
          rx: p1[0] + spanR, ry: p1[1] + drop * 0.85,
          mx: p1[0] - spanL * 0.15, my: p1[1] + drop,
        });
        if (drifts.length >= count) break;
      }
    }
    return drifts;
  };

  const farSnow = makeSnowDrifts(farRidge, 76, 10, 2.1);
  const midLeftSnow = makeSnowDrifts(midLeft, 88, 5, 5.2);
  const midRightSnow = makeSnowDrifts(midRight, 88, 5, 8.7);

  const clouds = Array.from({ length: 14 }, (_, i) => ({
    x: (i / 14) * (TW + 110) - 55,
    y: TY + 7 + (i % 3) * 10 + (rand() - 0.5) * 5,
    rx: 32 + rand() * 34,
    ry: 13 + rand() * 11,
    sp: 4.5 + rand() * 7.5,
    layer: i % 2,
  }));

  const mists = Array.from({ length: 9 }, (_, i) => ({
    x: (i / 9) * (TW + 80) - 40,
    y: TY + 74 + (i % 3) * 8 + (rand() - 0.5) * 4,
    rx: 42 + rand() * 36,
    ry: 9 + rand() * 6,
    sp: 3.2 + rand() * 4.8,
    band: i % 2,
  }));

  const stars = Array.from({ length: 22 }, () => ({
    x: TX + 18 + rand() * (TW - 36),
    y: TY + 6 + rand() * 44,
    r: 0.45 + rand() * 0.85,
    ph: rand() * TAU,
  }));

  const snow = Array.from({ length: 38 }, () => ({
    x: rand() * TW,
    y: rand() * (TH - 14),
    r: 0.65 + rand() * 1.35,
    sp: 9 + rand() * 15,
    sw: rand() * TAU,
    a: 0.25 + rand() * 0.5,
  }));

  const rain = Array.from({ length: 44 }, () => ({
    x: rand() * (TW + 70),
    y: rand() * TH,
    len: 10 + rand() * 18,
    sp: 230 + rand() * 160,
    a: 0.16 + rand() * 0.34,
  }));

  const wakeSparks = Array.from({ length: 34 }, () => ({
    u: rand(),
    spreadY: (rand() - 0.5) * 46,
    dist: 12 + rand() * 105,
    sz: 0.8 + rand() * 1.9,
    ph: rand() * TAU,
    warm: rand() > 0.72,
  }));

  const iceShards = Array.from({ length: 22 }, (_, i) => {
    const spread = lerp(-2.82, -0.32, i / 21) + (rand() - 0.5) * 0.16;
    const speed = 96 + rand() * 142;
    return {
      vx: Math.cos(spread) * speed,
      vy: Math.sin(spread) * speed - 38,
      rot0: rand() * TAU,
      spin: (rand() > 0.5 ? 1 : -1) * (5 + rand() * 12),
      len: 4.8 + rand() * 7.0,
      wid: 2.0 + rand() * 3.0,
      xOff: (rand() - 0.5) * 38,
      prism: rand() > 0.45,
    };
  });

  const rimFrost = Array.from({ length: 12 }, (_, i) => {
    const top = i % 2 === 0;
    const x = lerp(BX + 58, BX + BW - 58, Math.floor(i / 2) / 5) + (rand() - 0.5) * 12;
    return {
      x,
      y: top ? BY + 2.4 : BY + BH - 2.4,
      r: 2.2 + rand() * 2.8,
      ph: rand() * TAU,
    };
  });

  const bridgeFacets = Array.from({ length: 24 }, (_, i) => ({
    i,
    u0: i / 24,
    u1: (i + 1) / 24,
    slant: 6.2,
    ph: rand() * TAU,
    sparkle: rand() > 0.32,
  }));

  return {
    farRidge, midLeft, midRight, foreLeft, foreRight,
    farSnow, midLeftSnow, midRightSnow,
    clouds, mists, stars, snow, rain, wakeSparks, iceShards, rimFrost, bridgeFacets,
  };
})();

let _brushedCanvas = null;
function getBrushedCanvas() {
  if (_brushedCanvas || typeof document === 'undefined') return _brushedCanvas;
  const cv = document.createElement('canvas');
  cv.width = 96;
  cv.height = 96;
  const c = cv.getContext('2d');
  const rand = rng(0x54485231);
  for (let y = 0; y < 96; y++) {
    const a = 0.015 + rand() * 0.042;
    c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${a.toFixed(3)})`;
    c.fillRect(0, y, 96, 1);
  }
  for (let i = 0; i < 190; i++) {
    const x = rand() * 96;
    const y = rand() * 96;
    c.fillStyle = rand() > 0.5 ? 'rgba(218,236,252,0.038)' : 'rgba(6,12,20,0.055)';
    c.fillRect(x, y, 6 + rand() * 16, 1);
  }
  _brushedCanvas = cv;
  return cv;
}

let _uruCanvas = null;
function getUruCanvas() {
  if (_uruCanvas || typeof document === 'undefined') return _uruCanvas;
  const sz = 128;
  const cv = document.createElement('canvas');
  cv.width = sz;
  cv.height = sz;
  const c = cv.getContext('2d');
  const rand = rng(0x5552554d);
  for (let i = 0; i < 220; i++) {
    const x = rand() * sz;
    const y = rand() * sz;
    const r = 1.5 + rand() * 4.4;
    const g = c.createRadialGradient(x - r * 0.28, y - r * 0.28, 0.2, x, y, r);
    if (rand() > 0.44) {
      g.addColorStop(0, 'rgba(4,8,14,0.22)');
      g.addColorStop(0.68, 'rgba(18,24,34,0.08)');
      g.addColorStop(1, 'rgba(205,228,248,0.12)');
    } else {
      g.addColorStop(0, 'rgba(225,240,255,0.14)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
    }
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  }
  for (let i = 0; i < 75; i++) {
    const x = rand() * sz;
    const y = rand() * sz;
    const ang = (rand() - 0.5) * 0.7;
    const len = 4 + rand() * 14;
    c.strokeStyle = rand() > 0.45 ? 'rgba(230,244,255,0.10)' : 'rgba(4,8,14,0.18)';
    c.lineWidth = 0.65;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len);
    c.stroke();
  }
  for (let i = 0; i < 340; i++) {
    const x = rand() * sz;
    const y = rand() * sz;
    const r = 0.35 + rand() * 1.05;
    c.fillStyle = rand() > 0.55 ? 'rgba(3,6,12,0.20)' : 'rgba(225,240,255,0.09)';
    c.beginPath();
    c.arc(x, y, r, 0, TAU);
    c.fill();
  }
  _uruCanvas = cv;
  return cv;
}

function strokeRune(c, glyph, cx, cy, h) {
  c.beginPath();
  for (const seg of glyph) {
    c.moveTo(cx + seg[0] * h, cy + seg[1] * h);
    for (let i = 2; i < seg.length; i += 2) {
      c.lineTo(cx + seg[i] * h, cy + seg[i + 1] * h);
    }
  }
  c.stroke();
}

function buildLightning(x1, y1, x2, y2, disp, depth, seed, out = []) {
  let s = seed;
  const nextRand = () => {
    s += 1.371;
    return h1(s) * 2 - 1;
  };
  let pts = [[x1, y1], [x2, y2]];
  let d = disp;
  for (let iter = 0; iter < depth; iter++) {
    const next = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const mx = (a[0] + b[0]) * 0.5;
      const my = (a[1] + b[1]) * 0.5;
      const dx = b[0] - a[0];
      const dy = b[1] - a[1];
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;
      const px = mx + nx * (nextRand() * d);
      const py = my + ny * (nextRand() * d);
      next.push([px, py], b);
      if (iter < 2 && h1(s * 3.1 + i * 7.7) > 0.52) {
        const ang = Math.atan2(dy, dx) + (nextRand() > 0 ? 1 : -1) * (0.38 + Math.abs(nextRand()) * 0.48);
        const fLen = len * (0.45 + Math.abs(nextRand()) * 0.38);
        buildLightning(
          px, py,
          px + Math.cos(ang) * fLen, py + Math.sin(ang) * fLen,
          d * 0.52, Math.max(1, depth - iter - 2), s * 1.9 + i, out
        );
      }
    }
    pts = next;
    d *= 0.54;
  }
  out.push({ pts, primary: depth >= 3 });
  return out;
}

function drawLightningBolts(c, bolts, alpha, widthScale = 1, fadeTopY = null) {
  if (alpha <= 0.01 || !bolts.length) return;
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.lineCap = 'round';
  c.lineJoin = 'round';
  const trace = (primaryOnly) => {
    c.beginPath();
    for (const b of bolts) {
      if (primaryOnly !== b.primary) continue;
      const pts = b.pts;
      c.moveTo(pts[0][0], pts[0][1]);
      for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]);
    }
  };
  const makeStroke = (rgb, a) => {
    if (fadeTopY === null) return `rgba(${rgb}, ${a.toFixed(3)})`;
    const g = c.createLinearGradient(0, fadeTopY, 0, fadeTopY + 42);
    g.addColorStop(0, `rgba(${rgb}, 0)`);
    g.addColorStop(0.45, `rgba(${rgb}, ${(a * 0.55).toFixed(3)})`);
    g.addColorStop(1, `rgba(${rgb}, ${a.toFixed(3)})`);
    return g;
  };
  for (const [isPrimary, wMul, aMul] of [[true, 1, 1], [false, 0.54, 0.72]]) {
    const a = clamp(alpha * aMul);
    const w = widthScale * wMul;
    trace(isPrimary);
    c.strokeStyle = makeStroke('34, 140, 255', 0.38 * a);
    c.lineWidth = 8.2 * w;
    c.stroke();
    c.strokeStyle = makeStroke('128, 232, 255', 0.78 * a);
    c.lineWidth = 3.1 * w;
    c.stroke();
    c.strokeStyle = makeStroke('255, 255, 255', 0.98 * a);
    c.lineWidth = 1.2 * w;
    c.stroke();
  }
  c.restore();
}

function drawStarGlint(c, x, y, r, a, tint = '160,238,255') {
  if (a <= 0.02 || r <= 0.4) return;
  c.save();
  c.translate(x, y);
  c.globalCompositeOperation = 'lighter';
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, `rgba(255,255,255,${(a * 0.92).toFixed(3)})`);
  g.addColorStop(0.45, `rgba(${tint},${(a * 0.44).toFixed(3)})`);
  g.addColorStop(1, `rgba(${tint},0)`);
  c.fillStyle = g;
  c.beginPath();
  c.arc(0, 0, r, 0, TAU);
  c.fill();
  c.fillStyle = `rgba(255,255,255,${(a * 0.95).toFixed(3)})`;
  const w = Math.max(0.4, r * 0.13);
  c.beginPath();
  c.moveTo(0, -r); c.quadraticCurveTo(w, -w, r, 0);
  c.quadraticCurveTo(w, w, 0, r); c.quadraticCurveTo(-w, w, -r, 0);
  c.quadraticCurveTo(-w, -w, 0, -r);
  c.fill();
  c.restore();
}

const MJOLNIR_MESH = (() => {
  const HX = 34.0, HY = 21.0, HZ = 20.5, C = 6.2;
  const ix = HX - C, iy = HY - C, iz = HZ - C;
  const taper = 0.89, iyEnd = iy * taper, izEnd = iz * taper;

  const verts = [];
  const idxMap = new Map();
  const v = (kind, sx, sy, sz) => {
    const key = `${kind},${sx},${sy},${sz}`;
    if (idxMap.has(key)) return idxMap.get(key);
    let pt;
    if (kind === 'x') pt = [sx * HX, sy * iyEnd, sz * izEnd];
    else if (kind === 'y') pt = [sx * ix, sy * HY, sz * iz];
    else pt = [sx * ix, sy * iy, sz * HZ];
    const id = verts.length;
    verts.push(pt);
    idxMap.set(key, id);
    return id;
  };

  const rawFaces = [
    { kind: 'front', ids: [v('z', -1, -1, 1), v('z', 1, -1, 1), v('z', 1, 1, 1), v('z', -1, 1, 1)] },
    { kind: 'back',  ids: [v('z', 1, -1, -1), v('z', -1, -1, -1), v('z', -1, 1, -1), v('z', 1, 1, -1)] },
    { kind: 'top',   ids: [v('y', -1, -1, -1), v('y', 1, -1, -1), v('y', 1, -1, 1), v('y', -1, -1, 1)] },
    { kind: 'bot',   ids: [v('y', -1, 1, 1), v('y', 1, 1, 1), v('y', 1, 1, -1), v('y', -1, 1, -1)] },
    { kind: 'right', ids: [v('x', 1, -1, 1), v('x', 1, -1, -1), v('x', 1, 1, -1), v('x', 1, 1, 1)] },
    { kind: 'left',  ids: [v('x', -1, -1, -1), v('x', -1, -1, 1), v('x', -1, 1, 1), v('x', -1, 1, -1)] },
    { kind: 'bevel', ids: [v('y', -1, -1, 1), v('y', 1, -1, 1), v('z', 1, -1, 1), v('z', -1, -1, 1)] },
    { kind: 'bevel', ids: [v('z', -1, 1, 1), v('z', 1, 1, 1), v('y', 1, 1, 1), v('y', -1, 1, 1)] },
    { kind: 'bevel', ids: [v('z', 1, -1, 1), v('x', 1, -1, 1), v('x', 1, 1, 1), v('z', 1, 1, 1)] },
    { kind: 'bevel', ids: [v('x', -1, -1, 1), v('z', -1, -1, 1), v('z', -1, 1, 1), v('x', -1, 1, 1)] },
    { kind: 'bevel', ids: [v('y', 1, -1, -1), v('x', 1, -1, -1), v('x', 1, -1, 1), v('y', 1, -1, 1)] },
    { kind: 'bevel', ids: [v('x', -1, -1, -1), v('y', -1, -1, -1), v('y', -1, -1, 1), v('x', -1, -1, 1)] },
    { kind: 'bevel', ids: [v('y', 1, 1, 1), v('x', 1, 1, 1), v('x', 1, 1, -1), v('y', 1, 1, -1)] },
    { kind: 'bevel', ids: [v('x', -1, 1, 1), v('y', -1, 1, 1), v('y', -1, 1, -1), v('x', -1, 1, -1)] },
    { kind: 'bevel', ids: [v('y', 1, -1, -1), v('y', -1, -1, -1), v('z', -1, -1, -1), v('z', 1, -1, -1)] },
    { kind: 'bevel', ids: [v('z', 1, 1, -1), v('z', -1, 1, -1), v('y', -1, 1, -1), v('y', 1, 1, -1)] },
    { kind: 'bevel', ids: [v('x', 1, -1, -1), v('z', 1, -1, -1), v('z', 1, 1, -1), v('x', 1, 1, -1)] },
    { kind: 'bevel', ids: [v('z', -1, -1, -1), v('x', -1, -1, -1), v('x', -1, 1, -1), v('z', -1, 1, -1)] },
  ];

  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        rawFaces.push({ kind: 'corner', ids: [v('x', sx, sy, sz), v('y', sx, sy, sz), v('z', sx, sy, sz)] });
      }
    }
  }

  const faces = rawFaces.map((f) => {
    const pts = f.ids.map((i) => verts[i]);
    const c0 = pts.reduce((a, p) => [a[0] + p[0], a[1] + p[1], a[2] + p[2]], [0, 0, 0]).map((x) => x / pts.length);
    const e1 = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]];
    const e2 = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]];
    let nx = e1[1] * e2[2] - e1[2] * e2[1];
    let ny = e1[2] * e2[0] - e1[0] * e2[2];
    let nz = e1[0] * e2[1] - e1[1] * e2[0];
    const dotOut = nx * c0[0] + ny * c0[1] + nz * c0[2];
    let ids = f.ids;
    if (dotOut < 0) {
      ids = [...ids].reverse();
      nx = -nx; ny = -ny; nz = -nz;
    }
    const nLen = Math.hypot(nx, ny, nz) || 1;
    return {
      kind: f.kind,
      ids,
      normal: [nx / nLen, ny / nLen, nz / nLen],
      center: c0,
    };
  });

  return { verts, faces, HX, HY, HZ, ix, iy, iz, iyEnd, izEnd };
})();

function makeRotMatrix(pitch, yaw, roll) {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cx = Math.cos(pitch), sx = Math.sin(pitch);
  const cz = Math.cos(roll), sz = Math.sin(roll);
  const r00 = cz * cy - sz * sx * sy, r01 = -sz * cx, r02 = cz * sy + sz * sx * cy;
  const r10 = sz * cy + cz * sx * sy, r11 = cz * cx,  r12 = sz * sy - cz * sx * cy;
  const r20 = -cx * sy,               r21 = sx,       r22 = cx * cy;
  return (x, y, z) => [
    r00 * x + r01 * y + r02 * z,
    r10 * x + r11 * y + r12 * z,
    r20 * x + r21 * y + r22 * z,
  ];
}

function proj3D(p, ox, oy) {
  const f = 520;
  const sc = f / (f - p[2]);
  return [ox + p[0] * sc, oy + p[1] * sc, p[2], sc];
}

export default class Thor extends ToggleBase {
  template() {
    return `
<style>
  :host { background: transparent; }
  canvas { position: absolute; left: ${-PAD}px; top: ${-PAD}px; pointer-events: none; }
  .hit { position: absolute; left: ${BX}px; top: ${BY}px; width: ${BW}px; height: ${BH}px; border-radius: ${BR}px; }
</style>
<canvas></canvas>
<div class="hit" data-hit></div>`;
  }

  setup() {
    this.cv = this.$('canvas');
    this.on = this.checked;
    this.q = this.on ? 1 : 0;
    this.tau = (this.on ? PON : POFF).T;
    this.run = false;
    this.dirSmooth = this.on ? 1 : -1;
    this.strikeAge = 9999;
    this.impactAge = 9999;
    this.strikeX = this.on ? KX1 : KX0;
    this._t = 0;
    this.brushedPat = null;
    this.uruPat = null;
    this.onResize();
  }

  onResize() {
    if (!this.cv) return;
    this.ctx = this.sizeCanvas(this.cv, CW, CH);
    this.k = Math.max(0.5, this.scale * this.dpr);
    const br = getBrushedCanvas();
    const uru = getUruCanvas();
    this.brushedPat = br ? this.ctx.createPattern(br, 'repeat') : null;
    this.uruPat = uru ? this.ctx.createPattern(uru, 'repeat') : null;
  }

  render(on, instant) {
    this.on = !!on;
    const prof = this.on ? PON : POFF;
    if (instant) {
      this.q = this.on ? 1 : 0;
      this.tau = prof.T;
      this.run = false;
      this.dirSmooth = this.on ? 1 : -1;
      this.strikeAge = 9999;
      this.impactAge = 9999;
      this.strikeX = this.on ? KX1 : KX0;
      if (this.ctx) this.draw(this._t);
      return;
    }
    this.tau = prof.inv(this.on ? this.q : 1 - this.q);
    this.run = true;
    if (this.on && this.q < 0.20) {
      this.strikeAge = 0;
      this.strikeX = KX0;
    }
  }

  tick(t, dt) {
    this._t = t;
    const prevQ = this.q;
    if (this.run) {
      const prof = this.on ? PON : POFF;
      this.tau += dt;
      const p = prof.at(this.tau);
      this.q = this.on ? p : 1 - p;
      if (this.tau >= prof.T) {
        this.run = false;
        this.q = this.on ? 1 : 0;
      }
    }

    const targetDir = this.on ? 1 : -1;
    const kDir = 1 - Math.exp(-dt / 95);
    this.dirSmooth = lerp(this.dirSmooth, targetDir, kDir);

    if (this.on) {
      if (prevQ < 0.08 && this.q >= 0.08) { this.strikeAge = 0; this.strikeX = KX0; }
      if (prevQ < 0.22 && this.q >= 0.22) { this.strikeAge = 0; this.strikeX = KX0 + 8; }
      if (prevQ < 0.52 && this.q >= 0.52) { this.strikeAge = 0; this.strikeX = 180; }
      if (prevQ < 0.80 && this.q >= 0.80) { this.impactAge = 0; this.strikeAge = 0; this.strikeX = KX1; }
    } else {
      if (prevQ > 0.68 && this.q <= 0.68) { this.strikeAge = 0; this.strikeX = 200; }
      if (prevQ > 0.14 && this.q <= 0.14) { this.impactAge = 160; }
    }

    this.strikeAge = Math.min(9999, this.strikeAge + dt);
    this.impactAge = Math.min(9999, this.impactAge + dt);

    if (this.ctx) this.draw(t);
  }

  drawBezel(c, sweep, frontX, hx, charge, flash, s) {
    c.save();
    c.shadowColor = 'rgba(0, 4, 12, 0.88)';
    c.shadowBlur = 34;
    c.shadowOffsetY = 15;
    pill(c, BX, BY, BW, BH);
    c.fillStyle = '#090e15';
    c.fill();
    c.restore();

    const bz = c.createLinearGradient(0, BY, 0, BY + BH);
    bz.addColorStop(0, '#b6c7d6');
    bz.addColorStop(0.12, '#7d90a3');
    bz.addColorStop(0.38, '#3f4f5f');
    bz.addColorStop(0.66, '#24303c');
    bz.addColorStop(0.88, '#4e6173');
    bz.addColorStop(1, '#8ca0b3');
    pill(c, BX, BY, BW, BH);
    c.fillStyle = bz;
    c.fill();

    c.save();
    pill(c, BX, BY, BW, BH);
    c.clip();

    if (this.brushedPat) {
      c.globalAlpha = 0.72;
      c.fillStyle = this.brushedPat;
      c.fillRect(BX, BY, BW, BH);
      c.globalAlpha = 1;
    }

    const sheen = c.createLinearGradient(BX, BY, BX + BW, BY + BH * 0.48);
    sheen.addColorStop(0, 'rgba(225, 244, 255, 0.16)');
    sheen.addColorStop(0.28, 'rgba(255, 255, 255, 0.03)');
    sheen.addColorStop(0.54, 'rgba(182, 230, 255, 0.11)');
    sheen.addColorStop(1, 'rgba(8, 16, 26, 0.22)');
    c.fillStyle = sheen;
    c.fillRect(BX, BY, BW, BH);

    const frostA = lerp(0.16, 0.28, charge) + flash * 0.18;
    c.save();
    c.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 6; i++) {
      const fx = BX + 44 + i * 48;
      c.fillStyle = `rgba(202, 242, 255, ${(frostA * (i % 2 ? 0.24 : 0.36)).toFixed(3)})`;
      c.beginPath();
      c.moveTo(fx, BY);
      c.lineTo(fx + 12, BY);
      c.lineTo(fx - 10, BY + BH);
      c.lineTo(fx - 20, BY + BH);
      c.closePath();
      c.fill();
    }
    const leftFrost = c.createRadialGradient(BX + 14, CY, 4, BX + 24, CY, 62);
    leftFrost.addColorStop(0, `rgba(216, 246, 255, ${lerp(0.16, 0.24, charge).toFixed(3)})`);
    leftFrost.addColorStop(1, 'rgba(180, 232, 255, 0)');
    c.fillStyle = leftFrost;
    c.fillRect(BX, BY, 76, BH);
    const rightFrost = c.createRadialGradient(BX + BW - 14, CY, 4, BX + BW - 24, CY, 62);
    rightFrost.addColorStop(0, `rgba(216, 246, 255, ${lerp(0.12, 0.28, charge).toFixed(3)})`);
    rightFrost.addColorStop(1, 'rgba(180, 232, 255, 0)');
    c.fillStyle = rightFrost;
    c.fillRect(BX + BW - 76, BY, 76, BH);
    c.restore();

    pill(c, BX + 4.4, BY + 4.4, BW - 8.8, BH - 8.8);
    const stepG = c.createLinearGradient(0, BY + 4, 0, BY + BH - 4);
    stepG.addColorStop(0, '#627689');
    stepG.addColorStop(0.5, '#293543');
    stepG.addColorStop(1, '#708599');
    c.strokeStyle = stepG;
    c.lineWidth = 2.0;
    c.stroke();

    for (const nx of [BX + 82, BX + BW - 82, BX + 132, BX + BW - 132]) {
      for (const isTop of [true, false]) {
        const ny = isTop ? BY : BY + BH;
        const dir = isTop ? 1 : -1;
        c.fillStyle = 'rgba(6, 11, 18, 0.78)';
        c.beginPath();
        c.moveTo(nx - 3.6, ny);
        c.lineTo(nx, ny + dir * 4.5);
        c.lineTo(nx + 3.6, ny);
        c.closePath();
        c.fill();
        c.strokeStyle = 'rgba(214, 236, 252, 0.38)';
        c.lineWidth = 0.8;
        c.beginPath();
        c.moveTo(nx - 3.6, ny + dir * 0.7);
        c.lineTo(nx, ny + dir * 5.0);
        c.lineTo(nx + 3.6, ny + dir * 0.7);
        c.stroke();
      }
    }

    if (sweep > 0.01 || flash > 0.01) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const ea = clamp(charge * 0.34 + flash * 0.34);
      const eg = c.createRadialGradient(hx, CY, 24, hx, CY, 118);
      eg.addColorStop(0, `rgba(128, 232, 255, ${ea.toFixed(3)})`);
      eg.addColorStop(0.55, `rgba(48, 158, 242, ${(ea * 0.42).toFixed(3)})`);
      eg.addColorStop(1, 'rgba(28, 110, 215, 0)');
      c.fillStyle = eg;
      c.fillRect(BX, BY, BW, BH);

      const frontGlow = bell(0.02, 0.96, sweep) * 0.32;
      if (frontGlow > 0.01) {
        const fg = c.createLinearGradient(frontX - 36, 0, frontX + 24, 0);
        fg.addColorStop(0, 'rgba(72, 188, 255, 0)');
        fg.addColorStop(0.6, `rgba(166, 244, 255, ${frontGlow.toFixed(3)})`);
        fg.addColorStop(1, 'rgba(72, 188, 255, 0)');
        c.fillStyle = fg;
        c.fillRect(BX, BY, BW, BH);
      }
      c.restore();
    }

    c.lineCap = 'round';
    c.lineJoin = 'round';
    for (let i = 0; i < BEZEL_RUNES.length; i++) {
      const br = BEZEL_RUNES[i];
      const lit = sm(br.x - 32, br.x + 12, frontX) * clamp(charge * 1.18 + flash * 0.45);
      const pulse = 0.86 + 0.14 * Math.sin(s * 4.4 + i * 1.05);
      for (const [ry, glyph] of [[BY + 7.6, br.glyphTop], [BY + BH - 7.6, br.glyphBot]]) {
        c.strokeStyle = 'rgba(210, 232, 248, 0.26)';
        c.lineWidth = 1.05;
        strokeRune(c, glyph, br.x, ry + 0.65, 7.2);
        c.strokeStyle = 'rgba(6, 12, 20, 0.82)';
        c.lineWidth = 1.25;
        strokeRune(c, glyph, br.x, ry, 7.2);

        if (lit > 0.02) {
          c.save();
          c.globalCompositeOperation = 'lighter';
          const la = clamp(lit * pulse);
          c.strokeStyle = `rgba(48, 182, 255, ${(0.58 * la).toFixed(3)})`;
          c.lineWidth = 3.8;
          strokeRune(c, glyph, br.x, ry, 7.2);
          c.strokeStyle = `rgba(164, 244, 255, ${(0.92 * la).toFixed(3)})`;
          c.lineWidth = 1.5;
          strokeRune(c, glyph, br.x, ry, 7.2);
          c.strokeStyle = `rgba(255, 255, 255, ${(0.96 * la).toFixed(3)})`;
          c.lineWidth = 0.7;
          strokeRune(c, glyph, br.x, ry, 7.2);
          c.restore();
        }
      }
    }
    c.restore();

    pill(c, BX + 0.75, BY + 0.75, BW - 1.5, BH - 1.5);
    const rimG = c.createLinearGradient(0, BY, 0, BY + BH);
    rimG.addColorStop(0, `rgba(236, 248, 255, ${lerp(0.58, 0.86, charge).toFixed(3)})`);
    rimG.addColorStop(0.5, `rgba(136, 192, 230, ${lerp(0.22, 0.48, charge).toFixed(3)})`);
    rimG.addColorStop(1, `rgba(166, 220, 248, ${lerp(0.32, 0.60, charge).toFixed(3)})`);
    c.strokeStyle = rimG;
    c.lineWidth = 1.3;
    c.stroke();

    for (const rf of SCENE.rimFrost) {
      const tw = Math.pow(Math.max(0, Math.sin(s * 1.7 + rf.ph)), 3);
      if (tw > 0.16) {
        drawStarGlint(c, rf.x, rf.y, rf.r * (0.6 + 0.6 * tw), clamp((0.26 + charge * 0.32 + flash * 0.3) * tw));
      }
    }
  }

  drawAsgardSpires(c, parX, bifrost, charge, flash, s) {
    const cx = TX + 150 + parX;
    const baseY = TY + 98;
    const lit = clamp(0.42 + bifrost * 0.50 + flash * 0.24);

    c.save();
    const aura = c.createRadialGradient(cx, baseY - 26, 4, cx, baseY - 24, 54);
    aura.addColorStop(0, `rgba(255, 220, 138, ${(0.12 + bifrost * 0.26 + flash * 0.12).toFixed(3)})`);
    aura.addColorStop(0.55, `rgba(182, 136, 66, ${(0.05 + bifrost * 0.11).toFixed(3)})`);
    aura.addColorStop(1, 'rgba(90, 74, 42, 0)');
    c.fillStyle = aura;
    c.beginPath();
    c.arc(cx, baseY - 24, 54, 0, TAU);
    c.fill();

    const hallG = c.createLinearGradient(0, baseY - 26, 0, baseY + 2);
    hallG.addColorStop(0, `rgba(202, 158, 84, ${(0.56 * lit).toFixed(3)})`);
    hallG.addColorStop(0.55, `rgba(116, 92, 58, ${(0.42 * lit).toFixed(3)})`);
    hallG.addColorStop(1, 'rgba(30, 44, 62, 0)');
    c.fillStyle = hallG;
    c.beginPath();
    c.moveTo(cx - 34, baseY);
    c.lineTo(cx - 30, baseY - 12);
    c.lineTo(cx - 21, baseY - 12);
    c.lineTo(cx - 19, baseY - 20);
    c.lineTo(cx - 8, baseY - 22);
    c.lineTo(cx - 6, baseY - 28);
    c.lineTo(cx + 6, baseY - 28);
    c.lineTo(cx + 8, baseY - 22);
    c.lineTo(cx + 19, baseY - 20);
    c.lineTo(cx + 21, baseY - 12);
    c.lineTo(cx + 30, baseY - 12);
    c.lineTo(cx + 34, baseY);
    c.closePath();
    c.fill();

    const pipes = [
      [-26, 4.0, 14, 7,  0.62],
      [-20, 4.6, 20, 9,  0.72],
      [-14, 5.2, 27, 11, 0.80],
      [-8.5, 5.8, 36, 12, 0.90],
      [-3.2, 5.6, 44, 10, 0.95],
      [0.4,  6.8, 49, 17, 1.00],
      [5.0,  5.2, 42, 11, 0.92],
      [10.2, 5.4, 32, 12, 0.84],
      [16.2, 4.8, 24, 9,  0.76],
      [22.4, 4.2, 17, 8,  0.68],
      [28.0, 3.4, 12, 6,  0.58],
    ];

    for (const [dx, w, h, tip, br] of pipes) {
      const tx = cx + dx;
      const topY = baseY - h;
      const aTop = clamp(lit * br * 0.92);
      const aMid = clamp(lit * br * 0.66);
      const tg = c.createLinearGradient(tx - w * 0.5, topY - tip, tx + w * 0.5, baseY);
      tg.addColorStop(0, `rgba(255, 240, 192, ${aTop.toFixed(3)})`);
      tg.addColorStop(0.28, `rgba(220, 172, 86, ${aMid.toFixed(3)})`);
      tg.addColorStop(0.68, `rgba(110, 84, 50, ${(aMid * 0.72).toFixed(3)})`);
      tg.addColorStop(1, 'rgba(26, 42, 62, 0)');

      c.fillStyle = tg;
      c.beginPath();
      c.moveTo(tx - w * 0.46, baseY);
      c.lineTo(tx - w * 0.42, topY + 2);
      c.lineTo(tx - w * 0.22, topY);
      c.lineTo(tx, topY - tip);
      c.lineTo(tx + w * 0.22, topY);
      c.lineTo(tx + w * 0.42, topY + 2);
      c.lineTo(tx + w * 0.46, baseY);
      c.closePath();
      c.fill();

      c.strokeStyle = `rgba(255, 246, 212, ${(aTop * 0.52).toFixed(3)})`;
      c.lineWidth = 0.55;
      c.beginPath();
      c.moveTo(tx - w * 0.36, baseY - 12);
      c.lineTo(tx - w * 0.34, topY + 2);
      c.lineTo(tx, topY - tip);
      c.stroke();

      if (flash > 0.06 || charge > 0.2) {
        c.strokeStyle = `rgba(156, 236, 255, ${clamp((flash * 0.5 + charge * 0.18) * br).toFixed(3)})`;
        c.lineWidth = 0.55;
        c.beginPath();
        c.moveTo(tx + w * 0.34, topY + 4);
        c.lineTo(tx, topY - tip);
        c.stroke();
      }
    }

    c.save();
    c.globalCompositeOperation = 'lighter';
    c.strokeStyle = `rgba(255, 224, 146, ${(lit * 0.28).toFixed(3)})`;
    c.lineWidth = 0.85;
    c.beginPath();
    c.moveTo(cx - 21, baseY - 14); c.quadraticCurveTo(cx - 11, baseY - 17, cx - 3, baseY - 15);
    c.moveTo(cx + 3, baseY - 15); c.quadraticCurveTo(cx + 12, baseY - 17, cx + 22, baseY - 14);
    c.stroke();

    for (let i = 0; i < 12; i++) {
      const wx = cx + (i - 5.5) * 4.2;
      const wy = baseY - 9 - (1 - Math.abs(i - 5.5) / 6.2) * 16 + (i % 2) * 2.5;
      const tw = 0.62 + 0.38 * Math.sin(s * 2.1 + i * 1.9);
      c.fillStyle = `rgba(255, 238, 174, ${(lit * tw * 0.54).toFixed(3)})`;
      c.beginPath();
      c.arc(wx, wy, 0.72, 0, TAU);
      c.fill();
    }
    c.restore();

    const veil = c.createLinearGradient(0, baseY - 34, 0, baseY + 2);
    veil.addColorStop(0, 'rgba(32, 62, 92, 0)');
    veil.addColorStop(0.65, `rgba(26, 56, 86, ${lerp(0.32, 0.18, bifrost).toFixed(3)})`);
    veil.addColorStop(1, `rgba(18, 42, 68, ${lerp(0.64, 0.38, bifrost).toFixed(3)})`);
    c.fillStyle = veil;
    c.fillRect(cx - 38, baseY - 34, 76, 36);

    if (bifrost > 0.12) {
      drawStarGlint(c, cx + 0.4, baseY - 66, 4.4 + Math.sin(s * 2.4) * 0.9, bifrost * 0.52, '255,224,142');
    }
    c.restore();
  }

  drawMountainLayer(c, pts, snowDrifts, parX, topCol, midCol, botCol, snowA, rimCol, rimW) {
    const traceRidge = (closeBottom) => {
      c.beginPath();
      if (closeBottom) c.moveTo(TX + pts[0][0] + parX, TY + TH);
      c[closeBottom ? 'lineTo' : 'moveTo'](TX + pts[0][0] + parX, TY + pts[0][1]);
      for (let i = 1; i < pts.length - 1; i++) {
        const x0 = TX + pts[i][0] + parX, y0 = TY + pts[i][1];
        const x1 = TX + pts[i + 1][0] + parX, y1 = TY + pts[i + 1][1];
        c.quadraticCurveTo(x0, y0, (x0 + x1) * 0.5, (y0 + y1) * 0.5);
      }
      const last = pts[pts.length - 1];
      c.lineTo(TX + last[0] + parX, TY + last[1]);
      if (closeBottom) {
        c.lineTo(TX + last[0] + parX, TY + TH);
        c.closePath();
      }
    };

    traceRidge(true);
    const mg = c.createLinearGradient(0, TY + 34, 0, TY + TH - 14);
    mg.addColorStop(0, topCol);
    mg.addColorStop(0.52, midCol);
    mg.addColorStop(1, botCol);
    c.fillStyle = mg;
    c.fill();

    if (snowDrifts.length && snowA > 0.01) {
      c.save();
      c.clip();
      for (const sd of snowDrifts) {
        const sx = TX + sd.sx + parX, sy = TY + sd.sy;
        const rx = Math.max(9, (sd.sx - sd.lx) * 1.15);
        const ry = Math.max(7, (sd.my - sd.sy) * 0.65);

        c.save();
        c.translate(sx - rx * 0.25, sy + ry * 0.35);
        c.rotate(-0.22);
        c.scale(1, ry / rx);
        const sg = c.createRadialGradient(0, -rx * 0.2, rx * 0.05, 0, 0, rx);
        sg.addColorStop(0, `rgba(224, 244, 255, ${(snowA * 0.92).toFixed(3)})`);
        sg.addColorStop(0.52, `rgba(156, 210, 242, ${(snowA * 0.38).toFixed(3)})`);
        sg.addColorStop(1, 'rgba(92, 152, 198, 0)');
        c.fillStyle = sg;
        c.beginPath();
        c.arc(0, 0, rx, 0, TAU);
        c.fill();
        c.restore();

        c.save();
        c.translate(sx + rx * 0.32, sy + ry * 0.55);
        c.scale(1, (ry * 0.9) / (rx * 0.85));
        const shg = c.createRadialGradient(0, 0, 1, 0, 0, rx * 0.85);
        shg.addColorStop(0, 'rgba(4, 9, 18, 0.36)');
        shg.addColorStop(1, 'rgba(4, 9, 18, 0)');
        c.fillStyle = shg;
        c.beginPath();
        c.arc(0, 0, rx * 0.85, 0, TAU);
        c.fill();
        c.restore();
      }

      const baseHaze = c.createLinearGradient(0, TY + 74, 0, TY + 112);
      baseHaze.addColorStop(0, 'rgba(72, 128, 172, 0)');
      baseHaze.addColorStop(1, 'rgba(18, 38, 60, 0.34)');
      c.fillStyle = baseHaze;
      c.fillRect(TX - 20, TY + 74, TW + 40, 42);
      c.restore();
    }

    if (rimW > 0.1) {
      c.save();
      traceRidge(false);
      c.strokeStyle = rimCol;
      c.lineWidth = rimW;
      c.lineCap = 'round';
      c.lineJoin = 'round';
      c.stroke();
      c.restore();
    }
  }

  drawBifrostRuneCircle(c, cx, cy, glow, goldBoost, s) {
    c.save();
    c.translate(cx, cy);
    c.scale(1, 0.30);

    const rOuter = 34, rMid = 26, rInner = 14.5;

    c.strokeStyle = 'rgba(6, 12, 22, 0.65)';
    c.lineWidth = 2.6;
    c.beginPath(); c.arc(0, 0, rOuter, 0, TAU); c.stroke();
    c.strokeStyle = `rgba(170, 214, 240, ${(0.22 + glow * 0.35).toFixed(3)})`;
    c.lineWidth = 1.2;
    c.beginPath(); c.arc(0, 0, rOuter, 0, TAU); c.stroke();
    c.beginPath(); c.arc(0, 0, rMid, 0, TAU); c.stroke();
    c.beginPath(); c.arc(0, 0, rInner, 0, TAU); c.stroke();

    for (let i = 0; i < 8; i++) {
      const a = (i * Math.PI) / 4;
      const ca = Math.cos(a), sa = Math.sin(a);
      c.beginPath();
      c.moveTo(ca * rInner, sa * rInner);
      c.lineTo(ca * rOuter, sa * rOuter);
      c.stroke();
      c.beginPath();
      c.arc(ca * rMid, sa * rMid, 2.2, 0, TAU);
      c.stroke();
    }

    if (glow > 0.03) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const pulse = 0.86 + 0.14 * Math.sin(s * 5.2 + cx * 0.03);
      const ga = clamp(glow * pulse);

      const rg = c.createRadialGradient(0, 0, 2, 0, 0, rOuter + 10);
      rg.addColorStop(0, `rgba(255, 244, 198, ${(0.42 * ga * (0.4 + goldBoost * 0.6)).toFixed(3)})`);
      rg.addColorStop(0.45, `rgba(92, 226, 255, ${(0.44 * ga).toFixed(3)})`);
      rg.addColorStop(0.85, `rgba(48, 152, 255, ${(0.18 * ga).toFixed(3)})`);
      rg.addColorStop(1, 'rgba(30, 110, 220, 0)');
      c.fillStyle = rg;
      c.beginPath();
      c.arc(0, 0, rOuter + 10, 0, TAU);
      c.fill();

      const strokeBifrostPattern = (lw, col) => {
        c.strokeStyle = col;
        c.lineWidth = lw;
        c.beginPath(); c.arc(0, 0, rOuter, 0, TAU); c.stroke();
        c.beginPath(); c.arc(0, 0, rMid, 0, TAU); c.stroke();
        c.beginPath(); c.arc(0, 0, rInner, 0, TAU); c.stroke();
        for (let i = 0; i < 8; i++) {
          const a = (i * Math.PI) / 4;
          c.beginPath();
          c.moveTo(Math.cos(a) * rInner, Math.sin(a) * rInner);
          c.lineTo(Math.cos(a) * rOuter, Math.sin(a) * rOuter);
          c.stroke();
        }
        for (let i = 0; i < 6; i++) {
          const a = (i * TAU) / 6 + 0.25;
          strokeRune(c, RUNES[i % RUNES.length], Math.cos(a) * 20.5, Math.sin(a) * 20.5, 6.2);
        }
      };

      strokeBifrostPattern(4.6, `rgba(54, 188, 255, ${(0.48 * ga).toFixed(3)})`);
      if (goldBoost > 0.05) {
        strokeBifrostPattern(2.8, `rgba(255, 214, 108, ${(0.62 * ga * goldBoost).toFixed(3)})`);
      }
      strokeBifrostPattern(1.6, `rgba(218, 250, 255, ${(0.92 * ga).toFixed(3)})`);
      c.restore();
    }
    c.restore();
  }

  drawBifrostBridge(c, bridgeFrontX, bifrostAmt, flash, s) {
    const x0 = TX + 8, x1 = TX + TW - 8, bw = x1 - x0;
    const deckTop = BRIDGE_Y - 7.5, deckBot = BRIDGE_Y + 4.5, slabBot = BRIDGE_Y + 10.0;

    const dormG = c.createLinearGradient(0, deckTop, 0, slabBot);
    dormG.addColorStop(0, '#2c4154');
    dormG.addColorStop(0.55, '#1a2b3b');
    dormG.addColorStop(0.66, '#0f1c29');
    dormG.addColorStop(1, '#08111a');
    c.fillStyle = dormG;
    c.fillRect(x0, deckTop, bw, slabBot - deckTop);

    c.save();
    c.beginPath();
    c.rect(x0, deckTop, bw, slabBot - deckTop);
    c.clip();
    for (const f of SCENE.bridgeFacets) {
      const fx0 = lerp(x0, x1, f.u0), fx1 = lerp(x0, x1, f.u1);
      c.fillStyle = f.i % 2 === 0 ? 'rgba(182, 224, 248, 0.08)' : 'rgba(92, 148, 194, 0.04)';
      c.beginPath();
      c.moveTo(fx0, deckTop);
      c.lineTo(fx1, deckTop);
      c.lineTo(fx1 + f.slant, deckBot);
      c.lineTo(fx0 + f.slant, deckBot);
      c.closePath();
      c.fill();
      c.strokeStyle = 'rgba(186, 230, 255, 0.16)';
      c.lineWidth = 0.65;
      c.stroke();
    }
    c.restore();

    if (bifrostAmt > 0.01 && bridgeFrontX > x0 + 2) {
      const litW = clamp((bridgeFrontX - x0) / bw) * bw;

      c.save();
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 7; i++) {
        const bx = lerp(x0 + 20, x1 - 20, i / 6);
        if (bx > bridgeFrontX + 20) continue;
        const localVis = sm(bx - 18, bx + 22, bridgeFrontX) * bifrostAmt;
        const [r, g, b] = BIFROST_SPECTRUM[i];
        const rg = c.createRadialGradient(bx, deckTop + 1, 2, bx, deckTop - 2, 32);
        rg.addColorStop(0, `rgba(${r},${g},${b},${(0.26 * localVis).toFixed(3)})`);
        rg.addColorStop(0.5, `rgba(${r},${g},${b},${(0.09 * localVis).toFixed(3)})`);
        rg.addColorStop(1, `rgba(${r},${g},${b},0)`);
        c.fillStyle = rg;
        c.beginPath();
        c.arc(bx, deckTop - 2, 32, 0, TAU);
        c.fill();
      }
      c.restore();

      c.save();
      c.beginPath();
      c.rect(x0, deckTop - 0.5, litW, slabBot - deckTop + 1);
      c.clip();

      const deckSpec = c.createLinearGradient(x0, deckTop, x1, deckBot + 4);
      const specStops = [
        [0.00, [224, 34, 78]],
        [0.16, [246, 118, 28]],
        [0.32, [248, 206, 46]],
        [0.49, [26, 212, 134]],
        [0.66, [24, 214, 248]],
        [0.83, [54, 112, 246]],
        [1.00, [152, 68, 246]],
      ];
      for (const [stop, [r, g, b]] of specStops) {
        deckSpec.addColorStop(stop, `rgba(${r},${g},${b},${(0.92 * bifrostAmt).toFixed(3)})`);
      }
      c.fillStyle = deckSpec;
      c.fillRect(x0, deckTop, litW, deckBot - deckTop);

      const laneH = (deckBot - deckTop) / 7;
      for (let k = 0; k < 7; k++) {
        const [r, g, b] = BIFROST_SPECTRUM[k];
        const ly = deckTop + k * laneH;
        const pulse = 0.78 + 0.22 * Math.sin(s * 3.4 - k * 0.75);
        c.fillStyle = `rgba(${r},${g},${b},${(0.42 * bifrostAmt * pulse).toFixed(3)})`;
        c.fillRect(x0, ly, litW, laneH + 0.4);
      }

      for (const f of SCENE.bridgeFacets) {
        const fx0 = lerp(x0, x1, f.u0), fx1 = lerp(x0, x1, f.u1);
        if (fx0 > bridgeFrontX + 8) continue;
        const localLit = sm(fx0 - 12, fx0 + 18, bridgeFrontX) * bifrostAmt;
        const specIdx = Math.min(6, Math.floor(((f.u0 + f.u1) * 0.5) * 7));
        const [r, g, b] = BIFROST_SPECTRUM[specIdx];
        const shimmer = 0.28 + 0.72 * Math.pow(Math.max(0, Math.sin(s * 3.2 - f.i * 0.48 + f.ph)), 2);

        c.beginPath();
        c.moveTo(fx0, deckTop);
        c.lineTo(fx1, deckTop);
        c.lineTo(fx1 + f.slant, deckBot);
        c.lineTo(fx0 + f.slant, deckBot);
        c.closePath();

        const fg = c.createLinearGradient(fx0, deckTop, fx1 + f.slant, deckBot);
        if (f.i % 2 === 0) {
          fg.addColorStop(0, `rgba(255, 255, 255, ${(0.34 * shimmer * localLit).toFixed(3)})`);
          fg.addColorStop(0.55, `rgba(${r},${g},${b},${(0.18 * localLit).toFixed(3)})`);
          fg.addColorStop(1, `rgba(10, 18, 34, ${(0.20 * localLit).toFixed(3)})`);
        } else {
          fg.addColorStop(0, `rgba(12, 20, 38, ${(0.18 * localLit).toFixed(3)})`);
          fg.addColorStop(0.45, `rgba(255, 255, 255, ${(0.22 * shimmer * localLit).toFixed(3)})`);
          fg.addColorStop(1, `rgba(${r},${g},${b},${(0.22 * localLit).toFixed(3)})`);
        }
        c.fillStyle = fg;
        c.fill();

        c.strokeStyle = `rgba(255, 255, 255, ${(0.36 * (0.35 + shimmer * 0.65) * localLit).toFixed(3)})`;
        c.lineWidth = 0.65;
        c.stroke();

        const ug = c.createLinearGradient(fx0, deckBot, fx0, slabBot);
        ug.addColorStop(0, `rgba(${Math.round(r * 0.85)},${Math.round(g * 0.85)},${Math.round(b * 0.92)},${(0.92 * localLit).toFixed(3)})`);
        ug.addColorStop(1, `rgba(${Math.round(r * 0.28)},${Math.round(g * 0.28)},${Math.round(b * 0.42)},${(0.75 * localLit).toFixed(3)})`);
        c.fillStyle = ug;
        c.beginPath();
        c.moveTo(fx0 + f.slant, deckBot);
        c.lineTo(fx1 + f.slant, deckBot);
        c.lineTo(fx1 + f.slant - 1.5, slabBot);
        c.lineTo(fx0 + f.slant - 1.5, slabBot);
        c.closePath();
        c.fill();
        c.strokeStyle = `rgba(255, 255, 255, ${(0.20 * localLit).toFixed(3)})`;
        c.lineWidth = 0.55;
        c.stroke();
      }

      const deckGlaze = c.createLinearGradient(0, deckTop, 0, deckBot);
      deckGlaze.addColorStop(0, `rgba(255, 255, 255, ${(0.26 * bifrostAmt).toFixed(3)})`);
      deckGlaze.addColorStop(0.28, `rgba(255, 255, 255, ${(0.06 * bifrostAmt).toFixed(3)})`);
      deckGlaze.addColorStop(1, 'rgba(0, 0, 0, 0.12)');
      c.fillStyle = deckGlaze;
      c.fillRect(x0, deckTop, litW, deckBot - deckTop);
      c.restore();

      c.save();
      c.globalCompositeOperation = 'lighter';
      const waveVis = bell(0.18, 0.86, clamp((bridgeFrontX - x0) / bw)) * bifrostAmt;
      if (waveVis > 0.02) {
        const wf = c.createRadialGradient(bridgeFrontX, BRIDGE_Y, 1, bridgeFrontX, BRIDGE_Y, 24);
        wf.addColorStop(0, `rgba(255, 255, 255, ${(0.88 * waveVis).toFixed(3)})`);
        wf.addColorStop(0.35, `rgba(148, 240, 255, ${(0.56 * waveVis).toFixed(3)})`);
        wf.addColorStop(0.7, `rgba(255, 212, 118, ${(0.24 * waveVis).toFixed(3)})`);
        wf.addColorStop(1, 'rgba(92, 180, 255, 0)');
        c.fillStyle = wf;
        c.beginPath();
        c.arc(bridgeFrontX, BRIDGE_Y, 24, 0, TAU);
        c.fill();
      }

      for (const f of SCENE.bridgeFacets) {
        if (!f.sparkle) continue;
        const sx = lerp(x0, x1, (f.u0 + f.u1) * 0.5);
        if (sx > bridgeFrontX - 4) continue;
        const tw = Math.pow(Math.max(0, Math.sin(s * 2.8 + f.ph * 2.1)), 4);
        if (tw > 0.28) {
          const specIdx = Math.min(6, Math.floor(((f.u0 + f.u1) * 0.5) * 7));
          const [r, g, b] = BIFROST_SPECTRUM[specIdx];
          drawStarGlint(c, sx, deckTop + 2.5 + (f.i % 3) * 3, 2.2 + tw * 2.8, tw * bifrostAmt * 0.72, `${r},${g},${b}`);
        }
      }
      c.restore();

      c.save();
      c.globalCompositeOperation = 'lighter';
      for (let i = 0; i < 16; i++) {
        const u = i / 15;
        const rx = lerp(x0 + 10, x1 - 10, u);
        if (rx > bridgeFrontX) continue;
        const [r, g, b] = BIFROST_SPECTRUM[Math.min(6, Math.floor(u * 7))];
        const rip = 0.6 + 0.4 * Math.sin(s * 4.5 + i * 1.4);
        const rw = 12 + Math.sin(s * 2.8 + i) * 4;
        const ry = slabBot + 2 + (i % 3) * 2.1;
        c.fillStyle = `rgba(${r},${g},${b},${(0.32 * bifrostAmt * rip).toFixed(3)})`;
        c.fillRect(rx - rw * 0.5, ry, rw, 1.4);
      }
      c.restore();
    }

    c.strokeStyle = `rgba(222, 246, 255, ${lerp(0.32, 0.82, bifrostAmt + flash * 0.3).toFixed(3)})`;
    c.lineWidth = 1.05;
    c.beginPath();
    c.moveTo(x0, deckTop + 0.5);
    c.lineTo(x1, deckTop + 0.5);
    c.stroke();

    c.strokeStyle = `rgba(176, 232, 255, ${lerp(0.18, 0.62, bifrostAmt).toFixed(3)})`;
    c.lineWidth = 0.85;
    c.beginPath();
    c.moveTo(x0, deckBot + 0.5);
    c.lineTo(x1, deckBot + 0.5);
    c.stroke();
  }

  drawWindow(c, q, bridgeFrontX, bifrostAmt, hx, hy, charge, stormMid, flash, s, boltStep) {
    c.save();
    pill(c, TX, TY, TW, TH);
    c.clip();

    const skyMix = ease.inOutCubic(q);

    const sky = c.createLinearGradient(0, TY, 0, TY + TH);
    sky.addColorStop(0, mixRGB([11, 21, 35], [6, 17, 36], skyMix));
    sky.addColorStop(0.45, mixRGB([23, 41, 60], [12, 46, 78], skyMix));
    sky.addColorStop(0.78, mixRGB([36, 58, 78], [22, 74, 108], skyMix));
    sky.addColorStop(1, mixRGB([14, 24, 36], [8, 28, 48], skyMix));
    c.fillStyle = sky;
    c.fillRect(TX, TY, TW, TH);

    const starVis = clamp(1 - skyMix * 0.72 - flash * 0.9);
    if (starVis > 0.04) {
      for (const st of SCENE.stars) {
        const tw = 0.5 + 0.5 * Math.sin(s * 1.8 + st.ph);
        c.fillStyle = `rgba(218, 238, 255, ${(0.42 * starVis * tw).toFixed(3)})`;
        c.beginPath();
        c.arc(st.x, st.y, st.r, 0, TAU);
        c.fill();
      }
    }

    if (flash > 0.015) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const fg = c.createRadialGradient(this.strikeX, TY + 18, 6, this.strikeX, TY + 42, 185);
      fg.addColorStop(0, `rgba(218, 250, 255, ${(0.68 * flash).toFixed(3)})`);
      fg.addColorStop(0.42, `rgba(76, 194, 255, ${(0.32 * flash).toFixed(3)})`);
      fg.addColorStop(1, 'rgba(20, 92, 188, 0)');
      c.fillStyle = fg;
      c.fillRect(TX, TY, TW, TH);
      c.restore();
    }

    const aurora = sm(0.48, 0.96, q);
    if (aurora > 0.01) {
      c.save();
      c.globalCompositeOperation = 'screen';
      const ax0 = TX + 12 + Math.sin(s * 0.42) * 10;
      const ag = c.createLinearGradient(ax0, TY + 16, ax0 + TW - 24, TY + 84);
      const aa = aurora * (0.42 + 0.08 * Math.sin(s * 1.3));
      ag.addColorStop(0, 'rgba(46, 200, 255, 0)');
      ag.addColorStop(0.18, `rgba(54, 234, 230, ${(aa * 1.0).toFixed(3)})`);
      ag.addColorStop(0.42, `rgba(154, 114, 255, ${(aa * 0.88).toFixed(3)})`);
      ag.addColorStop(0.62, `rgba(62, 242, 188, ${(aa * 0.94).toFixed(3)})`);
      ag.addColorStop(0.82, `rgba(255, 204, 122, ${(aa * 0.64).toFixed(3)})`);
      ag.addColorStop(1, 'rgba(64, 198, 255, 0)');

      for (let band = 0; band < 2; band++) {
        c.fillStyle = ag;
        c.globalAlpha = band === 0 ? 0.82 : 0.44;
        c.beginPath();
        c.moveTo(TX, TY + 96);
        for (let i = 0; i <= 20; i++) {
          const u = i / 20;
          const ux = TX + u * TW;
          const arch = Math.sin(u * Math.PI) * (band === 0 ? 28 : 40);
          const wave = Math.sin(s * (1.1 + band * 0.4) + u * 8.2 + band * 2.3) * 4.5;
          c.lineTo(ux, TY + 66 - arch + wave);
        }
        c.lineTo(TX + TW, TY + 96);
        c.closePath();
        c.fill();
      }
      c.restore();
    }

    const drawCloudPuff = (x, y, rx, ry, inner, mid, outer) => {
      c.save();
      c.translate(x, y);
      c.scale(1, ry / rx);
      const g = c.createRadialGradient(0, -rx * 0.14, rx * 0.06, 0, 0, rx);
      g.addColorStop(0, inner);
      g.addColorStop(0.55, mid);
      g.addColorStop(1, outer);
      c.fillStyle = g;
      c.beginPath();
      c.arc(0, 0, rx, 0, TAU);
      c.fill();
      c.restore();
    };

    for (const cl of SCENE.clouds) {
      const wind = cl.sp * (1 + stormMid * 2.8 + charge * 0.55);
      const cx = TX - 56 + (((cl.x - TX + s * wind) % (TW + 112)) + (TW + 112)) % (TW + 112);
      const cy = cl.y;
      const darkA = lerp(0.58, 0.78, skyMix);
      if (cl.layer === 0) {
        drawCloudPuff(cx, cy, cl.rx, cl.ry, `rgba(9,17,29,${darkA.toFixed(2)})`, `rgba(16,29,46,${(darkA * 0.54).toFixed(2)})`, 'rgba(16,29,46,0)');
        drawCloudPuff(cx - cl.rx * 0.34, cy + 2, cl.rx * 0.64, cl.ry * 0.78, `rgba(12,22,36,${(darkA * 0.78).toFixed(2)})`, `rgba(18,32,50,${(darkA * 0.36).toFixed(2)})`, 'rgba(18,32,50,0)');
      } else {
        drawCloudPuff(cx, cy - 2, cl.rx * 0.94, cl.ry * 0.92, `rgba(24,40,58,${(darkA * 0.82).toFixed(2)})`, `rgba(20,35,54,${(darkA * 0.40).toFixed(2)})`, 'rgba(20,35,54,0)');
        drawCloudPuff(cx + cl.rx * 0.32, cy + 3, cl.rx * 0.60, cl.ry * 0.74, `rgba(14,25,40,${(darkA * 0.74).toFixed(2)})`, `rgba(14,25,40,${(darkA * 0.30).toFixed(2)})`, 'rgba(14,25,40,0)');
      }

      const prox = Math.exp(-Math.pow((cx - this.strikeX) / 86, 2));
      const rimA = clamp(charge * 0.24 + flash * (0.28 + 0.58 * prox) + stormMid * 0.22);
      if (rimA > 0.025) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        drawCloudPuff(
          cx, cy + cl.ry * 0.36, cl.rx * 0.80, cl.ry * 0.54,
          `rgba(186, 244, 255, ${(rimA * 0.52).toFixed(3)})`,
          `rgba(68, 184, 255, ${(rimA * 0.22).toFixed(3)})`,
          'rgba(40, 130, 225, 0)'
        );
        c.restore();
      }
    }

    const parFar = (hx - 180) * -0.032;
    const parAsg = (hx - 180) * -0.045;
    const parMid = (hx - 180) * -0.068;
    const parFore = (hx - 180) * -0.095;

    this.drawMountainLayer(
      c, SCENE.farRidge, SCENE.farSnow, parFar,
      mixRGB([46, 68, 92], [30, 74, 108], skyMix),
      mixRGB([26, 42, 62], [16, 44, 72], skyMix),
      mixRGB([14, 24, 38], [9, 24, 44], skyMix),
      lerp(0.22, 0.34, charge) + flash * 0.22,
      `rgba(164, 222, 255, ${clamp(0.05 + aurora * 0.14 + flash * 0.18).toFixed(3)})`,
      0.9
    );

    const mist1 = c.createLinearGradient(0, TY + 60, 0, TY + 104);
    mist1.addColorStop(0, 'rgba(116, 178, 220, 0)');
    mist1.addColorStop(0.55, `rgba(134, 198, 238, ${lerp(0.13, 0.24, charge).toFixed(3)})`);
    mist1.addColorStop(1, 'rgba(24, 48, 76, 0)');
    c.fillStyle = mist1;
    c.fillRect(TX, TY + 60, TW, 46);

    this.drawAsgardSpires(c, parAsg, bifrostAmt, charge, flash, s);

    for (const m of SCENE.mists) {
      if (m.band !== 0) continue;
      const mx = TX - 42 + (((m.x - TX + s * m.sp) % (TW + 84)) + (TW + 84)) % (TW + 84);
      drawCloudPuff(
        mx, m.y, m.rx, m.ry,
        `rgba(156, 212, 246, ${lerp(0.10, 0.20, charge).toFixed(3)})`,
        `rgba(96, 168, 214, ${lerp(0.05, 0.11, charge).toFixed(3)})`,
        'rgba(60, 120, 170, 0)'
      );
    }

    const midTop = mixRGB([26, 42, 60], [16, 42, 68], skyMix);
    const midMid = mixRGB([14, 25, 39], [9, 24, 44], skyMix);
    const midBot = '#08101a';
    const midSnow = lerp(0.16, 0.28, charge) + flash * 0.18;
    const midRim = `rgba(148, 214, 252, ${clamp(0.07 + charge * 0.14 + flash * 0.24).toFixed(3)})`;
    this.drawMountainLayer(c, SCENE.midLeft, SCENE.midLeftSnow, parMid, midTop, midMid, midBot, midSnow, midRim, 1.3);
    this.drawMountainLayer(c, SCENE.midRight, SCENE.midRightSnow, parMid, midTop, midMid, midBot, midSnow, midRim, 1.3);

    for (const m of SCENE.mists) {
      if (m.band !== 1) continue;
      const mx = TX - 42 + (((m.x - TX - s * m.sp * 0.8) % (TW + 84)) + (TW + 84)) % (TW + 84);
      drawCloudPuff(
        mx, m.y + 8, m.rx * 0.9, m.ry * 0.85,
        `rgba(140, 206, 244, ${lerp(0.08, 0.18, charge).toFixed(3)})`,
        `rgba(72, 152, 204, ${lerp(0.03, 0.08, charge).toFixed(3)})`,
        'rgba(40, 100, 160, 0)'
      );
    }

    const waterY = TY + 96;
    const waterG = c.createLinearGradient(0, waterY, 0, TY + TH);
    waterG.addColorStop(0, mixRGB([12, 23, 36], [10, 32, 54], skyMix));
    waterG.addColorStop(0.55, mixRGB([8, 16, 26], [6, 22, 40], skyMix));
    waterG.addColorStop(1, '#040a12');
    c.fillStyle = waterG;
    c.fillRect(TX, waterY, TW, TY + TH - waterY);

    c.save();
    c.globalCompositeOperation = 'lighter';
    const asgX = TX + 150 + parAsg;
    for (let i = 0; i < 6; i++) {
      const ry = waterY + 2 + i * 2.6;
      const rw = 26 - i * 2.5 + Math.sin(s * 3.1 + i * 1.6) * 4;
      const ra = (0.10 + bifrostAmt * 0.16) * (1 - i / 7);
      c.fillStyle = `rgba(255, 222, 134, ${ra.toFixed(3)})`;
      c.fillRect(asgX - rw * 0.5 + Math.sin(s * 2.4 + i) * 2, ry, rw, 1.1);
    }
    c.restore();

    this.drawMountainLayer(c, SCENE.foreLeft, [], parFore, '#14202e', '#0c1520', '#060b12', 0, `rgba(148, 210, 244, ${(0.12 + flash * 0.22).toFixed(3)})`, 0.7);
    this.drawMountainLayer(c, SCENE.foreRight, [], parFore, '#14202e', '#0c1520', '#060b12', 0, `rgba(148, 210, 244, ${(0.12 + flash * 0.22).toFixed(3)})`, 0.7);

    this.drawBifrostBridge(c, bridgeFrontX, bifrostAmt, flash, s);

    const leftPadGlow = clamp(
      0.18 * (1 - q) + bell(0.02, 0.34, q) * 1.05 + flash * (this.strikeX < 140 ? 0.65 : 0.08) + bifrostAmt * 0.18
    );
    const rightPadGlow = clamp(sm(0.70, 0.92, q) * 0.78 + Math.exp(-this.impactAge / 280) * 0.78);
    const rightGold = clamp(sm(0.72, 0.96, q) * 0.85 + Math.exp(-this.impactAge / 240) * 0.7);
    this.drawBifrostRuneCircle(c, KX0, BRIDGE_Y, leftPadGlow, bell(0.05, 0.32, q) * 0.5, s);
    this.drawBifrostRuneCircle(c, KX1, BRIDGE_Y, rightPadGlow, rightGold, s);

    const snowVis = clamp(1 - stormMid * 0.82);
    if (snowVis > 0.02) {
      for (const fl of SCENE.snow) {
        const y = TY + ((fl.y + s * fl.sp) % (TH - 12));
        const x = TX + (((fl.x + Math.sin(s * 1.3 + fl.sw) * 8 + s * (charge * 10)) % TW) + TW) % TW;
        c.fillStyle = `rgba(224, 244, 255, ${(fl.a * snowVis).toFixed(3)})`;
        c.beginPath();
        c.arc(x, y, fl.r, 0, TAU);
        c.fill();
      }
    }

    const rainVis = clamp(stormMid * 1.2 + charge * 0.24);
    if (rainVis > 0.02) {
      c.save();
      c.lineCap = 'round';
      for (const rn of SCENE.rain) {
        const prog = (rn.y + s * rn.sp) % (TH + 36);
        const ry = TY - 18 + prog;
        const rx = TX + (((rn.x - prog * 0.44) % (TW + 70)) + (TW + 70)) % (TW + 70) - 28;
        c.strokeStyle = `rgba(186, 236, 255, ${(rn.a * rainVis).toFixed(3)})`;
        c.lineWidth = 0.85;
        c.beginPath();
        c.moveTo(rx, ry);
        c.lineTo(rx - rn.len * 0.44, ry + rn.len);
        c.stroke();
      }
      c.restore();
    }

    const act2 = bell(0.24, 0.82, q);
    if (act2 > 0.04) {
      const tailDir = -this.dirSmooth;
      const tailX = clamp(hx + tailDir * 88, TX + 14, TX + TW - 14);
      const tailY = hy + 14 + (h1(boltStep * 4.7) - 0.5) * 16;
      const wakeBolt1 = buildLightning(hx + tailDir * 14, hy + 2, tailX, tailY, 15, 4, boltStep * 6.1 + 1.3);
      drawLightningBolts(c, wakeBolt1, act2 * 1.05, 1.02);

      const wakeBolt2 = buildLightning(
        hx + tailDir * 10, hy - 8,
        clamp(hx + tailDir * 68, TX + 18, TX + TW - 18), BRIDGE_Y - 2,
        13, 3, boltStep * 8.9 + 3.7
      );
      drawLightningBolts(c, wakeBolt2, act2 * 0.82, 0.78);

      c.save();
      c.globalCompositeOperation = 'lighter';
      for (const sp of SCENE.wakeSparks) {
        const phase = (sp.u + s * 2.1) % 1;
        const sx = hx + tailDir * (14 + phase * sp.dist);
        const sy = hy + sp.spreadY * phase + Math.sin(s * 12 + sp.ph) * 5;
        const sa = Math.sin(phase * Math.PI) * act2;
        if (sa <= 0.03) continue;
        c.fillStyle = sp.warm
          ? `rgba(255, 232, 166, ${(0.88 * sa).toFixed(3)})`
          : `rgba(156, 242, 255, ${(0.92 * sa).toFixed(3)})`;
        c.beginPath();
        c.arc(sx, sy, sp.sz * (1 - phase * 0.4), 0, TAU);
        c.fill();
      }
      c.restore();

      if (h1(boltStep * 2.9) > 0.34) {
        const farX = lerp(TX + 44, TX + TW - 44, h1(boltStep * 5.1));
        const farBolt = buildLightning(farX + 14, TY - 2, farX - 8, TY + 84, 14, 3, boltStep * 9.7 + 2.1);
        drawLightningBolts(c, farBolt, act2 * 0.62, 0.68);
      }
    }

    const onIdle = sm(0.86, 1, q);
    if (onIdle > 0.03) {
      const idleStep = Math.floor(s * 8.5);
      const whisper = Math.pow(Math.max(0, Math.sin(s * 4.8 + h1(idleStep) * 3.4)), 2);
      if (whisper > 0.16) {
        const targetX = KX1 - 44 - h1(idleStep * 3.3) * 46;
        const arc = buildLightning(hx - 24, hy + 10, targetX, BRIDGE_Y - 2, 10, 3, idleStep * 5.7 + 1.9);
        drawLightningBolts(c, arc, onIdle * whisper * 0.62, 0.56);
      }
    }

    const gloss = c.createLinearGradient(0, TY + 4, 0, TY + 25);
    gloss.addColorStop(0, `rgba(226, 246, 255, ${lerp(0.16, 0.28, charge).toFixed(3)})`);
    gloss.addColorStop(1, 'rgba(226, 246, 255, 0)');
    c.fillStyle = gloss;
    pill(c, TX + 22, TY + 5, TW - 44, 19);
    c.fill();

    c.shadowColor = 'rgba(0, 4, 12, 0.78)';
    c.shadowBlur = 13;
    pill(c, TX - 6, TY - 6, TW + 12, TH + 12);
    c.lineWidth = 12;
    c.strokeStyle = '#000';
    c.stroke();
    c.restore();

    pill(c, TX + 0.6, TY + 0.6, TW - 1.2, TH - 1.2);
    c.strokeStyle = 'rgba(4, 9, 16, 0.70)';
    c.lineWidth = 1.4;
    c.stroke();
    pill(c, TX + 1.4, TY + 1.4, TW - 2.8, TH - 2.8);
    const lipG = c.createLinearGradient(0, TY, 0, TY + TH);
    lipG.addColorStop(0, 'rgba(255,255,255,0)');
    lipG.addColorStop(0.84, 'rgba(255,255,255,0)');
    lipG.addColorStop(1, `rgba(176, 232, 255, ${lerp(0.16, 0.42, charge).toFixed(3)})`);
    c.strokeStyle = lipG;
    c.lineWidth = 1.1;
    c.stroke();
  }

  drawFrontUruEngraving(c, wHalf, hHalf, glow) {
    const iw = wHalf - 3.0, ih = hHalf - 2.4;

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';

    const traceBorder = (rx, ry, ch) => {
      c.beginPath();
      c.moveTo(-rx + ch, -ry);
      c.lineTo(rx - ch, -ry);
      c.lineTo(rx, -ry + ch);
      c.lineTo(rx, ry - ch);
      c.lineTo(rx - ch, ry);
      c.lineTo(-rx + ch, ry);
      c.lineTo(-rx, ry - ch);
      c.lineTo(-rx, -ry + ch);
      c.closePath();
    };

    traceBorder(iw, ih, 2.8);
    c.strokeStyle = 'rgba(6, 10, 16, 0.82)';
    c.lineWidth = 1.5;
    c.stroke();
    traceBorder(iw - 0.8, ih - 0.8, 2.4);
    c.strokeStyle = 'rgba(220, 236, 252, 0.34)';
    c.lineWidth = 0.7;
    c.stroke();

    const drawSideKnot = (sideSign) => {
      const bx = sideSign * (iw - 4.4);
      for (const phase of [0, Math.PI]) {
        c.beginPath();
        for (let i = 0; i <= 12; i++) {
          const u = i / 12;
          const yy = lerp(-ih + 2.8, ih - 2.8, u);
          const xx = bx + Math.sin(u * TAU * 1.5 + phase) * 2.1;
          c[i ? 'lineTo' : 'moveTo'](xx, yy);
        }
        c.stroke();
      }
      c.beginPath();
      c.moveTo(sideSign * (iw - 8.2), -5.2);
      c.lineTo(sideSign * (iw - 11.4), 0);
      c.lineTo(sideSign * (iw - 8.2), 5.2);
      c.stroke();
    };

    c.strokeStyle = 'rgba(8, 12, 18, 0.78)';
    c.lineWidth = 1.35;
    drawSideKnot(-1);
    drawSideKnot(1);
    c.strokeStyle = 'rgba(208, 228, 246, 0.38)';
    c.lineWidth = 0.75;
    drawSideKnot(-1);
    drawSideKnot(1);

    const D = 6.2, RA = 9.0;
    const angles = [Math.PI / 2, -Math.PI / 6, (-5 * Math.PI) / 6];
    const startA = -3.025, endA = -0.116;

    const strokeTriq = (lw, col, dy = 0) => {
      c.lineWidth = lw;
      c.strokeStyle = col;
      for (const rot of angles) {
        c.save();
        c.translate(0, dy);
        c.rotate(rot - Math.PI / 2);
        c.beginPath();
        c.arc(0, D, RA, startA, endA);
        c.stroke();
        c.restore();
      }
    };

    c.strokeStyle = 'rgba(6, 10, 16, 0.74)';
    c.lineWidth = 2.6;
    c.beginPath(); c.arc(0, 0.4, 5.9, 0, TAU); c.stroke();
    c.strokeStyle = '#7e93a6';
    c.lineWidth = 1.4;
    c.beginPath(); c.arc(0, 0, 5.9, 0, TAU); c.stroke();

    strokeTriq(3.2, 'rgba(6, 10, 16, 0.84)', 0.65);
    strokeTriq(2.1, '#586c7e', 0);
    strokeTriq(1.3, '#a4bacd', -0.18);
    strokeTriq(0.65, 'rgba(234, 246, 255, 0.72)', -0.36);

    if (glow > 0.02) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      for (const [lw, col] of [
        [3.6, `rgba(48, 180, 255, ${(0.52 * glow).toFixed(3)})`],
        [1.5, `rgba(156, 242, 255, ${(0.92 * glow).toFixed(3)})`],
        [0.65, `rgba(255, 255, 255, ${(0.98 * glow).toFixed(3)})`],
      ]) {
        strokeTriq(lw, col, 0);
        c.strokeStyle = col;
        c.lineWidth = lw * 0.72;
        traceBorder(iw, ih, 2.8);
        c.stroke();
        drawSideKnot(-1);
        drawSideKnot(1);
      }
      c.restore();
    }
    c.restore();
  }

  drawSideCheekDetail(c, wHalf, hHalf, glow) {
    const iw = wHalf - 2.8, ih = hHalf - 2.8;
    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    c.strokeStyle = 'rgba(6, 10, 16, 0.72)';
    c.lineWidth = 1.3;
    c.strokeRect(-iw, -ih, iw * 2, ih * 2);
    c.strokeStyle = 'rgba(218, 236, 252, 0.34)';
    c.lineWidth = 0.7;
    c.strokeRect(-iw + 0.8, -ih + 0.8, (iw - 0.8) * 2, (ih - 0.8) * 2);

    c.strokeStyle = 'rgba(8, 12, 18, 0.76)';
    c.lineWidth = 1.4;
    strokeRune(c, RUNES[4], 0, 0, ih * 1.15);

    if (glow > 0.03) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = `rgba(56, 186, 255, ${(0.55 * glow).toFixed(3)})`;
      c.lineWidth = 3.0;
      strokeRune(c, RUNES[4], 0, 0, ih * 1.15);
      c.strokeStyle = `rgba(210, 248, 255, ${(0.92 * glow).toFixed(3)})`;
      c.lineWidth = 1.05;
      strokeRune(c, RUNES[4], 0, 0, ih * 1.15);
      c.restore();
    }
    c.restore();
  }

  drawMjolnir3D(c, hx, hy, lift, pitch, yaw, roll, charge, stormMid, flash, bifrostAmt, s, boltStep, strapLag) {
    const rot = makeRotMatrix(pitch, yaw, roll);
    const { verts, faces, HY, ix, iy, iyEnd, izEnd } = MJOLNIR_MESH;

    const groundAlpha = clamp(1 - lift / 36);
    if (groundAlpha > 0.02) {
      c.save();
      const sy = BRIDGE_Y + 1;
      const shW = lerp(39, 50, lift / 36);
      const shH = lerp(8.5, 12, lift / 36);
      const sg = c.createRadialGradient(hx, sy, 3, hx, sy, shW);
      sg.addColorStop(0, `rgba(2, 5, 12, ${(0.82 * groundAlpha).toFixed(3)})`);
      sg.addColorStop(0.55, `rgba(3, 8, 16, ${(0.45 * groundAlpha).toFixed(3)})`);
      sg.addColorStop(1, 'rgba(3, 8, 16, 0)');
      c.translate(hx, sy);
      c.scale(1, shH / shW);
      c.fillStyle = sg;
      c.beginPath();
      c.arc(0, 0, shW, 0, TAU);
      c.fill();
      c.restore();
    }

    if (charge > 0.03 || flash > 0.03) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const ga = clamp(charge * 0.42 + flash * 0.44 + stormMid * 0.25);
      const ag = c.createRadialGradient(hx, hy - 4, 12, hx, hy - 4, 72);
      ag.addColorStop(0, `rgba(146, 238, 255, ${(ga * 0.72).toFixed(3)})`);
      ag.addColorStop(0.45, `rgba(48, 162, 248, ${(ga * 0.34).toFixed(3)})`);
      ag.addColorStop(1, 'rgba(24, 108, 224, 0)');
      c.fillStyle = ag;
      c.beginPath();
      c.arc(hx, hy - 4, 72, 0, TAU);
      c.fill();
      c.restore();
    }

    const rVerts = verts.map(([x, y, z]) => rot(x, y, z));
    const pVerts = rVerts.map((p) => proj3D(p, hx, hy));

    const Lk = [-0.40, -0.76, 0.51];
    const Ls = [0.06, -0.94, 0.34];
    const Lb = [0.0, 0.94, 0.34];
    const Vw = [0, 0, 1];

    const visFaces = [];
    for (const f of faces) {
      const rn = rot(f.normal[0], f.normal[1], f.normal[2]);
      const rc = rot(f.center[0], f.center[1], f.center[2]);
      const vx = rc[0], vy = rc[1], vz = rc[2] - 520;
      if (rn[0] * vx + rn[1] * vy + rn[2] * vz >= 0) continue;
      const pts2 = f.ids.map((id) => pVerts[id]);
      visFaces.push({ f, rn, rc, pts2, z: rc[2] });
    }
    visFaces.sort((a, b) => a.z - b.z);

    const quadAffine = (pts2, halfW, halfH) => {
      const cx = (pts2[0][0] + pts2[1][0] + pts2[2][0] + pts2[3][0]) * 0.25;
      const cy = (pts2[0][1] + pts2[1][1] + pts2[2][1] + pts2[3][1]) * 0.25;
      const ux = ((pts2[1][0] - pts2[0][0]) + (pts2[2][0] - pts2[3][0])) * 0.5 / (2 * halfW);
      const uy = ((pts2[1][1] - pts2[0][1]) + (pts2[2][1] - pts2[3][1])) * 0.5 / (2 * halfW);
      const vx = ((pts2[3][0] - pts2[0][0]) + (pts2[2][0] - pts2[1][0])) * 0.5 / (2 * halfH);
      const vy = ((pts2[3][1] - pts2[0][1]) + (pts2[2][1] - pts2[1][1])) * 0.5 / (2 * halfH);
      return [ux, uy, vx, vy, cx, cy];
    };

    c.save();
    c.shadowColor = 'rgba(0, 4, 12, 0.72)';
    c.shadowBlur = 16;
    c.shadowOffsetY = 7;
    c.fillStyle = '#0d141c';
    for (const vf of visFaces) {
      if (vf.f.kind === 'front' || vf.f.kind === 'top' || vf.f.kind === 'left' || vf.f.kind === 'right') {
        c.beginPath();
        c.moveTo(vf.pts2[0][0], vf.pts2[0][1]);
        for (let i = 1; i < vf.pts2.length; i++) c.lineTo(vf.pts2[i][0], vf.pts2[i][1]);
        c.closePath();
        c.fill();
      }
    }
    c.restore();

    const emblemGlow = clamp(charge * 0.92 + flash * 0.52 + stormMid * 0.35);
    for (const { f, rn, pts2 } of visFaces) {
      const [nx, ny, nz] = rn;
      const diffKey = Math.max(0, nx * Lk[0] + ny * Lk[1] + nz * Lk[2]);
      const diffSky = Math.max(0, nx * Ls[0] + ny * Ls[1] + nz * Ls[2]);
      const diffBot = Math.max(0, nx * Lb[0] + ny * Lb[1] + nz * Lb[2]);

      const hxL = Lk[0] + Vw[0], hyL = Lk[1] + Vw[1], hzL = Lk[2] + Vw[2];
      const hLen = Math.hypot(hxL, hyL, hzL) || 1;
      const spec = Math.pow(Math.max(0, (nx * hxL + ny * hyL + nz * hzL) / hLen), 12);

      const isBevel = f.kind === 'bevel' || f.kind === 'corner';
      const isTop = f.kind === 'top';
      const shade = clamp(0.12 + diffKey * 0.66 + spec * 0.36 + (isBevel ? 0.12 : 0) + (isTop ? 0.18 : 0), 0.06, 1.0);

      let r = isBevel || isTop ? lerp(32, 224, shade) : lerp(18, 174, shade);
      let g = isBevel || isTop ? lerp(42, 236, shade) : lerp(26, 190, shade);
      let b = isBevel || isTop ? lerp(56, 248, shade) : lerp(37, 206, shade);

      const stormHit = (diffSky * 0.85 + Math.max(0, nz) * 0.22) * clamp(charge * 0.34 + flash * 0.48);
      r = lerp(r, 148, stormHit * 0.62);
      g = lerp(g, 234, stormHit * 0.76);
      b = lerp(b, 255, stormHit * 0.90);

      const bifHit = diffBot * bifrostAmt * 0.36;
      r = lerp(r, 232, bifHit * 0.45);
      g = lerp(g, 206, bifHit * 0.55);
      b = lerp(b, 255, bifHit * 0.72);

      c.beginPath();
      c.moveTo(pts2[0][0], pts2[0][1]);
      for (let i = 1; i < pts2.length; i++) c.lineTo(pts2[i][0], pts2[i][1]);
      c.closePath();

      const p0 = pts2[0], p2 = pts2[Math.min(2, pts2.length - 1)];
      const fg = c.createLinearGradient(p0[0], p0[1], p2[0], p2[1]);
      const hi = `rgb(${Math.min(255, Math.round(r + 22))},${Math.min(255, Math.round(g + 24))},${Math.min(255, Math.round(b + 26))})`;
      const lo = `rgb(${Math.max(0, Math.round(r - 20))},${Math.max(0, Math.round(g - 20))},${Math.max(0, Math.round(b - 18))})`;
      fg.addColorStop(0, hi);
      fg.addColorStop(1, lo);
      c.fillStyle = fg;
      c.fill();

      if (f.kind === 'front' || f.kind === 'top' || f.kind === 'right' || f.kind === 'left') {
        c.save();
        c.clip();
        if (this.uruPat) {
          c.globalAlpha = f.kind === 'top' ? 0.52 : 0.72;
          const [a, bM, cM, dM, eM, fM] = f.kind === 'front'
            ? quadAffine(pts2, ix, iy)
            : f.kind === 'top'
              ? quadAffine(pts2, ix, 14.3)
              : quadAffine(pts2, izEnd, iyEnd);
          c.save();
          c.transform(a, bM, cM, dM, eM, fM);
          c.fillStyle = this.uruPat;
          c.fillRect(-44, -44, 88, 88);
          c.restore();
          c.globalAlpha = 1;
        }

        if (f.kind === 'front') {
          const [a, bM, cM, dM, eM, fM] = quadAffine(pts2, ix, iy);
          c.save();
          c.transform(a, bM, cM, dM, eM, fM);
          this.drawFrontUruEngraving(c, ix, iy, emblemGlow);
          c.restore();
        } else if (f.kind === 'right' || f.kind === 'left') {
          const [a, bM, cM, dM, eM, fM] = quadAffine(pts2, izEnd, iyEnd);
          c.save();
          c.transform(a, bM, cM, dM, eM, fM);
          this.drawSideCheekDetail(c, izEnd, iyEnd, emblemGlow * 0.78);
          c.restore();
        }
        c.restore();
      }

      const edgeBright = clamp(0.16 + diffKey * 0.45 + spec * 0.42 + flash * 0.25);
      c.strokeStyle = f.kind === 'bevel' || f.kind === 'top'
        ? `rgba(226, 244, 255, ${(edgeBright * 0.72).toFixed(3)})`
        : `rgba(14, 22, 32, 0.55)`;
      c.lineWidth = f.kind === 'bevel' ? 0.75 : 0.65;
      c.stroke();
    }

    const topAnchor3 = rot(0, -HY, 0);
    const axisTip3 = rot(0, -HY - 74, 0);
    const topP = proj3D(topAnchor3, hx, hy);
    const tipP = proj3D(axisTip3, hx, hy);

    const hdx = tipP[0] - topP[0];
    const hdy = tipP[1] - topP[1];
    const handleLen = Math.hypot(hdx, hdy) || 1;
    const handleAng = Math.atan2(hdy, hdx) + Math.PI / 2;

    c.save();
    c.translate(topP[0], topP[1]);
    c.rotate(handleAng);

    c.save();
    c.shadowColor = 'rgba(0, 4, 12, 0.68)';
    c.shadowBlur = 10;
    c.shadowOffsetX = 2.5;
    c.shadowOffsetY = 4;
    c.fillStyle = '#18100a';
    c.beginPath();
    c.moveTo(-6.2, -6);
    c.lineTo(6.2, -6);
    c.lineTo(7.4, -handleLen);
    c.lineTo(-7.4, -handleLen);
    c.closePath();
    c.fill();
    c.restore();

    c.fillStyle = 'rgba(4, 8, 14, 0.62)';
    c.beginPath();
    c.ellipse(0, 1.5, 11.4, 3.8, 0, 0, TAU);
    c.fill();

    const colG = c.createLinearGradient(-10, 0, 10, 0);
    colG.addColorStop(0, '#2a3644');
    colG.addColorStop(0.28, '#d4e4f2');
    colG.addColorStop(0.56, '#718496');
    colG.addColorStop(0.86, '#303e4d');
    colG.addColorStop(1, '#1a232d');
    c.fillStyle = colG;
    c.beginPath();
    c.moveTo(-10.4, 1.2); c.lineTo(10.4, 1.2); c.lineTo(8.2, -5.2); c.lineTo(-8.2, -5.2);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(-8.2, -5.2); c.lineTo(8.2, -5.2); c.lineTo(7.0, -9.6); c.lineTo(-7.0, -9.6);
    c.closePath();
    c.fill();
    c.strokeStyle = 'rgba(232, 246, 255, 0.62)';
    c.lineWidth = 0.85;
    c.beginPath();
    c.moveTo(-8.0, -5.0); c.lineTo(8.0, -5.0);
    c.moveTo(-6.8, -9.4); c.lineTo(6.8, -9.4);
    c.stroke();

    const gripStart = -9.6, gripEnd = -(handleLen - 11.5);
    const traceGrip = () => {
      c.beginPath();
      c.moveTo(-6.5, gripStart);
      c.quadraticCurveTo(-5.8, (gripStart + gripEnd) * 0.5, -6.9, gripEnd);
      c.lineTo(6.9, gripEnd);
      c.quadraticCurveTo(5.8, (gripStart + gripEnd) * 0.5, 6.5, gripStart);
      c.closePath();
    };

    const gripG = c.createLinearGradient(-7.2, 0, 7.2, 0);
    gripG.addColorStop(0, '#2a1106');
    gripG.addColorStop(0.24, '#a65c2c');
    gripG.addColorStop(0.42, '#ce8246');
    gripG.addColorStop(0.66, '#783c18');
    gripG.addColorStop(0.88, '#3f1c0a');
    gripG.addColorStop(1, '#1f0c04');
    traceGrip();
    c.fillStyle = gripG;
    c.fill();

    c.save();
    traceGrip();
    c.clip();
    const nWraps = 9, span = gripStart - gripEnd;
    for (let i = 0; i <= nWraps; i++) {
      const wy = gripStart - (i / nWraps) * span;
      if (i % 2 === 0) {
        c.fillStyle = 'rgba(22, 8, 3, 0.22)';
        c.beginPath();
        c.moveTo(-9, wy - 1.0); c.lineTo(9, wy + 2.6); c.lineTo(9, wy + 5.6); c.lineTo(-9, wy + 2.0);
        c.closePath();
        c.fill();
      }
      c.strokeStyle = 'rgba(20, 7, 2, 0.88)';
      c.lineWidth = 1.5;
      c.beginPath(); c.moveTo(-9, wy); c.lineTo(9, wy + 3.4); c.stroke();
      c.strokeStyle = 'rgba(238, 174, 114, 0.58)';
      c.lineWidth = 0.95;
      c.beginPath(); c.moveTo(-9, wy + 1.25); c.lineTo(9, wy + 4.65); c.stroke();
      c.strokeStyle = 'rgba(246, 206, 158, 0.36)';
      c.lineWidth = 0.65;
      c.setLineDash([1.3, 1.9]);
      c.beginPath(); c.moveTo(-6, wy + 0.7); c.lineTo(6, wy + 3.0); c.stroke();
      c.setLineDash([]);
    }

    if (charge > 0.05 || flash > 0.05) {
      const lr = c.createLinearGradient(-7, 0, 7, 0);
      lr.addColorStop(0, `rgba(110, 224, 255, ${clamp(charge * 0.28 + flash * 0.38).toFixed(3)})`);
      lr.addColorStop(0.35, 'rgba(110, 224, 255, 0)');
      lr.addColorStop(0.75, 'rgba(110, 224, 255, 0)');
      lr.addColorStop(1, `rgba(140, 234, 255, ${clamp(charge * 0.18 + flash * 0.25).toFixed(3)})`);
      c.fillStyle = lr;
      c.fillRect(-8, gripEnd, 16, gripStart - gripEnd);
    }
    c.restore();

    traceGrip();
    c.strokeStyle = 'rgba(18, 7, 3, 0.72)';
    c.lineWidth = 0.85;
    c.stroke();

    const py0 = gripEnd, py1 = gripEnd - 12.2;
    const pomG = c.createLinearGradient(-9.2, 0, 9.2, 0);
    pomG.addColorStop(0, '#3a4856');
    pomG.addColorStop(0.28, '#e2f0fc');
    pomG.addColorStop(0.56, '#76899b');
    pomG.addColorStop(0.84, '#364554');
    pomG.addColorStop(1, '#1b242e');
    c.fillStyle = pomG;
    c.beginPath();
    c.moveTo(-7.2, py0); c.lineTo(7.2, py0); c.lineTo(8.8, py0 - 4.2); c.lineTo(8.8, py1 + 2.8);
    c.lineTo(6.0, py1); c.lineTo(-6.0, py1); c.lineTo(-8.8, py1 + 2.8); c.lineTo(-8.8, py0 - 4.2);
    c.closePath();
    c.fill();

    c.strokeStyle = 'rgba(8, 14, 22, 0.78)';
    c.lineWidth = 1.5;
    c.beginPath(); c.moveTo(-8.6, py0 - 5.6); c.lineTo(8.6, py0 - 5.6); c.stroke();
    if (emblemGlow > 0.04) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.strokeStyle = `rgba(136, 236, 255, ${(0.85 * emblemGlow).toFixed(3)})`;
      c.lineWidth = 1.25;
      c.beginPath(); c.moveTo(-8.0, py0 - 5.6); c.lineTo(8.0, py0 - 5.6); c.stroke();
      c.restore();
    }
    c.strokeStyle = 'rgba(244, 252, 255, 0.78)';
    c.lineWidth = 0.9;
    c.beginPath(); c.moveTo(-5.8, py1 + 0.5); c.lineTo(5.8, py1 + 0.5); c.stroke();

    const sway = Math.sin(s * 2.4) * 1.4 + strapLag;
    const strapSide = (roll <= 0 ? -1 : 1) * 4.5 + sway;
    const loopH = 15.5, loopW = 11.2;

    c.save();
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const traceStrap = () => {
      c.beginPath();
      c.moveTo(-2.4, py1 + 0.6);
      c.bezierCurveTo(-loopW + strapSide * 0.5, py1 - loopH * 0.45, -loopW * 0.65 + strapSide, py1 - loopH * 1.15, strapSide * 0.85, py1 - loopH);
      c.bezierCurveTo(loopW * 0.85 + strapSide * 0.9, py1 - loopH * 0.85, loopW * 0.72 + strapSide * 0.4, py1 - loopH * 0.30, 2.4, py1 + 0.6);
    };

    c.save();
    c.shadowColor = 'rgba(0, 4, 12, 0.62)';
    c.shadowBlur = 6;
    c.shadowOffsetY = 3;
    c.strokeStyle = '#2e1307';
    c.lineWidth = 3.8;
    traceStrap();
    c.stroke();
    c.restore();

    c.strokeStyle = '#9c582b';
    c.lineWidth = 2.7;
    traceStrap();
    c.stroke();

    c.strokeStyle = '#dca068';
    c.lineWidth = 1.05;
    traceStrap();
    c.stroke();

    c.strokeStyle = 'rgba(248, 214, 174, 0.58)';
    c.lineWidth = 0.65;
    c.setLineDash([1.6, 2.2]);
    traceStrap();
    c.stroke();
    c.setLineDash([]);

    c.strokeStyle = '#d4e6f5';
    c.lineWidth = 1.4;
    c.beginPath();
    c.ellipse(0, py1 - 0.8, 3.6, 2.1, 0, 0, TAU);
    c.stroke();
    c.restore();

    c.restore();

    const tendrilA = clamp(charge * 0.88 + stormMid * 0.55 + flash * 0.42);
    if (tendrilA > 0.04) {
      const nArcs = stormMid > 0.14 ? 4 : 3;
      const step = Math.floor(s * (stormMid > 0.14 ? 19 : 11));
      const tendrils = [];
      for (let i = 0; i < nArcs; i++) {
        const idA = Math.floor(h1(step * 2.3 + i * 7.1) * pVerts.length);
        const idB = (idA + 3 + Math.floor(h1(step * 4.7 + i * 5.3) * 9)) % pVerts.length;
        const a = pVerts[idA], b = pVerts[idB];
        const toHandle = i === 0 && h1(step * 3.1) > 0.55;
        const x2 = toHandle ? lerp(topP[0], tipP[0], 0.48) : b[0];
        const y2 = toHandle ? lerp(topP[1], tipP[1], 0.48) : b[1];
        buildLightning(a[0], a[1], x2, y2, 7.5 + stormMid * 4.5, 3, step * 5.7 + i * 11.3, tendrils);
      }
      drawLightningBolts(c, tendrils, tendrilA * 0.84, 0.44 + stormMid * 0.22);
    }

    return { strikeTargetX: topP[0], strikeTargetY: topP[1] + 1 };
  }

  draw(t) {
    const c = this.ctx, k = this.k, q = this.q, s = t / 1000;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);

    const strikeShake = this.strikeAge < 220 && q < 0.34 ? Math.exp(-this.strikeAge / 58) * 1.9 : 0;
    const impactShake = this.impactAge < 340 && this.on ? Math.exp(-this.impactAge / 76) * 3.2 : 0;
    const shakeAmp = Math.max(strikeShake, impactShake);
    const shX = shakeAmp > 0.02 ? Math.sin(t * 0.19) * shakeAmp : 0;
    const shY = shakeAmp > 0.02 ? Math.cos(t * 0.25) * shakeAmp * 0.78 : 0;
    c.setTransform(k, 0, 0, k, (PAD + shX) * k, (PAD + shY) * k);

    const sweep = ease.inOutCubic(clamp((q - 0.04) / 0.86));
    const frontX = lerp(BX - 10, BX + BW + 16, sweep);
    const stormMid = bell(0.08, 0.90, q);
    const charge = sm(0.06, 0.86, q);
    const strikeFlash = Math.exp(-this.strikeAge / 155) * (0.68 + 0.32 * Math.cos(this.strikeAge * 0.065));
    const impactFlash = Math.exp(-this.impactAge / 195);
    const flash = clamp(strikeFlash * 0.92 + impactFlash * 0.88);
    const boltStep = Math.floor(s * 20);

    let hx, hy, lift, roll, yaw, pitch, strapLag;
    const dir = this.dirSmooth;

    if (q < 0.28) {
      const u = q / 0.28;
      const tremor = bell(0.05, 0.95, u) * (this.on ? 1.0 : 0.35);
      const liftU = ease.inOutCubic(clamp((u - 0.38) / 0.62));
      hx = KX0 + Math.sin(t * 0.11) * 1.5 * tremor + ease.inCubic(u) * 8;
      lift = liftU * 23;
      hy = HAMMER_REST_Y - lift;
      roll = lerp(-0.245, -0.44 * dir, liftU);
      yaw = lerp(0.36, 0.22, liftU);
      pitch = lerp(0.24, 0.18, liftU);
      strapLag = -liftU * 6.5 * dir;
    } else if (q < 0.78) {
      const u = (q - 0.28) / 0.50;
      const move = ease.inOutCubic(u);
      const bankBell = Math.sin(u * Math.PI);
      hx = lerp(KX0 + 8, KX1 - 4, move);
      lift = 23 + Math.sin(u * Math.PI) * 10 - ease.inCubic(clamp((u - 0.72) / 0.28)) * 12;
      hy = HAMMER_REST_Y - lift;
      const restRoll = lerp(-0.245, 0.195, move);
      const flightRoll = -1.16 * dir;
      roll = lerp(restRoll, flightRoll, ease.outCubic(bankBell));
      yaw = lerp(0.32, -0.32, move);
      pitch = lerp(0.18, 0.22, move) - bankBell * 0.05;
      strapLag = -11.5 * dir * bankBell;
    } else {
      const u = (q - 0.78) / 0.22;
      const slamU = clamp(u / 0.22);
      const settleU = clamp((u - 0.22) / 0.78);
      const impactBounce = this.on ? Math.sin(settleU * Math.PI * 2.0) * Math.exp(-settleU * 3.8) : 0;
      hx = lerp(KX1 - 4, KX1, ease.outCubic(slamU)) + impactBounce * 2.2;
      lift = lerp(11, 0, ease.inCubic(slamU));
      hy = HAMMER_REST_Y - lift + (this.on ? Math.max(0, Math.sin(settleU * Math.PI)) * (1 - settleU) * 1.8 : 0);
      roll = lerp(-0.32 * dir, 0.195, ease.outCubic(clamp(u / 0.34))) + impactBounce * 0.08;
      yaw = lerp(-0.32, -0.36, ease.outCubic(slamU));
      pitch = lerp(0.22, 0.24, ease.outCubic(slamU));
      strapLag = impactBounce * 7.5;
    }

    const bifrostProg = clamp((q - 0.24) / 0.56);
    const bridgeFrontX = lerp(TX + 12, TX + TW - 8, ease.inOutCubic(bifrostProg));
    const bifrostAmt = sm(0.22, 0.42, q);

    {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const hr = 138;
      const ag = c.createRadialGradient(hx, CY, 18, hx, CY, hr);
      const a = clamp(0.06 + charge * 0.24 + flash * 0.24);
      ag.addColorStop(0, `rgba(104, 224, 255, ${a.toFixed(3)})`);
      ag.addColorStop(0.5, `rgba(42, 138, 232, ${(a * 0.38).toFixed(3)})`);
      ag.addColorStop(1, 'rgba(20, 88, 190, 0)');
      c.fillStyle = ag;
      c.fillRect(-PAD, -PAD, CW, CH);
      c.restore();
    }

    this.drawBezel(c, sweep, frontX, hx, charge, flash, s);
    this.drawWindow(c, q, bridgeFrontX, bifrostAmt, hx, hy, charge, stormMid, flash, s, boltStep);

    const { strikeTargetX, strikeTargetY } = this.drawMjolnir3D(
      c, hx, hy, lift, pitch, yaw, roll, charge, stormMid, flash, bifrostAmt, s, boltStep, strapLag
    );

    const act1BoltEnv = bell(0.03, 0.34, q) * (this.on ? 1.0 : 0.35);
    const skyBoltAlpha = clamp(act1BoltEnv * 1.15 + (q < 0.36 ? strikeFlash * 0.95 : 0));
    if (skyBoltAlpha > 0.04) {
      const skyStartX = strikeTargetX + (h1(boltStep * 2.1) - 0.5) * 28;
      const skyStartY = BY - 42;
      const primaryBolt = buildLightning(skyStartX, skyStartY, strikeTargetX, strikeTargetY, 18, 4, boltStep * 4.3 + 1.7);

      c.save();
      c.save();
      c.globalCompositeOperation = 'lighter';
      const cloudFlash = c.createRadialGradient(skyStartX, BY - 18, 2, skyStartX, BY - 16, 46);
      cloudFlash.addColorStop(0, `rgba(176, 240, 255, ${(0.34 * skyBoltAlpha).toFixed(3)})`);
      cloudFlash.addColorStop(0.55, `rgba(48, 152, 248, ${(0.14 * skyBoltAlpha).toFixed(3)})`);
      cloudFlash.addColorStop(1, 'rgba(20, 88, 200, 0)');
      c.fillStyle = cloudFlash;
      c.beginPath();
      c.arc(skyStartX, BY - 16, 46, 0, TAU);
      c.fill();
      c.restore();

      drawLightningBolts(c, primaryBolt, skyBoltAlpha, 1.22, skyStartY);

      const sideBolt = buildLightning(
        skyStartX + 18, skyStartY + 8,
        strikeTargetX + (h1(boltStep * 3.9) - 0.5) * 18, strikeTargetY + 4,
        14, 3, boltStep * 7.7 + 2.9
      );
      drawLightningBolts(c, sideBolt, skyBoltAlpha * 0.72, 0.72, skyStartY + 4);

      c.globalCompositeOperation = 'lighter';
      const cg = c.createRadialGradient(strikeTargetX, strikeTargetY - 2, 1.5, strikeTargetX, strikeTargetY - 2, 31);
      cg.addColorStop(0, `rgba(255, 255, 255, ${(0.86 * skyBoltAlpha).toFixed(3)})`);
      cg.addColorStop(0.35, `rgba(136, 236, 255, ${(0.52 * skyBoltAlpha).toFixed(3)})`);
      cg.addColorStop(0.72, `rgba(44, 154, 255, ${(0.18 * skyBoltAlpha).toFixed(3)})`);
      cg.addColorStop(1, 'rgba(30, 120, 255, 0)');
      c.fillStyle = cg;
      c.beginPath();
      c.arc(strikeTargetX, strikeTargetY - 2, 31, 0, TAU);
      c.fill();
      drawStarGlint(c, strikeTargetX, strikeTargetY - 2, 18 * skyBoltAlpha, skyBoltAlpha * 0.88);
      c.restore();
    }

    if (this.impactAge < 420 && this.on) {
      const uRing = clamp(this.impactAge / 340);
      if (uRing < 1) {
        const rad1 = lerp(24, 86, ease.outCubic(uRing));
        const rad2 = lerp(16, 62, ease.outCubic(uRing));
        const aRing = (1 - uRing) * (1 - uRing);

        c.save();
        c.globalCompositeOperation = 'lighter';

        c.strokeStyle = `rgba(148, 242, 255, ${(0.82 * aRing).toFixed(3)})`;
        c.lineWidth = lerp(4.8, 0.9, uRing);
        c.beginPath();
        c.arc(KX1, HAMMER_REST_Y + 12, rad1, 0, TAU);
        c.stroke();

        c.strokeStyle = `rgba(255, 224, 132, ${(0.80 * aRing).toFixed(3)})`;
        c.lineWidth = lerp(3.4, 0.7, uRing);
        c.beginPath();
        c.arc(KX1, HAMMER_REST_Y + 12, rad2, 0, TAU);
        c.stroke();

        c.save();
        c.translate(KX1, BRIDGE_Y);
        c.scale(1, 0.30);
        c.strokeStyle = `rgba(255, 244, 198, ${(0.88 * aRing).toFixed(3)})`;
        c.lineWidth = lerp(5.2, 1.0, uRing);
        c.beginPath();
        c.arc(0, 0, lerp(22, 88, ease.outCubic(uRing)), 0, TAU);
        c.stroke();
        c.restore();

        const ig = c.createRadialGradient(KX1, BRIDGE_Y - 6, 3, KX1, BRIDGE_Y - 6, 56);
        ig.addColorStop(0, `rgba(255, 250, 224, ${(0.56 * aRing).toFixed(3)})`);
        ig.addColorStop(0.42, `rgba(128, 234, 255, ${(0.32 * aRing).toFixed(3)})`);
        ig.addColorStop(1, 'rgba(48, 154, 255, 0)');
        c.fillStyle = ig;
        c.beginPath();
        c.arc(KX1, BRIDGE_Y - 6, 56, 0, TAU);
        c.fill();
        c.restore();
      }

      const dtS = this.impactAge / 1000;
      const shardFade = clamp(1 - this.impactAge / 420);
      c.save();
      for (const sh of SCENE.iceShards) {
        const sx = KX1 + sh.xOff + sh.vx * dtS;
        const sy = BRIDGE_Y - 4 + sh.vy * dtS + 0.5 * 340 * dtS * dtS;
        if (sy > BY + BH + 22) continue;
        c.save();
        c.translate(sx, sy);
        c.rotate(sh.rot0 + sh.spin * dtS);
        c.globalAlpha = shardFade;
        c.fillStyle = sh.prism ? 'rgba(176, 242, 255, 0.92)' : 'rgba(255, 228, 156, 0.90)';
        c.beginPath();
        c.moveTo(0, -sh.len);
        c.lineTo(sh.wid, 0);
        c.lineTo(0, sh.len * 0.72);
        c.lineTo(-sh.wid * 0.85, 0);
        c.closePath();
        c.fill();
        c.strokeStyle = 'rgba(255, 255, 255, 0.95)';
        c.lineWidth = 0.75;
        c.stroke();
        c.restore();
      }
      c.restore();
    }
  }
}

customElements.define('avt-thor', Thor);
