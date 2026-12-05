/* Album player runtime: book layout, transitions (including the 3D page turn) and
 * the playback controls. This one function is used by the app's Present mode and
 * video export, and is copied verbatim into interactive HTML exports, so it must
 * stay self-contained: no references to anything outside FLRuntime.
 */
"use strict";
// eslint-disable-next-line no-unused-vars
function FLRuntime() {
  "use strict";
  const TAU = Math.PI * 2;
  const ease = {
    turn: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
    soft: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  };
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

  /* ---------- Book layout ---------- */
  /** The list of things shown at rest. Spread: [left, right] page indexes (null = none). */
  function views(count, display) {
    const v = [];
    if (display === "single") { for (let i = 0; i < count; i++) v.push([i]); return v; }
    if (count === 0) return v;
    v.push([null, 0]); // cover on the right, like a closed book opened to page one
    for (let i = 1; i < count; i += 2) v.push([i, i + 1 < count ? i + 1 : null]);
    return v;
  }
  function geometry(W, H, aspect, display, pad) {
    const p = (pad === undefined ? 0.06 : pad) * Math.min(W, H);
    const bookAspect = display === "single" ? aspect : aspect * 2;
    let bw = W - 2 * p, bh = bw / bookAspect;
    if (bh > H - 2 * p) { bh = H - 2 * p; bw = bh * bookAspect; }
    const x = (W - bw) / 2, y = (H - bh) / 2;
    if (display === "single") return { single: true, page: { x, y, w: bw, h: bh }, book: { x, y, w: bw, h: bh } };
    const pw = bw / 2;
    return { single: false, left: { x, y, w: pw, h: bh }, right: { x: x + pw, y, w: pw, h: bh }, spineX: x + pw, book: { x, y, w: bw, h: bh } };
  }

  /* ---------- Static drawing ---------- */
  function drawPageImg(ctx, img, r, paper) {
    ctx.fillStyle = paper;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    if (img) ctx.drawImage(img, r.x, r.y, r.w, r.h);
  }
  function shadowBox(ctx, r, strength) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0," + (0.45 * strength).toFixed(3) + ")";
    ctx.shadowBlur = Math.max(6, r.h * 0.04);
    ctx.shadowOffsetY = r.h * 0.012;
    ctx.fillStyle = "#000";
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  }
  function spineShade(ctx, g) {
    if (g.single) return;
    const w = g.left.w * 0.07;
    const grad = ctx.createLinearGradient(g.spineX - w, 0, g.spineX + w, 0);
    grad.addColorStop(0, "rgba(0,0,0,0)");
    grad.addColorStop(0.42, "rgba(0,0,0,0.10)");
    grad.addColorStop(0.5, "rgba(0,0,0,0.22)");
    grad.addColorStop(0.58, "rgba(0,0,0,0.10)");
    grad.addColorStop(1, "rgba(0,0,0,0)");
    ctx.fillStyle = grad;
    ctx.fillRect(g.spineX - w, g.book.y, 2 * w, g.book.h);
  }
  function drawView(ctx, W, H, g, view, img, colors) {
    ctx.fillStyle = colors.stage;
    ctx.fillRect(0, 0, W, H);
    if (!view) return;
    if (g.single) {
      shadowBox(ctx, g.page, 1);
      drawPageImg(ctx, img(view[0]), g.page, colors.paper);
      return;
    }
    if (view[0] !== null) { shadowBox(ctx, g.left, 1); drawPageImg(ctx, img(view[0]), g.left, colors.paper); }
    if (view[1] !== null) { shadowBox(ctx, g.right, 1); drawPageImg(ctx, img(view[1]), g.right, colors.paper); }
    if (view[0] !== null && view[1] !== null) spineShade(ctx, g);
  }

  /* ---------- The page turn ----------
   * A real page curl. The turning page rolls over an invisible cylinder whose axis
   * starts tilted, so the bottom corner lifts first. Paper before the axis lies flat,
   * paper on the cylinder bends (front, then its back), and paper past the cylinder
   * lies flipped on top. The axis sweeps from the free edge to the spine while the
   * cylinder grows and then shrinks, so the page lands flat on the other side.
   * Page coordinates: u runs from the hinge (0) to the free edge (pw), v from top (0)
   * to bottom (ph). Each flat or thin curved piece is drawn as one clipped, affinely
   * mapped image, so a turn costs a few dozen draws per frame.
   */
  function curlState(pw, ph, q) {
    const a = 0.32 * Math.pow(1 - q, 1.4);              // axis tilt: bottom corner leads
    const R = pw * (0.035 + 0.17 * Math.sin(Math.PI * q)) * Math.min(1, (1 - q) * 4);
    const start = pw + (ph / 2) * Math.tan(a);          // axis offset where nothing has lifted yet
    const m = (1 - q) * (start + (Math.PI * R) / 2);    // line the flipped paper is mirrored about
    return { nx: Math.cos(a), ny: Math.sin(a), R, c: m - (Math.PI * R) / 2, vc: ph / 2, pw, ph };
  }
  // Signed distance of page point (u, v) past the curl axis.
  function curlD(s, u, v) { return (u - s.c) * s.nx + (v - s.vc) * s.ny; }
  // The part of a polygon (page coordinates) whose distance lies in [lo, hi].
  function slab(s, poly, lo, hi) {
    const cut = (pts, keep, edge) => {
      const out = [];
      for (let i = 0; i < pts.length; i++) {
        const P = pts[i], Q = pts[(i + 1) % pts.length];
        const dp = curlD(s, P[0], P[1]), dq = curlD(s, Q[0], Q[1]);
        const ip = keep(dp), iq = keep(dq);
        if (ip) out.push(P);
        if (ip !== iq) { const t = (edge - dp) / (dq - dp); out.push([P[0] + (Q[0] - P[0]) * t, P[1] + (Q[1] - P[1]) * t]); }
      }
      return out;
    };
    let p = poly;
    if (lo > -Infinity) p = cut(p, (d) => d >= lo, lo);
    if (p.length && hi < Infinity) p = cut(p, (d) => d <= hi, hi);
    return p.length >= 3 ? p : null;
  }
  /** Draw one piece of the page. map(u, v) → [x, y] must be affine over the piece. */
  function drawPiece(ctx, poly, map, src, back, s, paper, shade, gloss) {
    const pts = poly.map((P) => map(P[0], P[1]));
    ctx.save();
    ctx.beginPath();
    pts.forEach((P, i) => (i ? ctx.lineTo(P[0], P[1]) : ctx.moveTo(P[0], P[1])));
    ctx.closePath();
    ctx.clip();
    ctx.fillStyle = paper;
    ctx.fill();
    if (src) {
      // Image (0,0), (w,0), (0,h) sit at these page points; the back of the page is mirrored.
      const S0 = back ? map(s.pw, 0) : map(0, 0);
      const S1 = back ? map(0, 0) : map(s.pw, 0);
      const S2 = back ? map(s.pw, s.ph) : map(0, s.ph);
      const iw = src.width, ih = src.height;
      ctx.save();
      ctx.transform((S1[0] - S0[0]) / iw, (S1[1] - S0[1]) / iw, (S2[0] - S0[0]) / ih, (S2[1] - S0[1]) / ih, S0[0], S0[1]);
      ctx.drawImage(src, 0, 0);
      ctx.restore();
    }
    if (shade > 0.004) { ctx.fillStyle = "rgba(0,0,0," + shade.toFixed(3) + ")"; ctx.fill(); }
    if (gloss > 0.004) { ctx.fillStyle = "rgba(255,255,255," + gloss.toFixed(3) + ")"; ctx.fill(); }
    ctx.restore();
  }
  function drawCurl(ctx, r, O, s, front, back, paper, persp) {
    const page = [[0, 0], [s.pw, 0], [s.pw, s.ph], [0, s.ph]];
    const X = r.x, Y = r.y, R = s.R;
    const scaleAt = (z) => persp / (persp - z);
    // Page point moved along the axis normal from distance d to d2, lifted to height z.
    const mapper = (fn, z) => {
      const k = scaleAt(z);
      return (u, v) => {
        const d = curlD(s, u, v), d2 = fn(d);
        const x = X + u + (d2 - d) * s.nx, y = Y + v + (d2 - d) * s.ny;
        return [O.x + (x - O.x) * k, O.y + (y - O.y) * k];
      };
    };
    const eps = 0.75; // pieces overlap by under a pixel so no hairline seams show
    const curved = R > 0.5;
    const flat = slab(s, page, -Infinity, curved ? eps : 0);
    if (flat) drawPiece(ctx, flat, mapper((d) => d, 0), front, false, s, paper, 0, 0);
    // Curved part: thin bands parallel to the axis, each nearly flat.
    const arc = curved ? Math.PI * R : 0;
    const bands = !curved ? 0 : Math.round(clamp(arc / 5, 12, 64)) & ~1; // even, so θ = π/2 falls on a band edge
    for (let i = 0; i < bands; i++) {
      const d0 = (arc * i) / bands, d1 = (arc * (i + 1)) / bands;
      const piece = slab(s, page, d0 - eps, d1 + eps);
      if (!piece) continue;
      const t0 = d0 / R, t1 = d1 / R, tm = (t0 + t1) / 2;
      const e0 = R * Math.sin(t0), e1 = R * Math.sin(t1);
      const lin = (d) => e0 + ((d - d0) * (e1 - e0)) / (d1 - d0);
      const showBack = tm > Math.PI / 2;
      const shade = 0.42 * Math.pow(1 - Math.abs(Math.cos(tm)), 1.2) + (showBack ? 0 : 0.06 * Math.sin(tm));
      const gloss = showBack ? 0.16 * Math.max(0, Math.sin((tm - Math.PI / 2) * 2)) : 0;
      drawPiece(ctx, piece, mapper(lin, R * (1 - Math.cos(tm))), showBack ? back : front, showBack, s, paper, shade, gloss);
    }
    // Paper past the cylinder lies flipped on top, raised by its diameter.
    const over = slab(s, page, curved ? arc - eps : 0, Infinity);
    if (over) {
      const map = mapper((d) => arc - d, 2 * R);
      const pts = over.map((P) => map(P[0], P[1]));
      ctx.save(); // soft shadow of the raised paper on whatever lies below
      ctx.shadowColor = "rgba(0,0,0," + Math.min(0.45, 0.05 + (R / s.pw) * 2.2).toFixed(3) + ")";
      ctx.shadowBlur = Math.max(4, R * 0.9);
      ctx.shadowOffsetX = -R * 0.12;
      ctx.shadowOffsetY = R * 0.12;
      ctx.beginPath();
      pts.forEach((P, i) => (i ? ctx.lineTo(P[0], P[1]) : ctx.moveTo(P[0], P[1])));
      ctx.closePath();
      ctx.fillStyle = paper;
      ctx.fill();
      ctx.restore();
      drawPiece(ctx, over, map, back, true, s, paper, 0.03, 0);
    }
  }
  /** Shadow the curl throws on the page underneath, just past the axis. */
  function curlShadow(ctx, r, s, strength) {
    if (strength < 0.01 || s.R <= 0.5) return;
    const ax = r.x + s.c, ay = r.y + s.vc;
    const w = s.R * 1.25 + s.pw * 0.12;
    const g = ctx.createLinearGradient(ax, ay, ax + s.nx * w, ay + s.ny * w);
    g.addColorStop(0, "rgba(0,0,0," + (0.5 * strength).toFixed(3) + ")");
    g.addColorStop(Math.min(0.9, s.R / w), "rgba(0,0,0," + (0.32 * strength).toFixed(3) + ")");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.beginPath();
    ctx.rect(r.x, r.y, r.w, r.h);
    ctx.clip();
    ctx.fillStyle = g;
    ctx.fillRect(r.x, r.y, r.w, r.h);
    ctx.restore();
  }

  let fadeLayer = null;
  function pageTurn(ctx, W, H, g, from, to, p, img, colors) {
    const q = ease.soft(p);
    ctx.fillStyle = colors.stage;
    ctx.fillRect(0, 0, W, H);
    const r = g.single ? g.page : g.right;
    const s = curlState(r.w, r.h, q);
    const O = { x: g.book.x + g.book.w / 2, y: g.book.y + g.book.h / 2 };
    const persp = r.w * 7;
    const strength = Math.sin(Math.PI * Math.min(1, q * 1.15));
    if (g.single) {
      // Underneath: the next page. On top: the current page curling away to the left.
      shadowBox(ctx, g.page, 1);
      drawPageImg(ctx, img(to[0]), g.page, colors.paper);
      curlShadow(ctx, g.page, s, strength);
      // With no left-hand page to land on, the turned page fades away as it settles.
      // It is drawn on its own layer first so the fade is even across all its pieces.
      const alpha = q > 0.6 ? clamp(1 - (q - 0.6) / 0.32, 0, 1) : 1;
      if (alpha >= 0.999) drawCurl(ctx, g.page, O, s, img(from[0]), null, colors.paper, persp);
      else if (alpha > 0.01) {
        const cw = ctx.canvas.width, chh = ctx.canvas.height;
        if (!fadeLayer || fadeLayer.width !== cw || fadeLayer.height !== chh) {
          fadeLayer = document.createElement("canvas");
          fadeLayer.width = cw;
          fadeLayer.height = chh;
        }
        const lc = fadeLayer.getContext("2d");
        lc.setTransform(1, 0, 0, 1, 0, 0);
        lc.clearRect(0, 0, cw, chh);
        lc.setTransform(ctx.getTransform());
        drawCurl(lc, g.page, O, s, img(from[0]), null, colors.paper, persp);
        ctx.save();
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = alpha;
        ctx.drawImage(fadeLayer, 0, 0);
        ctx.restore();
      }
      return;
    }
    // Spread: left stays from the old view, right shows the new view's right page underneath.
    const L = from[0], Rn = to[1];
    if (L !== null) { shadowBox(ctx, g.left, 1); drawPageImg(ctx, img(L), g.left, colors.paper); }
    if (Rn !== null) { shadowBox(ctx, g.right, 1); drawPageImg(ctx, img(Rn), g.right, colors.paper); }
    if (L !== null && Rn !== null) spineShade(ctx, g);
    if (Rn !== null) curlShadow(ctx, g.right, s, strength);
    const backImg = to[0] !== null ? img(to[0]) : null;
    const frontImg = from[1] !== null ? img(from[1]) : null;
    drawCurl(ctx, g.right, O, s, frontImg, backImg, colors.paper, persp);
  }

  /** Draw a transition frame. forward=false plays the same motion in reverse. */
  function drawTransition(ctx, W, H, g, from, to, p, kind, forward, img, colors) {
    if (!forward) { const t = from; from = to; to = t; p = 1 - p; }
    p = clamp(p, 0, 1);
    switch (kind) {
      case "pageturn": return pageTurn(ctx, W, H, g, from, to, p, img, colors);
      case "none": return drawView(ctx, W, H, g, p < 0.5 ? from : to, img, colors);
      case "dip": {
        const q = ease.soft(p);
        drawView(ctx, W, H, g, q < 0.5 ? from : to, img, colors);
        ctx.fillStyle = "rgba(0,0,0," + (1 - Math.abs(q * 2 - 1)).toFixed(3) + ")";
        ctx.fillRect(0, 0, W, H);
        return;
      }
      case "slide": {
        const q = ease.soft(p);
        const dx = W * q * (forward ? 1 : -1);
        ctx.save(); ctx.translate(-dx, 0); drawView(ctx, W, H, g, from, img, colors); ctx.restore();
        ctx.save(); ctx.translate((forward ? W : -W) - dx, 0); drawView(ctx, W, H, g, to, img, colors); ctx.restore();
        return;
      }
      case "zoom": {
        const q = ease.soft(p);
        drawView(ctx, W, H, g, from, img, colors);
        ctx.save();
        ctx.globalAlpha = q;
        const s = 1.08 - 0.08 * q;
        ctx.translate(W / 2, H / 2); ctx.scale(s, s); ctx.translate(-W / 2, -H / 2);
        drawView(ctx, W, H, g, to, img, colors);
        ctx.restore();
        return;
      }
      default: { // fade
        const q = ease.soft(p);
        drawView(ctx, W, H, g, from, img, colors);
        ctx.save(); ctx.globalAlpha = q; drawView(ctx, W, H, g, to, img, colors); ctx.restore();
      }
    }
  }

  /* ---------- Timeline (used by video export) ---------- */
  function timeline(count, display, pageSeconds, transitionSeconds) {
    const v = views(count, display);
    const hold = display === "single" ? pageSeconds : pageSeconds * 1.6;
    const steps = [];
    let t = 0;
    v.forEach((view, i) => {
      steps.push({ kind: "hold", view: i, start: t, dur: hold });
      t += hold;
      if (i < v.length - 1) { steps.push({ kind: "move", from: i, to: i + 1, start: t, dur: transitionSeconds }); t += transitionSeconds; }
    });
    return { views: v, steps, duration: t };
  }

  /* ---------- Audio (embedded music) ---------- */
  function Music(url, opts) {
    this.url = url;
    this.opts = opts;
    this.el = null;
    this.ctx = null;
    this.gain = null;
  }
  Music.prototype.start = function () {
    if (!this.url) return;
    try {
      if (!this.el) {
        this.el = new Audio();
        this.el.src = this.url;
        this.el.loop = this.opts.loop !== false;
        this.el.preload = "auto";
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) {
          this.ctx = new AC();
          const srcNode = this.ctx.createMediaElementSource(this.el);
          this.gain = this.ctx.createGain();
          this.gain.gain.value = 0;
          srcNode.connect(this.gain).connect(this.ctx.destination);
        }
      }
      if (this.ctx && this.ctx.state === "suspended") this.ctx.resume();
      const p = this.el.play();
      if (p && p.catch) p.catch(function () {});
      this.fadeTo(this.opts.volume, this.opts.fadeIn);
    } catch (_) { /* audio is optional */ }
  };
  Music.prototype.fadeTo = function (v, secs) {
    if (this.gain && this.ctx) {
      const now = this.ctx.currentTime;
      this.gain.gain.cancelScheduledValues(now);
      this.gain.gain.setValueAtTime(this.gain.gain.value, now);
      this.gain.gain.linearRampToValueAtTime(clamp(v, 0, 1), now + Math.max(0.05, secs || 0));
    } else if (this.el) this.el.volume = clamp(v, 0, 1);
  };
  Music.prototype.pause = function () {
    if (!this.el) return;
    this.fadeTo(0, 0.4);
    const el = this.el;
    setTimeout(function () { el.pause(); }, 450);
  };
  Music.prototype.stop = function () {
    if (this.el) { this.el.pause(); this.el.removeAttribute("src"); this.el.load(); }
    if (this.ctx) this.ctx.close();
    this.el = null; this.ctx = null; this.gain = null;
  };

  /* ---------- Small helpers for the player UI (no innerHTML) ---------- */
  const NS = "http://www.w3.org/2000/svg";
  const ICON = {
    prev: "M15 5l-7 7 7 7", next: "M9 5l7 7-7 7", play: "M7 5l12 7-12 7z", pause: "M8 5v14M16 5v14",
    full: "M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5", sound: "M4 9h4l5-4v14l-5-4H4zM16 9a4 4 0 0 1 0 6",
    mute: "M4 9h4l5-4v14l-5-4H4zM17 9l4 6M21 9l-4 6", close: "M6 6l12 12M18 6L6 18",
  };
  function svgIcon(name) {
    const s = document.createElementNS(NS, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("width", "20"); s.setAttribute("height", "20");
    s.setAttribute("fill", "none"); s.setAttribute("stroke", "currentColor"); s.setAttribute("stroke-width", "1.9");
    s.setAttribute("stroke-linecap", "round"); s.setAttribute("stroke-linejoin", "round"); s.setAttribute("aria-hidden", "true");
    const p = document.createElementNS(NS, "path"); p.setAttribute("d", ICON[name]); s.appendChild(p);
    return s;
  }
  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text) e.textContent = text;
    return e;
  }
  function btn(icon, label, onClick) {
    const b = el("button", "flp-btn");
    b.type = "button";
    b.title = label;
    b.setAttribute("aria-label", label);
    b.appendChild(svgIcon(icon));
    b.addEventListener("click", function (e) { e.stopPropagation(); onClick(); });
    return b;
  }

  const CSS = [
    ".flp{position:relative;width:100%;height:100%;overflow:hidden;background:#111;touch-action:none;-webkit-user-select:none;user-select:none;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif}",
    ".flp canvas{position:absolute;inset:0;width:100%;height:100%;display:block;cursor:pointer}",
    ".flp-bar{position:absolute;left:50%;bottom:18px;transform:translateX(-50%);display:flex;align-items:center;gap:6px;padding:6px 10px;border-radius:999px;background:rgba(20,21,24,.72);color:#eee;backdrop-filter:blur(10px);-webkit-backdrop-filter:blur(10px);transition:opacity .35s;box-shadow:0 6px 24px rgba(0,0,0,.35)}",
    ".flp.idle .flp-bar,.flp.idle .flp-close{opacity:0;pointer-events:none}",
    ".flp.idle canvas{cursor:none}",
    ".flp-btn{background:transparent;border:0;color:inherit;width:36px;height:36px;border-radius:50%;display:inline-flex;align-items:center;justify-content:center;cursor:pointer;padding:0}",
    ".flp-btn:hover{background:rgba(255,255,255,.12)}",
    ".flp-btn:focus-visible{outline:2px solid #4f8cff;outline-offset:1px}",
    ".flp-count{font-size:12px;min-width:64px;text-align:center;font-variant-numeric:tabular-nums;opacity:.85}",
    ".flp-close{position:absolute;top:14px;right:14px;background:rgba(20,21,24,.72);color:#eee;transition:opacity .35s}",
    ".flp-start{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:rgba(0,0,0,.45);color:#fff;text-align:center;padding:24px}",
    ".flp-start h1{margin:0;font:600 clamp(20px,4vw,40px)/1.2 Didot,'Bodoni 72',Georgia,serif;text-shadow:0 2px 12px rgba(0,0,0,.5)}",
    ".flp-start p{margin:0;max-width:440px;font-size:14px;opacity:.9}",
    ".flp-go{background:#fff;color:#111;border:0;border-radius:999px;padding:12px 26px;font-size:15px;font-weight:600;cursor:pointer;display:inline-flex;gap:8px;align-items:center}",
    ".flp-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}",
  ].join("\n");

  /**
   * Create an interactive player inside `host`.
   * opts: { count, getPage(i) → Promise<drawable>, aspect, display, colors:{stage,paper},
   *         transitionFor(viewIndex) → kind, pageSeconds, transitionSeconds, autoplay,
   *         loop, music:{url, volume, fadeIn, fadeOut, loop} | null, external (bool),
   *         title, labels[], startOverlay (bool), onClose, onChange }
   */
  function createPlayer(host, opts) {
    const root = el("div", "flp");
    root.tabIndex = 0;
    root.setAttribute("role", "region");
    root.setAttribute("aria-roledescription", "photo album");
    root.setAttribute("aria-label", opts.title || "Photo album");
    const canvas = el("canvas");
    const live = el("div", "flp-sr");
    live.setAttribute("aria-live", "polite");
    root.append(canvas, live);
    host.appendChild(root);
    const ctx = canvas.getContext("2d");
    const V = views(opts.count, opts.display);
    const cache = new Map();
    const loading = new Map();
    let W = 0, H = 0, g = null;
    let index = 0, anim = null, playing = false, holdStart = 0, raf = 0, destroyed = false;
    let muted = false;
    const music = opts.music && opts.music.url ? new Music(opts.music.url, opts.music) : null;

    function want(i) {
      if (i === null || i < 0 || i >= opts.count || cache.has(i) || loading.has(i)) return;
      const p = Promise.resolve(opts.getPage(i)).then(function (im) {
        loading.delete(i);
        if (destroyed) return;
        cache.set(i, im);
        trim();
        if (!anim) draw();
      }, function () { loading.delete(i); });
      loading.set(i, p);
    }
    function trim() {
      const keep = new Set();
      for (let k = index - 2; k <= index + 3; k++) if (V[k]) V[k].forEach(function (x) { if (x !== null) keep.add(x); });
      for (const k of Array.from(cache.keys())) {
        if (!keep.has(k) && cache.size > 10) {
          const im = cache.get(k);
          if (im && im.close) im.close();
          cache.delete(k);
        }
      }
    }
    function prefetch() {
      for (let k = index - 1; k <= index + 2; k++) if (V[k]) V[k].forEach(want);
    }
    const img = function (i) { return i === null ? null : cache.get(i) || null; };

    function resize() {
      const r = root.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      W = Math.max(1, Math.round(r.width * dpr));
      H = Math.max(1, Math.round(r.height * dpr));
      canvas.width = W; canvas.height = H;
      g = geometry(W, H, opts.aspect, opts.display, opts.pad);
      draw();
    }
    function draw() {
      if (!g || !V.length) { ctx.fillStyle = opts.colors.stage; ctx.fillRect(0, 0, W, H); return; }
      if (anim) {
        const p = clamp((performance.now() - anim.start) / (anim.dur * 1000), 0, 1);
        drawTransition(ctx, W, H, g, V[anim.from], V[anim.to], p, anim.kind, anim.to > anim.from, img, opts.colors);
      } else drawView(ctx, W, H, g, V[index], img, opts.colors);
    }
    function announce() {
      const v = V[index];
      const pages = v.filter(function (x) { return x !== null; }).map(function (x) { return x + 1; });
      count.textContent = pages.join("–") + " / " + opts.count;
      const labels = v.filter(function (x) { return x !== null; }).map(function (x) { return (opts.labels && opts.labels[x]) || ""; }).filter(Boolean);
      live.textContent = "Page " + pages.join(" and ") + (labels.length ? ". " + labels.join(". ") : "");
      if (opts.onChange) opts.onChange(index, V.length);
    }
    function loop() {
      raf = 0;
      if (destroyed) return;
      const now = performance.now();
      if (anim && now - anim.start >= anim.dur * 1000) {
        index = anim.to; anim = null; holdStart = now; announce(); trim(); prefetch();
      }
      if (!anim && playing && now - holdStart >= hold() * 1000) {
        if (index < V.length - 1) go(index + 1, true);
        else if (opts.loop) go(0, true);
        else { setPlaying(false); if (music) music.pause(); }
      }
      draw();
      if (anim || playing) raf = requestAnimationFrame(loop);
    }
    function kick() { if (!raf) raf = requestAnimationFrame(loop); }
    function hold() { return opts.display === "single" ? opts.pageSeconds : opts.pageSeconds * 1.6; }
    function go(to, auto) {
      if (anim) { index = anim.to; anim = null; announce(); }
      if (to < 0 || to >= V.length || to === index) return;
      const forward = to > index;
      const step = Math.abs(to - index) === 1;
      const kind = step ? opts.transitionFor(forward ? to : index) : "fade";
      V[to].forEach(want);
      anim = { from: index, to: to, start: performance.now(), dur: kind === "none" ? 0.01 : opts.transitionSeconds * (auto ? 1 : 0.8), kind: kind };
      if (!auto) holdStart = performance.now();
      kick();
    }
    function setPlaying(on) {
      playing = on;
      playBtn.replaceChildren(svgIcon(on ? "pause" : "play"));
      playBtn.title = on ? "Pause" : "Play";
      playBtn.setAttribute("aria-label", playBtn.title);
      if (on) {
        holdStart = performance.now();
        if (music && !muted) music.start();
        kick();
      } else if (music) music.pause();
    }

    // Controls
    const bar = el("div", "flp-bar");
    const prevBtn = btn("prev", "Previous page", function () { go(index - 1); });
    const playBtn = btn("play", "Play", function () { setPlaying(!playing); });
    const nextBtn = btn("next", "Next page", function () { go(index + 1); });
    const count = el("span", "flp-count");
    bar.append(prevBtn, playBtn, nextBtn, count);
    let soundBtn = null;
    if (music) {
      soundBtn = btn("sound", "Mute music", function () {
        muted = !muted;
        soundBtn.replaceChildren(svgIcon(muted ? "mute" : "sound"));
        soundBtn.title = muted ? "Play music" : "Mute music";
        if (muted) music.pause(); else if (playing) music.start();
      });
      bar.append(soundBtn);
    }
    const fsBtn = btn("full", "Full screen", toggleFullscreen);
    if (root.requestFullscreen || root.webkitRequestFullscreen) bar.append(fsBtn);
    root.append(bar);
    if (opts.onClose) {
      const c = btn("close", "Close (Esc)", function () { opts.onClose(); });
      c.classList.add("flp-close");
      root.append(c);
    }
    function toggleFullscreen() {
      const doc = document;
      if (doc.fullscreenElement || doc.webkitFullscreenElement) (doc.exitFullscreen || doc.webkitExitFullscreen).call(doc);
      else (root.requestFullscreen || root.webkitRequestFullscreen).call(root);
    }

    // Auto-hide controls
    let idleT = 0;
    function wake() { root.classList.remove("idle"); clearTimeout(idleT); idleT = setTimeout(function () { root.classList.add("idle"); }, 2600); }
    root.addEventListener("pointermove", wake);

    // Click / swipe / keys
    let down = null;
    canvas.addEventListener("pointerdown", function (e) { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
    canvas.addEventListener("pointerup", function (e) {
      if (!down) return;
      const dx = e.clientX - down.x, dy = e.clientY - down.y;
      down = null;
      wake();
      if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) { go(index + (dx < 0 ? 1 : -1)); return; }
      const r = canvas.getBoundingClientRect();
      go(index + (e.clientX - r.left > r.width / 2 ? 1 : -1));
    });
    root.addEventListener("keydown", function (e) {
      const k = e.key;
      if (k === "ArrowRight" || k === "PageDown") go(index + 1);
      else if (k === "ArrowLeft" || k === "PageUp") go(index - 1);
      else if (k === " " || k === "k") setPlaying(!playing);
      else if (k === "Home") go(0);
      else if (k === "End") go(V.length - 1);
      else if (k === "f") toggleFullscreen();
      else if (k === "Escape" && opts.onClose && !document.fullscreenElement) opts.onClose();
      else return;
      e.preventDefault();
      wake();
    });

    const ro = new ResizeObserver(resize);
    ro.observe(root);

    function begin() {
      if (start) { start.remove(); start = null; }
      root.focus();
      if (opts.autoplay !== false) setPlaying(true);
      wake();
    }
    let start = null;
    if (opts.startOverlay || opts.external) {
      start = el("div", "flp-start");
      if (opts.title) start.append(el("h1", "", opts.title));
      if (opts.external) start.append(el("p", "", "Start your music in your music player, then press Open album. This album does not play music itself."));
      const go2 = el("button", "flp-go");
      go2.type = "button";
      go2.append(svgIcon("play"), document.createTextNode("Open album"));
      go2.addEventListener("click", function (e) { e.stopPropagation(); begin(); });
      start.append(go2);
      root.append(start);
    }

    resize();
    V.length && V[0].forEach(want);
    prefetch();
    announce();
    if (!start) begin();

    return {
      next: function () { go(index + 1); },
      prev: function () { go(index - 1); },
      goTo: function (i) { go(clamp(i, 0, V.length - 1)); },
      play: function () { setPlaying(true); },
      pause: function () { setPlaying(false); },
      fullscreen: toggleFullscreen,
      get index() { return index; },
      destroy: function () {
        destroyed = true;
        cancelAnimationFrame(raf);
        clearTimeout(idleT);
        ro.disconnect();
        if (music) music.stop();
        for (const im of cache.values()) if (im && im.close) im.close();
        cache.clear();
        root.remove();
      },
    };
  }

  return { views, geometry, drawView, drawTransition, timeline, createPlayer, Music, CSS, ease, TAU };
}
