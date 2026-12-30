// Локализация интерфейса. Монопространственный текст в строках выделяется {{...}}.

export type Lang = "en" | "ru";

export const LANG_STORAGE_KEY = "kerr-black-hole.lang";
export const DEFAULT_LANG: Lang = "en";

export interface Strings {
  htmlTitle: string;
  titlePlain: string;
  titleAccent: string;
  subtitle: (spin: string) => string;

  hide: string;
  settings: string;
  languageLabel: string;

  spin: string;
  diskTemp: string;
  exposure: string;
  bloom: string;
  timeSpeed: string;

  accretionDisk: string;
  relativisticJet: string;
  jetPower: string;
  celestialGrid: string;
  autoOrbit: string;

  view: string;
  presets: {
    equator: string;
    tilt12: string;
    tilt35: string;
    alongAxis: string;
    fromBelow: string;
    closeUp: string;
  };

  quality: string;
  qualityPresets: { auto: string; low: string; mid: string; high: string };
  renderLine: (w: number, h: number, fps: number, ldr: boolean) => string;

  howItWorks: string;

  paramsTitle: string;
  rows: {
    horizon: string;
    isco: string;
    photonPro: string;
    photonRetro: string;
    ergosphere: string;
    distance: string;
    inclination: string;
  };

  hintDesktop: string[];
  hintMobile: string;

  errorTitle: string;
  errorHint: string;
  errorWebGL2: string;

  info: { title: string; paragraphs: string[]; close: string };
}

const EN: Strings = {
  htmlTitle: "Kerr black hole — interactive simulation with gravitational lensing",
  titlePlain: "Kerr",
  titleAccent: "black hole",
  subtitle: (spin) => `Real-time light geodesic tracing · Kerr metric · a/M = ${spin}`,

  hide: "Hide",
  settings: "Settings",
  languageLabel: "Language",

  spin: "Spin a/M",
  diskTemp: "Disk temperature",
  exposure: "Exposure",
  bloom: "Bloom",
  timeSpeed: "Time speed",

  accretionDisk: "Accretion disk",
  relativisticJet: "Relativistic jet",
  jetPower: "Jet power",
  celestialGrid: "Celestial grid",
  autoOrbit: "Auto camera orbit",

  view: "View",
  presets: {
    equator: "Equator",
    tilt12: "Tilt 12°",
    tilt35: "Tilt 35°",
    alongAxis: "Along axis",
    fromBelow: "From below",
    closeUp: "Close-up",
  },

  quality: "Quality",
  qualityPresets: { auto: "Auto", low: "Low", mid: "Medium", high: "High" },
  renderLine: (w, h, fps, ldr) => `Render ${w}×${h} · ${fps} fps${ldr ? "" : " · LDR"}`,

  howItWorks: "How it works",

  paramsTitle: "Parameters (G = c = M = 1)",
  rows: {
    horizon: "Horizon r₊",
    isco: "ISCO (prograde)",
    photonPro: "Photon orbit ↻",
    photonRetro: "Photon orbit ↺",
    ergosphere: "Ergosphere (eq.)",
    distance: "Distance",
    inclination: "Inclination",
  },

  hintDesktop: ["Drag — orbit around the hole", "Wheel / pinch — zoom"],
  hintMobile: "Drag — orbit · pinch — zoom",

  errorTitle: "Could not start the visualization",
  errorHint: "A browser with WebGL2 support and hardware acceleration enabled is required.",
  errorWebGL2: "WebGL2 is not supported by this browser or device.",

  info: {
    title: "How it works",
    paragraphs: [
      "For every pixel on screen the shader numerically integrates a null geodesic — the path of a photon through the spacetime of a rotating black hole (the Kerr metric in Kerr–Schild coordinates, Hamiltonian {{H = ½ g^μν p_μ p_ν}}). Rays are traced backwards in time from the camera: they either fall below the horizon (the black shadow), cross the disk, or escape towards distant stars.",
      "This is gravitational lensing from first principles: the Einstein ring, multiple images of stars, the secondary image of the disk above and below the shadow, and the photon ring. The critical impact parameter of the shadow was verified numerically: 3√3 M ≈ 5.196 M at a = 0.",
      "Rotation (the Lense–Thirring effect) flattens the shadow and shifts it in the direction of spin — the rotation axis points up (+Z). The disk is thin and Keplerian and radiates as a black body with a Novikov–Thorne-like temperature profile; its inner edge is the ISCO. For every ray the full relativistic frequency shift is computed, {{g = 1 / [uᵗ (1 − Ω L_z/E)]}}: Doppler and gravitational colour shift plus relativistic brightening (∝ g⁴) — the approaching side of the disk is brighter and bluer.",
      "The jet is a two-component (spine + sheath), optically thin synchrotron outflow along the spin axis. Its plasma rotates with the magnetosphere, {{Ω_H = a/(2r₊)}}, corotating inside the light cylinder {{R_LC = 1/Ω_H}} and falling off as {{v_φ = Ω_Hρ/[1 + (ρ/R_LC)²]}} outside it — with zero spin there is no magnetospheric rotation at all. The flow accelerates along the jet from {{Γ₀ = 2}} to a terminal Lorentz factor set by the power slider, and it is collimated as {{R(z) ∝ √(z − z₀)}} (paraboloidal, as in GRMHD models).",
      "Observed brightness and colour are then computed per ray: {{δ = 1/[γ(1 − β cos θ)]}}, intensity {{I_obs = δ^(3+α) I_emit}} with synchrotron α = 0.6, and the exact Kerr lapse {{α = √(1 − 2r/(r² + a²))}} for the gravitational redshift of the launch region. The emitted spectrum is a power law with self-absorption and an exponential cutoff, evaluated in the R/G/B channels at the Doppler-shifted frequencies — so the colour changes because the spectral breaks shift, not because a colour ramp was tuned. Because the intrinsic synchrotron spectrum is red-weighted, a side-on (de-boosted) jet looks orange, while the approaching jet is beamed and blue-white, and the counter-jet is dimmed and reddened. The power slider scales the emissivity and the terminal Lorentz factor; on top of it the Blandford–Znajek contribution grows as {{P_BZ ∝ Ω_H²}}, so a non-rotating hole leaves only a weak disk-driven jet.",
      "The background is procedural: stars and the Milky Way. Enable the celestial grid to see how latitude and longitude lines get distorted. Resolution adapts automatically to keep the motion smooth.",
    ],
    close: "Close",
  },
};

