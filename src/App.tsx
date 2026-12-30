import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BlackHoleRenderer } from "./gl/renderer";
import { ergosphereEquator, horizonRadius, iscoRadius, photonOrbit } from "./gl/physics";
import { LANGS, STRINGS, loadLang, saveLang, type Lang } from "./i18n";

type Quality = "auto" | "low" | "mid" | "high";

interface Settings {
  spin: number;
  temp: number;
  exposure: number;
  bloom: number;
  speed: number;
  disk: boolean;
  jet: boolean;
  jetPower: number;
  grid: boolean;
  auto: boolean;
  quality: Quality;
}

const DEFAULTS: Settings = {
  spin: 0,
  temp: 6500,
  exposure: 1,
  bloom: 0.8,
  speed: 1,
  disk: true,
  jet: true,
  jetPower: 1,
  grid: false,
  auto: true,
  quality: "auto",
};

const QUALITY_SCALE: Record<Exclude<Quality, "auto">, number> = { low: 0.4, mid: 0.7, high: 1 };
const FORCED_SCALE = (() => {
  const v = parseFloat(new URLSearchParams(window.location.search).get("scale") || "");
  return Number.isFinite(v) && v > 0.1 && v <= 1 ? v : 0;
})();
const DEG = Math.PI / 180;
const EL_MAX = 89.2 * DEG;
const DIST_MIN = 4.5;
const DIST_MAX = 120;

function Slider(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (v: number) => void;
  format?: (v: number) => string;
}) {
  const { label, value, min, max, step, onChange, format } = props;
  return (
    <label className="block">
      <div className="flex items-baseline justify-between text-[11px] uppercase tracking-wider text-slate-400">
        <span>{label}</span>
        <span className="font-mono text-amber-300 normal-case tracking-normal text-xs">
          {format ? format(value) : value.toFixed(2)}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        className="mt-1 w-full accent-amber-400 h-1.5 cursor-pointer"
      />
    </label>
  );
}

function Toggle(props: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      type="button"
      onClick={() => props.onChange(!props.checked)}
      className="flex items-center justify-between w-full text-left text-sm text-slate-200 py-1 group"
    >
      <span>{props.label}</span>
      <span
        className={`relative inline-block w-9 h-5 rounded-full transition-colors ${
          props.checked ? "bg-amber-400/90" : "bg-slate-600/70"
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 w-4 h-4 rounded-full bg-white shadow transition-transform ${
            props.checked ? "translate-x-4" : ""
          }`}
        />
      </span>
    </button>
  );
}

function Chip(props: { active?: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className={`px-2.5 py-1.5 rounded-md text-xs border transition-colors ${
        props.active
          ? "bg-amber-400/20 border-amber-400/60 text-amber-200"
          : "bg-white/5 border-white/10 text-slate-300 hover:bg-white/10"
      }`}
    >
      {props.children}
    </button>
  );
}

/** Рендерит строку, выделяя фрагменты вида {{...}} моноширинным акцентным шрифтом. */
function Rich({ text }: { text: string }) {
  const parts = text.split(/(\{\{[^}]*\}\})/g);
  return (
    <>
      {parts.map((part, i) =>
        part.startsWith("{{") && part.endsWith("}}") ? (
          <span key={i} className="font-mono text-amber-200">
            {part.slice(2, -2)}
          </span>
        ) : (
          <span key={i}>{part}</span>
        )
      )}
    </>
  );
}

