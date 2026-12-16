// WebGL post-processing: HDR-ish bloom (bright pass + 2-level gaussian), chromatic aberration on impacts,
// vignette, scanlines and grain. Reads the 2D game canvas as a texture. Falls back silently if WebGL is missing.
const VS = `attribute vec2 p; varying vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
const BRIGHT = `precision mediump float; varying vec2 uv; uniform sampler2D t; uniform vec2 px;
void main(){ vec3 c = vec3(0.0);
  for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) c += texture2D(t, uv + vec2(float(i), float(j)) * px).rgb;
  c /= 9.0; float l = max(c.r, max(c.g, c.b)); gl_FragColor = vec4(c * smoothstep(0.32, 0.85, l), 1.0); }`;
const BLUR = `precision mediump float; varying vec2 uv; uniform sampler2D t; uniform vec2 dir;
void main(){ vec3 c = texture2D(t, uv).rgb * 0.227;
  c += (texture2D(t, uv + dir * 1.385).rgb + texture2D(t, uv - dir * 1.385).rgb) * 0.316;
  c += (texture2D(t, uv + dir * 3.231).rgb + texture2D(t, uv - dir * 3.231).rgb) * 0.070;
  gl_FragColor = vec4(c, 1.0); }`;
const COMP = `precision mediump float; varying vec2 uv; uniform sampler2D t, b1, b2; uniform float ab, time, k1, k2;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){ vec2 d = (uv - 0.5); float r2 = dot(d, d);
  vec2 o = d * ab * (0.4 + r2 * 2.0);
  vec3 c = vec3(texture2D(t, uv + o).r, texture2D(t, uv).g, texture2D(t, uv - o).b);
  vec3 bl = texture2D(b1, uv).rgb * k1 + texture2D(b2, uv).rgb * k2;
  c += bl; c = c / (1.0 + max(c - 1.0, 0.0) * 0.5);
  c *= 1.0 - r2 * 0.55;
  c *= 0.965 + 0.035 * sin(gl_FragCoord.y * 3.14159);
  c += (h(gl_FragCoord.xy + time) - 0.5) * 0.025;
  gl_FragColor = vec4(c, 1.0); }`;

export class Post {
  static create(src) { try { const p = new Post(src); return p.ok ? p : null; } catch (e) { return null; } }
  constructor(src) {
    this.src = src;
    const c = this.c = document.createElement('canvas');
    c.id = 'post'; c.style.pointerEvents = 'none';
    const gl = this.gl = c.getContext('webgl', { alpha: false, antialias: false, premultipliedAlpha: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    if (!gl) return;
    src.after(c);
    const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    this.pBright = this.prog(BRIGHT); this.pBlur = this.prog(BLUR); this.pComp = this.prog(COMP);
    if (!this.pBright || !this.pBlur || !this.pComp) { c.remove(); return; }
    this.tex = this.texture();
    this.fbs = {};
    this.time = 0; this.ab = 0;
    this.ok = true;
    src.style.opacity = '0';
  }
  prog(fs) {
    const gl = this.gl, sh = (type, s) => { const o = gl.createShader(type); gl.shaderSource(o, s); gl.compileShader(o); return gl.getShaderParameter(o, gl.COMPILE_STATUS) ? o : null; };
    const v = sh(gl.VERTEX_SHADER, VS), f = sh(gl.FRAGMENT_SHADER, fs); if (!v || !f) return null;
    const p = gl.createProgram(); gl.attachShader(p, v); gl.attachShader(p, f); gl.bindAttribLocation(p, 0, 'p'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) return null;
    p.u = {}; for (const n of ['t', 'b1', 'b2', 'px', 'dir', 'ab', 'time', 'k1', 'k2']) p.u[n] = gl.getUniformLocation(p, n);
    return p;
  }
  texture() {
    const gl = this.gl, t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }
  fb(name, w, h) {
    const gl = this.gl; let f = this.fbs[name];
    if (f && f.w === w && f.h === h) return f;
    if (!f) { f = { tex: this.texture(), fb: gl.createFramebuffer() }; this.fbs[name] = f; }
    f.w = w; f.h = h;
    gl.bindTexture(gl.TEXTURE_2D, f.tex); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, f.tex, 0);
    return f;
  }
  pass(p, target, w, h, setup) {
    const gl = this.gl; gl.useProgram(p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target ? target.fb : null); gl.viewport(0, 0, w, h);
    setup(gl, p.u);
    gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  bind(unit, tex, loc) { const gl = this.gl; gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(loc, unit); }
  setVisible(on) { this.c.style.display = on ? '' : 'none'; this.src.style.opacity = on ? '0' : '1'; this.on = on; }
  draw(dt, impact) {
    const gl = this.gl, s = this.src, W = s.width, H = s.height;
    if (this.c.width !== W || this.c.height !== H) { this.c.width = W; this.c.height = H; this.c.style.width = s.style.width; this.c.style.height = s.style.height; }
    this.time = (this.time + dt) % 100;
    this.ab += (Math.min(0.02, impact * 0.02) - this.ab) * Math.min(1, dt * 10);
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s);
    const w1 = Math.max(2, W >> 2), h1 = Math.max(2, H >> 2), w2 = Math.max(2, W >> 3), h2 = Math.max(2, H >> 3);
    const a = this.fb('a', w1, h1), b = this.fb('b', w1, h1), c = this.fb('c', w2, h2), d = this.fb('d', w2, h2);
    this.pass(this.pBright, a, w1, h1, (gl, u) => { this.bind(0, this.tex, u.t); gl.uniform2f(u.px, 1.5 / W, 1.5 / H); });
    this.pass(this.pBlur, b, w1, h1, (gl, u) => { this.bind(0, a.tex, u.t); gl.uniform2f(u.dir, 1 / w1, 0); });
    this.pass(this.pBlur, a, w1, h1, (gl, u) => { this.bind(0, b.tex, u.t); gl.uniform2f(u.dir, 0, 1 / h1); });
    this.pass(this.pBlur, c, w2, h2, (gl, u) => { this.bind(0, a.tex, u.t); gl.uniform2f(u.dir, 2 / w2, 0); });
    this.pass(this.pBlur, d, w2, h2, (gl, u) => { this.bind(0, c.tex, u.t); gl.uniform2f(u.dir, 0, 2 / h2); });
    this.pass(this.pComp, null, W, H, (gl, u) => { this.bind(0, this.tex, u.t); this.bind(1, a.tex, u.b1); this.bind(2, d.tex, u.b2);
      gl.uniform1f(u.ab, this.ab + 0.0012); gl.uniform1f(u.time, this.time); gl.uniform1f(u.k1, 0.85); gl.uniform1f(u.k2, 0.75); });
  }
}
