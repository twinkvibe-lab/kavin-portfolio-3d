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
const KR = 56;
const KX0 = TX + R;
const KX1 = TX + TW - R;
const PAD = 60;
const CW = 360 + PAD * 2;
const CH = 220 + PAD * 2;

const N = 6;
const PW = TW / N;
const COILS = 10;

const CYAN = [48, 214, 255];
const AMBER = [255, 154, 34];
const RED = [255, 56, 42];

const h1 = (n) => {
  const x = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return x - Math.floor(x);
};

const HUD_DASHES = (() => {
  const r = rng(0x85f1da7a);
  return Array.from({ length: 36 }, () => 2.0 + r() * 4.5);
})();

const SEAM_NANOS = (() => {
  const r = rng(0x4d4b3835);
  const list = [];
  for (let col = 0; col < N; col++) {
    for (let side = 0; side < 2; side++) {
      for (let k = 0; k < 18; k++) {
        list.push({
          col,
          isTop: side === 0,
          u: 0.06 + r() * 0.88,
          phase: r(),
          speed: 0.45 + r() * 0.68,
          driftY: (r() - 0.5) * 15,
          size: 0.85 + r() * 1.15,
          spin: (r() - 0.5) * 5.8,
          rot0: r() * Math.PI * 2,
          tone: r(),
          twinkle: r() * Math.PI * 2,
        });
      }
    }
  }
  return list;
})();

const ORBIT_NANOS = (() => {
  const r = rng(0x85a9c0de);
  return Array.from({ length: 88 }, () => ({
    ang0: r() * Math.PI * 2,
    angSpd: (r() > 0.5 ? 1 : -1) * (0.58 + r() * 1.4),
    rad0: KR + 2.5 + r() * 23,
    radTarget: KR - 1.2 + r() * 4.2,
    size: 0.85 + r() * 1.18,
    phase: r(),
    tone: r(),
    rot0: r() * Math.PI,
    wobble: 1.5 + r() * 4.0,
  }));
})();

const BEZEL_GRAIN = (() => {
  const r = rng(0x709757a4);
  return Array.from({ length: 68 }, () => ({
    x: BX + r() * BW,
    y: BY + 2 + r() * (BH - 4),
    len: 14 + r() * 54,
    a: 0.02 + r() * 0.044,
    bright: r() > 0.48,
  }));
})();

function circle(c, r) {
  c.beginPath();
  c.arc(0, 0, r, 0, Math.PI * 2);
}

function traceHex(c, x, y, r, rot = 0) {
  c.beginPath();
  for (let i = 0; i < 6; i++) {
    const a = rot + (i * Math.PI) / 3;
    const px = x + Math.cos(a) * r;
    const py = y + Math.sin(a) * r;
    if (i === 0) c.moveTo(px, py);
    else c.lineTo(px, py);
  }
  c.closePath();
}

function traceMark85Core(c, radius, chamfer = 0.23) {
  const baseAngles = [-Math.PI / 6, Math.PI / 2, (7 * Math.PI) / 6];
  const verts = baseAngles.map((a) => [Math.cos(a) * radius, Math.sin(a) * radius]);
  c.beginPath();
  for (let i = 0; i < 3; i++) {
    const prev = verts[(i + 2) % 3];
    const curr = verts[i];
    const next = verts[(i + 1) % 3];
    const p1x = lerp(curr[0], prev[0], chamfer);
    const p1y = lerp(curr[1], prev[1], chamfer);
    const p2x = lerp(curr[0], next[0], chamfer);
    const p2y = lerp(curr[1], next[1], chamfer);
    if (i === 0) c.moveTo(p1x, p1y);
    else c.lineTo(p1x, p1y);
    c.lineTo(p2x, p2y);
  }
  c.closePath();
}

function chevronSeamY(u) {
  if (u <= 0.15 || u >= 0.85) return -4.4;
  if (u < 0.30) return lerp(-4.4, 4.6, (u - 0.15) / 0.15);
  if (u <= 0.70) return 4.6;
  return lerp(4.6, -4.4, (u - 0.70) / 0.15);
}

