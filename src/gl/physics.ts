// Аналитические величины метрики Керра (G = c = M = 1)

export function horizonRadius(a: number): number {
  return 1 + Math.sqrt(Math.max(0, 1 - a * a));
}

/** Радиус ISCO для прямой (коротирующей) орбиты */
export function iscoRadius(a: number): number {
  const z1 =
    1 +
    Math.cbrt(1 - a * a) * (Math.cbrt(1 + a) + Math.cbrt(1 - a));
  const z2 = Math.sqrt(3 * a * a + z1 * z1);
  return 3 + z2 - Math.sqrt((3 - z1) * (3 + z1 + 2 * z2));
}

/** Радиус экваториальной фотонной орбиты: prograde = true — прямая */
export function photonOrbit(a: number, prograde: boolean): number {
  const s = prograde ? -a : a;
  return 2 * (1 + Math.cos((2 / 3) * Math.acos(s)));
}

/** Эргосфера на экваторе */
export function ergosphereEquator(): number {
  return 2;
}

/** Максимум нормированного потока излучения диска */
export function diskFluxPeak(risco: number): number {
  let best = 0;
  for (let i = 0; i <= 2000; i++) {
    const r = risco * (1 + i * 0.01);
    const f = Math.pow(r, -3) * (1 - 0.8 * Math.sqrt(risco / r));
    if (f > best) best = f;
  }
  return best;
}
