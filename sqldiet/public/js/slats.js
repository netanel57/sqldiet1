// "Micro slats" sea background (WebGL2), a vanilla port of the React Bits <MicroSlats /> component.
// The original uses the ogl library; this port talks to WebGL2 directly, so there is no dependency or CDN.
//
// Usage: <div class="slats-bg" data-color="#10b981" data-preset="swell"></div>
//        <script src="/js/slats.js"></script>
// Every .slats-bg element is mounted automatically. Options are read from data-* attributes
// (camelCase props become kebab-case: data-glint-color, data-slat-width, data-cursor-size ...).
// Without WebGL2 the element stays empty and the page keeps its CSS background.
const MicroSlats = (() => {
  const PRESETS = {
    swell: { scale: 1.5, speed: 0.6, direction: 250, chop: 0.55, stretch: 0, glint: 0.7, contrast: 1.25, perspective: 0.55, fog: 0.55 },
    tide: { scale: 1.3, speed: 0.5, direction: 262, chop: 0.2, stretch: 0.12, glint: 0.45, contrast: 1.1, perspective: 0.5, fog: 0.4 },
    storm: { scale: 0.55, speed: 1.6, direction: 236, chop: 1, stretch: 0.3, glint: 1.3, contrast: 1.8, perspective: 0.8, fog: 0.35 },
    signal: { scale: 0.85, speed: 1.2, direction: 180, chop: 0.6, stretch: 0.85, glint: 0.25, contrast: 1.2, perspective: 0, fog: 0 },
  };

  const DEFAULTS = {
    preset: 'swell',
    color: '#A855F7',
    glintColor: '#ffffff',
    backgroundColor: '#000000',
    slatWidth: 10,
    slatHeight: 25,
    gap: 3,
    roundness: 0.75,
    interactive: true,
    cursorStrength: 1,
    cursorSize: 40,
    swirl: 0,
    trail: 1.4,
    lean: 0,
    intro: true,
    introDuration: 1.5,
    paused: false,
  };

  const FLUID_SIZE = 96;
  const PRESSURE_STEPS = 16;
  const SPLAT_FORCE = 6900;
  const SPLASH_JETS = 3;
  const PIXEL_BUDGET = 4.5e6;

  const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

  const parseColor = (value, fallback) => {
    try {
      const ctx = document.createElement('canvas').getContext('2d');
      if (!ctx) return fallback;
      ctx.fillStyle = '#000000';
      ctx.fillStyle = value;
      const resolved = ctx.fillStyle;
      if (resolved.startsWith('#')) {
        const n = parseInt(resolved.slice(1), 16);
        return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255, 1];
      }
      const parts = resolved.match(/[\d.]+/g);
      if (!parts || parts.length < 3) return fallback;
      return [Number(parts[0]) / 255, Number(parts[1]) / 255, Number(parts[2]) / 255, parts[3] ? Number(parts[3]) : 1];
    } catch {
      return fallback;
    }
  };

  // ---------- shaders (unchanged from the original) ----------

  const passVertex = `#version 300 es
in vec2 position;
void main() {
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

  const fluidVertex = `#version 300 es
in vec2 position;
uniform vec2 uTexel;
out vec2 vUv;
out vec2 vL;
out vec2 vR;
out vec2 vT;
out vec2 vB;
void main() {
  vUv = position * 0.5 + 0.5;
  vL = vUv - vec2(uTexel.x, 0.0);
  vR = vUv + vec2(uTexel.x, 0.0);
  vT = vUv + vec2(0.0, uTexel.y);
  vB = vUv - vec2(0.0, uTexel.y);
  gl_Position = vec4(position, 0.0, 1.0);
}
`;

  const fluidHead = `#version 300 es
precision highp float;
in vec2 vUv;
in vec2 vL;
in vec2 vR;
in vec2 vT;
in vec2 vB;
out vec4 fragColor;
`;

  const splatFragment = `${fluidHead}
uniform sampler2D uTarget;
uniform float uAspect;
uniform vec2 uPoint;
uniform vec3 uValue;
uniform float uRadius;
void main() {
  vec2 offset = vUv - uPoint;
  offset.x *= uAspect;
  float falloff = exp(-dot(offset, offset) / uRadius);
  fragColor = vec4(texture(uTarget, vUv).xyz + uValue * falloff, 1.0);
}
`;

  const curlFragment = `${fluidHead}
uniform sampler2D uVelocity;
void main() {
  float left = texture(uVelocity, vL).y;
  float right = texture(uVelocity, vR).y;
  float top = texture(uVelocity, vT).x;
  float bottom = texture(uVelocity, vB).x;
  fragColor = vec4(0.5 * (right - left - top + bottom), 0.0, 0.0, 1.0);
}
`;

  const vorticityFragment = `${fluidHead}
uniform sampler2D uVelocity;
uniform sampler2D uCurl;
uniform float uSwirl;
uniform float uDt;
void main() {
  float left = texture(uCurl, vL).x;
  float right = texture(uCurl, vR).x;
  float top = texture(uCurl, vT).x;
  float bottom = texture(uCurl, vB).x;
  float middle = texture(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(top) - abs(bottom), abs(right) - abs(left));
  force = force / (length(force) + 0.0001) * uSwirl * middle;
  force.y = -force.y;
  vec2 velocity = texture(uVelocity, vUv).xy + force * uDt;
  fragColor = vec4(clamp(velocity, -1000.0, 1000.0), 0.0, 1.0);
}
`;

  const divergenceFragment = `${fluidHead}
uniform sampler2D uVelocity;
void main() {
  vec2 middle = texture(uVelocity, vUv).xy;
  float left = vL.x < 0.0 ? -middle.x : texture(uVelocity, vL).x;
  float right = vR.x > 1.0 ? -middle.x : texture(uVelocity, vR).x;
  float top = vT.y > 1.0 ? -middle.y : texture(uVelocity, vT).y;
  float bottom = vB.y < 0.0 ? -middle.y : texture(uVelocity, vB).y;
  fragColor = vec4(0.5 * (right - left + top - bottom), 0.0, 0.0, 1.0);
}
`;

  const pressureFragment = `${fluidHead}
uniform sampler2D uPressure;
uniform sampler2D uDivergence;
void main() {
  float left = texture(uPressure, vL).x;
  float right = texture(uPressure, vR).x;
  float top = texture(uPressure, vT).x;
  float bottom = texture(uPressure, vB).x;
  float divergence = texture(uDivergence, vUv).x;
  fragColor = vec4((left + right + top + bottom - divergence) * 0.25, 0.0, 0.0, 1.0);
}
`;

  const projectFragment = `${fluidHead}
uniform sampler2D uPressure;
uniform sampler2D uVelocity;
void main() {
  float left = texture(uPressure, vL).x;
  float right = texture(uPressure, vR).x;
  float top = texture(uPressure, vT).x;
  float bottom = texture(uPressure, vB).x;
  vec2 velocity = texture(uVelocity, vUv).xy - vec2(right - left, top - bottom);
  fragColor = vec4(velocity, 0.0, 1.0);
}
`;

  const advectFragment = `${fluidHead}
uniform sampler2D uVelocity;
uniform sampler2D uSource;
uniform vec2 uTexel;
uniform float uDt;
uniform float uFade;
void main() {
  vec2 from = vUv - uDt * texture(uVelocity, vUv).xy * uTexel;
  fragColor = texture(uSource, from) / (1.0 + uFade * uDt);
}
`;

  const scaleFragment = `${fluidHead}
uniform sampler2D uSource;
uniform float uValue;
void main() {
  fragColor = texture(uSource, vUv) * uValue;
}
`;

  const fieldFragment = `#version 300 es
precision highp float;
uniform vec2 uSize;
uniform vec4 uGrid;
uniform vec2 uOrigin;
uniform vec2 uSlat;
uniform float uTime;
uniform float uScale;
uniform float uDirection;
uniform float uChop;
uniform float uStretch;
uniform float uGlint;
uniform float uContrast;
uniform float uPerspective;
uniform float uFog;
uniform float uIntro;
uniform sampler2D tVelocity;
uniform sampler2D tInk;
uniform vec2 uFluidTexel;
uniform float uFluid;
uniform float uInk;
uniform float uLean;
out vec4 fragColor;

const float TURN[4] = float[4](0.0, -0.95, 0.78, 1.62);
const float LENGTH[4] = float[4](2.6, 1.7, 1.12, 0.76);
const float HEIGHT[4] = float[4](1.0, 0.75, 0.5, 0.3);
const float SHIFT[4] = float[4](0.0, 2.3, 4.1, 1.1);

void main() {
  vec2 cell = floor(gl_FragCoord.xy);
  float row = uGrid.y - 1.0 - cell.y;
  vec2 center = uOrigin + vec2(cell.x, row) * uGrid.zw + uSlat * 0.5;
  float v = clamp(center.y / uSize.y, 0.0, 1.0);

  vec2 flow = vec2(0.0);
  float ink = 0.0;
  if (uFluid > 0.5) {
    vec2 fluidUv = clamp(vec2(center.x / uSize.x, 1.0 - center.y / uSize.y), 0.0, 1.0);
    flow = texture(tVelocity, fluidUv).xy * uFluidTexel * uSize;
    ink = texture(tInk, fluidUv).x;
  }

  float horizon = mix(8.0, 0.5, uPerspective);
  float depth = (1.0 + horizon) / (v + horizon);
  vec2 world = vec2((center.x - uSize.x * 0.5) / uSize.y * depth, (depth - 1.0) * horizon * 2.2);
  world -= flow * 0.00018 * depth;
  world /= max(uScale, 0.05);

  float meander = 0.55 * sin(dot(world, vec2(0.23, 0.41)) * 0.9 + uTime * 0.13)
    + 0.3 * sin(dot(world, vec2(-0.37, 0.19)) * 1.4 - uTime * 0.09);

  float steep = uChop * 0.45;
  float height = 0.0;
  float total = 0.0;
  for (int i = 0; i < 4; i++) {
    float angle = uDirection + TURN[i];
    vec2 heading = vec2(cos(angle), sin(angle));
    float k = 6.2831853 / LENGTH[i];
    float omega = sqrt(9.81 * k) * 0.35;
    float theta = k * dot(world, heading) - omega * uTime + SHIFT[i] + meander * (0.6 + 0.3 * float(i));
    height += HEIGHT[i] * (cos(theta) + steep * cos(2.0 * theta));
    total += HEIGHT[i] * (1.0 + steep);
  }
  float level = clamp(0.5 + 0.5 * height / (total * 0.85), 0.0, 1.0);
  float crest = smoothstep(0.6, 1.0, level);
  float glint = crest * crest * uGlint;

  float haze = mix(1.0, 1.0 - uFog, pow(1.0 - v, 1.4));
  float light = (pow(level, uContrast) + glint * 0.8) * haze;
  float glow = 1.0 - exp(-max(ink, 0.0) * uInk * 1.6);
  light = 1.0 - (1.0 - clamp(light, 0.0, 1.0)) * (1.0 - glow);

  float front = uIntro * 1.35;
  float reveal = 1.0 - smoothstep(front - 0.35, front, v);
  float sweep = exp(-pow((v - front + 0.22) / 0.07, 2.0)) * (1.0 - uIntro);
  light = (light + sweep * 0.8) * reveal;
  light = max(light, 0.045 * reveal);
  float span = mix(1.0 - uStretch, 1.0, level) + glow * 0.3;
  span = clamp(span, 0.08, 1.0) * mix(0.1, 1.0, reveal);
  float tint = clamp(max(glint * 1.4, glow * 0.9) + sweep, 0.0, 1.0);
  float lean = clamp(flow.x / 1400.0, -1.0, 1.0) * uLean * reveal;

  fragColor = vec4(clamp(light, 0.0, 1.0), span, tint, 0.5 + 0.5 * lean);
}
`;

  const slatFragment = `#version 300 es
precision highp float;
uniform sampler2D tField;
uniform vec2 uSize;
uniform float uDpr;
uniform vec4 uGrid;
uniform vec2 uOrigin;
uniform vec2 uSlat;
uniform float uRound;
uniform float uTilt;
uniform vec3 uColor;
uniform vec3 uGlintColor;
uniform vec4 uBackground;
out vec4 fragColor;

float pill(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, uSize.y * uDpr - gl_FragCoord.y) / uDpr;
  vec2 local = p - uOrigin;
  vec2 cell = floor(local / uGrid.zw);
  vec4 background = vec4(uBackground.rgb * uBackground.a, uBackground.a);
  vec4 slat = vec4(0.0);
  int reach = uTilt > 0.0 ? 1 : 0;
  for (int dx = -1; dx <= 1; dx++) {
    if (abs(dx) > reach) continue;
    vec2 neighbour = cell + vec2(float(dx), 0.0);
    if (neighbour.x < 0.0 || neighbour.y < 0.0 || neighbour.x >= uGrid.x || neighbour.y >= uGrid.y) continue;
    vec4 field = texelFetch(tField, ivec2(int(neighbour.x), int(uGrid.y - 1.0 - neighbour.y)), 0);
    vec2 offset = local - neighbour * uGrid.zw - uSlat * 0.5;
    float angle = (field.a - 0.5) * 2.0 * uTilt;
    float c = cos(angle);
    float s = sin(angle);
    vec2 turned = vec2(c * offset.x + s * offset.y, c * offset.y - s * offset.x);
    vec2 halfSize = vec2(uSlat.x * 0.5, uSlat.y * 0.5 * field.g);
    float radius = uRound * min(halfSize.x, halfSize.y);
    float alpha = clamp(0.5 - pill(turned, halfSize, radius) * uDpr, 0.0, 1.0) * field.r;
    if (alpha > slat.a) slat = vec4(mix(uColor, uGlintColor, field.b) * alpha, alpha);
  }
  fragColor = slat + background * (1.0 - slat.a);
}
`;

  // ---------- options from data-* attributes ----------

  const NUMBER_KEYS = [
    'slatWidth', 'slatHeight', 'gap', 'roundness', 'scale', 'speed', 'direction', 'chop', 'stretch', 'glint',
    'contrast', 'perspective', 'fog', 'cursorStrength', 'cursorSize', 'swirl', 'trail', 'lean', 'introDuration',
  ];
  const BOOLEAN_KEYS = ['interactive', 'intro', 'paused'];

  function readOptions(el) {
    const out = {};
    for (const [key, raw] of Object.entries(el.dataset)) {
      if (NUMBER_KEYS.includes(key)) {
        const n = Number(raw);
        if (Number.isFinite(n)) out[key] = n;
      } else if (BOOLEAN_KEYS.includes(key)) out[key] = raw !== 'false';
      else out[key] = raw;
    }
    return out;
  }

  // Preset values first, then defaults, then whatever the element sets (like the React props)
  function settingsFor(options) {
    const o = { ...DEFAULTS, ...options };
    const base = PRESETS[o.preset] || PRESETS.swell;
    const pick = (key) => (o[key] === undefined || o[key] === null ? base[key] : o[key]);
    return {
      ...o,
      color: parseColor(o.color, [0.66, 0.33, 0.97, 1]),
      glintColor: parseColor(o.glintColor, [1, 1, 1, 1]),
      backgroundColor: parseColor(o.backgroundColor, [0, 0, 0, 1]),
      scale: pick('scale'),
      speed: pick('speed'),
      direction: pick('direction'),
      chop: pick('chop'),
      stretch: pick('stretch'),
      glint: pick('glint'),
      contrast: pick('contrast'),
      perspective: pick('perspective'),
      fog: pick('fog'),
    };
  }

  function mount(container, options = readOptions(container)) {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', {
      alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false,
    });
    if (!gl) return null;
    canvas.className = 'slats-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    const s = settingsFor(options);

    // ---------- small WebGL2 layer (what ogl did for the original) ----------

    // One triangle that covers the screen, at attribute location 0 ("position")
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    const buffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

    function createPass(vertex, fragment, values) {
      const program = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const shader = gl.createShader(type);
        gl.shaderSource(shader, source);
        gl.compileShader(shader);
        if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
        gl.attachShader(program, shader);
      }
      gl.bindAttribLocation(program, 0, 'position');
      gl.linkProgram(program);
      if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program));
      const uniforms = [];
      const count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < count; i++) {
        const info = gl.getActiveUniform(program, i);
        uniforms.push({ name: info.name, type: info.type, loc: gl.getUniformLocation(program, info.name) });
      }
      return { program, uniforms, values };
    }

    // Sets every uniform from pass.values, binds the target (or the canvas) and draws the triangle
    function run(pass, target) {
      gl.useProgram(pass.program);
      let unit = 0;
      for (const u of pass.uniforms) {
        const v = pass.values[u.name];
        if (v === undefined) continue;
        if (u.type === gl.FLOAT) gl.uniform1f(u.loc, v);
        else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
        else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
        else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v);
        else if (u.type === gl.SAMPLER_2D) {
          gl.activeTexture(gl.TEXTURE0 + unit);
          gl.bindTexture(gl.TEXTURE_2D, v);
          gl.uniform1i(u.loc, unit);
          unit++;
        }
      }
      if (target) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo);
        gl.viewport(0, 0, target.width, target.height);
      } else {
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.viewport(0, 0, canvas.width, canvas.height);
      }
      gl.bindVertexArray(vao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }

    function createTarget(w, h, float) {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      const filter = float ? gl.LINEAR : gl.NEAREST;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      if (float) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      const fbo = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
      const complete = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return { texture, fbo, width: w, height: h, complete };
    }

    const dispose = (target) => {
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.texture);
    };

    // 1x1 empty texture for samplers that have nothing to read yet
    const blank = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, blank);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));

    let floatTargets = !!(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'));

    // ---------- passes ----------

    let fieldTarget = createTarget(1, 1, false);

    const fieldUniforms = {
      uSize: [1, 1], uGrid: [1, 1, 1, 1], uOrigin: [0, 0], uSlat: [1, 1], uTime: 0, uScale: 1, uDirection: 0,
      uChop: 0.5, uStretch: 0.3, uGlint: 1, uContrast: 1, uPerspective: 0.7, uFog: 0.5, uIntro: 0,
      tVelocity: blank, tInk: blank, uFluidTexel: [1, 1], uFluid: 0, uInk: 1, uLean: 0.5,
    };
    const fieldPass = createPass(passVertex, fieldFragment, fieldUniforms);

    const slatUniforms = {
      tField: fieldTarget.texture, uSize: [1, 1], uDpr: 1, uGrid: [1, 1, 1, 1], uOrigin: [0, 0], uSlat: [1, 1],
      uRound: 1, uTilt: 0, uColor: [1, 1, 1], uGlintColor: [1, 1, 1], uBackground: [0, 0, 0, 1],
    };
    const slatPass = createPass(passVertex, slatFragment, slatUniforms);

    // uTexel is shared by every fluid pass (the original shares one uniform object)
    const fluidTexel = [1, 1];
    const fluidPass = (fragment, values) => {
      const pass = createPass(fluidVertex, fragment, values);
      Object.defineProperty(pass.values, 'uTexel', { get: () => fluidTexel, enumerable: true });
      return pass;
    };
    const splatPass = fluidPass(splatFragment, { uTarget: blank, uAspect: 1, uPoint: [0, 0], uValue: [0, 0, 0], uRadius: 0.01 });
    const curlPass = fluidPass(curlFragment, { uVelocity: blank });
    const vorticityPass = fluidPass(vorticityFragment, { uVelocity: blank, uCurl: blank, uSwirl: 20, uDt: 0.016 });
    const divergencePass = fluidPass(divergenceFragment, { uVelocity: blank });
    const pressurePass = fluidPass(pressureFragment, { uPressure: blank, uDivergence: blank });
    const projectPass = fluidPass(projectFragment, { uPressure: blank, uVelocity: blank });
    const advectPass = fluidPass(advectFragment, { uVelocity: blank, uSource: blank, uDt: 0.016, uFade: 1 });
    const scalePass = fluidPass(scaleFragment, { uSource: blank, uValue: 0 });

    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

    let width = 1;
    let height = 1;
    let dpr = 1;
    let raf = 0;
    let last = performance.now();
    let time = 0;
    let introClock = 0;
    let visible = true;
    let fluid = null;
    let fluidUntil = 0;
    let fluidDirty = false;
    let splashTurn = 0;
    const splats = [];
    const pointer = { x: 0, y: 0, tracked: false };

    const swapPair = (w, h) => ({
      read: createTarget(w, h, true),
      write: createTarget(w, h, true),
      swap() {
        const next = this.read;
        this.read = this.write;
        this.write = next;
      },
    });

    const disposeFluid = () => {
      if (!fluid) return;
      [fluid.velocity, fluid.ink, fluid.pressure].forEach((pair) => {
        dispose(pair.read);
        dispose(pair.write);
      });
      dispose(fluid.divergence);
      dispose(fluid.curl);
      fluid = null;
    };

    const buildFluid = () => {
      if (!floatTargets) return;
      const aspect = width / height;
      const w = Math.max(8, Math.round(aspect >= 1 ? FLUID_SIZE * aspect : FLUID_SIZE));
      const h = Math.max(8, Math.round(aspect >= 1 ? FLUID_SIZE : FLUID_SIZE / aspect));
      if (fluid && fluid.width === w && fluid.height === h) return;
      disposeFluid();
      fluid = {
        width: w,
        height: h,
        velocity: swapPair(w, h),
        ink: swapPair(w, h),
        pressure: swapPair(w, h),
        divergence: createTarget(w, h, true),
        curl: createTarget(w, h, true),
      };
      // Some GPUs advertise the extension but cannot render to half floats: run without the cursor fluid
      if (!fluid.velocity.read.complete) {
        disposeFluid();
        floatTargets = false;
        return;
      }
      fluidTexel[0] = 1 / w;
      fluidTexel[1] = 1 / h;
    };

    let resizePending = false;
    const applyResize = () => {
      width = Math.max(1, container.clientWidth);
      height = Math.max(1, container.clientHeight);
      dpr = Math.min(window.devicePixelRatio || 1, 2, Math.sqrt(PIXEL_BUDGET / (width * height)));
      canvas.width = Math.max(1, Math.round(width * dpr));
      canvas.height = Math.max(1, Math.round(height * dpr));
      buildFluid();
    };

    const layout = () => {
      const slatW = clamp(s.slatWidth, 1, 64);
      const slatH = clamp(s.slatHeight, 2, 240);
      const gapSize = clamp(s.gap, 0, 64);
      const pitchX = slatW + gapSize;
      const pitchY = slatH + gapSize;
      const cols = Math.min(2048, Math.ceil((width + gapSize) / pitchX) + 1);
      const rows = Math.min(2048, Math.ceil((height + gapSize) / pitchY) + 1);
      const originX = (width - (cols * pitchX - gapSize)) / 2;
      const originY = (height - (rows * pitchY - gapSize)) / 2;
      if (fieldTarget.width !== cols || fieldTarget.height !== rows) {
        dispose(fieldTarget);
        fieldTarget = createTarget(cols, rows, false);
        slatUniforms.tField = fieldTarget.texture;
      }
      const tilt = Math.min(0.42, Math.asin(clamp((pitchX * 1.5 - slatW * 0.5) / (slatH * 0.5), 0, 1)));
      return { slatW, slatH, tilt, grid: [cols, rows, pitchX, pitchY], origin: [originX, originY] };
    };

    const splat = (pair, point, value, radius) => {
      const u = splatPass.values;
      u.uTarget = pair.read.texture;
      u.uAspect = width / height;
      u.uPoint = point;
      u.uValue = value;
      u.uRadius = radius;
      run(splatPass, pair.write);
      pair.swap();
    };

    const stepFluid = (f, dt) => {
      if (s.swirl > 0) {
        curlPass.values.uVelocity = f.velocity.read.texture;
        run(curlPass, f.curl);
        const vorticity = vorticityPass.values;
        vorticity.uVelocity = f.velocity.read.texture;
        vorticity.uCurl = f.curl.texture;
        vorticity.uSwirl = clamp(s.swirl, 0, 2) * 40;
        vorticity.uDt = dt;
        run(vorticityPass, f.velocity.write);
        f.velocity.swap();
      }

      divergencePass.values.uVelocity = f.velocity.read.texture;
      run(divergencePass, f.divergence);

      scalePass.values.uSource = f.pressure.read.texture;
      scalePass.values.uValue = 0.8;
      run(scalePass, f.pressure.write);
      f.pressure.swap();

      pressurePass.values.uDivergence = f.divergence.texture;
      for (let i = 0; i < PRESSURE_STEPS; i++) {
        pressurePass.values.uPressure = f.pressure.read.texture;
        run(pressurePass, f.pressure.write);
        f.pressure.swap();
      }

      projectPass.values.uPressure = f.pressure.read.texture;
      projectPass.values.uVelocity = f.velocity.read.texture;
      run(projectPass, f.velocity.write);
      f.velocity.swap();

      const fade = 1 / clamp(s.trail, 0.1, 10);
      const advect = advectPass.values;
      advect.uDt = dt;
      advect.uVelocity = f.velocity.read.texture;
      advect.uSource = f.velocity.read.texture;
      advect.uFade = fade * 1.4;
      run(advectPass, f.velocity.write);
      f.velocity.swap();

      advect.uVelocity = f.velocity.read.texture;
      advect.uSource = f.ink.read.texture;
      advect.uFade = fade;
      run(advectPass, f.ink.write);
      f.ink.swap();
    };

    const clearFluid = (f) => {
      scalePass.values.uValue = 0;
      [f.velocity, f.ink, f.pressure].forEach((pair) => {
        scalePass.values.uSource = pair.read.texture;
        run(scalePass, pair.write);
        pair.swap();
      });
    };

    function frame(now) {
      raf = 0;
      if (resizePending) {
        resizePending = false;
        applyResize();
      }
      const dt = Math.min(0.05, Math.max(0, (now - last) / 1000));
      last = now;

      if (!s.paused && !reducedMotion) time += dt * s.speed;
      introClock = s.intro && !reducedMotion ? introClock + dt / Math.max(0.2, s.introDuration) : 1;
      const introLinear = Math.min(introClock, 1);
      const introEase = introLinear < 0.5
        ? 4 * introLinear * introLinear * introLinear
        : 1 - Math.pow(-2 * introLinear + 2, 3) / 2;

      if (fluid && splats.length) {
        const radius = Math.pow(clamp(s.cursorSize, 4, 600) / height, 2) * 0.35;
        const aspect = width / height;
        for (const [u, v, du, dv, turn] of splats) {
          if (turn === null) {
            splat(fluid.velocity, [u, v], [du * SPLAT_FORCE, dv * SPLAT_FORCE, 0], radius);
            splat(fluid.ink, [u, v], [0.13, 0, 0], radius);
            continue;
          }
          const jet = radius * 0.55;
          const reach = Math.sqrt(jet * 0.5) * 1.9;
          const push = SPLAT_FORCE * 0.08;
          for (let i = 0; i < SPLASH_JETS; i++) {
            const angle = turn + (i / SPLASH_JETS) * Math.PI * 2;
            const dx = Math.cos(angle);
            const dy = Math.sin(angle);
            const point = [u + (dx * reach) / aspect, v + dy * reach];
            const spin = [(dx - dy) * Math.SQRT1_2 * push, (dy + dx) * Math.SQRT1_2 * push, 0];
            splat(fluid.velocity, point, spin, jet);
            splat(fluid.ink, point, [0.75, 0, 0], jet);
          }
          splat(fluid.ink, [u, v], [0.45, 0, 0], radius);
        }
        splats.length = 0;
        fluidDirty = true;
      }
      const fluidActive = fluid !== null && now < fluidUntil;
      if (fluid) {
        if (fluidActive) stepFluid(fluid, Math.min(Math.max(dt, 1 / 240), 1 / 30));
        else if (fluidDirty) {
          clearFluid(fluid);
          fluidDirty = false;
        }
      }

      const grid = layout();

      Object.assign(fieldUniforms, {
        uSize: [width, height],
        uGrid: grid.grid,
        uOrigin: grid.origin,
        uSlat: [grid.slatW, grid.slatH],
        uTime: time,
        uScale: s.scale,
        uDirection: (s.direction * Math.PI) / 180,
        uChop: clamp(s.chop, 0, 1.5),
        uStretch: clamp(s.stretch, 0, 0.95),
        uGlint: Math.max(0, s.glint),
        uContrast: clamp(s.contrast, 0.2, 4),
        uPerspective: clamp(s.perspective, 0, 1),
        uFog: clamp(s.fog, 0, 1),
        uIntro: introEase,
        uFluid: fluidActive ? 1 : 0,
        tVelocity: fluid ? fluid.velocity.read.texture : blank,
        tInk: fluid ? fluid.ink.read.texture : blank,
        uFluidTexel: fluidTexel,
        uInk: clamp(s.cursorStrength, 0, 3),
        uLean: clamp(s.lean, 0, 1),
      });
      run(fieldPass, fieldTarget);

      Object.assign(slatUniforms, {
        uSize: [width, height],
        uDpr: dpr,
        uGrid: grid.grid,
        uOrigin: grid.origin,
        uSlat: [grid.slatW, grid.slatH],
        uRound: clamp(s.roundness, 0, 1),
        uTilt: fluidActive && s.lean > 0 ? grid.tilt : 0,
        uColor: s.color.slice(0, 3),
        uGlintColor: s.glintColor.slice(0, 3),
        uBackground: s.backgroundColor,
      });
      run(slatPass, null);

      const moving = (!s.paused && !reducedMotion && s.speed !== 0) || introClock < 1;
      if (visible && (moving || fluidActive || fluidDirty)) raf = requestAnimationFrame(frame);
    }

    function start() {
      if (raf || !visible) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }

    const resize = () => {
      resizePending = true;
      start();
    };

    const locate = (e) => {
      const rect = container.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const w = Math.max(1, rect.width);
      const h = Math.max(1, rect.height);
      return { x, y, u: x / w, v: 1 - y / h, h, inside: x >= 0 && y >= 0 && x <= w && y <= h };
    };

    const queue = (u, v, du, dv, turn) => {
      if (splats.length > 32) splats.shift();
      splats.push([u, v, du, dv, turn]);
      fluidUntil = performance.now() + Math.max(1.5, s.trail * 5) * 1000;
      start();
    };

    // The background sits under the page (pointer-events: none), so the cursor is read on window
    window.addEventListener('pointermove', (e) => {
      const spot = locate(e);
      if (!fluid || !s.interactive || reducedMotion || !spot.inside) {
        pointer.tracked = false;
        return;
      }
      if (pointer.tracked && (spot.x !== pointer.x || spot.y !== pointer.y)) {
        queue(spot.u, spot.v, (spot.x - pointer.x) / spot.h, (pointer.y - spot.y) / spot.h, null);
      }
      pointer.x = spot.x;
      pointer.y = spot.y;
      pointer.tracked = true;
    }, { passive: true });
    window.addEventListener('pointerdown', (e) => {
      const spot = locate(e);
      if (!fluid || !s.interactive || reducedMotion || !spot.inside) return;
      splashTurn += 2.39996;
      queue(spot.u, spot.v, 0, 0, splashTurn);
    }, { passive: true });
    window.addEventListener('pointerout', (e) => {
      if (!e.relatedTarget) pointer.tracked = false;
    }, { passive: true });
    window.addEventListener('blur', () => { pointer.tracked = false; });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) start();
    });

    new ResizeObserver(resize).observe(container);
    new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      start();
    }).observe(container);

    resize();
    return { wake: start };
  }

  document.querySelectorAll('.slats-bg').forEach((el) => {
    try {
      mount(el);
    } catch (err) {
      // A shader that does not compile on some GPU must never break the page
      console.warn('Background disabled:', err.message);
      el.replaceChildren();
    }
  });
  return { mount };
})();
