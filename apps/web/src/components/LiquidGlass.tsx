"use client";
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";

/*
 * Liquid glass, adapted from liquid-glass-js by Armagan Amcalar (MIT): https://github.com/dashersw/liquid-glass-js
 *
 * The original screenshots the whole page with html2canvas and gives every glass element its own WebGL canvas
 * that refracts that screenshot. On a live dashboard that breaks three ways: the screenshot goes stale as data
 * changes, html2canvas on a long page costs seconds, and browsers cap WebGL contexts at ~16.
 *
 * So here the glass refracts the fixed ambient backdrop (<GlassBackdrop/>) instead: we paint it ourselves, it never
 * scrolls, so the refraction is always exact and nothing is captured. Only a few large surfaces (sidebar, mobile
 * tab bar, login card) use real WebGL glass; every other card uses the CSS glass in globals.css.
 */

// ---------------------------------------------------------------- the backdrop (shared by page + shader)

const BLOBS = [
  { x: 0.12, y: 0.18, r: 0.55, c: [34, 197, 94, 0.22] },   // green (Vigil "up")
  { x: 0.88, y: 0.12, r: 0.5, c: [139, 92, 246, 0.24] },   // violet
  { x: 0.7, y: 0.85, r: 0.6, c: [14, 165, 233, 0.2] },     // sky
  { x: 0.2, y: 0.9, r: 0.45, c: [236, 72, 153, 0.12] },    // pink
] as const;

export function paintBackdrop(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = "#07090c";
  ctx.fillRect(0, 0, w, h);
  const m = Math.max(w, h);
  for (const b of BLOBS) {
    const g = ctx.createRadialGradient(b.x * w, b.y * h, 0, b.x * w, b.y * h, b.r * m);
    g.addColorStop(0, `rgba(${b.c[0]},${b.c[1]},${b.c[2]},${b.c[3]})`);
    g.addColorStop(1, `rgba(${b.c[0]},${b.c[1]},${b.c[2]},0)`);
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
  }
  // faint grid so the refraction has detail to bend
  ctx.strokeStyle = "rgba(255,255,255,0.035)";
  ctx.lineWidth = 1;
  const step = 48;
  ctx.beginPath();
  for (let x = 0.5; x < w; x += step) { ctx.moveTo(x, 0); ctx.lineTo(x, h); }
  for (let y = 0.5; y < h; y += step) { ctx.moveTo(0, y); ctx.lineTo(w, y); }
  ctx.stroke();
}

/** Fixed full-screen backdrop behind the whole app. */
export function GlassBackdrop() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = ref.current!;
    const draw = () => {
      c.width = window.innerWidth;
      c.height = window.innerHeight;
      paintBackdrop(c.getContext("2d")!, c.width, c.height);
    };
    draw();
    window.addEventListener("resize", draw);
    return () => window.removeEventListener("resize", draw);
  }, []);
  return <canvas ref={ref} className="glass-backdrop" aria-hidden />;
}

// ---------------------------------------------------------------- WebGL glass surface

const VS = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() { v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5); gl_Position = vec4(a_pos, 0.0, 1.0); }`;

// Port of the original fragment shader: rounded-rect SDF, edge + rim + corner refraction, gaussian blur, tint.
const FS = `
precision mediump float;
uniform sampler2D u_image;
uniform vec2 u_size;      // element size (css px)
uniform vec2 u_pos;       // element top-left in viewport (css px)
uniform vec2 u_view;      // viewport size (css px)
uniform float u_radius;
uniform float u_blur;
uniform float u_tint;
varying vec2 v_uv;

