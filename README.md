# Kerr Black Hole Simulation

Real-time, physically based visualization of a rotating (Kerr) black hole, rendered entirely in the browser with WebGL2. For every pixel, the fragment shader integrates a null geodesic backwards in time through the curved spacetime of a spinning black hole — no precomputed textures, no canned video: the shadow, the photon ring, the Einstein ring, the secondary image of the accretion disk, and the Doppler beaming all fall out of the geodesic integration itself.

**Live demo → https://pdx15.github.io/black-hole-simulation/**

All quantities are expressed in geometrized units, **G = c = M = 1**, so lengths are in units of the black hole mass M and the spin is the dimensionless `a/M`.

> The interface is fully localized: **English is the default language**, Russian is available via the `EN` / `RU` toggle in the top-right corner. The choice is remembered in `localStorage`, and both `<html lang>` and the document title follow it.

---

## Local development

Requirements: **Node.js 20+** (developed and deployed with Node 22) and npm.

```bash
# 1. Install dependencies (reproducible install from package-lock.json)
npm ci

# 2. Start the dev server with hot reload
npm run dev          # → http://localhost:5173

# 3. Static shader check (no GPU needed: catches GLSL ES 3.00 hazards such as pow(vec3, float))
npm run check:shaders

# 4. Type-check (TypeScript strict mode, no emit)
npx tsc --noEmit

# 5. Production build (single self-contained dist/index.html)
npm run build

# 6. Preview the production build locally
npm run preview      # → http://localhost:4173
```

The build uses `vite-plugin-singlefile`, so `dist/index.html` (~248 kB, ~77 kB gzipped) contains the whole application — JS, CSS and shaders inlined. You can open that file directly from disk or serve it from any static host.

Optional URL parameter: `?scale=0.5` forces a fixed internal render scale between `0.1` and `1` instead of the adaptive one (useful for benchmarking or weak GPUs).

### Requirements in the browser

* **WebGL2** with hardware acceleration enabled.
* `EXT_color_buffer_float` / `EXT_color_buffer_half_float` enable the HDR path; without them the renderer falls back to 8-bit LDR automatically (the HUD shows `LDR`).
* If WebGL2 is unavailable, the app shows an explanatory error overlay instead of a blank canvas.

---

## Controls

| Input | Action |
| --- | --- |
| Drag (mouse / touch) | Orbit the camera around the hole, with inertia after release |
| Wheel / pinch | Zoom (camera distance clamped to 4.5–120 M) |
| Settings button (top right) | Open/close the control panel |
| Language toggle (top right, `EN` / `RU`) | Switch interface language; English by default |
| Preset view chips | Equator, tilt 12°, tilt 35°, along the axis, from below, close-up |

### Control panel

* **Spin `a/M`** — 0 … 0.998, default **0.00** (non-rotating Schwarzschild hole; raise it to see frame dragging). The extremal limit is excluded to stay numerically stable.
* **Disk temperature** — 2500 … 14000 K, sets the blackbody temperature scale of the disk.
* **Exposure** — ×0.3 … ×3.
* **Bloom** — 0 … 2, strength of the two-scale glare pass.
* **Time speed** — ×0 … ×4, controls the accretion-disk advection speed.
* **Jet power** — ×0.2 … ×2, shown when the jet is enabled; scales its emissivity and terminal Lorentz factor.
* **Toggles** — accretion disk, relativistic jet, celestial grid (shows the lensing of latitude/longitude lines), automatic camera orbit.
* **Quality** — Auto / Low / Mid / High. Auto adapts the internal resolution from a frame-time EMA to keep the frame rate smooth.
* **"How it works" / "Как это устроено"** — in-app explanation of the physics being rendered, in the selected language.

A HUD in the bottom-left corner always shows the analytic parameters for the current spin (see below), the camera distance in M and the inclination in degrees.

---

## What the simulation computes

### Spacetime and ray tracing

* **Kerr metric** in **Kerr–Schild coordinates**, written as `gμν = ημν + f lμ lν`. The continuous field `f` and null form `lμ` are obtained analytically from the Cartesian Kerr–Schild position, so no coordinate singularities or branch cuts appear during integration.
* Photon motion is integrated as **Hamilton's equations** with the Hamiltonian `H = ½ g^μν pμ pν`, using a midpoint (RK2) scheme with a radius-adaptive step. Rays start at the camera and are traced **backwards** in time; the conserved photon energy is solved from the null condition at the camera.
* Up to **340 integration steps** per pixel. A ray terminates when it falls under the horizon (shadow), intersects the equatorial plane (disk), or escapes past `r = 20 M` (outer disk edge + 2 M) and is used to sample the sky.

### Emergent observational effects

