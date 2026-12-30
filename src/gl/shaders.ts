// GLSL-шейдеры: трассировка нулевых геодезических в метрике Керра (координаты Керра–Шильда, G=c=M=1)

export const VERT = /* glsl */ `#version 300 es
precision highp float;
out vec2 vUv;
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  vUv = p;
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const SCENE_FRAG = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
out vec4 outColor;

uniform vec2  uRes;
uniform vec3  uCamPos;
uniform vec3  uCamRight;
uniform vec3  uCamUp;
uniform vec3  uCamFwd;
uniform float uTanHalf;
uniform float uSpin;     // a/M
uniform float uTime;
uniform float uRh;       // радиус горизонта событий r+
uniform float uRisco;    // ISCO (прямая орбита)
uniform float uRout;     // внешний радиус диска
uniform float uFpk;      // максимум потока диска (нормировка)
uniform float uTemp;     // пиковая температура диска, K
uniform float uDisk;
uniform float uJet;      // вкл/выкл релятивистская струя
uniform float uJetPower; // мощность струи (множитель к излучательной способности)
uniform float uEsc;      // радиус выхода луча (зависит от наличия струи)
uniform float uGrid;
uniform float uHdrScale;
uniform int   uMaxSteps;

const float PI = 3.14159265359;

// ---------------------------------------------------------------- шум
float hash13(vec3 p) {
  p = fract(p * 0.1031);
  p += dot(p, p.zyx + 31.32);
  return fract((p.x + p.y) * p.z);
}
vec3 hash33(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx);
}
float vnoise(vec3 p) {
  vec3 i = floor(p);
  vec3 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float n000 = hash13(i);
  float n100 = hash13(i + vec3(1.0, 0.0, 0.0));
  float n010 = hash13(i + vec3(0.0, 1.0, 0.0));
  float n110 = hash13(i + vec3(1.0, 1.0, 0.0));
  float n001 = hash13(i + vec3(0.0, 0.0, 1.0));
  float n101 = hash13(i + vec3(1.0, 0.0, 1.0));
  float n011 = hash13(i + vec3(0.0, 1.0, 1.0));
  float n111 = hash13(i + vec3(1.0, 1.0, 1.0));
  return mix(mix(mix(n000, n100, f.x), mix(n010, n110, f.x), f.y),
             mix(mix(n001, n101, f.x), mix(n011, n111, f.x), f.y), f.z);
}
float fbm(vec3 p) {
  float a = 0.5;
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    s += a * vnoise(p);
    p = p * 2.03 + vec3(1.7, 9.2, 3.1);
    a *= 0.5;
  }
  return s / 0.9375;
}

// ---------------------------------------------------------------- чёрное тело
vec3 blackbody(float T) {
  float t = clamp(T, 1000.0, 40000.0) / 100.0;
  float r = t <= 66.0 ? 1.0 : clamp(1.292936186 * pow(t - 60.0, -0.1332047592), 0.0, 1.0);
  float g = t <= 66.0 ? clamp((99.4708025861 * log(t) - 161.1195681661) / 255.0, 0.0, 1.0)
                      : clamp(1.129890861 * pow(t - 60.0, -0.0755148492), 0.0, 1.0);
  float b = t >= 66.0 ? 1.0 : (t <= 19.0 ? 0.0 : clamp((138.5177312231 * log(t - 10.0) - 305.0447927307) / 255.0, 0.0, 1.0));
  vec3 c = pow(vec3(r, g, b), vec3(2.2));
  return c / max(max(c.r, c.g), c.b);
}

// ---------------------------------------------------------------- метрика Керра
// g_{mu nu} = eta + f l_mu l_nu,  H = 1/2 g^{mu nu} p_mu p_nu,  p_t = -E
float rKerr(vec3 X) {
  float a2 = uSpin * uSpin;
  float A = dot(X, X) - a2;
  return sqrt(0.5 * (A + sqrt(A * A + 4.0 * a2 * X.z * X.z)));
}

void kerrGeo(vec3 X, out float r, out vec3 l, out float f) {
  float a = uSpin;
  float a2 = a * a;
  float r2 = 0.5 * ((dot(X, X) - a2) + sqrt(pow(dot(X, X) - a2, 2.0) + 4.0 * a2 * X.z * X.z));
  r = sqrt(r2);
  float s = r2 + a2;
  l = vec3((r * X.x + a * X.y) / s, (r * X.y - a * X.x) / s, X.z / r);
  f = 2.0 * r * r2 / (r2 * r2 + a2 * X.z * X.z);
}

// Уравнения Гамильтона для обратной трассировки (от камеры к источнику)
void rhs(vec3 X, vec3 p, float E, out vec3 dX, out vec3 dP, out float rOut) {
  float a = uSpin;
  float a2 = a * a;
  float z = X.z;
  float A = dot(X, X) - a2;
  float r2 = 0.5 * (A + sqrt(A * A + 4.0 * a2 * z * z));
  float r = sqrt(r2);
  float s = r2 + a2;
  float lx = r * X.x + a * X.y;
  float ly = r * X.y - a * X.x;
  vec3 l = vec3(lx / s, ly / s, z / r);
  float den = r2 * r2 + a2 * z * z;
  float f = 2.0 * r * r2 / den;
  float q = E + dot(l, p);

  float D = r * r2 + a2 * z * z / r;
  vec3 gr = vec3(X.x * r2, X.y * r2, z * s) / D;          // grad r
  float fc = -2.0 * r2 * r2 * r2 + 6.0 * r2 * a2 * z * z;
  vec3 gf = gr * fc / (den * den);                           // grad f
  gf.z -= 4.0 * a2 * r * r2 * z / (den * den);

  float s2 = s * s;
  vec3 dlx = (gr * X.x + vec3(r, a, 0.0)) / s - lx * 2.0 * r * gr / s2;
  vec3 dly = (gr * X.y + vec3(-a, r, 0.0)) / s - ly * 2.0 * r * gr / s2;
  vec3 dlz = vec3(0.0, 0.0, 1.0 / r) - z * gr / r2;
  vec3 dlp = dlx * p.x + dly * p.y + dlz * p.z;               // d(l.p)/dx_i

  dX = -(p - f * q * l);
  dP = -0.5 * (gf * q * q + 2.0 * f * q * dlp);
  rOut = r;
}

// ---------------------------------------------------------------- диск
// g = nu_obs / nu_emit для кеплеровой круговой орбиты в экваториальной плоскости
float gFactor(float r, float Lz, float E) {
  float a = uSpin;
  float sr = sqrt(r);
  float r15 = r * sr;
  float ut = (r15 + a) / (sqrt(r15) * sqrt(max(r15 - 3.0 * sr + 2.0 * a, 1e-3)));
  float Om = 1.0 / (r15 + a);
  float g = 1.0 / (ut * (1.0 - Om * Lz / E));
  return clamp(g, 0.05, 4.0);
}

float diskFlux(float r) {
  float F = pow(r, -3.0) * (1.0 - 0.8 * sqrt(uRisco / r));
  return max(F, 0.0) / uFpk;
}

float diskNoise(float ang, float lr) {
  vec3 q = vec3(cos(ang) * 3.0, sin(ang) * 3.0, lr * 7.0);
  float s = 0.0;
  float amp = 0.55;
  float tot = 0.0;
  for (int i = 0; i < 4; i++) {
    s += amp * vnoise(q);
    tot += amp;
    q = q * 2.07 + vec3(3.1, 1.3, 7.7);
    amp *= 0.55;
  }
  return s / tot;
}

float diskTex(float r, float phi, float Om) {
  const float P = 24.0;
  float ph0 = fract(uTime / P);
  float ph1 = fract(uTime / P + 0.5);
  float w0 = 1.0 - abs(2.0 * ph0 - 1.0);
  float lr = log(r);
  float n0 = diskNoise(phi - Om * ph0 * P, lr);
  float n1 = diskNoise(phi - Om * ph1 * P, lr);
  return mix(n1, n0, w0);
}

vec4 diskEmission(vec3 xc, vec3 pc, float E) {
  float a = uSpin;
  float r = sqrt(max(dot(xc.xy, xc.xy) - a * a, 1e-4));
  if (r < uRisco || r > uRout) return vec4(0.0);
  float Lz = xc.x * pc.y - xc.y * pc.x;
  float g = gFactor(r, Lz, E);
  float Fn = diskFlux(r);
  float Tn = pow(Fn, 0.25);
  float Om = 1.0 / (pow(r, 1.5) + a);
  float phi = atan(xc.y, xc.x);
  float tex = diskTex(r, phi, Om);
  float dn = clamp((tex - 0.5) * 2.6 + 0.5, 0.0, 1.0);
  float edge = smoothstep(uRisco, uRisco + 0.12, r) * (1.0 - smoothstep(uRout - 5.0, uRout, r));
  float alpha = edge * (0.55 + 0.45 * dn);
  float B = pow(g, 4.0) * Fn * (0.35 + 1.25 * dn) * 1.5;
  vec3 c = blackbody(uTemp * g * Tn) * B;
  return vec4(c, alpha);
}

// ---------------------------------------------------------------- релятивистская струя
// Кинематика — вращающаяся магнитосфера Керра: угловая скорость горизонта
// Ω_H = a / (2 r₊), световой цилиндр R_LC = 1/Ω_H, тороидальная скорость
// v_φ = Ω_H ρ / (1 + (ρ/R_LC)²) (корotation внутри цилиндра, спад ∝ 1/ρ снаружи).
// Поток ускоряется по длине от Γ₀ у основания до Γ∞ вдали. Наблюдаемые
// величины: сдвиг частоты δ·lapse, усиление δ^(3+α), синхротронный спектр
// с самопоглощением и обрывом (поэтому цвет следует за сдвигом).
const float JET_ZMAX  = 32.0;   // полудлина струи, M
const float JET_R0    = 0.75;   // радиус основания, M
const float JET_ALPHA = 0.6;    // спектральный индекс синхротронного спектра
const float JET_G0    = 2.0;    // Лоренц-фактор спины у основания
const float JET_G0_SH = 1.15;   // Лоренц-фактор оболочки у основания
const float JET_EMIS  = 30.0;    // нормировка светимости (согласована с диском)
const float OMEGA_MAX = 0.4690; // Ω_H при a = 0.998 — нормировка мощности BZ

// Параболическая коллимация магнитно-доминированного потока: R(z) ∝ √(z − z₀)
float jetRadius(float az, float z0) {
  return JET_R0 + 1.05 * sqrt(max(az - z0, 0.0));
}

// Мягкое ограничение динамического диапазона: до предела значение равно
// физическому δ^(3+α), выше — плавно насыщается (как тонмаппинг кадра).
float softCap(float x, float cap) {
  return cap * tanh(x / cap);
}

// Наблюдаемое усиление для оптически тонкого синхротронного источника:
// I_obs = δ^(3+α) I_emit, δ = 1 / [γ (1 − β cos θ)]
float jetBeam(float gamma, float beta, float cosT, float cap) {
  float delta = 1.0 / (gamma * (1.0 - beta * cosT));
  return max(softCap(pow(clamp(delta, 0.02, 20.0), 3.0 + JET_ALPHA), cap), 0.004);
}

// Направление движения плазмы с учётом вращения магнитосферы и полный сдвиг
// частоты ν_obs/ν_emit = δ·lapse (доплеровский + гравитационный).
void jetFlow(float gamma, float rho, float sgn, float omegaH, vec3 phiHat, vec3 toObs,
             float lapse, out float beta, out float cosT, out float shift) {
  beta = sqrt(1.0 - 1.0 / (gamma * gamma));
  float rlc = omegaH > 1e-3 ? 1.0 / omegaH : 1.0e4;
  float rr = rho / rlc;
  float vphi = omegaH * rho / (1.0 + rr * rr);
  // тороидальная компонента не может «съесть» весь бюджет скорости потока
  float bphi = min(vphi, 0.7 * beta);
  float bpol = sqrt(max(beta * beta - bphi * bphi, 0.0));
  vec3 bHat = normalize(vec3(0.0, 0.0, sgn) * bpol + phiHat * bphi);
  cosT = dot(bHat, toObs);
  shift = clamp(lapse / (gamma * (1.0 - beta * cosT)), 0.05, 8.0);
}

// Синхротронный спектр в системе источника: самопоглощение ниже x_abs,
// степенной участок x^(−α) и экспоненциальный обрыв выше x_cut.
// Доплеровский сдвиг x → x/(δ·lapse) смещает и обрыв, и область поглощения,
// поэтому цвет меняется физически, а не подбором рампы.
vec3 jetSpectrum(float shift) {
  const vec3 NU = vec3(0.72, 1.00, 1.42);   // условные частоты каналов R, G, B
  const float X_ABS = 0.42;
  const float X_CUT = 3.40;
  vec3 x = NU / max(shift, 0.05);
  // NB: в GLSL ES 3.00 нет перегрузки pow(genType, float) — квадраты берём
  // умножением, а степень — вектором показателя.
  vec3 xa = x / X_ABS;
  vec3 xc = x / X_CUT;
  vec3 absorb = 1.0 - exp(-xa * xa);   // самопоглощение ниже x_abs
  vec3 cut = exp(-xc * xc);            // обрыв спектра электронов выше x_cut
  vec3 spec = absorb * cut * pow(x, vec3(-JET_ALPHA));
  return spec / max(max(spec.r, spec.g), spec.b);
}

// Излучение струи в точке x; toObs — единичный вектор от точки к наблюдателю.
vec3 jetEmission(vec3 x, vec3 toObs, float r) {
  float z0 = uRh * 1.15 + 0.35;
  float az = abs(x.z);
  if (az < z0 || az > JET_ZMAX) return vec3(0.0);

  float rho = length(x.xy);
  float R = jetRadius(az, z0);
  if (rho > R * 1.8) return vec3(0.0);

  // стратификация по сечению: спина (spine) + оболочка (sheath)
  float t = rho / R;
  float dsh = (t - 0.80) / 0.26;
  float dsp = t / 0.42;
  float sheath = exp(-dsh * dsh);
  float spine  = exp(-dsp * dsp);
  if (sheath + spine < 1e-3) return vec3(0.0);

  float sgn = x.z > 0.0 ? 1.0 : -1.0;

  // ускорение потока: Γ растёт от Γ₀ у основания до Γ∞ вдали; мощность
  // струи поднимает и предельный Лоренц-фактор
  float accel = (az - z0) / az;
  float gInf = 4.0 + 4.0 * uJetPower;
  float gammaF = mix(JET_G0, gInf, accel);
  float gammaS = mix(JET_G0_SH, 2.2, accel);

  // вращение магнитосферы: Ω_H = a/(2 r₊) → нуль при a = 0 (нет увлечения)
  float omegaH = uSpin / (2.0 * uRh);
  vec3 phiHat = rho > 1e-4 ? vec3(-x.y, x.x, 0.0) / rho : vec3(0.0);

  // гравитационное красное смещение: точный lapse Керра на оси, α = √(1 − 2r/(r²+a²))
  float lapse = sqrt(max(1.0 - 2.0 * r / (r * r + uSpin * uSpin), 0.02));

  float betaF, cosF, shiftF, betaS, cosS, shiftS;
  jetFlow(gammaF, rho, sgn, omegaH, phiHat, toObs, lapse, betaF, cosF, shiftF);
  jetFlow(gammaS, rho, sgn, omegaH, phiHat, toObs, lapse, betaS, cosS, shiftS);

  // адвекция узлов (внутренние ударные волны) и геликоидальных линий поля
  float phase = az - betaF * uTime;
  float phi = atan(x.y, x.x);
  float knots = 0.5 + 0.5 * fbm(vec3(cos(phi) * 1.6, sin(phi) * 1.6, phase * 0.55));
  float helix = 0.5 + 0.5 * sin(2.0 * phi - 1.9 * phase + sgn * 0.7);
  float tex = mix(0.55 + 0.45 * knots, helix, 0.35);

  // излучательная способность ∝ n·B^(1+α): падает с расширением потока,
  // с яркой зоной ускорения у основания
  float jProf = pow(JET_R0 / R, 2.6);
  float dz = (az - z0) / (1.3 * z0);
  float base = 1.0 + 0.8 * exp(-dz * dz);

  // мощность: слайдер × вклад Блэндфорда–Знайека ∝ Ω_H² (нулевой при a = 0,
  // остаётся только дисковый, «бландфорд–пейновский» компонент)
  float fBZ = clamp(omegaH / OMEGA_MAX, 0.0, 1.4);
  float power = uJetPower * (0.25 + 0.75 * fBZ * fBZ);

  float eps = tex * jProf * base * power * JET_EMIS;

  float wF = spine * 1.2 * jetBeam(gammaF, betaF, cosF, 1.8);
  float wS = sheath * 2.4 * 0.6 * jetBeam(gammaS, betaS, cosS, 1.0);

  return (jetSpectrum(shiftF) * wF + jetSpectrum(shiftS) * wS) * eps;
}

// ---------------------------------------------------------------- фон
vec3 starLayer(vec3 d, float S, float r0, float fw, float dens, float band) {
  vec3 p = d * S;
  vec3 c = floor(p);
  vec3 h = hash33(c);
  float thr = dens * (1.0 + band * 3.0);
  if (h.x > thr) return vec3(0.0);
  vec3 h2 = hash33(c + 17.7);
  vec3 sp = c + 0.25 + 0.5 * h2;
  float dist = length(p - sp) / S;
  float size = clamp(max(r0, fw * 1.1), r0, 0.22 / S);
  float k = exp(-dist * dist / (size * size)) * (r0 * r0) / (size * size);
  float mag = pow(h.y, 8.0);
  float bright = 0.12 + 3.0 * mag;
  vec3 tint = mix(vec3(1.0, 0.72, 0.5), vec3(0.62, 0.77, 1.0), h.z);
  tint = mix(tint, vec3(1.0), 0.35);
  return tint * bright * k;
}

vec3 background(vec3 d, float fw, float pixAng) {
  fw = min(fw, 0.05);
  vec3 gal = normalize(vec3(0.32, -0.52, 0.79));
  float gl = dot(d, gal);
  float band = exp(-gl * gl / 0.04);
  float cl = fbm(d * 3.0 + 5.0);
  float lanes = smoothstep(0.50, 0.72, fbm(d * 7.0 + 11.0));
  float glow = band * (0.35 + 0.9 * cl) * (1.0 - 0.75 * lanes * band);
  vec3 gcol = mix(vec3(0.95, 0.62, 0.42), vec3(0.38, 0.5, 0.95), smoothstep(0.3, 0.8, fbm(d * 2.0 + 20.0)));
  vec3 col = gcol * glow * 0.11;
  col += vec3(0.01, 0.012, 0.02);

  float r0 = clamp(pixAng * 1.05, 0.0006, 0.0016);
  col += starLayer(d, 26.0, r0 * 1.4, fw, 0.10, band);
  col += starLayer(d, 55.0, r0 * 1.2, fw, 0.10, band);
  col += starLayer(d, 120.0, r0, fw, 0.08, band);

  if (uGrid > 0.5) {
    float lat = asin(clamp(d.z, -1.0, 1.0));
    float lon = atan(d.y, d.x);
    float step_ = PI / 12.0;
    vec2 gq = vec2(lon, lat) / step_;
    vec2 gd = abs(fract(gq + 0.5) - 0.5) * step_;
    gd.x *= max(cos(lat), 0.02);
    float w = max(fw, pixAng) * 0.9;
    float lx = exp(-gd.x * gd.x / (w * w));
    float ly = exp(-gd.y * gd.y / (w * w));
    float eq = exp(-lat * lat / (w * w));
    vec3 gc = vec3(0.10, 0.45, 0.75) * 0.4;
    col += gc * (lx + ly) * 0.8 + vec3(1.0, 0.55, 0.15) * eq * 0.7;
  }
  return col;
}

// ---------------------------------------------------------------- main
void main() {
  float base = min(uRes.x, uRes.y);
  vec2 uv = (gl_FragCoord.xy - 0.5 * uRes) / base;
  vec3 n = normalize(uCamFwd + 2.0 * uTanHalf * (uv.x * uCamRight + uv.y * uCamUp));
  float pixAng = 2.0 * uTanHalf / base;

  vec3 x = uCamPos;
  vec3 p = -n;                         // ковариантный импульс фотона, летящего к камере
  float r0; vec3 l0; float f0;
  kerrGeo(x, r0, l0, f0);
  float lp = dot(l0, p);
  float qa = 1.0 + f0, qb = 2.0 * f0 * lp, qc = f0 * lp * lp - 1.0;
  float E = (-qb + sqrt(qb * qb - 4.0 * qa * qc)) / (2.0 * qa);

  vec3 col = vec3(0.0);
  float T = 1.0;
  bool esc = false;
  vec3 dirOut = n;
  float rh = uRh * 1.01 + 0.01;

  for (int i = 0; i < uMaxSteps; i++) {
    vec3 dX1, dP1, dX2, dP2;
    float r1, r2m;
    rhs(x, p, E, dX1, dP1, r1);
    float dt = (0.035 * r1 + 0.01) / max(1.0, length(p));
    rhs(x + 0.5 * dt * dX1, p + 0.5 * dt * dP1, E, dX2, dP2, r2m);
    vec3 xn = x + dt * dX2;
    vec3 pn = p + dt * dP2;
    float rn = rKerr(xn);
    if (rn < rh) break;

    if (uDisk > 0.5) {
      // пересечение экваториальной плоскости (тонкий диск)
      if (x.z * xn.z < 0.0) {
        float t = x.z / (x.z - xn.z);
        vec4 e = diskEmission(mix(x, xn, t), mix(p, pn, t), E);
        col += T * e.a * e.rgb;
        T *= 1.0 - e.a;
      }
      // тонкая газовая корона вокруг диска
      float rho = length(xn.xy);
      float hh = 0.07 * rho + 0.12;
      if (abs(xn.z) < 3.0 * hh && rho > uRisco && rho < uRout) {
        float rr = sqrt(max(rho * rho - uSpin * uSpin, 1e-4));
        float Lz = xn.x * pn.y - xn.y * pn.x;
        float g = gFactor(rr, Lz, E);
        float Fn = diskFlux(rr);
        float dens = exp(-(xn.z * xn.z) / (hh * hh));
        float seg = length(xn - x) / hh;
        float B = pow(g, 4.0) * Fn * dens * seg * 0.04 * (1.0 - smoothstep(uRout - 5.0, uRout, rr));
        col += T * blackbody(uTemp * g * pow(Fn, 0.25)) * B;
      }
    }

    // излучение релятивистской струи (оптически тонкая среда, интегрируем по отрезку)
    if (uJet > 0.5) {
      vec3 xm = 0.5 * (x + xn);
      float seg = length(xn - x);
      if (seg > 0.0) col += T * jetEmission(xm, normalize(-dX2), rn) * seg;
    }

    x = xn;
    p = pn;
    if (T < 0.01) break;
    if (rn > uEsc && dot(x, dX2) > 0.0) {
      esc = true;
      dirOut = normalize(dX2);
      break;
    }
  }

  float fw = max(length(dFdx(dirOut)), length(dFdy(dirOut)));
  if (esc) col += T * background(dirOut, fw, pixAng);
  outColor = vec4(col / uHdrScale, 1.0);
}
`;