float rrect(vec2 p, vec2 size, float r) {
  vec2 c = size * 0.5;
  vec2 q = abs(p - c) - (c - r);
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 px = v_uv * u_size;
  float d = max(-rrect(px, u_size, u_radius), 0.0);     // distance inside the edge
  vec2 n = normalize(v_uv - 0.5 + 1e-5);

  float edge = exp(-d * 0.15) * 0.06;
  float rim  = exp(-d * 0.6) * 0.03;
  float cx = min(v_uv.x, 1.0 - v_uv.x), cy = min(v_uv.y, 1.0 - v_uv.y);
  float corner = exp(-max(cx, cy) * min(u_size.x, u_size.y) * 0.3) * 0.02;
  vec2 perp = vec2(-n.y, n.x);
  float ripple = sin(d / min(u_size.x, u_size.y) * 25.0) * 0.004 * exp(-d * 0.6);

  vec2 uv = (u_pos + px) / u_view;
  uv += n * (edge + rim + corner) * (u_size / u_view) * 4.0 + perp * ripple;

  vec4 col = vec4(0.0);
  float tw = 0.0;
  vec2 texel = 1.0 / u_view;
  float sigma = u_blur * 0.5;
  for (float i = -4.0; i <= 4.0; i += 1.0) {
    for (float j = -4.0; j <= 4.0; j += 1.0) {
      float dd = length(vec2(i, j));
      if (dd > 4.0) continue;
      float w = exp(-(dd * dd) / (2.0 * sigma * sigma));
      col += texture2D(u_image, clamp(uv + vec2(i, j) * texel * sigma, 0.0, 1.0)) * w;
      tw += w;
    }
  }
  col /= tw;

  vec3 tint = mix(vec3(1.0), vec3(0.7), v_uv.y);
  vec3 rgb = mix(col.rgb, tint, u_tint);
  rgb += exp(-d * 0.35) * 0.08;                          // specular rim light
  float alpha = d > 0.0 ? 1.0 : 0.0;
  gl_FragColor = vec4(rgb, alpha);
}`;

function compile(gl: WebGLRenderingContext, type: number, src: string) {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? "shader");
  return s;
}

type Props = { children?: ReactNode; className?: string; style?: CSSProperties; radius?: number; blur?: number; tint?: number; as?: "div" | "nav" | "aside" | "form" };

/**
 * A surface with real refractive glass behind its content. Falls back to the CSS glass look
 * (class "glass") when WebGL is unavailable or the user prefers reduced transparency.
 */
export function LiquidGlass({ children, className = "", style, radius = 18, blur = 6, tint = 0.06, as: Tag = "div" }: Props) {
  const host = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = host.current!, cv = canvas.current!;
    if (window.matchMedia("(prefers-reduced-transparency: reduce)").matches) return;
    const gl = cv.getContext("webgl", { premultipliedAlpha: false, antialias: true });
    if (!gl) return;

    let prog: WebGLProgram;
    try {
      prog = gl.createProgram()!;
      gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VS));
      gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FS));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
    } catch { return; }
    gl.useProgram(prog);

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, "a_pos");
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    for (const [k, v] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, k, v);

    const u = (n: string) => gl.getUniformLocation(prog, n);
    const U = { size: u("u_size"), pos: u("u_pos"), view: u("u_view"), radius: u("u_radius"), blur: u("u_blur"), tint: u("u_tint") };

    // Texture = the backdrop at viewport size (half resolution is plenty under blur).
    const bg = document.createElement("canvas");
    let vw = 0, vh = 0;
    const uploadBackdrop = () => {
      vw = window.innerWidth; vh = window.innerHeight;
      bg.width = Math.ceil(vw / 2); bg.height = Math.ceil(vh / 2);
      const ctx = bg.getContext("2d")!;
      ctx.scale(0.5, 0.5);
      paintBackdrop(ctx, vw, vh);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bg);
    };

    let frame = 0;
    const render = () => {
      frame = 0;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(r.width * dpr), h = Math.round(r.height * dpr);
      if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
      gl.viewport(0, 0, w, h);
      gl.uniform2f(U.size, r.width, r.height);
      gl.uniform2f(U.pos, r.left, r.top);
      gl.uniform2f(U.view, vw, vh);
      gl.uniform1f(U.radius, Math.min(radius, r.width / 2, r.height / 2));
      gl.uniform1f(U.blur, blur);
      gl.uniform1f(U.tint, tint);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    };
    const schedule = () => { if (!frame) frame = requestAnimationFrame(render); };
    const onResize = () => { uploadBackdrop(); schedule(); };

    uploadBackdrop();
    render();
    el.classList.add("lg-live");
    const ro = new ResizeObserver(schedule);
    ro.observe(el);
    window.addEventListener("resize", onResize);
    window.addEventListener("scroll", schedule, { passive: true }); // only matters for non-fixed surfaces
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", onResize);
      window.removeEventListener("scroll", schedule);
      if (frame) cancelAnimationFrame(frame);
      el.classList.remove("lg-live");
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [radius, blur, tint]);

  return (
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    <Tag ref={host as any} className={`glass lg ${className}`} style={{ ...style, borderRadius: radius }}>
      <canvas ref={canvas} className="lg-canvas" aria-hidden />
      {children}
    </Tag>
  );
}