* **Black hole shadow** and the **photon ring** at the critical impact parameter (numerically consistent with `3√3 M ≈ 5.196 M` at `a = 0`).
* **Gravitational lensing** of the background sky: the Einstein ring, multiply imaged stars, and the **secondary and higher-order images** of the accretion disk appearing above and below the shadow.
* **Frame dragging (Lense–Thirring)**: increasing the spin flattens the shadow and shifts it in the direction of rotation. The spin axis points along +Z.
* **Celestial grid** overlay: latitude/longitude lines of the sky sphere, so the lensing distortion can be seen directly.

### Accretion disk

* **Thin, Keplerian, optically thick** disk in the equatorial plane, extending from the **ISCO** out to `r = 18 M`, with a soft radial taper at the outer edge.
* **Novikov–Thorne-like flux profile** `F(r) ∝ r⁻³ (1 − 0.8 √(r_isco / r))`, normalized to its own maximum and converted to a local temperature via `T ∝ F^{1/4}`.
* **Blackbody colour** from a Planckian locus approximation, so the inner disk is blue-white and the outer disk orange-red; the temperature scale is user-controlled.
* **Full relativistic frequency shift** per ray, `g = 1 / [uᵗ (1 − Ω L_z / E)]`, combining the Keplerian orbital motion and the gravitational redshift. The observed colour is `T_obs = g·T_emit` and the brightness is amplified by **`g⁴` (relativistic beaming)**, so the approaching side is much brighter and bluer than the receding one.
* **Animated turbulence**: a multi-octave value-noise texture sheared by the Keplerian angular velocity `Ω(r)`, temporally cross-faded between two phases so the differential rotation (inner rings orbiting faster) stays visible without artefacts.
* **Optically thin gas corona** above and below the disk plane, with a grazing-angle path length so the disk is seen edge-on through a thin glowing halo.

### Relativistic jet

A two-component (spine + sheath), optically thin synchrotron outflow along the spin axis, switched on by the **Relativistic jet** toggle next to the accretion disk, with a **Jet power** slider that appears right below it.

**Kinematics**

* **Magnetospheric rotation** — the plasma rotates with the field at `Ω_H = a/(2r₊)`, stays in corotation inside the light cylinder `R_LC = 1/Ω_H` and falls off as `v_φ = Ω_Hρ/[1 + (ρ/R_LC)²]` outside it. At `a = 0` there is no magnetospheric rotation, so the flow is purely axial; raising the spin twists it into a helix.
* **Acceleration** — the bulk Lorentz factor grows along the jet, `Γ(z)` from `Γ₀ = 2` (spine) / `1.15` (sheath) to a terminal value set by the power slider (`Γ∞ = 4 + 4·power`); the toroidal component is capped so the total speed stays below `c`.
* **Collimation** — paraboloidal, `R(z) = R₀ + k√(z − z₀)`, with `R₀ = 0.75 M` and the launch height tied to the horizon scale `z₀ ≈ 1.15 r₊`; the outflow is bipolar (`±Z`).

**Observed radiation**

* **Relativistic beaming** — per ray `δ = 1/[γ(1 − β cos θ)]` and `I_obs = δ^(3+α) I_emit` with synchrotron index `α = 0.6`; the approaching jet is strongly brightened, the counter-jet de-boosted.
* **Gravitational redshift** — the exact Kerr lapse on the axis, `α = √(1 − 2r/(r² + a²))`, which vanishes at the horizon; the total shift is `ν_obs/ν_emit = δ·α`.
* **Synchrotron spectrum** — a power law with self-absorption below a turnover and an exponential cutoff above it, evaluated in the R/G/B channels at the Doppler-shifted frequencies: `x = ν_ch/(δ·α)`. Colour therefore changes because the spectral breaks move with the shift, not because a colour ramp was tuned. The intrinsic spectrum is red-weighted, so a side-on (de-boosted) jet looks orange, the approaching jet is beamed and blue-white, and the counter-jet is dim and reddened.
* **Jet power** — the slider (×0.2 … ×2) scales both the emissivity and the terminal Lorentz factor. On top of it the Blandford–Znajek contribution scales as `P_BZ ∝ Ω_H²`, so a non-rotating hole keeps only a weak disk-driven (Blandford–Payne-like) jet — with `a = 0` about a quarter of the `a ≈ 1` brightness.
* **Emissivity structure** — `n·B^(1+α)`-like falloff with the expansion `∝ (R₀/R)^2.6`, a bright acceleration zone at the base, fBm knots (internal shocks) and `m = 2` helical field lines advected outward at the local flow speed.
* **Volume integration** — the jet is emitted along the same ray-marched geodesics as everything else, so it is gravitationally lensed and attenuated by the optically thick disk; rays are traced out to `r = 36 M` when the jet is enabled.