export const EXTRACT_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
uniform float uHdrScale;
uniform float uExposure;
void main() {
  vec3 c = vec3(0.0);
  c += texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  c *= 0.25 * uHdrScale * uExposure;
  float m = max(max(c.r, c.g), c.b);
  float w = smoothstep(0.55, 2.2, m);
  outColor = vec4(min(c * w, vec3(30.0)), 1.0);
}
`;

export const BLUR_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uDir;
void main() {
  vec3 c = texture(uTex, vUv).rgb * 0.227027;
  c += (texture(uTex, vUv + uDir * 1.3846153846).rgb + texture(uTex, vUv - uDir * 1.3846153846).rgb) * 0.3162162162;
  c += (texture(uTex, vUv + uDir * 3.2307692308).rgb + texture(uTex, vUv - uDir * 3.2307692308).rgb) * 0.0702702703;
  outColor = vec4(c, 1.0);
}
`;

export const COPY_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uTex;
uniform vec2 uTexel;
void main() {
  vec3 c = texture(uTex, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2( 1.0, -1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2(-1.0,  1.0)).rgb;
  c += texture(uTex, vUv + uTexel * vec2( 1.0,  1.0)).rgb;
  outColor = vec4(c * 0.25, 1.0);
}
`;

export const FINAL_FRAG = /* glsl */ `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uScene;
uniform sampler2D uBloom1;
uniform sampler2D uBloom2;
uniform float uHdrScale;
uniform float uExposure;
uniform float uBloom;
uniform vec2 uRes;

vec3 aces(vec3 x) {
  return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
}
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
void main() {
  vec3 c = texture(uScene, vUv).rgb * uHdrScale * uExposure;
  vec3 b = texture(uBloom1, vUv).rgb * 0.6 + texture(uBloom2, vUv).rgb * 0.9;
  c += b * uBloom;
  vec2 q = vUv - 0.5;
  c *= 1.0 - 0.35 * dot(q, q) * 1.6;
  c = aces(c);
  c = pow(c, vec3(1.0 / 2.2));
  c += (hash12(gl_FragCoord.xy) - 0.5) / 255.0;
  outColor = vec4(c, 1.0);
}
`;
