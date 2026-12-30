import { BLUR_FRAG, COPY_FRAG, EXTRACT_FRAG, FINAL_FRAG, SCENE_FRAG, VERT } from "./shaders";
import { diskFluxPeak, horizonRadius, iscoRadius } from "./physics";

export interface RenderState {
  spin: number;
  az: number;
  el: number;
  dist: number;
  time: number;
  temp: number;
  exposure: number;
  bloom: number;
  disk: boolean;
  jet: boolean;
  jetPower: number; // относительная мощность струи (0.2 … 2)
  grid: boolean;
  fov: number; // градусы, вертикальный
  scale: number; // масштаб разрешения основного прохода (0..1)
  maxSteps: number;
}

interface Program {
  prog: WebGLProgram;
  loc: Map<string, WebGLUniformLocation | null>;
}

interface Target {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

export class BlackHoleRenderer {
  readonly gl: WebGL2RenderingContext;
  readonly hdr: boolean;
  private canvas: HTMLCanvasElement;
  private vao: WebGLVertexArrayObject;
  private pScene: Program;
  private pExtract: Program;
  private pBlur: Program;
  private pCopy: Program;
  private pFinal: Program;
  private scene: Target | null = null;
  private b1a: Target | null = null;
  private b1b: Target | null = null;
  private b2a: Target | null = null;
  private b2b: Target | null = null;
  private hdrScale: number;
  private disposed = false;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", {
      antialias: false,
      alpha: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: false,
    });
    if (!gl) throw new Error("WebGL2 is not supported by this browser or device.");
    this.gl = gl;

    const extF = gl.getExtension("EXT_color_buffer_float");
    const extH = gl.getExtension("EXT_color_buffer_half_float");
    gl.getExtension("OES_texture_float_linear");
    this.hdr = !!(extF || extH) && this.testHdr();
    this.hdrScale = this.hdr ? 1 : 6;

    this.vao = gl.createVertexArray()!;
    this.pScene = this.makeProgram(VERT, SCENE_FRAG);
    this.pExtract = this.makeProgram(VERT, EXTRACT_FRAG);
    this.pBlur = this.makeProgram(VERT, BLUR_FRAG);
    this.pCopy = this.makeProgram(VERT, COPY_FRAG);
    this.pFinal = this.makeProgram(VERT, FINAL_FRAG);
  }

  private testHdr(): boolean {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 4, 4, 0, gl.RGBA, gl.HALF_FLOAT, null);
    const fbo = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(fbo);
    gl.deleteTexture(tex);
    return ok;
  }

  private compile(type: number, src: string): WebGLShader {
    const gl = this.gl;
    const sh = gl.createShader(type)!;
    gl.shaderSource(sh, src);
    gl.compileShader(sh);
    if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(sh);
      gl.deleteShader(sh);
      throw new Error("Shader compilation error: " + log);
    }
    return sh;
  }

  private makeProgram(vs: string, fs: string): Program {
    const gl = this.gl;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, this.compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(prog, this.compile(gl.FRAGMENT_SHADER, fs));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      throw new Error("Shader link error: " + gl.getProgramInfoLog(prog));
    }
    const loc = new Map<string, WebGLUniformLocation | null>();
    const n = gl.getProgramParameter(prog, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(prog, i);
      if (info) loc.set(info.name, gl.getUniformLocation(prog, info.name));
    }
    return { prog, loc };
  }

  private makeTarget(w: number, h: number, linear = true): Target {
    const gl = this.gl;
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (this.hdr) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    } else {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    }
    const f = linear ? gl.LINEAR : gl.NEAREST;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fbo, w, h };
  }

  private freeTarget(t: Target | null) {
    if (!t) return;
    this.gl.deleteTexture(t.tex);
    this.gl.deleteFramebuffer(t.fbo);
  }

  private ensure(t: Target | null, w: number, h: number): Target {
    w = Math.max(2, Math.floor(w));
    h = Math.max(2, Math.floor(h));
    if (t && t.w === w && t.h === h) return t;
    this.freeTarget(t);
    return this.makeTarget(w, h);
  }

  private use(p: Program) {
    this.gl.useProgram(p.prog);
  }
  private u1(p: Program, name: string, v: number) {
    const l = p.loc.get(name);
    if (l !== undefined && l !== null) this.gl.uniform1f(l, v);
  }
  private u1i(p: Program, name: string, v: number) {
    const l = p.loc.get(name);
    if (l !== undefined && l !== null) this.gl.uniform1i(l, v);
  }
  private u2(p: Program, name: string, a: number, b: number) {
    const l = p.loc.get(name);
    if (l !== undefined && l !== null) this.gl.uniform2f(l, a, b);
  }
  private u3(p: Program, name: string, a: number, b: number, c: number) {
    const l = p.loc.get(name);
    if (l !== undefined && l !== null) this.gl.uniform3f(l, a, b, c);
  }
  private tex(p: Program, name: string, unit: number, t: Target) {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    this.u1i(p, name, unit);
  }
  private pass(target: Target | null, w: number, h: number) {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fbo : null);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Подгоняет размер буфера канваса под размер элемента. Возвращает размер в пикселях. */
  fitCanvas(maxDpr = 2): { w: number; h: number } {
    const dpr = Math.min(window.devicePixelRatio || 1, maxDpr);
    const w = Math.max(2, Math.floor(this.canvas.clientWidth * dpr));
    const h = Math.max(2, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    return { w, h };
  }

  render(s: RenderState) {
    if (this.disposed) return;
    const gl = this.gl;
    const { w: W, h: H } = this.fitCanvas();
    const sw = Math.max(2, Math.floor(W * s.scale));
    const sh = Math.max(2, Math.floor(H * s.scale));

    this.scene = this.ensure(this.scene, sw, sh);
    this.b1a = this.ensure(this.b1a, W / 4, H / 4);
    this.b1b = this.ensure(this.b1b, W / 4, H / 4);
    this.b2a = this.ensure(this.b2a, W / 16, H / 16);
    this.b2b = this.ensure(this.b2b, W / 16, H / 16);
    const scene = this.scene;
    const b1a = this.b1a;
    const b1b = this.b1b;
    const b2a = this.b2a;
    const b2b = this.b2b;

    gl.bindVertexArray(this.vao);
    gl.disable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);

    // --- камера (ось вращения ЧД = Z)
    const ce = Math.cos(s.el);
    const cx = s.dist * ce * Math.cos(s.az);
    const cy = s.dist * ce * Math.sin(s.az);
    const cz = s.dist * Math.sin(s.el);
    const fwd = [-cx / s.dist, -cy / s.dist, -cz / s.dist];
    // right = normalize(fwd x zUp)
    let rx = fwd[1] * 1 - fwd[2] * 0;
    let ry = fwd[2] * 0 - fwd[0] * 1;
    let rz = 0;
    const rl = Math.hypot(rx, ry, rz) || 1;
    rx /= rl;
    ry /= rl;
    rz /= rl;
    // up = right x fwd
    const ux = ry * fwd[2] - rz * fwd[1];
    const uy = rz * fwd[0] - rx * fwd[2];
    const uz = rx * fwd[1] - ry * fwd[0];

    const a = Math.min(Math.max(s.spin, 0), 0.998);
    const rh = horizonRadius(a);
    const risco = iscoRadius(a);

    // --- 1. сцена
    let p = this.pScene;
    this.use(p);
    this.u2(p, "uRes", sw, sh);
    this.u3(p, "uCamPos", cx, cy, cz);
    this.u3(p, "uCamRight", rx, ry, rz);
    this.u3(p, "uCamUp", ux, uy, uz);
    this.u3(p, "uCamFwd", fwd[0], fwd[1], fwd[2]);
    this.u1(p, "uTanHalf", Math.tan((s.fov * Math.PI) / 360));
    this.u1(p, "uSpin", a);
    this.u1(p, "uTime", s.time);
    this.u1(p, "uRh", rh);
    this.u1(p, "uRisco", risco);
    this.u1(p, "uRout", 18);
    this.u1(p, "uFpk", diskFluxPeak(risco));
    this.u1(p, "uTemp", s.temp);
    this.u1(p, "uDisk", s.disk ? 1 : 0);
    this.u1(p, "uJet", s.jet ? 1 : 0);
    this.u1(p, "uJetPower", Math.max(s.jetPower, 0));
    // струя простирается далеко вдоль оси — луч должен успеть её пройти
    this.u1(p, "uEsc", s.jet ? 36 : 20);
    this.u1(p, "uGrid", s.grid ? 1 : 0);
    this.u1(p, "uHdrScale", this.hdrScale);
    this.u1i(p, "uMaxSteps", s.maxSteps);
    this.pass(scene, sw, sh);

    // --- 2. блум
    if (s.bloom > 0.001) {
      p = this.pExtract;
      this.use(p);
      this.tex(p, "uTex", 0, scene);
      this.u2(p, "uTexel", 1 / scene.w, 1 / scene.h);
      this.u1(p, "uHdrScale", this.hdrScale);
      this.u1(p, "uExposure", s.exposure);
      this.pass(b1a, b1a.w, b1a.h);

      p = this.pBlur;
      this.use(p);
      this.tex(p, "uTex", 0, b1a);
      this.u2(p, "uDir", 1.5 / b1a.w, 0);
      this.pass(b1b, b1b.w, b1b.h);
      this.tex(p, "uTex", 0, b1b);
      this.u2(p, "uDir", 0, 1.5 / b1a.h);
      this.pass(b1a, b1a.w, b1a.h);

      p = this.pCopy;
      this.use(p);
      this.tex(p, "uTex", 0, b1a);
      this.u2(p, "uTexel", 1 / b1a.w, 1 / b1a.h);
      this.pass(b2a, b2a.w, b2a.h);

      p = this.pBlur;
      this.use(p);
      for (let i = 0; i < 2; i++) {
        this.tex(p, "uTex", 0, b2a);
        this.u2(p, "uDir", 1.6 / b2a.w, 0);
        this.pass(b2b, b2b.w, b2b.h);
        this.tex(p, "uTex", 0, b2b);
        this.u2(p, "uDir", 0, 1.6 / b2a.h);
        this.pass(b2a, b2a.w, b2a.h);
      }
    }

    // --- 3. финальный проход
    p = this.pFinal;
    this.use(p);
    this.tex(p, "uScene", 0, scene);
    this.tex(p, "uBloom1", 1, b1a);
    this.tex(p, "uBloom2", 2, b2a);
    this.u1(p, "uHdrScale", this.hdrScale);
    this.u1(p, "uExposure", s.exposure);
    this.u1(p, "uBloom", s.bloom > 0.001 ? s.bloom : 0);
    this.u2(p, "uRes", W, H);
    this.pass(null, W, H);
  }

  dispose() {
    this.disposed = true;
    const gl = this.gl;
    [this.scene, this.b1a, this.b1b, this.b2a, this.b2b].forEach((t) => this.freeTarget(t));
    [this.pScene, this.pExtract, this.pBlur, this.pCopy, this.pFinal].forEach((p) => gl.deleteProgram(p.prog));
    gl.deleteVertexArray(this.vao);
  }
}