let _brushedCanvas = null;
function getBrushedCanvas() {
  if (_brushedCanvas || typeof document === 'undefined') return _brushedCanvas;
  const cv = document.createElement('canvas');
  cv.width = 96;
  cv.height = 96;
  const c = cv.getContext('2d');
  const rand = rng(0x4d4b3835);
  for (let y = 0; y < 96; y++) {
    const a = 0.012 + rand() * 0.036;
    c.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a.toFixed(3)})` : `rgba(0,0,0,${a.toFixed(3)})`;
    c.fillRect(0, y, 96, 1);
  }
  _brushedCanvas = cv;
  return cv;
}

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
    const clamped = clamp(tau, 0, T);
    if (clamped < d1) return herm(clamped / d1, 0, 0.25, 0, vm * d1);
    if (clamped < d1 + dm) return 0.25 + (clamped - d1) * vm;
    return herm((clamped - d1 - dm) / d3, 0.75, 1, vm * d3, endSlope * 0.25);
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

const PON = profile(360, 900, 380, 1);
const POFF = profile(340, 820, 420, 0);

export default class IronMan extends ToggleBase {
  template() {
    return `<style>
      :host { background: transparent; }
      canvas { position: absolute; left: ${-PAD}px; top: ${-PAD}px; pointer-events: none; }
      .hit { position: absolute; left: ${BX}px; top: ${BY}px; width: ${BW}px; height: ${BH}px; border-radius: ${BR}px; }
    </style><canvas></canvas><div class="hit" data-hit></div>`;
  }

  setup() {
    this.cv = this.$('canvas');
    this.v = {
      knob: 0,
      plates: new Array(N).fill(0),
      coils: new Array(COILS).fill(0),
      core: 0,
      charge: 0,
      arcs: 0,
      ring: 0,
      flash: 0,
      swarm: 0,
    };
    this.angle = 0;
    this.omega = 0;
    this.q = 0;
    this.tau = 0;
    this.run = false;
    this.on = false;
    this.col = [...RED];
    this.sparks = [];
    this.hudT0 = -1e9;
    this.shockX = (KX0 + KX1) * 0.5;
    this.shakeT0 = -1e9;
    this.shakeA = 0;
    this._t = 0;
    this._rand = rng(0x85a9c1e);
    this.brushedPat = null;
    this.onResize();
  }

  onResize() {
    if (!this.cv) return;
    this.ctx = this.sizeCanvas(this.cv, CW, CH);
    this.k = Math.max(0.5, this.scale * this.dpr);
    const grain = getBrushedCanvas();
    this.brushedPat = grain ? this.ctx.createPattern(grain, 'repeat') : null;
  }

  render(on, instant) {
    this.on = !!on;
    const prof = this.on ? PON : POFF;
    if (instant) {
      this.q = this.on ? 1 : 0;
      this.tau = prof.T;
      this.run = false;
      this.col = this.on ? [...CYAN] : [...RED];
      this.omega = this.on ? 2.55 : 0;
      this.sparks.length = 0;
      this.v.flash = 0;
      this.hudT0 = this.on ? -1e6 : -1e9;
      this.shakeT0 = -1e9;
      this.shakeA = 0;
      this.apply(this._t, 16);
      if (this.ctx) this.draw(this._t, 0, 0);
      return;
    }
    this.tau = prof.inv(this.on ? this.q : 1 - this.q);
    this.run = true;
  }

  apply(t, dt) {
    const v = this.v;
    const q = this.q;
    const on = this.on;
    const L = (a, b) => clamp((q - a) / (b - a));
    const leave = L(0, 0.25);
    const mid = L(0.25, 0.75);
    const arr = L(0.75, 1);
    const hz = (n) => h1(Math.floor(t / n) + n);

    v.knob =
      q < 0.25
        ? 0.5 * ease.inOutCubic(leave)
        : q < 0.75
          ? 0.5
          : 0.5 + 0.5 * (on ? arr * arr * (1.58 - 0.58 * arr) : ease.inOutCubic(arr));

    for (let i = 0; i < N; i++) {
      const si = i / (N - 1);
      const lv = clamp(leave * 1.38 - si * 0.38);
      const av = clamp(arr * 1.36 - si * 0.36);
      v.plates[i] =
        q < 0.25
          ? 0.52 * ease.outCubic(lv)
          : q < 0.75
            ? 0.52
            : 0.52 + 0.48 * (on ? ease.outBack(av, 1.42) : av);
    }

    v.charge = mid;
    for (let j = 0; j < COILS; j++) {
      v.coils[j] = clamp(v.charge * COILS - j);
    }

    const unstable = 0.48 + 0.52 * (hz(45) > 0.26 ? 1 : 0.36) * (0.82 + 0.18 * Math.sin(t * 0.085));
    const sputter = hz(38) > 0.42 ? 0.58 + 0.42 * hz(23) : 0.1;
    if (on) {
      v.core = q < 0.25 ? 0.15 * leave * unstable : q < 0.75 ? (0.30 + 0.56 * v.charge) * unstable : 1;
    } else {
      v.core =
        q > 0.75
          ? (0.5 + 0.5 * arr) * sputter
          : q > 0.25
            ? (0.16 + 0.54 * v.charge) * sputter
            : 0.16 * leave * sputter;
    }

    const env = sm(0.2, 0.3, q) * (1 - sm(0.74, 0.8, q));
    v.arcs = env * (on ? 0.44 + 0.56 * v.charge : 0.86 * v.charge * (hz(70) > 0.35 ? 1 : 0.14));
    v.ring = sm(0.16, 0.28, q) * (1 - sm(0.76, 0.88, q));

    const act1Wave = bell(0.01, 0.42, q);
    const act2Wave = sm(0.10, 0.28, q) * (1 - sm(0.84, 0.99, q));
    v.swarm = clamp(Math.max(act1Wave * 1.12, act2Wave * 0.94));

    const target = on ? (q < 0.75 ? AMBER : CYAN) : RED;
    const rate = dt > 0 ? Math.min(1, dt / 68) : 1;
    for (let i = 0; i < 3; i++) {
      this.col[i] += (target[i] - this.col[i]) * rate;
    }
  }

  tick(t, dt) {
    this._t = t;
    const safeDt = Math.max(0, dt);
    const v = this.v;
    const prevQ = this.q;

    if (this.run && safeDt > 0) {
      const prof = this.on ? PON : POFF;
      this.tau += safeDt;
      const p = prof.at(this.tau);
      this.q = this.on ? p : 1 - p;
      if (this.tau >= prof.T) {
        this.run = false;
        this.q = this.on ? 1 : 0;
        this.shakeT0 = t;
        this.shakeA = this.on ? 1.85 : 2.4;
        if (!this.on) this.burst(KX0, 14, RED);
      }
    }

    if (this.on && prevQ < 0.75 && this.q >= 0.75) {
      this.col = [...CYAN];
      v.flash = 1;
      this.shockX = lerp(KX0, KX1, 0.5);
      this.hudT0 = t;
      this.burst(this.shockX, 34, [155, 240, 255]);
    }

    this.apply(t, safeDt);
    if (safeDt > 0) {
      v.flash = Math.max(0, v.flash - safeDt / 320);

      if (v.arcs > 0.05 && this._rand() < v.arcs * safeDt * 0.026) {
        this.burst(lerp(KX0, KX1, v.knob), 1, this.col);
      }
      for (const sp of this.sparks) {
        sp.vy += 0.00088 * safeDt;
        sp.vx *= 1 - 0.00035 * safeDt;
        sp.x += sp.vx * safeDt;
        sp.y += sp.vy * safeDt;
        sp.life -= safeDt;
      }
      if (this.sparks.length) {
        this.sparks = this.sparks.filter((sp) => sp.life > 0);
      }

      const targetOmega = this.on ? (this.q < 0.75 ? v.charge * 1.75 : 2.65) : v.charge * 0.95;
      this.omega += (targetOmega - this.omega) * Math.min(1, safeDt / (this.on ? 280 : 560));
      this.angle += (this.omega * safeDt) / 1000 + Math.sin(t * 0.031) * 0.011 * v.arcs * (safeDt / 16.667);
    }

    let sx = 0;
    let sy = 0;
    const se = t - this.shakeT0;
    if (se > 0 && se < 300) {
      const decay = Math.exp(-se / 68);
      sx = Math.sin(se * 0.115) * 0.85 * this.shakeA * decay;
      sy = Math.cos(se * 0.17) * 1.05 * this.shakeA * decay;
    }

    if (this.ctx) this.draw(t, sx, sy);
  }

  burst(x, count, col) {
    for (let i = 0; i < count; i++) {
      const a = this._rand() * Math.PI * 2;
      const spd = 0.058 + this._rand() * 0.175;
      const rad = KR - 1 + (this._rand() - 0.5) * 4;
      const life = 240 + this._rand() * 380;
      this.sparks.push({
        x: x + Math.cos(a) * rad,
        y: CY + Math.sin(a) * rad,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd - 0.052,
        life,
        max: life,
        col: [col[0], col[1], col[2]],
        isHex: this._rand() > 0.58,
      });
    }
  }

  rgba(a, whiteMix = 0) {
    const c = this.col;
    const r = Math.round(lerp(c[0], 255, whiteMix));
    const g = Math.round(lerp(c[1], 255, whiteMix));
    const b = Math.round(lerp(c[2], 255, whiteMix));
    return `rgba(${r},${g},${b},${clamp(a, 0, 1).toFixed(4)})`;
  }

  hud(t) {
    const steadyR = KR + 20;
    if (!this.on) {
      const drain = clamp(this.v.core * 0.45 * (1 - this.v.ring));
      return { p: 1, r: steadyR, a: drain };
    }
    if (this.q < 0.75) return { p: 0, r: KR, a: 0 };
    const he = t - this.hudT0;
    if (he < 0) return { p: 0, r: KR, a: 0 };
    if (he > 780) {
      const breathe = 0.94 + 0.06 * Math.sin(t * 0.0042);
      return { p: 1, r: steadyR, a: 0.80 * breathe };
    }
    const p = he / 780;
    return {
      p,
      r: lerp(KR - 2, steadyR, ease.outCubic(p)),
      a: p < 0.14 ? (p / 0.14) * 0.96 : lerp(0.96, 0.80, (p - 0.14) / 0.86),
    };
  }

  draw(t, shx, shy) {
    const c = this.ctx;
    const k = this.k;
    const v = this.v;

    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    c.setTransform(k, 0, 0, k, (PAD + shx) * k, (PAD + shy) * k);

    const open = v.plates.reduce((sum, val) => sum + clamp(val), 0) / N;
    const lit = v.coils.reduce((sum, val) => sum + val, 0) / COILS;
    const power = Math.max(v.core, lit * 0.55);
    const jit = v.arcs * (h1(Math.floor(t / 34)) - 0.5) * 2.1;
    const kx = lerp(KX0, KX1, v.knob) + jit;

    if (power > 0.01) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const ag = c.createRadialGradient(kx, CY, 14, kx, CY, 200);
      ag.addColorStop(0, this.rgba(0.24 * power, 0));
      ag.addColorStop(0.42, this.rgba(0.095 * power, 0));
      ag.addColorStop(0.75, this.rgba(0.03 * power, 0));
      ag.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = ag;
      c.fillRect(-PAD, -PAD, CW, CH);
      c.restore();
    }

    this.drawBezel(c, kx, power);

    c.save();
    pill(c, TX, TY, TW, TH);
    c.clip();

    this.drawBay(c, t, open, power, kx);
    this.drawPistons(c, t, power);

    for (let i = 0; i < N; i++) {
      const o = v.plates[i];
      const x = TX + i * PW;
      const rattle = v.arcs * (h1(Math.floor(t / 40) * 7 + i) - 0.5) * 2.0;
      const topShift = -o * 38.5 + rattle;
      const botShift = o * 36.5 - rattle;
      this.drawChevronPlate(c, i, x, 'top', o, power, topShift, t);
      this.drawChevronPlate(c, i, x, 'bottom', o, power, botShift, t);
    }

    if (v.swarm > 0.01) {
      this.drawSeamNanotech(c, t, kx);
    }

    c.save();
    c.shadowColor = 'rgba(0,0,0,0.92)';
    c.shadowBlur = 14;
    pill(c, TX - 6, TY - 6, TW + 12, TH + 12);
    c.lineWidth = 12;
    c.strokeStyle = '#000';
    c.stroke();
    c.restore();

    const lipShade = c.createLinearGradient(0, TY, 0, TY + 16);
    lipShade.addColorStop(0, 'rgba(0,0,0,0.58)');
    lipShade.addColorStop(1, 'rgba(0,0,0,0)');
    c.fillStyle = lipShade;
    c.fillRect(TX, TY, TW, 16);

    const botLip = c.createLinearGradient(0, TY + TH - 5, 0, TY + TH);
    botLip.addColorStop(0, 'rgba(255,255,255,0)');
    botLip.addColorStop(1, 'rgba(255,255,255,0.08)');
    c.fillStyle = botLip;
    c.fillRect(TX, TY + TH - 5, TW, 5);

    if (v.arcs > 0.02) this.drawArcs(c, kx, t, open);
    if (v.flash > 0.01) this.drawIgnitionShockwave(c);
    c.restore();

    if (v.swarm > 0.01) this.drawOrbitalNanotech(c, kx, t);

    this.drawKnob(c, kx, t, power);
    this.drawRing(c, kx);
    this.drawHud(c, kx, t, power);
    this.drawSparks(c);
  }

  drawBezel(c, kx, power) {
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.84)';
    c.shadowBlur = 32;
    c.shadowOffsetY = 14;
    pill(c, BX, BY, BW, BH);
    c.fillStyle = '#0d0e11';
    c.fill();
    c.restore();

    const bodyG = c.createLinearGradient(0, BY, 0, BY + BH);
    bodyG.addColorStop(0, '#787e89');
    bodyG.addColorStop(0.1, '#393d45');
    bodyG.addColorStop(0.46, '#14171c');
    bodyG.addColorStop(0.76, '#1b1e24');
    bodyG.addColorStop(0.92, '#3a3f47');
    bodyG.addColorStop(1, '#686e78');
    pill(c, BX, BY, BW, BH);
    c.fillStyle = bodyG;
    c.fill();

    c.save();
    pill(c, BX, BY, BW, BH);
    c.clip();
    if (this.brushedPat) {
      c.globalAlpha = 0.4;
      c.fillStyle = this.brushedPat;
      c.fillRect(BX, BY, BW, BH);
      c.globalAlpha = 1;
    }
    c.lineWidth = 0.65;
    for (const g of BEZEL_GRAIN) {
      c.strokeStyle = g.bright ? `rgba(255,255,255,${g.a.toFixed(3)})` : `rgba(0,0,0,${(g.a * 1.35).toFixed(3)})`;
      c.beginPath();
      c.moveTo(g.x, g.y);
      c.lineTo(g.x + g.len, g.y);
      c.stroke();
    }
    c.restore();

    c.strokeStyle = 'rgba(0,0,0,0.62)';
    c.lineWidth = 1.1;
    for (const sx of [TX + 50, TX + 115, TX + 185, TX + 250]) {
      c.beginPath();
      c.moveTo(sx, BY + 1.2);
      c.lineTo(sx, TY - 5.2);
      c.moveTo(sx, TY + TH + 5.2);
      c.lineTo(sx, BY + BH - 1.2);
      c.stroke();
      c.strokeStyle = 'rgba(255,255,255,0.11)';
      c.beginPath();
      c.moveTo(sx + 1, BY + 1.4);
      c.lineTo(sx + 1, TY - 5.4);
      c.moveTo(sx + 1, TY + TH + 5.4);
      c.lineTo(sx + 1, BY + BH - 1.4);
      c.stroke();
      c.strokeStyle = 'rgba(0,0,0,0.62)';
    }

    for (const [cxCap, baseA] of [[BX + BR, Math.PI], [BX + BW - BR, 0]]) {
      for (const da of [-0.14, 0, 0.14]) {
        const a = baseA + da;
        c.beginPath();
        c.moveTo(cxCap + Math.cos(a) * (BR - 9.5), CY + Math.sin(a) * (BR - 9.5));
        c.lineTo(cxCap + Math.cos(a) * (BR - 4.2), CY + Math.sin(a) * (BR - 4.2));
        c.strokeStyle = 'rgba(0,0,0,0.75)';
        c.lineWidth = 1.7;
        c.lineCap = 'round';
        c.stroke();
      }
    }

    const rimG = c.createLinearGradient(0, BY, 0, BY + BH);
    rimG.addColorStop(0, 'rgba(255,255,255,0.28)');
    rimG.addColorStop(0.28, 'rgba(255,255,255,0.06)');
    rimG.addColorStop(0.75, 'rgba(0,0,0,0.34)');
    rimG.addColorStop(1, 'rgba(255,255,255,0.14)');
    pill(c, BX + 0.7, BY + 0.7, BW - 1.4, BH - 1.4);
    c.strokeStyle = rimG;
    c.lineWidth = 1.25;
    c.stroke();

    pill(c, TX - 5.8, TY - 5.8, TW + 11.6, TH + 11.6);
    c.strokeStyle = 'rgba(0,0,0,0.74)';
    c.lineWidth = 2.2;
    c.stroke();

    const goldG = c.createLinearGradient(0, TY - 5, 0, TY + TH + 5);
    goldG.addColorStop(0, '#fff4be');
    goldG.addColorStop(0.22, '#cfa03c');
    goldG.addColorStop(0.5, '#5f3f0c');
    goldG.addColorStop(0.78, '#d9aa46');
    goldG.addColorStop(1, '#f8dc8c');
    pill(c, TX - 3.6, TY - 3.6, TW + 7.2, TH + 7.2);
    c.strokeStyle = goldG;
    c.lineWidth = 2.8;
    c.stroke();

    pill(c, TX - 2.3, TY - 2.3, TW + 4.6, TH + 4.6);
    c.strokeStyle = 'rgba(255,250,224,0.32)';
    c.lineWidth = 0.65;
    c.stroke();

    if (power > 0.04) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const rg = c.createRadialGradient(kx, CY, 44, kx, CY, 96);
      rg.addColorStop(0, this.rgba(0.32 * power, 0.2));
      rg.addColorStop(0.6, this.rgba(0.1 * power, 0));
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      pill(c, TX - 3.6, TY - 3.6, TW + 7.2, TH + 7.2);
      c.strokeStyle = rg;
      c.lineWidth = 2.4;
      c.stroke();
      c.restore();
    }

    for (const x of [TX + 80, TX + 150, TX + 220]) {
      this.drawHexScrew(c, x, TY - 8.8, 3.1);
      this.drawHexScrew(c, x, TY + TH + 8.8, 3.1);
    }
  }

  drawHexScrew(c, x, y, r) {
    c.beginPath();
    c.arc(x, y, r + 0.85, 0, Math.PI * 2);
    c.fillStyle = 'rgba(0,0,0,0.78)';
    c.fill();

    c.beginPath();
    c.arc(x, y, r + 0.85, Math.PI * 0.15, Math.PI * 0.85);
    c.strokeStyle = 'rgba(255,255,255,0.16)';
    c.lineWidth = 0.55;
    c.stroke();

    const sg = c.createRadialGradient(x - r * 0.36, y - r * 0.36, 0, x, y, r);
    sg.addColorStop(0, '#e3e7ee');
    sg.addColorStop(0.55, '#6a7079');
    sg.addColorStop(1, '#23272d');
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = sg;
    c.fill();

    traceHex(c, x, y, r * 0.56, Math.PI / 6);
    c.fillStyle = '#0c0e12';
    c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 0.45;
    c.stroke();
  }

  drawBay(c, t, open, power, kx) {
    const bgG = c.createLinearGradient(0, TY, 0, TY + TH);
    bgG.addColorStop(0, '#020407');
    bgG.addColorStop(0.35, '#070b11');
    bgG.addColorStop(0.5, '#0b1018');
    bgG.addColorStop(0.65, '#070b11');
    bgG.addColorStop(1, '#020407');
    c.fillStyle = bgG;
    c.fillRect(TX, TY, TW, TH);

    c.strokeStyle = 'rgba(92,150,180,0.055)';
    c.lineWidth = 0.55;
    const hr = 7.2;
    const dx = hr * 1.5;
    const dy = hr * Math.sqrt(3);
    for (let col = 0; col <= Math.ceil(TW / dx) + 1; col++) {
      const hx = TX + col * dx;
      const yOff = (col % 2) * (dy * 0.5);
      for (let row = 0; row <= Math.ceil(TH / dy) + 1; row++) {
        const hy = TY + row * dy + yOff - 4;
        traceHex(c, hx, hy, hr - 0.6, 0);
        c.stroke();
      }
    }

    for (let i = 1; i < N; i++) {
      const bx = TX + i * PW;
      c.fillStyle = '#04060a';
      c.fillRect(bx - 2.2, TY, 4.4, TH);
      c.fillStyle = 'rgba(130,175,205,0.12)';
      c.fillRect(bx - 0.6, TY, 1.2, TH);
    }

    c.fillStyle = '#030508';
    c.fillRect(TX, CY - 7.5, TW, 15);
    c.fillStyle = 'rgba(145,198,225,0.16)';
    c.fillRect(TX, CY - 7.5, TW, 0.9);
    c.fillRect(TX, CY + 6.6, TW, 0.9);

    for (const ry of [CY - 25, CY + 25]) {
      c.fillStyle = '#030508';
      c.fillRect(TX, ry - 1.6, TW, 3.2);
      c.fillStyle = 'rgba(120,172,202,0.13)';
      c.fillRect(TX, ry - 1.6, TW, 0.55);
    }

    for (let i = 0; i < N; i++) {
      const cx = TX + i * PW + PW * 0.5;
      const brG = c.createLinearGradient(0, CY - 10, 0, CY + 10);
      brG.addColorStop(0, '#29303a');
      brG.addColorStop(0.5, '#12161d');
      brG.addColorStop(1, '#252c36');
      c.fillStyle = brG;
      c.fillRect(cx - 5.5, CY - 10, 11, 3.2);
      c.fillRect(cx - 5.5, CY + 6.8, 11, 3.2);
      c.fillStyle = '#8b6826';
      c.fillRect(cx - 2.2, CY - 9.4, 4.4, 1.4);
      c.fillRect(cx - 2.2, CY + 8.0, 4.4, 1.4);
    }

    const e = open * power;
    if (e > 0.004) {
      c.save();
      c.globalCompositeOperation = 'lighter';

      const trenchG = c.createLinearGradient(0, CY - 26, 0, CY + 26);
      trenchG.addColorStop(0, 'rgba(0,0,0,0)');
      trenchG.addColorStop(0.32, this.rgba(0.11 * e, 0));
      trenchG.addColorStop(0.5, this.rgba(0.40 * e, 0.06));
      trenchG.addColorStop(0.68, this.rgba(0.11 * e, 0));
      trenchG.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = trenchG;
      c.fillRect(TX, CY - 26, TW, 52);

      c.fillStyle = this.rgba(0.28 * e, 0.14);
      c.fillRect(TX, CY - 25.4, TW, 0.85);
      c.fillRect(TX, CY + 24.55, TW, 0.85);

      c.fillStyle = this.rgba(0.62 * e, 0.16);
      c.fillRect(TX, CY - 1.9, TW, 3.8);
      c.fillStyle = this.rgba(0.92 * e, 0.72);
      c.fillRect(TX, CY - 0.65, TW, 1.3);

      const span = TW + 56;
      for (let n = 0; n < 6; n++) {
        const px = TX + (((t * 0.24 + n * 58) % span) + span) % span - 28;
        const streak = c.createLinearGradient(px - 18, CY, px + 18, CY);
        streak.addColorStop(0, 'rgba(0,0,0,0)');
        streak.addColorStop(0.5, this.rgba(0.85 * e, 0.62));
        streak.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = streak;
        c.fillRect(px - 18, CY - 2.1, 36, 4.2);

        const corePt = c.createRadialGradient(px, CY, 0, px, CY, 7.2);
        corePt.addColorStop(0, this.rgba(0.88 * e, 0.82));
        corePt.addColorStop(0.5, this.rgba(0.24 * e, 0.08));
        corePt.addColorStop(1, 'rgba(0,0,0,0)');
        c.fillStyle = corePt;
        c.fillRect(px - 7.2, CY - 7.2, 14.4, 14.4);
      }

      for (let n = 0; n < 4; n++) {
        const raw = ((n * 92 - t * 0.16) % span + span) % span;
        const px = TX + raw - 28;
        for (const ry of [CY - 25, CY + 25]) {
          const rg = c.createLinearGradient(px - 10, ry, px + 10, ry);
          rg.addColorStop(0, 'rgba(0,0,0,0)');
          rg.addColorStop(0.5, this.rgba(0.52 * e, 0.42));
          rg.addColorStop(1, 'rgba(0,0,0,0)');
          c.fillStyle = rg;
          c.fillRect(px - 10, ry - 0.9, 20, 1.8);
        }
      }

      const localPool = c.createRadialGradient(kx, CY, 20, kx, CY, 82);
      localPool.addColorStop(0, this.rgba(0.24 * power, 0));
      localPool.addColorStop(0.55, this.rgba(0.075 * power, 0));
      localPool.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = localPool;
      c.fillRect(kx - 82, TY, 164, TH);

      c.restore();
    }
  }

  drawPistons(c, t, power) {
    const v = this.v;
    for (let i = 0; i < N; i++) {
      const o = clamp(v.plates[i], 0, 1.15);
      if (o < 0.04) continue;

      const colX = TX + i * PW;
      const colMid = colX + PW * 0.5;
      const rattle = v.arcs * (h1(Math.floor(t / 40) * 7 + i) - 0.5) * 2.0;
      const topTargetY = CY - o * 38.5 - 1 + rattle;
      const botTargetY = CY + o * 36.5 + 1 - rattle;

      c.strokeStyle = 'rgba(54,66,80,0.45)';
      c.lineWidth = 1.25;
      c.beginPath();
      c.moveTo(colX + 12.5, CY - 10);
      c.lineTo(colMid, topTargetY + 4);
      c.lineTo(colX + PW - 12.5, CY - 10);
      c.moveTo(colX + 12.5, CY + 10);
      c.lineTo(colMid, botTargetY - 4);
      c.lineTo(colX + PW - 12.5, CY + 10);
      c.stroke();

      for (const offset of [12.5, PW - 12.5]) {
        const px = colX + offset;
        this.drawSinglePiston(c, px, CY - 8.5, topTargetY, true, power, o);
        this.drawSinglePiston(c, px, CY + 8.5, botTargetY, false, power, o);
      }
    }
  }

  drawSinglePiston(c, x, anchorY, plateEdgeY, isTop, power, o) {
    const dir = isTop ? -1 : 1;
    const dist = Math.abs(plateEdgeY - anchorY);
    if (dist < 2) return;

    const barrelLen = Math.min(13.5, dist * 0.72);
    const barrelEndY = anchorY + dir * barrelLen;

    c.fillStyle = '#1b2029';
    c.fillRect(x - 3.1, anchorY + (isTop ? -2.4 : -0.4), 6.2, 2.8);
    c.fillStyle = '#5a6474';
    c.beginPath();
    c.arc(x, anchorY + dir * 1.1, 1.15, 0, Math.PI * 2);
    c.fill();

    const rodTop = Math.min(barrelEndY, plateEdgeY);
    const rodH = Math.abs(plateEdgeY - barrelEndY);
    if (rodH > 0.5) {
      const rodG = c.createLinearGradient(x - 1.35, 0, x + 1.35, 0);
      rodG.addColorStop(0, '#3a414c');
      rodG.addColorStop(0.32, '#f0f7ff');
      rodG.addColorStop(0.58, '#96a2b2');
      rodG.addColorStop(1, '#1d2229');
      c.fillStyle = rodG;
      c.fillRect(x - 1.25, rodTop, 2.5, rodH);

      if (power > 0.05) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.fillStyle = this.rgba(0.42 * power * clamp(o), 0.3);
        c.fillRect(x - 0.35, rodTop, 0.72, rodH);
        c.restore();
      }

      c.fillStyle = '#2c333f';
      c.fillRect(x - 2.6, plateEdgeY + (isTop ? 0 : -2.6), 5.2, 2.6);
      c.fillStyle = '#8b95a6';
      c.fillRect(x - 1.8, plateEdgeY + (isTop ? 0.5 : -1.8), 3.6, 0.9);
    }

    const cylTop = Math.min(anchorY, barrelEndY);
    const cylG = c.createLinearGradient(x - 2.4, 0, x + 2.4, 0);
    cylG.addColorStop(0, '#14181f');
    cylG.addColorStop(0.35, '#4d5665');
    cylG.addColorStop(0.68, '#232832');
    cylG.addColorStop(1, '#0d1016');
    c.fillStyle = cylG;
    c.fillRect(x - 2.3, cylTop, 4.6, barrelLen);

    if (barrelLen > 7) {
      const midY = anchorY + dir * (barrelLen * 0.52);
      c.fillStyle = 'rgba(0,0,0,0.68)';
      c.fillRect(x - 2.4, midY - 0.5, 4.8, 1.0);
    }

    const glandY = barrelEndY - (isTop ? 0 : 2.2);
    const gCol = c.createLinearGradient(x - 2.7, 0, x + 2.7, 0);
    gCol.addColorStop(0, '#6e4c12');
    gCol.addColorStop(0.38, '#fce49e');
    gCol.addColorStop(0.75, '#b68329');
    gCol.addColorStop(1, '#4c3209');
    c.fillStyle = gCol;
    c.fillRect(x - 2.7, glandY, 5.4, 2.2);
  }

  drawChevronPlate(c, idx, x, side, o, power, dy, t) {
    c.save();
    c.translate(0, dy);

    const isTop = side === 'top';
    const dir = idx < 3 ? 1 : -1;
    const x0 = x + 0.75;
    const w0 = PW - 1.5;
    const outerY = isTop ? TY - 6 : TY + TH + 6;
    const gap = isTop ? -0.7 : 0.7;

    const seamPts = [0, 0.15, 0.30, 0.70, 0.85, 1].map((u) => [
      x0 + u * w0,
      CY + chevronSeamY(u) + gap,
    ]);

    const tracePlatePoly = () => {
      c.beginPath();
      if (isTop) {
        c.moveTo(x0, outerY);
        c.lineTo(x0 + w0, outerY);
        for (let p = seamPts.length - 1; p >= 0; p--) {
          c.lineTo(seamPts[p][0], seamPts[p][1]);
        }
      } else {
        for (let p = 0; p < seamPts.length; p++) {
          c.lineTo(seamPts[p][0], seamPts[p][1]);
        }
        c.lineTo(x0 + w0, outerY);
        c.lineTo(x0, outerY);
      }
      c.closePath();
    };

    if (o > 0.02) {
      c.save();
      c.shadowColor = 'rgba(0,0,0,0.9)';
      c.shadowBlur = 10;
      c.shadowOffsetY = isTop ? 5 : -5;
      tracePlatePoly();
      c.fillStyle = '#150203';
      c.fill();
      c.restore();
    }

    c.save();
    tracePlatePoly();
    c.clip();

    const yMin = isTop ? TY - 6 : CY - 6;
    const yMax = isTop ? CY + 6 : TY + TH + 6;

    const baseG = c.createLinearGradient(0, yMin, 0, yMax);
    if (isTop) {
      baseG.addColorStop(0, '#e52a34');
      baseG.addColorStop(0.22, '#ae131b');
      baseG.addColorStop(0.62, '#62070c');
      baseG.addColorStop(1, '#2b0305');
    } else {
      baseG.addColorStop(0, '#320407');
      baseG.addColorStop(0.32, '#860e15');
      baseG.addColorStop(0.76, '#cc1f28');
      baseG.addColorStop(1, '#6c0a0f');
    }
    c.fillStyle = baseG;
    c.fillRect(x0 - 1, yMin - 1, w0 + 2, yMax - yMin + 2);

    const inset = 6.2;
    const crestOuterY = isTop ? TY + 6 : TY + TH - 6;
    const crestInnerShift = isTop ? -9.5 : 9.5;
    const crestPts = [
      [x0 + inset, crestOuterY],
      [x0 + w0 - inset, crestOuterY],
      [x0 + w0 - inset, seamPts[4][1] + crestInnerShift],
      [seamPts[3][0] - 1.5, seamPts[3][1] + crestInnerShift],
      [seamPts[2][0] + 1.5, seamPts[2][1] + crestInnerShift],
      [x0 + inset, seamPts[1][1] + crestInnerShift],
    ];

    c.beginPath();
    c.moveTo(x0, outerY);
    c.lineTo(crestPts[0][0], crestPts[0][1]);
    c.lineTo(crestPts[5][0], crestPts[5][1]);
    c.lineTo(seamPts[0][0], seamPts[0][1]);
    c.closePath();
    c.fillStyle = dir > 0 ? 'rgba(255,198,182,0.14)' : 'rgba(0,0,0,0.32)';
    c.fill();

    c.beginPath();
    c.moveTo(x0 + w0, outerY);
    c.lineTo(crestPts[1][0], crestPts[1][1]);
    c.lineTo(crestPts[2][0], crestPts[2][1]);
    c.lineTo(seamPts[5][0], seamPts[5][1]);
    c.closePath();
    c.fillStyle = dir > 0 ? 'rgba(0,0,0,0.32)' : 'rgba(255,198,182,0.14)';
    c.fill();

    c.beginPath();
    for (let p = 0; p < crestPts.length; p++) {
      if (p === 0) c.moveTo(crestPts[p][0], crestPts[p][1]);
      else c.lineTo(crestPts[p][0], crestPts[p][1]);
    }
    c.closePath();
    const crownG = c.createLinearGradient(x0, yMin, x0 + w0, yMax);
    crownG.addColorStop(0, 'rgba(255,216,198,0.18)');
    crownG.addColorStop(0.45, 'rgba(255,155,140,0.03)');
    crownG.addColorStop(0.75, 'rgba(0,0,0,0.18)');
    crownG.addColorStop(1, 'rgba(0,0,0,0.30)');
    c.fillStyle = crownG;
    c.fill();

    c.strokeStyle = 'rgba(0,0,0,0.72)';
    c.lineWidth = 1.0;
    c.stroke();

    c.save();
    c.translate(0.75, isTop ? 0.75 : -0.75);
    c.strokeStyle = 'rgba(255,216,202,0.22)';
    c.lineWidth = 0.65;
    c.stroke();
    c.restore();

    const sheenG = c.createLinearGradient(
      dir > 0 ? x0 : x0 + w0,
      yMin,
      dir > 0 ? x0 + w0 : x0,
      yMax
    );
    sheenG.addColorStop(0, 'rgba(255,255,255,0)');
    sheenG.addColorStop(0.35, 'rgba(255,234,218,0.02)');
    sheenG.addColorStop(0.46, 'rgba(255,236,218,0.26)');
    sheenG.addColorStop(0.53, 'rgba(255,218,200,0.04)');
    sheenG.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = sheenG;
    c.fillRect(x0, yMin, w0, yMax - yMin);

    const ribY0 = isTop ? TY + 13.5 : TY + TH - 13.5;
    const ribY1 = isTop ? TY + 24.5 : TY + TH - 24.5;
    const rxStart = dir > 0 ? x0 + 6.5 : x0 + w0 - 6.5;
    const rxMid = dir > 0 ? x0 + w0 * 0.56 : x0 + w0 * 0.44;
    const rxEnd = dir > 0 ? x0 + w0 - 6.5 : x0 + 6.5;

    const traceGoldRib = (thick) => {
      c.beginPath();
      c.moveTo(rxStart, ribY0);
      c.lineTo(rxMid, ribY0);
      c.lineTo(rxEnd, ribY1);
      c.lineTo(rxEnd, ribY1 + (isTop ? thick : -thick));
      c.lineTo(rxMid - dir * 1.4, ribY0 + (isTop ? thick : -thick));
      c.lineTo(rxStart, ribY0 + (isTop ? thick : -thick));
      c.closePath();
    };

    c.save();
    c.translate(0, isTop ? 0.75 : -0.75);
    traceGoldRib(3.4);
    c.fillStyle = 'rgba(0,0,0,0.74)';
    c.fill();
    c.restore();

    const ribG = c.createLinearGradient(x0, ribY0, x0 + w0, ribY1);
    ribG.addColorStop(0, '#9e6f1e');
    ribG.addColorStop(0.32, '#fff2b8');
    ribG.addColorStop(0.62, '#c89432');
    ribG.addColorStop(1, '#785010');
    traceGoldRib(2.8);
    c.fillStyle = ribG;
    c.fill();

    c.strokeStyle = 'rgba(255,250,226,0.42)';
    c.lineWidth = 0.55;
    c.beginPath();
    c.moveTo(rxStart + dir * 0.6, ribY0 + (isTop ? 0.45 : -0.45));
    c.lineTo(rxMid, ribY0 + (isTop ? 0.45 : -0.45));
    c.lineTo(rxEnd - dir * 0.6, ribY1 + (isTop ? 0.45 : -0.45));
    c.stroke();

    const ventY = isTop ? TY + 7.8 : TY + TH - 9.4;
    c.fillStyle = 'rgba(0,0,0,0.68)';
    c.fillRect(x0 + w0 * 0.34, ventY, w0 * 0.32, 1.6);
    c.fillStyle = 'rgba(255,210,195,0.16)';
    c.fillRect(x0 + w0 * 0.34, isTop ? ventY + 1.6 : ventY - 0.6, w0 * 0.32, 0.55);

    const lipThick = 4.6;
    const lipDir = isTop ? -1 : 1;
    c.beginPath();
    for (let p = 0; p < seamPts.length; p++) {
      if (p === 0) c.moveTo(seamPts[p][0], seamPts[p][1]);
      else c.lineTo(seamPts[p][0], seamPts[p][1]);
    }
    for (let p = seamPts.length - 1; p >= 0; p--) {
      c.lineTo(seamPts[p][0], seamPts[p][1] + lipDir * lipThick);
    }
    c.closePath();

    const lipG = c.createLinearGradient(0, CY - 9, 0, CY + 9);
    lipG.addColorStop(0, '#fff4be');
    lipG.addColorStop(0.35, '#d4a13c');
    lipG.addColorStop(0.68, '#795212');
    lipG.addColorStop(1, '#d8aa4a');
    c.fillStyle = lipG;
    c.fill();

    c.beginPath();
    for (let p = 0; p < seamPts.length; p++) {
      const sy = seamPts[p][1] + lipDir * lipThick;
      if (p === 0) c.moveTo(seamPts[p][0], sy);
      else c.lineTo(seamPts[p][0], sy);
    }
    c.strokeStyle = 'rgba(0,0,0,0.82)';
    c.lineWidth = 1.05;
    c.stroke();

    c.beginPath();
    for (let p = 0; p < seamPts.length; p++) {
      const sy = seamPts[p][1] + lipDir * 0.9;
      if (p === 0) c.moveTo(seamPts[p][0], sy);
      else c.lineTo(seamPts[p][0], sy);
    }
    c.strokeStyle = 'rgba(255,250,224,0.48)';
    c.lineWidth = 0.7;
    c.stroke();

    const swarm = this.v.swarm;
    if (swarm > 0.04) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const hr = 2.6;
      const hdx = hr * 1.72;
      const hdy = hr * 1.92;
      const waveDist = 5 + (((t * 0.022 + idx * 5.3) % 16 + 16) % 16);
      for (let gx = x0 + 2.5; gx < x0 + w0 - 2; gx += hdx) {
        const u = clamp((gx - x0) / w0);
        const edgeY = CY + chevronSeamY(u) + gap;
        const colIdx = Math.round(gx / hdx);
        for (let row = 0; row < 4; row++) {
          const distFromEdge = 5.5 + row * hdy + (colIdx % 2) * (hdy * 0.45);
          const gy = edgeY + (isTop ? -distFromEdge : distFromEdge);
          const waveBand = Math.exp(-Math.pow((distFromEdge - waveDist) / 5.2, 2));
          const edgeProximity = clamp(1 - distFromEdge / 26);
          const jitter = h1(idx * 41 + colIdx * 11 + row * 17);
          const cellGlow = (waveBand * 0.78 + edgeProximity * 0.35) * swarm * (0.45 + 0.55 * jitter);
          if (cellGlow < 0.08) continue;
          const isCyanTile = jitter > 0.54;
          traceHex(c, gx, gy, hr * 0.82, Math.PI / 6);
          if (jitter > 0.78) {
            c.fillStyle = isCyanTile
              ? `rgba(72,224,255,${(0.24 * cellGlow).toFixed(3)})`
              : `rgba(255,216,112,${(0.28 * cellGlow).toFixed(3)})`;
            c.fill();
          }
          c.strokeStyle = isCyanTile
            ? `rgba(92,230,255,${(0.46 * cellGlow).toFixed(3)})`
            : `rgba(255,222,126,${(0.52 * cellGlow).toFixed(3)})`;
          c.lineWidth = 0.52;
          c.stroke();
        }
      }
      c.restore();
    }

    c.fillStyle = 'rgba(255,214,200,0.16)';
    c.fillRect(x0, yMin, 1.0, yMax - yMin);
    c.fillStyle = 'rgba(0,0,0,0.54)';
    c.fillRect(x0 + w0 - 1.1, yMin, 1.1, yMax - yMin);

    const rivetY = isTop ? TY + 4.5 : TY + TH - 4.5;
    this.drawHexScrew(c, x0 + 4.5, rivetY, 1.35);
    this.drawHexScrew(c, x0 + w0 - 4.5, rivetY, 1.35);

    const rim = clamp(o) * power;
    if (rim > 0.01) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      c.beginPath();
      for (let p = 0; p < seamPts.length; p++) {
        if (p === 0) c.moveTo(seamPts[p][0], seamPts[p][1]);
        else c.lineTo(seamPts[p][0], seamPts[p][1]);
      }
      c.strokeStyle = this.rgba(0.84 * rim, 0.32);
      c.lineWidth = 1.6;
      c.stroke();

      const rg = c.createLinearGradient(0, CY, 0, isTop ? CY - 13 : CY + 13);
      rg.addColorStop(0, this.rgba(0.22 * rim, 0.04));
      rg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = rg;
      c.fillRect(x0, isTop ? CY - 13 : CY - 2, w0, 15);
      c.restore();
    }

    c.restore();
    c.restore();
  }

  drawSeamNanotech(c, t, kx) {
    const v = this.v;
    const swarm = v.swarm;
    if (swarm < 0.01) return;

    c.save();
    c.globalCompositeOperation = 'lighter';

    for (const p of SEAM_NANOS) {
      const o = clamp(v.plates[p.col], 0, 1);
      const colActive = sm(0.015, 0.22, o) * swarm;
      if (colActive < 0.02) continue;

      const baseX = TX + p.col * PW + 0.75 + p.u * (PW - 1.5);
      const shift = p.isTop ? -o * 38.5 : o * 36.5;
      const baseY = CY + chevronSeamY(p.u) + shift;

      const rawProg = ((t * 0.0012 * p.speed + p.phase) % 1 + 1) % 1;
      const prog = this.on ? rawProg : 1 - rawProg;

      const angToKnob = Math.atan2(CY - baseY, kx - baseX);
      const targetX = kx - Math.cos(angToKnob) * (KR + 2);
      const targetY = CY - Math.sin(angToKnob) * (KR * 0.65);

      const flow = ease.inOutSine(prog);
      const px = lerp(baseX, targetX, flow * 0.62);
      const py = lerp(baseY, targetY, flow * 0.56) + Math.sin(prog * Math.PI) * p.driftY * (p.isTop ? 0.62 : -0.62);

      const prevFlow = ease.inOutSine(clamp(prog - (this.on ? 0.06 : -0.06)));
      const tailX = lerp(baseX, targetX, prevFlow * 0.62);
      const tailY = lerp(baseY, targetY, prevFlow * 0.56) + Math.sin(prevFlow * Math.PI) * p.driftY * (p.isTop ? 0.62 : -0.62);

      const env = Math.sin(prog * Math.PI);
      const shimmer = 0.65 + 0.35 * Math.sin(t * 0.016 + p.twinkle);
      const alpha = clamp(env * colActive * shimmer * 0.94, 0, 1);
      if (alpha < 0.03) continue;

      const sz = p.size * (0.68 + 0.42 * env);
      const rot = p.rot0 + t * 0.002 * p.spin;

      let fillCol, strokeCol, tailCol;
      if (p.tone < 0.50) {
        fillCol = `rgba(255,210,100,${(alpha * 0.84).toFixed(3)})`;
        strokeCol = `rgba(255,248,214,${(alpha * 0.92).toFixed(3)})`;
        tailCol = `rgba(255,196,82,${(alpha * 0.28).toFixed(3)})`;
      } else if (p.tone < 0.86) {
        fillCol = `rgba(54,220,255,${(alpha * 0.80).toFixed(3)})`;
        strokeCol = `rgba(205,250,255,${(alpha * 0.92).toFixed(3)})`;
        tailCol = `rgba(48,210,255,${(alpha * 0.28).toFixed(3)})`;
      } else {
        fillCol = `rgba(255,152,58,${(alpha * 0.78).toFixed(3)})`;
        strokeCol = `rgba(255,232,180,${(alpha * 0.9).toFixed(3)})`;
        tailCol = `rgba(255,142,48,${(alpha * 0.26).toFixed(3)})`;
      }

      c.beginPath();
      c.moveTo(tailX, tailY);
      c.lineTo(px, py);
      c.strokeStyle = tailCol;
      c.lineWidth = 0.75;
      c.stroke();

      traceHex(c, px, py, sz, rot);
      c.fillStyle = fillCol;
      c.fill();
      c.strokeStyle = strokeCol;
      c.lineWidth = 0.45;
      c.stroke();
    }

    c.restore();
  }

  drawOrbitalNanotech(c, kx, t) {
    const swarm = this.v.swarm;
    if (swarm < 0.01) return;

    c.save();
    c.translate(kx, CY);
    c.globalCompositeOperation = 'lighter';

    for (const p of ORBIT_NANOS) {
      const cyc = ((t * 0.00098 + p.phase) % 1 + 1) % 1;
      const prog = this.on ? cyc : 1 - cyc;
      const env = Math.sin(prog * Math.PI);
      const alpha = clamp(env * swarm * 0.95, 0, 1);
      if (alpha < 0.03) continue;

      const ang = p.ang0 + t * 0.00145 * p.angSpd + prog * 1.15;
      const rad = lerp(p.rad0, p.radTarget, ease.outCubic(prog)) + Math.sin(t * 0.008 + p.phase * 12) * p.wobble * 0.32;
      const px = Math.cos(ang) * rad;
      const py = Math.sin(ang) * rad;
      const sz = p.size * (0.62 + 0.48 * env);

      traceHex(c, px, py, sz, ang + p.rot0);
      if (p.tone < 0.52) {
        c.fillStyle = `rgba(252,208,100,${(alpha * 0.80).toFixed(3)})`;
        c.strokeStyle = `rgba(255,248,216,${(alpha * 0.92).toFixed(3)})`;
      } else {
        c.fillStyle = `rgba(52,220,255,${(alpha * 0.78).toFixed(3)})`;
        c.strokeStyle = `rgba(210,252,255,${(alpha * 0.92).toFixed(3)})`;
      }
      c.fill();
      c.lineWidth = 0.45;
      c.stroke();
    }

    c.restore();
  }

  drawIgnitionShockwave(c) {
    const f = this.v.flash;
    if (f <= 0.01) return;

    const p = 1 - f;
    const r = lerp(KR - 2, KR + 108, ease.outCubic(p));
    const a = f * f;

    c.save();
    c.globalCompositeOperation = 'lighter';

    c.beginPath();
    c.arc(this.shockX, CY, r, 0, Math.PI * 2);
    c.strokeStyle = `rgba(48,214,255,${(0.45 * a).toFixed(3)})`;
    c.lineWidth = 6.5 * f + 1.5;
    c.stroke();

    c.beginPath();
    c.arc(this.shockX, CY, r, 0, Math.PI * 2);
    c.strokeStyle = `rgba(225,252,255,${(0.88 * a).toFixed(3)})`;
    c.lineWidth = 1.5;
    c.stroke();

    if (r > KR + 12) {
      c.beginPath();
      c.arc(this.shockX, CY, r - 11, 0, Math.PI * 2);
      c.strokeStyle = `rgba(88,228,255,${(0.32 * a).toFixed(3)})`;
      c.lineWidth = 1.0;
      c.stroke();
    }

    c.restore();
  }

  drawKnob(c, kx, t, power) {
    const v = this.v;
    c.save();
    c.translate(kx, CY);

    c.save();
    c.shadowColor = 'rgba(0,0,0,0.88)';
    c.shadowBlur = 20;
    c.shadowOffsetY = 8;
    circle(c, KR);
    c.fillStyle = '#000';
    c.fill();
    c.restore();

    let g = c.createLinearGradient(-KR, -KR, KR, KR);
    g.addColorStop(0, '#fff4c4');
    g.addColorStop(0.24, '#cf9c38');
    g.addColorStop(0.52, '#5e3d0b');
    g.addColorStop(0.78, '#dfb04e');
    g.addColorStop(1, '#714b12');
    circle(c, KR);
    c.fillStyle = g;
    c.fill();

    circle(c, KR - 0.7);
    c.strokeStyle = 'rgba(255,250,224,0.52)';
    c.lineWidth = 1.1;
    c.stroke();

    const triAngles = [-Math.PI / 6, Math.PI / 2, (7 * Math.PI) / 6];
    for (const a of triAngles) {
      c.beginPath();
      c.arc(0, 0, KR - 0.4, a - 0.24, a + 0.24);
      c.arc(0, 0, 49.4, a + 0.19, a - 0.19, true);
      c.closePath();
      const lg = c.createLinearGradient(
        Math.cos(a) * KR, Math.sin(a) * KR,
        Math.cos(a + Math.PI) * KR, Math.sin(a + Math.PI) * KR
      );
      lg.addColorStop(0, '#5a606c');
      lg.addColorStop(0.5, '#1d2128');
      lg.addColorStop(1, '#3b404a');
      c.fillStyle = lg;
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.68)';
      c.lineWidth = 0.8;
      c.stroke();
    }

    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      this.drawHexScrew(c, Math.cos(a) * 52.7, Math.sin(a) * 52.7, 1.85);
    }

    g = c.createLinearGradient(0, -49.2, 0, 49.2);
    g.addColorStop(0, '#585e68');
    g.addColorStop(0.38, '#1a1d23');
    g.addColorStop(0.7, '#111419');
    g.addColorStop(1, '#3f444d');
    circle(c, 49.2);
    c.fillStyle = g;
    c.fill();

    circle(c, 48.9);
    c.strokeStyle = 'rgba(255,255,255,0.18)';
    c.lineWidth = 0.7;
    c.stroke();

    c.strokeStyle = 'rgba(255,255,255,0.12)';
    c.lineWidth = 0.65;
    for (let i = 0; i < 36; i++) {
      const a = (i / 36) * Math.PI * 2;
      const rIn = i % 3 === 0 ? 44.8 : 46.2;
      c.beginPath();
      c.moveTo(Math.cos(a) * rIn, Math.sin(a) * rIn);
      c.lineTo(Math.cos(a) * 48.2, Math.sin(a) * 48.2);
      c.stroke();
    }

    const wellR = 43.8;
    g = c.createRadialGradient(0, 0, 4, 0, 0, wellR);
    g.addColorStop(0, '#0a1826');
    g.addColorStop(0.68, '#040910');
    g.addColorStop(1, '#010306');
    circle(c, wellR);
    c.fillStyle = g;
    c.fill();

    circle(c, 42.2);
    c.strokeStyle = 'rgba(130,190,220,0.12)';
    c.lineWidth = 0.85;
    c.stroke();

    if (power > 0.01) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      g = c.createRadialGradient(0, 0, 8, 0, 0, wellR);
      g.addColorStop(0, this.rgba(0.24 * power, 0));
      g.addColorStop(0.62, this.rgba(0.10 * power, 0));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      circle(c, wellR);
      c.fillStyle = g;
      c.fill();
      c.restore();
    }

    const isCyanMode = this.on && this.q >= 0.75;
    for (let j = 0; j < COILS; j++) {
      const a = (j / COILS) * Math.PI * 2 - Math.PI / 2;
      const litCoil = v.coils[j];

      c.beginPath();
      c.arc(0, 0, 41.8, a - 0.255, a + 0.255);
      c.arc(0, 0, 27.8, a + 0.205, a - 0.205, true);
      c.closePath();
      c.fillStyle = '#03060b';
      c.fill();

      c.beginPath();
      c.arc(0, 0, 40.8, a - 0.235, a + 0.235);
      c.arc(0, 0, 28.6, a + 0.19, a - 0.19, true);
      c.closePath();
      g = c.createRadialGradient(0, 0, 28.4, 0, 0, 41.2);
      if (isCyanMode && litCoil > 0.2) {
        g.addColorStop(0, '#0c1c2a');
        g.addColorStop(0.45, '#1d3c52');
        g.addColorStop(0.76, '#2a5672');
        g.addColorStop(1, '#0d1a26');
      } else {
        g.addColorStop(0, '#2e180b');
        g.addColorStop(0.42, '#995c2a');
        g.addColorStop(0.72, '#c58042');
        g.addColorStop(1, '#43240f');
      }
      c.fillStyle = g;
      c.fill();

      if (litCoil > 0.01) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.shadowColor = this.rgba(0.95, 0);
        c.shadowBlur = 7.5 * litCoil;
        c.beginPath();
        c.arc(0, 0, 40.2, a - 0.215, a + 0.215);
        c.arc(0, 0, 29.2, a + 0.175, a - 0.175, true);
        c.closePath();
        c.fillStyle = this.rgba(0.58 * litCoil, 0.10);
        c.fill();

        c.shadowBlur = 0;
        c.beginPath();
        c.arc(0, 0, 34.8, a - 0.165, a + 0.165);
        c.strokeStyle = this.rgba(0.94 * litCoil, 0.62);
        c.lineWidth = 1.5;
        c.stroke();
        c.restore();
      }

      for (let w = -2; w <= 2; w++) {
        const b = a + w * 0.082;
        const cos = Math.cos(b);
        const sin = Math.sin(b);
        c.strokeStyle = 'rgba(0,0,0,0.72)';
        c.lineWidth = 0.85;
        c.beginPath();
        c.moveTo(cos * 28.8, sin * 28.8);
        c.lineTo(cos * 40.4, sin * 40.4);
        c.stroke();

        c.strokeStyle = litCoil > 0.12 ? this.rgba(0.50 * litCoil, 0.25) : 'rgba(255,212,164,0.24)';
        c.lineWidth = 0.5;
        c.beginPath();
        c.moveTo(Math.cos(b + 0.018) * 29.3, Math.sin(b + 0.018) * 29.3);
        c.lineTo(Math.cos(b + 0.018) * 39.8, Math.sin(b + 0.018) * 39.8);
        c.stroke();
      }

      c.beginPath();
      c.arc(0, 0, 43.2, a - 0.068, a + 0.068);
      c.arc(0, 0, 39.2, a + 0.056, a - 0.056, true);
      c.closePath();
      c.fillStyle = '#585f6b';
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.68)';
      c.lineWidth = 0.45;
      c.stroke();
    }

    c.save();
    c.rotate(-this.angle * 1.45);
    const BLADES = 9;
    for (let b = 0; b < BLADES; b++) {
      const a0 = (b / BLADES) * Math.PI * 2;
      const aMid = a0 + 0.24;
      const aEnd = a0 + 0.44;
      c.beginPath();
      c.moveTo(Math.cos(a0) * 16.5, Math.sin(a0) * 16.5);
      c.quadraticCurveTo(Math.cos(aMid) * 21.8, Math.sin(aMid) * 21.8, Math.cos(aEnd) * 27.6, Math.sin(aEnd) * 27.6);
      c.lineTo(Math.cos(aEnd + 0.18) * 26.8, Math.sin(aEnd + 0.18) * 26.8);
      c.quadraticCurveTo(Math.cos(aMid + 0.14) * 21.0, Math.sin(aMid + 0.14) * 21.0, Math.cos(a0 + 0.18) * 16.5, Math.sin(a0 + 0.18) * 16.5);
      c.closePath();

      const bg = c.createLinearGradient(
        Math.cos(a0) * 16, Math.sin(a0) * 16,
        Math.cos(aEnd) * 27, Math.sin(aEnd) * 27
      );
      bg.addColorStop(0, '#16202a');
      bg.addColorStop(0.55, '#687484');
      bg.addColorStop(1, '#232c36');
      c.fillStyle = bg;
      c.fill();

      if (power > 0.03) {
        c.save();
        c.globalCompositeOperation = 'lighter';
        c.strokeStyle = this.rgba(0.42 * power, 0.25);
        c.lineWidth = 0.72;
        c.stroke();
        c.restore();
      }
    }
    c.restore();

    c.save();
    c.rotate(this.angle * 0.92);
    for (let s = 0; s < 6; s++) {
      const a0 = (s / 6) * Math.PI * 2 + 0.11;
      const a1 = ((s + 1) / 6) * Math.PI * 2 - 0.11;
      c.beginPath();
      c.arc(0, 0, 28.0, a0, a1);
      c.arc(0, 0, 25.2, a1, a0, true);
      c.closePath();

      g = c.createLinearGradient(-28, -28, 28, 28);
      g.addColorStop(0, '#fae094');
      g.addColorStop(0.5, '#6e4c14');
      g.addColorStop(1, '#cfa042');
      c.fillStyle = g;
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.55)';
      c.lineWidth = 0.5;
      c.stroke();
    }

    c.fillStyle = power > 0.1 ? this.rgba(0.55 + 0.45 * power, 0.42) : 'rgba(136,144,154,0.45)';
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      c.fillRect(Math.cos(a) * 28.5 - 0.6, Math.sin(a) * 28.5 - 0.6, 1.2, 1.2);
    }
    c.restore();

    const cr = v.core;
    const breathe = this.q >= 0.75 && this.on ? 0.96 + 0.04 * Math.sin(t * 0.0075) : 1;

    traceMark85Core(c, 25.2, 0.24);
    const frameOuterG = c.createLinearGradient(-22, -22, 22, 24);
    frameOuterG.addColorStop(0, '#d2dce8');
    frameOuterG.addColorStop(0.32, '#5a6370');
    frameOuterG.addColorStop(0.62, '#1d222a');
    frameOuterG.addColorStop(1, '#758090');
    c.fillStyle = frameOuterG;
    c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.88)';
    c.lineWidth = 1.1;
    c.stroke();

    traceMark85Core(c, 23.3, 0.24);
    c.strokeStyle = 'rgba(242,198,104,0.72)';
    c.lineWidth = 1.05;
    c.stroke();

    traceMark85Core(c, 20.6, 0.23);
    const cavityG = c.createRadialGradient(0, -1, 1, 0, 0, 21);
    cavityG.addColorStop(0, '#0d2234');
    cavityG.addColorStop(0.7, '#040b14');
    cavityG.addColorStop(1, '#020509');
    c.fillStyle = cavityG;
    c.fill();

    if (cr > 0.01) {
      c.save();
      traceMark85Core(c, 20.2, 0.23);
      c.clip();
      c.globalCompositeOperation = 'lighter';

      const pG = c.createRadialGradient(0, 0, 1.5, 0, 0, 20.5);
      pG.addColorStop(0, `rgba(255,255,255,${(0.95 * cr).toFixed(3)})`);
      pG.addColorStop(0.32, this.rgba(0.96 * cr, 0.36));
      pG.addColorStop(0.70, this.rgba(0.78 * cr, 0.02));
      pG.addColorStop(1, this.rgba(0.45 * cr, 0));
      c.fillStyle = pG;
      c.fillRect(-24, -24, 48, 48);

      traceMark85Core(c, 16.8, 0.23);
      c.strokeStyle = `rgba(225,252,255,${(0.92 * cr).toFixed(3)})`;
      c.lineWidth = 1.85;
      c.stroke();

      traceMark85Core(c, 12.2, 0.24);
      c.fillStyle = this.rgba(0.86 * cr, 0.48);
      c.fill();
      c.strokeStyle = `rgba(255,255,255,${(0.94 * cr).toFixed(3)})`;
      c.lineWidth = 1.05;
      c.stroke();

      c.restore();
    } else {
      traceMark85Core(c, 15.6, 0.23);
      c.strokeStyle = 'rgba(105,148,175,0.22)';
      c.lineWidth = 0.9;
      c.stroke();
      traceMark85Core(c, 10.2, 0.24);
      c.fillStyle = '#0d151d';
      c.fill();
      c.strokeStyle = 'rgba(130,175,205,0.22)';
      c.lineWidth = 0.7;
      c.stroke();
    }

    for (const a of triAngles) {
      const cos = Math.cos(a);
      const sin = Math.sin(a);
      const nx = -sin;
      const ny = cos;
      c.beginPath();
      c.moveTo(cos * 6.8 + nx * 1.35, sin * 6.8 + ny * 1.35);
      c.lineTo(cos * 21.0 + nx * 2.1, sin * 21.0 + ny * 2.1);
      c.lineTo(cos * 21.0 - nx * 2.1, sin * 21.0 - ny * 2.1);
      c.lineTo(cos * 6.8 - nx * 1.35, sin * 6.8 - ny * 1.35);
      c.closePath();

      const strutG = c.createLinearGradient(
        cos * 7 + nx * 2, sin * 7 + ny * 2,
        cos * 21 - nx * 2, sin * 21 - ny * 2
      );
      strutG.addColorStop(0, '#a6b2c2');
      strutG.addColorStop(0.48, '#28303b');
      strutG.addColorStop(1, '#5d6878');
      c.fillStyle = strutG;
      c.fill();
      c.strokeStyle = 'rgba(0,0,0,0.78)';
      c.lineWidth = 0.55;
      c.stroke();

      c.beginPath();
      c.arc(cos * 19.3, sin * 19.3, 0.9, 0, Math.PI * 2);
      c.fillStyle = '#12161d';
      c.fill();
      c.strokeStyle = 'rgba(220,235,250,0.32)';
      c.lineWidth = 0.35;
      c.stroke();
    }

    traceMark85Core(c, 7.6, 0.26);
    c.lineWidth = 1.65;
    c.strokeStyle = '#313944';
    c.stroke();
    traceMark85Core(c, 7.3, 0.26);
    c.lineWidth = 0.55;
    c.strokeStyle = 'rgba(220,238,255,0.48)';
    c.stroke();

    traceMark85Core(c, 5.4, 0.26);
    if (cr > 0.01) {
      const jcG = c.createRadialGradient(0, 0, 0, 0, 0, 5.6);
      jcG.addColorStop(0, `rgba(255,255,255,${cr.toFixed(3)})`);
      jcG.addColorStop(0.62, this.rgba(0.95 * cr, 0.52));
      jcG.addColorStop(1, this.rgba(0.85 * cr, 0.1));
      c.fillStyle = jcG;
      c.fill();
    } else {
      const offG = c.createRadialGradient(-1.5, -1.5, 0, 0, 0, 5.6);
      offG.addColorStop(0, '#465462');
      offG.addColorStop(1, '#0c1116');
      c.fillStyle = offG;
      c.fill();
    }

    if (cr > 0.01) {
      c.save();
      c.globalCompositeOperation = 'lighter';
      const bloomR = 54 * breathe;
      g = c.createRadialGradient(0, 0, 3, 0, 0, bloomR);
      g.addColorStop(0, this.rgba(0.34 * cr, 0.38));
      g.addColorStop(0.34, this.rgba(0.15 * cr, 0.03));
      g.addColorStop(0.72, this.rgba(0.05 * cr, 0));
      g.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = g;
      c.fillRect(-bloomR, -bloomR, bloomR * 2, bloomR * 2);
      c.restore();
    }

    c.save();
    circle(c, wellR);
    c.clip();

    g = c.createLinearGradient(-34, -40, 12, 6);
    g.addColorStop(0, 'rgba(225,244,255,0.22)');
    g.addColorStop(0.55, 'rgba(170,224,255,0.06)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    c.beginPath();
    c.ellipse(-10, -18, 35, 20, -0.5, 0, Math.PI * 2);
    c.fillStyle = g;
    c.fill();

    c.beginPath();
    c.arc(0, 0, wellR - 1.8, -Math.PI * 0.84, -Math.PI * 0.48);
    c.strokeStyle = 'rgba(235,248,255,0.36)';
    c.lineWidth = 1.4;
    c.lineCap = 'round';
    c.stroke();

    c.beginPath();
    c.ellipse(-22, -26, 5.4, 2.0, -0.68, 0, Math.PI * 2);
    c.fillStyle = 'rgba(255,255,255,0.64)';
    c.fill();

    c.beginPath();
    c.arc(0, 0, wellR - 1.6, Math.PI * 0.12, Math.PI * 0.44);
    c.strokeStyle = power > 0.08 ? this.rgba(0.42 * power, 0.22) : 'rgba(140,206,255,0.16)';
    c.lineWidth = 1.7;
    c.lineCap = 'round';
    c.stroke();

    circle(c, wellR - 0.5);
    c.strokeStyle = 'rgba(0,0,0,0.62)';
    c.lineWidth = 2.2;
    c.stroke();

    c.restore();
    c.restore();
  }

  drawArcs(c, kx, t, open) {
    const v = this.v;
    const seed = Math.floor(t / 50);
    const a = v.arcs;

    c.save();
    c.globalCompositeOperation = 'lighter';
    c.lineJoin = 'round';
    c.lineCap = 'round';

    for (let b = 0; b < 6; b++) {
      if (h1(seed * 11 + b * 3.7) > 0.34 + 0.66 * a) continue;
      const top = b % 2 === 0;
      const r = h1(seed * 5 + b * 1.3);
      const left = h1(seed * 2 + b * 9.1) < 0.5;
      const ex = left ? lerp(TX + 12, kx - 60, r) : lerp(kx + 60, TX + TW - 12, r);
      const ey = top ? CY - open * 37.5 + 1.5 : CY + open * 36.0 - 1.5;
      const ang = Math.atan2(ey - CY, ex - kx);
      const sx = kx + Math.cos(ang) * (KR - 1.5);
      const sy = CY + Math.sin(ang) * (KR - 1.5);

      const pts = [[sx, sy]];
      const segs = 7;
      const dx = ex - sx;
      const dy = ey - sy;
      const len = Math.hypot(dx, dy) || 1;
      const nx = -dy / len;
      const ny = dx / len;

      for (let i = 1; i < segs; i++) {
        const f = i / segs;
        const off = (h1(seed * 31 + b * 17 + i * 3.3) - 0.5) * Math.min(18, len * 0.36);
        pts.push([sx + dx * f + nx * off, sy + dy * f + ny * off]);
      }
      pts.push([ex, ey]);

      const forks = [];
      for (const fi of [2, 4]) {
        if (h1(seed * 19 + b * 7.3 + fi * 5.1) > 0.56) continue;
        const [bx, by] = pts[fi];
        const fAng = ang + (h1(seed * 23 + b * 13 + fi) - 0.5) * 1.65;
        const fLen = 9 + h1(seed * 29 + b * 3.1 + fi) * 17;
        const mx = bx + Math.cos(fAng) * fLen * 0.52 + (h1(seed * 37 + b + fi) - 0.5) * 5;
        const my = by + Math.sin(fAng) * fLen * 0.52 + (h1(seed * 41 + b + fi) - 0.5) * 5;
        const tx = bx + Math.cos(fAng) * fLen;
        const ty = by + Math.sin(fAng) * fLen;
        forks.push([[bx, by], [mx, my], [tx, ty]]);
      }

      const traceAll = () => {
        c.beginPath();
        for (let i = 0; i < pts.length; i++) {
          if (i === 0) c.moveTo(pts[i][0], pts[i][1]);
          else c.lineTo(pts[i][0], pts[i][1]);
        }
        for (const fk of forks) {
          c.moveTo(fk[0][0], fk[0][1]);
          c.lineTo(fk[1][0], fk[1][1]);
          c.lineTo(fk[2][0], fk[2][1]);
        }
      };

      traceAll();
      c.strokeStyle = this.rgba(0.18 * a, 0);
      c.lineWidth = 4.2;
      c.stroke();

      traceAll();
      c.strokeStyle = this.rgba(0.84 * a, 0.22);
      c.lineWidth = 1.55;
      c.stroke();

      traceAll();
      c.strokeStyle = `rgba(255,255,255,${(0.95 * a).toFixed(3)})`;
      c.lineWidth = 0.6;
      c.stroke();

      const hg = c.createRadialGradient(ex, ey, 0, ex, ey, 7.5);
      hg.addColorStop(0, this.rgba(0.88 * a, 0.65));
      hg.addColorStop(0.5, this.rgba(0.28 * a, 0.1));
      hg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = hg;
      c.fillRect(ex - 7.5, ey - 7.5, 15, 15);
    }

    c.restore();
  }

  drawRing(c, kx) {
    const v = this.v;
    const a = v.ring;
    if (a < 0.01) return;

    const ringR = 60.5;
    const ch = v.charge;

    c.save();
    c.translate(kx, CY);
    c.lineCap = 'round';

    c.beginPath();
    c.arc(0, 0, ringR, 0, Math.PI * 2);
    c.strokeStyle = `rgba(0,0,0,${(0.6 * a).toFixed(3)})`;
    c.lineWidth = 3.8;
    c.stroke();

    c.save();
    c.globalCompositeOperation = 'lighter';

    if (ch > 0.002) {
      c.shadowColor = this.rgba(0.95, 0);
      c.shadowBlur = 6.5;
      c.beginPath();
      c.arc(0, 0, ringR, -Math.PI / 2, -Math.PI / 2 + ch * Math.PI * 2);
      c.strokeStyle = this.rgba(0.95 * a, 0.24);
      c.lineWidth = 2.4;
      c.stroke();
      c.shadowBlur = 0;

      const ea = -Math.PI / 2 + ch * Math.PI * 2;
      const lx = Math.cos(ea) * ringR;
      const ly = Math.sin(ea) * ringR;
      const lg = c.createRadialGradient(lx, ly, 0, lx, ly, 6.5);
      lg.addColorStop(0, `rgba(255,255,255,${a.toFixed(3)})`);
      lg.addColorStop(0.5, this.rgba(0.55 * a, 0.18));
      lg.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = lg;
      c.fillRect(lx - 6.5, ly - 6.5, 13, 13);
    }

    for (let i = 0; i < 40; i++) {
      const an = -Math.PI / 2 + (i / 40) * Math.PI * 2;
      const isLit = i / 40 < ch;
      const tickLen = i % 5 === 0 ? 3.2 : 1.7;
      c.beginPath();
      c.moveTo(Math.cos(an) * (ringR + 2.5), Math.sin(an) * (ringR + 2.5));
      c.lineTo(Math.cos(an) * (ringR + 2.5 + tickLen), Math.sin(an) * (ringR + 2.5 + tickLen));
      c.strokeStyle = isLit ? this.rgba(0.92 * a, 0.3) : `rgba(255,255,255,${(0.12 * a).toFixed(3)})`;
      c.lineWidth = 0.85;
      c.stroke();
    }

    c.restore();
    c.restore();
  }

  drawHud(c, kx, t, power) {
    const { p, r, a } = this.hud(t);
    if (a < 0.01) return;

    c.save();
    c.translate(kx, CY);
    c.globalCompositeOperation = 'lighter';

    const deepCyan = (al) => this.rgba(al * a, 0.04);
    const cyan = (al, w = 0.16) => this.rgba(al * a, w);
    const ice = (al) => this.rgba(al * a, 0.65);

    const flare = clamp(power * a * 1.15, 0, 1);
    if (flare > 0.02) {
      const deploy = ease.outCubic(clamp(p));
      const halfW = 122 * (0.4 + 0.6 * deploy);

      const ribG = c.createLinearGradient(-halfW, 0, halfW, 0);
      ribG.addColorStop(0, 'rgba(0,0,0,0)');
      ribG.addColorStop(0.22, this.rgba(0.09 * flare, 0));
      ribG.addColorStop(0.42, this.rgba(0.28 * flare, 0.06));
      ribG.addColorStop(0.5, this.rgba(0.42 * flare, 0.24));
      ribG.addColorStop(0.58, this.rgba(0.28 * flare, 0.06));
      ribG.addColorStop(0.78, this.rgba(0.09 * flare, 0));
      ribG.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = ribG;
      c.beginPath();
      c.ellipse(0, 0, halfW, 3.8, 0, 0, Math.PI * 2);
      c.fill();

      const coreHalf = halfW * 0.66;
      const lineG = c.createLinearGradient(-coreHalf, 0, coreHalf, 0);
      lineG.addColorStop(0, 'rgba(0,0,0,0)');
      lineG.addColorStop(0.28, this.rgba(0.42 * flare, 0.34));
      lineG.addColorStop(0.5, `rgba(242,253,255,${(0.82 * flare).toFixed(3)})`);
      lineG.addColorStop(0.72, this.rgba(0.42 * flare, 0.34));
      lineG.addColorStop(1, 'rgba(0,0,0,0)');
      c.fillStyle = lineG;
      c.fillRect(-coreHalf, -0.55, coreHalf * 2, 1.1);

      for (const [gx, gr, ga] of [[-58, 4.4, 0.16], [62, 3.8, 0.16], [-88, 2.6, 0.12], [92, 3.0, 0.14]]) {
        c.beginPath();
        c.arc(gx * deploy, 0, gr, 0, Math.PI * 2);
        c.strokeStyle = this.rgba(ga * flare, 0.28);
        c.lineWidth = 0.85;
        c.stroke();
      }
    }

    const rInner = r - 11;
    c.save();
    c.rotate(t * 0.00028);
    c.setLineDash([1.6, 4.2]);
    c.strokeStyle = cyan(0.58, 0.12);
    c.lineWidth = 0.85;
    circle(c, rInner);
    c.stroke();
    c.setLineDash([]);

    c.strokeStyle = ice(0.88);
    c.lineWidth = 1.05;
    for (let i = 0; i < 3; i++) {
      const ang = (i / 3) * Math.PI * 2 - Math.PI / 2;
      c.save();
      c.rotate(ang);
      c.beginPath();
      c.moveTo(rInner + 3.2, -2.5);
      c.lineTo(rInner - 0.6, 0);
      c.lineTo(rInner + 3.2, 2.5);
      c.stroke();
      c.restore();
    }
    c.restore();

    const rot1 = t * 0.00048;
    const primaryArcs = [
      [rot1, rot1 + 1.52],
      [rot1 + Math.PI * 0.72, rot1 + Math.PI * 0.72 + 0.78],
      [rot1 + Math.PI * 1.18, rot1 + Math.PI * 1.18 + 1.12],
    ];

    for (const [a0, a1] of primaryArcs) {
      c.beginPath();
      c.arc(0, 0, r + 3.2, a0, a1);
      c.arc(0, 0, r - 2.6, a1, a0, true);
      c.closePath();
      c.fillStyle = deepCyan(0.13);
      c.fill();

      c.beginPath();
      c.arc(0, 0, r, a0, a1);
      c.strokeStyle = ice(0.86);
      c.lineWidth = 1.25;
      c.stroke();

      c.beginPath();
      c.arc(0, 0, r + 3.4, a0 + 0.04, a1 - 0.04);
      c.strokeStyle = cyan(0.48, 0.14);
      c.lineWidth = 0.65;
      c.stroke();

      for (const ea of [a0, a1]) {
        c.save();
        c.rotate(ea);
        c.fillStyle = ice(0.95);
        c.fillRect(r - 1.4, -1.1, 2.8, 2.2);
        c.restore();
      }
    }

    const rVernier = r + 6.8;
    c.save();
    c.rotate(-t * 0.00032);
    for (let i = 0; i < 72; i++) {
      const an = (i / 72) * Math.PI * 2;
      const isMajor = i % 6 === 0;
      const isMid = i % 3 === 0;
      const tickLen = isMajor ? 5.2 : isMid ? 3.1 : 1.7;
      c.beginPath();
      c.moveTo(Math.cos(an) * rVernier, Math.sin(an) * rVernier);
      c.lineTo(Math.cos(an) * (rVernier + tickLen), Math.sin(an) * (rVernier + tickLen));
      c.strokeStyle = isMajor ? ice(0.88) : cyan(isMid ? 0.56 : 0.34, 0.14);
      c.lineWidth = isMajor ? 1.15 : 0.72;
      c.stroke();
    }

    for (let b = 0; b < 9; b++) {
      const an = -0.58 + b * 0.055;
      const amp = 2.4 + 4.4 * (0.5 + 0.5 * Math.sin(t * 0.0045 + b * 0.85));
      c.beginPath();
      c.moveTo(Math.cos(an) * (rVernier + 2.2), Math.sin(an) * (rVernier + 2.2));
      c.lineTo(Math.cos(an) * (rVernier + 2.2 + amp), Math.sin(an) * (rVernier + 2.2 + amp));
      c.strokeStyle = ice(0.74);
      c.lineWidth = 1.45;
      c.stroke();
    }
    c.restore();

    const rOuter = r + 17.5;
    const rot2 = -t * 0.00024;
    c.strokeStyle = deepCyan(0.44);
    c.lineWidth = 0.78;
    for (let s = 0; s < 4; s++) {
      const a0 = rot2 + (s / 4) * Math.PI * 2 + 0.18;
      const a1 = a0 + 1.05;
      c.beginPath();
      c.arc(0, 0, rOuter, a0, a1);
      c.stroke();
    }

    for (let d = 0; d < 3; d++) {
      const speed = d === 1 ? -0.00062 : 0.00044 + d * 0.00011;
      const ang = t * speed + (d / 3) * Math.PI * 2 + 0.4;
      const dx = Math.cos(ang) * rOuter;
      const dy = Math.sin(ang) * rOuter;

      c.beginPath();
      c.moveTo(Math.cos(ang) * (rVernier + 4.5), Math.sin(ang) * (rVernier + 4.5));
      c.lineTo(Math.cos(ang) * (rOuter - 4.2), Math.sin(ang) * (rOuter - 4.2));
      c.strokeStyle = cyan(0.45, 0.18);
      c.lineWidth = 0.7;
      c.stroke();

      c.save();
      c.translate(dx, dy);
      c.rotate(ang + Math.PI / 4);
      c.strokeStyle = ice(0.96);
      c.lineWidth = 1.05;
      c.strokeRect(-2.6, -2.6, 5.2, 5.2);
      c.fillStyle = ice(0.92);
      c.fillRect(-0.85, -0.85, 1.7, 1.7);
      c.restore();

      c.fillStyle = cyan(0.76, 0.30);
      let da = ang + 0.075;
      for (let m = 0; m < 5; m++) {
        const w = HUD_DASHES[d * 10 + m];
        c.save();
        c.rotate(da);
        c.fillRect(rOuter + 2.8, -0.55, w, 1.1);
        c.restore();
        da += 0.056;
      }
    }

    c.restore();
  }

  drawSparks(c) {
    if (!this.sparks.length) return;
    c.save();
    c.globalCompositeOperation = 'lighter';
    c.lineCap = 'round';
    for (const sp of this.sparks) {
      const f = clamp(sp.life / Math.min(380, sp.max));
      const [r, g, b] = sp.col;
      c.strokeStyle = `rgba(${Math.round(lerp(r, 255, 0.35))},${Math.round(lerp(g, 255, 0.35))},${Math.round(lerp(b, 255, 0.35))},${f.toFixed(3)})`;
      c.lineWidth = 1.15;
      c.beginPath();
      c.moveTo(sp.x, sp.y);
      c.lineTo(sp.x - sp.vx * 22, sp.y - sp.vy * 22);
      c.stroke();

      if (sp.isHex) {
        traceHex(c, sp.x, sp.y, 1.2 * f + 0.45, sp.life * 0.01);
        c.fillStyle = `rgba(${Math.round(lerp(r, 255, 0.72))},${Math.round(lerp(g, 255, 0.72))},${Math.round(lerp(b, 255, 0.72))},${(f * 0.92).toFixed(3)})`;
        c.fill();
      } else {
        c.fillStyle = `rgba(${Math.round(lerp(r, 255, 0.8))},${Math.round(lerp(g, 255, 0.8))},${Math.round(lerp(b, 255, 0.8))},${(f * 0.94).toFixed(3)})`;
        c.beginPath();
        c.arc(sp.x, sp.y, 0.65, 0, Math.PI * 2);
        c.fill();
      }
    }
    c.restore();
  }
}

customElements.define('avt-ironman', IronMan);