const RU: Strings = {
  htmlTitle: "Чёрная дыра Керра — интерактивная модель с гравитационным линзированием",
  titlePlain: "Чёрная дыра",
  titleAccent: "Керра",
  subtitle: (spin) => `Трассировка геодезических света в реальном времени · метрика Керра · a/M = ${spin}`,

  hide: "Скрыть",
  settings: "Настройки",
  languageLabel: "Язык",

  spin: "Спин a/M",
  diskTemp: "Температура диска",
  exposure: "Экспозиция",
  bloom: "Свечение (bloom)",
  timeSpeed: "Скорость времени",

  accretionDisk: "Аккреционный диск",
  relativisticJet: "Релятивистская струя",
  jetPower: "Мощность струи",
  celestialGrid: "Сетка небесной сферы",
  autoOrbit: "Автооблёт камеры",

  view: "Ракурс",
  presets: {
    equator: "Экватор",
    tilt12: "Наклон 12°",
    tilt35: "Наклон 35°",
    alongAxis: "Вдоль оси",
    fromBelow: "Снизу",
    closeUp: "Вплотную",
  },

  quality: "Качество",
  qualityPresets: { auto: "Авто", low: "Низкое", mid: "Среднее", high: "Высокое" },
  renderLine: (w, h, fps, ldr) => `Рендер ${w}×${h} · ${fps} к/с${ldr ? "" : " · LDR"}`,

  howItWorks: "Как это устроено",

  paramsTitle: "Параметры (G = c = M = 1)",
  rows: {
    horizon: "Горизонт r₊",
    isco: "ISCO (прямая)",
    photonPro: "Фот. орбита ↻",
    photonRetro: "Фот. орбита ↺",
    ergosphere: "Эргосфера (экв.)",
    distance: "Расстояние",
    inclination: "Наклонение",
  },

  hintDesktop: ["Перетаскивание — облёт вокруг дыры", "Колесо / щипок — приблизить"],
  hintMobile: "Тяните — облёт · щипок — масштаб",

  errorTitle: "Не удалось запустить визуализацию",
  errorHint: "Нужен браузер с поддержкой WebGL2 и включённым аппаратным ускорением.",
  errorWebGL2: "WebGL2 не поддерживается этим браузером или устройством.",

  info: {
    title: "Как это устроено",
    paragraphs: [
      "Для каждого пикселя экрана в шейдере численно интегрируется нулевая геодезическая — траектория фотона в пространстве-времени вращающейся чёрной дыры (метрика Керра в координатах Керра–Шильда, гамильтониан {{H = ½ g^μν p_μ p_ν}}). Лучи трассируются от камеры назад во времени: они либо падают под горизонт (чёрная тень), либо пересекают диск, либо улетают к далёким звёздам.",
      "Это даёт гравитационное линзирование «из первых принципов»: кольцо Эйнштейна, множественные изображения звёзд, вторичное изображение диска над и под тенью, а также фотонное кольцо. Критический прицельный параметр тени проверен численно: 3√3 M ≈ 5,196 M при a = 0.",
      "Вращение (эффект Лензе–Тирринга) сплющивает тень и сдвигает её в сторону вращения — ось вращения направлена вверх (+Z). Диск — тонкий, кеплеровский, излучает как абсолютно чёрное тело с профилем температуры в духе Новикова–Торна; внутренний край — ISCO. Для каждого луча считается полный релятивистский сдвиг частоты {{g = 1 / [uᵗ (1 − Ω L_z/E)]}}: доплеровское и гравитационное смещение цвета, релятивистское усиление яркости (∝ g⁴) — приближающаяся сторона диска ярче и голубее.",
      "Струя — двухкомпонентный (спина + оболочка) оптически тонкий синхротронный поток вдоль оси вращения. Плазма вращается вместе с магнитосферой: {{Ω_H = a/(2r₊)}}, корotation внутри светового цилиндра {{R_LC = 1/Ω_H}} и спад {{v_φ = Ω_Hρ/[1 + (ρ/R_LC)²]}} снаружи — при нулевом спине вращения магнитосферы нет вовсе. Поток ускоряется по длине от {{Γ₀ = 2}} до предельного лоренц-фактора, задаваемого мощностью, и коллимирован как {{R(z) ∝ √(z − z₀)}} (параболоид, как в GRMHD-моделях).",
      "Наблюдаемая яркость и цвет считаются для каждого луча: {{δ = 1/[γ(1 − β cos θ)]}}, интенсивность {{I_obs = δ^(3+α) I_emit}} при синхротронном α = 0.6, а гравитационное смещение зоны запуска — по точному lapse Керра {{α = √(1 − 2r/(r² + a²))}}. Собственный спектр — степенной с самопоглощением и экспоненциальным обрывом, он вычисляется в каналах R/G/B на доплеровски сдвинутых частотах: цвет меняется потому, что сдвигаются изломы спектра, а не из-за подобранной рампы. Собственный синхротронный спектр красновзвешен, поэтому струя, видимая сбоку (де-буст), выглядит оранжевой, приближающаяся — голубовато-белой, а контр-струя тускнеет и краснеет. Слайдер мощности масштабирует излучательную способность и предельный лоренц-фактор; поверх этого вклад Блэндфорда–Знайека растёт как {{P_BZ ∝ Ω_H²}}, поэтому у невращающейся дыры остаётся только слабая струя, питаемая диском.",
      "Фон — процедурные звёзды и Млечный Путь. Включите «Сетку небесной сферы», чтобы увидеть, как искажаются линии широты и долготы. Разрешение подстраивается автоматически, чтобы сохранять плавность.",
    ],
    close: "Закрыть",
  },
};

export const STRINGS: Record<Lang, Strings> = { en: EN, ru: RU };

export const LANGS: Lang[] = ["en", "ru"];

export function loadLang(): Lang {
  try {
    const saved = window.localStorage.getItem(LANG_STORAGE_KEY);
    if (saved === "en" || saved === "ru") return saved;
  } catch {
    // приватный режим или заблокированное хранилище — просто берём язык по умолчанию
  }
  return DEFAULT_LANG;
}

export function saveLang(lang: Lang): void {
  try {
    window.localStorage.setItem(LANG_STORAGE_KEY, lang);
  } catch {
    // запись недоступна — выбор языка просто не запомнится
  }
}