export default function App() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [lang, setLangState] = useState<Lang>(loadLang);
  const tr = STRINGS[lang];
  const [settings, setSettings] = useState<Settings>(DEFAULTS);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const [error, setError] = useState<string | null>(null);
  const [panelOpen, setPanelOpen] = useState(() => (typeof window !== "undefined" ? window.innerWidth >= 1280 : true));
  const [infoOpen, setInfoOpen] = useState(false);
  const [hud, setHud] = useState({ fps: 0, scale: 0.6, dist: 36, incl: 80, w: 0, h: 0, hdr: true });

  const setLang = useCallback((next: Lang) => {
    setLangState(next);
    saveLang(next);
  }, []);

  // язык влияет на <html lang>, заголовок вкладки и aria-подписи
  useEffect(() => {
    document.documentElement.lang = lang;
    document.title = tr.htmlTitle;
  }, [lang, tr]);

  const view = useRef({
    az: 0.6,
    el: 12 * DEG,
    dist: 38,
    tAz: 0.6,
    tEl: 12 * DEG,
    tDist: 38,
    vAz: 0,
    vEl: 0,
    dragging: false,
  });
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef(0);
  const lastMove = useRef(0);

  const set = useCallback(<K extends keyof Settings>(k: K, v: Settings[K]) => {
    setSettings((s) => ({ ...s, [k]: v }));
  }, []);

  // ---------------------------------------------------------------- цикл рендера
  useEffect(() => {
    const canvas = canvasRef.current!;
    let renderer: BlackHoleRenderer;
    try {
      renderer = new BlackHoleRenderer(canvas);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return;
    }
    let raf = 0;
    let last = performance.now();
    let simTime = 0;
    let scale = 0.6;
    let ema = 16.7;
    let lastAdjust = 0;
    let lastHud = 0;
    let frames = 0;
    let fpsT = performance.now();
    let fps = 0;

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const rawDt = now - last;
      last = now;
      const dt = Math.min(rawDt / 1000, 0.1);
      const st = settingsRef.current;
      const v = view.current;

      // инерция и автоповорот
      if (!v.dragging) {
        v.tAz += v.vAz * dt;
        v.tEl += v.vEl * dt;
        const damp = Math.exp(-dt * 3.2);
        v.vAz *= damp;
        v.vEl *= damp;
        if (Math.abs(v.vAz) < 1e-4) v.vAz = 0;
        if (Math.abs(v.vEl) < 1e-4) v.vEl = 0;
        if (st.auto) v.tAz += 0.045 * dt;
      }
      v.tEl = Math.max(-EL_MAX, Math.min(EL_MAX, v.tEl));
      v.tDist = Math.max(DIST_MIN, Math.min(DIST_MAX, v.tDist));
      const k = 1 - Math.exp(-dt * 12);
      v.az += (v.tAz - v.az) * k;
      v.el += (v.tEl - v.el) * k;
      v.dist *= Math.pow(v.tDist / v.dist, k);

      simTime += dt * 6 * st.speed;
      if (simTime > 7200) simTime -= 7200; // кратно периоду текстуры диска (24)

      // адаптивное разрешение
      ema = ema * 0.9 + Math.min(rawDt, 100) * 0.1;
      if (st.quality === "auto") {
        if (now - lastAdjust > 450) {
          if (ema > 25) {
            scale = Math.max(0.3, scale * 0.88);
            lastAdjust = now;
          } else if (ema < 18.5 && scale < 1) {
            scale = Math.min(1, scale * 1.05);
            lastAdjust = now;
          }
        }
      } else {
        scale = QUALITY_SCALE[st.quality];
      }

      if (FORCED_SCALE) scale = FORCED_SCALE;
      try {
        renderer.render({
          spin: st.spin,
          az: v.az,
          el: v.el,
          dist: v.dist,
          time: simTime,
          temp: st.temp,
          exposure: st.exposure,
          bloom: st.bloom,
          disk: st.disk,
          jet: st.jet,
          jetPower: st.jetPower,
          grid: st.grid,
          fov: 55,
          scale,
          maxSteps: 340,
        });
      } catch (e) {
        cancelAnimationFrame(raf);
        setError(e instanceof Error ? e.message : String(e));
        return;
      }

      frames++;
      if (now - fpsT > 500) {
        fps = (frames * 1000) / (now - fpsT);
        frames = 0;
        fpsT = now;
      }
      if (now - lastHud > 400) {
        lastHud = now;
        setHud({
          fps: Math.round(fps),
          scale,
          dist: v.dist,
          incl: 90 - Math.abs(v.el) / DEG,
          w: Math.floor(canvas.width * scale),
          h: Math.floor(canvas.height * scale),
          hdr: renderer.hdr,
        });
      }
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      renderer.dispose();
    };
  }, []);

  // ---------------------------------------------------------------- управление
  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const v = view.current;
    v.dragging = true;
    v.vAz = 0;
    v.vEl = 0;
    lastMove.current = performance.now();
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      pinch.current = Math.hypot(a.x - b.x, a.y - b.y);
    }
  };
  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = pointers.current.get(e.pointerId);
    if (!p) return;
    const v = view.current;
    const dx = e.clientX - p.x;
    const dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch.current > 0) v.tDist *= pinch.current / d;
      pinch.current = d;
      return;
    }
    const sens = 0.0055;
    const now = performance.now();
    const dtm = Math.max(1, now - lastMove.current) / 1000;
    lastMove.current = now;
    const dAz = -dx * sens;
    const dEl = dy * sens;
    v.tAz += dAz;
    v.tEl += dEl;
    // сглаженная скорость для инерции
    v.vAz = v.vAz * 0.6 + (dAz / dtm) * 0.4;
    v.vEl = v.vEl * 0.6 + (dEl / dtm) * 0.4;
  };
  const onPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    pointers.current.delete(e.pointerId);
    const v = view.current;
    if (pointers.current.size === 0) {
      v.dragging = false;
      if (performance.now() - lastMove.current > 80) {
        v.vAz = 0;
        v.vEl = 0;
      }
      v.vAz = Math.max(-3, Math.min(3, v.vAz));
      v.vEl = Math.max(-3, Math.min(3, v.vEl));
    }
    pinch.current = 0;
  };

  useEffect(() => {
    const el = canvasRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const v = view.current;
      v.tDist *= Math.exp(e.deltaY * 0.0012);
    };
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => el.removeEventListener("wheel", onWheel);
  }, []);

  const goTo = (elDeg: number, dist?: number) => {
    const v = view.current;
    v.tEl = elDeg * DEG;
    v.vAz = 0;
    v.vEl = 0;
    if (dist) v.tDist = dist;
  };

  const phys = useMemo(() => {
    const a = Math.min(settings.spin, 0.998);
    return {
      rh: horizonRadius(a),
      isco: iscoRadius(a),
      phPro: photonOrbit(a, true),
      phRetro: photonOrbit(a, false),
      ergo: ergosphereEquator(),
    };
  }, [settings.spin]);

  // известные ошибки рендерера показываем локализованно, остальные — как есть
  const errorText = error && error.includes("WebGL2") ? tr.errorWebGL2 : error;

  return (
    <div className="fixed inset-0 bg-black text-slate-100 overflow-hidden select-none font-sans">
      <canvas
        ref={canvasRef}
        className="absolute inset-0 w-full h-full touch-none cursor-grab active:cursor-grabbing"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
        onContextMenu={(e) => e.preventDefault()}
      />

      {error && (
        <div className="absolute inset-0 flex items-center justify-center p-6 bg-black/90">
          <div className="max-w-lg text-center">
            <div className="text-2xl mb-3">{tr.errorTitle}</div>
            <div className="text-sm text-slate-400 whitespace-pre-wrap break-words">{errorText}</div>
            <div className="text-xs text-slate-500 mt-4">{tr.errorHint}</div>
          </div>
        </div>
      )}

      {/* Заголовок */}
      <header className="absolute top-0 left-0 p-4 sm:p-6 pointer-events-none max-w-[70vw]">
        <h1 className="text-lg sm:text-2xl font-light tracking-[0.2em] uppercase text-white/90">
          {tr.titlePlain} <span className="text-amber-300">{tr.titleAccent}</span>
        </h1>
        <p className="text-[11px] sm:text-xs text-slate-400 mt-1 tracking-wide">
          {tr.subtitle(settings.spin.toFixed(3))}
        </p>
      </header>

      {/* Переключатель языка + кнопка панели */}
      <div className="absolute top-4 right-4 z-20 flex items-center gap-2">
        <div
          role="group"
          aria-label={tr.languageLabel}
          className="flex items-center rounded-lg bg-black/50 backdrop-blur border border-white/15 overflow-hidden text-[11px] uppercase tracking-widest"
        >
          {LANGS.map((l) => (
            <button
              key={l}
              type="button"
              onClick={() => setLang(l)}
              aria-pressed={lang === l}
              title={l === "en" ? "English" : "Русский"}
              className={`px-2.5 py-2 transition-colors ${
                lang === l ? "bg-amber-400/20 text-amber-200" : "text-slate-400 hover:bg-white/10 hover:text-slate-200"
              }`}
            >
              {l}
            </button>
          ))}
        </div>
        <button
          type="button"
          onClick={() => setPanelOpen((o) => !o)}
          className="px-3 py-2 rounded-lg bg-black/50 backdrop-blur border border-white/15 text-xs uppercase tracking-widest text-slate-200 hover:bg-white/10"
        >
          {panelOpen ? tr.hide : tr.settings}
        </button>
      </div>

      {/* Панель настроек */}
      {panelOpen && (
        <aside className="absolute z-10 top-16 right-4 w-[min(20rem,calc(100vw-2rem))] max-h-[calc(100vh-5rem)] overflow-y-auto rounded-2xl bg-slate-950/70 backdrop-blur-md border border-white/10 p-4 space-y-4 shadow-2xl">
          <section className="space-y-3">
            <Slider
              label={tr.spin}
              value={settings.spin}
              min={0}
              max={0.998}
              step={0.001}
              onChange={(v) => set("spin", v)}
              format={(v) => v.toFixed(3)}
            />
            <Slider
              label={tr.diskTemp}
              value={settings.temp}
              min={2500}
              max={14000}
              step={100}
              onChange={(v) => set("temp", v)}
              format={(v) => `${Math.round(v)} K`}
            />
            <Slider
              label={tr.exposure}
              value={settings.exposure}
              min={0.3}
              max={3}
              step={0.05}
              onChange={(v) => set("exposure", v)}
              format={(v) => `×${v.toFixed(2)}`}
            />
            <Slider
              label={tr.bloom}
              value={settings.bloom}
              min={0}
              max={2}
              step={0.05}
              onChange={(v) => set("bloom", v)}
            />
            <Slider
              label={tr.timeSpeed}
              value={settings.speed}
              min={0}
              max={4}
              step={0.1}
              onChange={(v) => set("speed", v)}
              format={(v) => `×${v.toFixed(1)}`}
            />
          </section>

          <section className="border-t border-white/10 pt-3 space-y-1">
            <Toggle label={tr.accretionDisk} checked={settings.disk} onChange={(v) => set("disk", v)} />
            <Toggle label={tr.relativisticJet} checked={settings.jet} onChange={(v) => set("jet", v)} />
            {settings.jet && (
              <div className="pl-3 pb-1">
                <Slider
                  label={tr.jetPower}
                  value={settings.jetPower}
                  min={0.2}
                  max={2}
                  step={0.05}
                  onChange={(v) => set("jetPower", v)}
                  format={(v) => `×${v.toFixed(2)}`}
                />
              </div>
            )}
            <Toggle label={tr.celestialGrid} checked={settings.grid} onChange={(v) => set("grid", v)} />
            <Toggle label={tr.autoOrbit} checked={settings.auto} onChange={(v) => set("auto", v)} />
          </section>

          <section className="border-t border-white/10 pt-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-2">{tr.view}</div>
            <div className="flex flex-wrap gap-1.5">
              <Chip onClick={() => goTo(1, 34)}>{tr.presets.equator}</Chip>
              <Chip onClick={() => goTo(12, 38)}>{tr.presets.tilt12}</Chip>
              <Chip onClick={() => goTo(35, 34)}>{tr.presets.tilt35}</Chip>
              <Chip onClick={() => goTo(88, 34)}>{tr.presets.alongAxis}</Chip>
              <Chip onClick={() => goTo(-30, 34)}>{tr.presets.fromBelow}</Chip>
              <Chip onClick={() => goTo(8, 9)}>{tr.presets.closeUp}</Chip>
            </div>
          </section>

          <section className="border-t border-white/10 pt-3">
            <div className="text-[11px] uppercase tracking-wider text-slate-400 mb-2">{tr.quality}</div>
            <div className="flex flex-wrap gap-1.5">
              <Chip active={settings.quality === "auto"} onClick={() => set("quality", "auto")}>
                {tr.qualityPresets.auto}
              </Chip>
              <Chip active={settings.quality === "low"} onClick={() => set("quality", "low")}>
                {tr.qualityPresets.low}
              </Chip>
              <Chip active={settings.quality === "mid"} onClick={() => set("quality", "mid")}>
                {tr.qualityPresets.mid}
              </Chip>
              <Chip active={settings.quality === "high"} onClick={() => set("quality", "high")}>
                {tr.qualityPresets.high}
              </Chip>
            </div>
            <p className="text-[11px] text-slate-500 mt-2">{tr.renderLine(hud.w, hud.h, hud.fps, hud.hdr)}</p>
          </section>

          <button
            type="button"
            onClick={() => setInfoOpen(true)}
            className="w-full py-2 rounded-lg bg-white/5 border border-white/10 text-xs uppercase tracking-widest text-slate-300 hover:bg-white/10"
          >
            {tr.howItWorks}
          </button>
        </aside>
      )}

      {/* Физические параметры */}
      <div className="absolute left-4 bottom-4 sm:left-6 sm:bottom-6 rounded-xl bg-slate-950/60 backdrop-blur-md border border-white/10 px-4 py-3 text-xs font-mono leading-relaxed pointer-events-none">
        <div className="text-[10px] uppercase tracking-[0.2em] text-slate-400 mb-1 font-sans">{tr.paramsTitle}</div>
        <Row k={tr.rows.horizon} v={phys.rh.toFixed(3)} />
        <Row k={tr.rows.isco} v={phys.isco.toFixed(3)} />
        <Row k={tr.rows.photonPro} v={phys.phPro.toFixed(3)} />
        <Row k={tr.rows.photonRetro} v={phys.phRetro.toFixed(3)} />
        <Row k={tr.rows.ergosphere} v={phys.ergo.toFixed(3)} />
        <div className="h-px bg-white/10 my-1.5" />
        <Row k={tr.rows.distance} v={`${hud.dist.toFixed(1)} M`} />
        <Row k={tr.rows.inclination} v={`${hud.incl.toFixed(0)}°`} />
      </div>

      {/* Подсказка */}
      <div className="absolute bottom-4 right-4 sm:bottom-6 sm:right-6 text-[11px] text-slate-400 text-right pointer-events-none hidden sm:block">
        {tr.hintDesktop.map((line) => (
          <div key={line}>{line}</div>
        ))}
      </div>
      <div className="absolute bottom-4 right-4 text-[11px] text-slate-400 text-right pointer-events-none sm:hidden">
        {tr.hintMobile}
      </div>

      {/* Окно с объяснением */}
      {infoOpen && (
        <div
          className="absolute inset-0 z-30 bg-black/70 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setInfoOpen(false)}
        >
          <div
            className="max-w-2xl max-h-[85vh] overflow-y-auto rounded-2xl bg-slate-950/95 border border-white/15 p-6 text-sm text-slate-300 space-y-3 leading-relaxed"
            onClick={(e) => e.stopPropagation()}
          >
            <h2 className="text-lg text-white tracking-wide">{tr.info.title}</h2>
            {tr.info.paragraphs.map((p, i) => (
              <p key={i} className={i === tr.info.paragraphs.length - 1 ? "text-slate-400" : undefined}>
                <Rich text={p} />
              </p>
            ))}
            <button
              type="button"
              onClick={() => setInfoOpen(false)}
              className="px-4 py-2 rounded-lg bg-amber-400/20 border border-amber-400/50 text-amber-200 text-xs uppercase tracking-widest"
            >
              {tr.info.close}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function Row({ k, v }: { k: string; v: string }) {
  return (
    <div className="flex justify-between gap-6">
      <span className="text-slate-400">{k}</span>
      <span className="text-amber-200">{v}</span>
    </div>
  );
}