Extreme dynamic range is compressed with a smooth `tanh` knee on the beaming factor: the physical `δ^(3+α)` is used below the knee and saturates above it — the same role filmic tone mapping plays for the final frame.

Measured with a JS port of the same math (no GPU in CI): side-on brightness ≈ 0.19 (`a = 0`) / 0.28 (`a = 0.95`) / 0.34 (`a = 0.998`), on-axis ≈ 10–38, and the power slider spans a factor of ≈ 11 in brightness.

### Background sky### Background sky

* Procedurally generated **star field** in three depth layers with per-star colour temperature, brightness distribution and resolution-aware anti-aliasing of sub-pixel stars.
* Procedural **Milky Way band** with fBm clouds and dust lanes, oriented at an arbitrary galactic pole.

### Image pipeline

* HDR rendering to `RGBA16F` targets (with automatic LDR fallback).
* **Two-scale bloom**: bright-pass extraction, separable Gaussian blur at 1/4 and 1/16 resolution, additive composite.
* **ACES filmic tone mapping**, gamma correction and per-pixel dithering to avoid banding in the dark sky.
* **Adaptive resolution scaling** with quality presets and frame-time feedback.

### Analytic read-outs (HUD)

Computed exactly in closed form in `src/gl/physics.ts` for the current spin, and cross-checked against the values visualised on screen:

| Quantity | Formula | Value at `a = 0.95` |
| --- | --- | --- |
| Event horizon `r₊` | `1 + √(1 − a²)` | 1.312 |
| ISCO (prograde) | Bardeen–Press–Teukolsky | 1.937 |
| Photon orbit, prograde | `2(1 + cos(⅔ arccos(−a)))` | 1.386 |
| Photon orbit, retrograde | `2(1 + cos(⅔ arccos(+a)))` | 3.955 |
| Ergosphere (equator) | `2M` (independent of spin) | 2.000 |

The slider starts at `a = 0`, so the default view is the non-rotating case: horizon `2.000`, ISCO `6.000`, photon sphere `3.000` (both directions) and ergosphere `2.000`.

At `a = 0` these reduce to the Schwarzschild values `r₊ = 2M`, `ISCO = 6M`, photon sphere `3M`, and the shadow radius becomes `3√3 M`.

---

## Project structure

```
├── index.html                    # Vite entry point (Russian-language UI title)
├── vite.config.ts                # React + Tailwind + singlefile, base "./", "@" → src alias
├── .github/workflows/
│   └── deploy-pages.yml          # type-check → build → publish to GitHub Pages
└── src/
    ├── main.tsx                  # React bootstrap
    ├── index.css                 # Tailwind entry
    ├── App.tsx                   # UI, control panel, camera controls, render loop, HUD
    ├── i18n.ts                   # EN/RU interface strings, default language, persistence
    ├── utils/cn.ts               # class-name helper
    └── gl/
        ├── physics.ts            # closed-form Kerr quantities (horizon, ISCO, photon orbits, flux peak)
        ├── renderer.ts           # WebGL2 setup, render targets, HDR/bloom/tonemap passes
        └── shaders.ts            # GLSL: geodesic integrator, disk emission, sky, bloom, ACES
```

Tech stack: **React 19**, **TypeScript 5.9** (strict), **Vite 7**, **Tailwind CSS 4**, raw **WebGL2** (no 3D library).

---

## Deployment

Deployment to GitHub Pages is fully automated by `.github/workflows/deploy-pages.yml`: every push to `main` (or a manual `workflow_dispatch`) runs `npm ci`, `npx tsc --noEmit`, `npm run build` and publishes `dist` as a Pages artifact using the official `configure-pages` / `upload-pages-artifact` / `deploy-pages` actions.

Because `base: "./"` is set in `vite.config.ts`, the bundle works both under the `/black-hole-simulation/` sub-path on Pages and when the built HTML is opened from the local filesystem. To host it elsewhere, just upload `dist/index.html`.

---

## Notes and limitations

* The disk is geometrically thin and optically thick (a plane with alpha blending) plus an emissive corona — this is a deliberate trade-off for real-time rendering, not a full radiative-transfer solution.
* The ISCO in the shader is the prograde value; the retrograde ISCO is not modelled.
* The jet is emissivity-based (no radiative transfer, no MHD evolution): the rotation law, acceleration, collimation, beaming, Doppler/gravitational shifts and the spectral shape are physical, but the absolute emissivity normalization and the radial emissivity index (2.6) are parameters, and the extreme beaming range is softly saturated for display.
* Integration is RK2 with a fixed maximum step count, so near-extremal spins (`a → 1`) are excluded (`a ≤ 0.998`) to avoid geodesics that stall at the horizon.
* Coordinates are Cartesian Kerr–Schild with the spin axis along +Z, so the "up" direction on screen is the black hole's rotation axis.
