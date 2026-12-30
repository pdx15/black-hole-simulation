// Статическая проверка GLSL-шейдеров без GPU.
//
// Зачем: некоторые ошибки компиляции в GLSL ES 3.00 не ловятся парсером и
// проявляются только в браузере (в песочнице/CI нет WebGL). Самая частая —
// вызов pow() с векторным первым аргументом и скалярным вторым: в GLSL ES 3.00
// есть только genType pow(genType, genType), поэтому pow(vec3, float) не
// компилируется. Такой баг один раз уже уехал в прод, отсюда эта проверка.
//
// Дополнительно проверяется баланс скобок в каждом шаблоне.
//
// Запуск: npm run check:shaders

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const here = path.dirname(fileURLToPath(import.meta.url));
const file = path.resolve(here, "../src/gl/shaders.ts");
const source = readFileSync(file, "utf8");

/** Все GLSL-шаблоны: `#version 300 es ...` внутри обратных кавычек. */
const shaders = [...source.matchAll(/`(#version 300 es[\s\S]*?)`/g)].map((m, i) => ({
  name: `shader#${i + 1}`,
  code: m[1],
  index: m.index ?? 0,
}));

if (shaders.length === 0) {
  console.error("Не найдено ни одного шейдера в src/gl/shaders.ts");
  process.exit(1);
}

const errors = [];

/** Грубая таблица символов: vec2/3/4 и float переменные, параметры функций. */
function collectSymbols(code) {
  const symbol = new Map();
  const decl = /\b(vec[234]|float|int)\s+([A-Za-z_]\w*)\s*(?=[=;,)\[])/g;
  for (const m of code.matchAll(decl)) symbol.set(m[2], m[1]);
  // out/inout параметры вида "out float a, out float b"
  return symbol;
}

const SCALAR_FUNCS = new Set([
  "dot", "length", "distance", "determinant", "any", "all",
]);

const COMPONENT_FUNCS = new Set([
  "normalize", "abs", "floor", "ceil", "fract", "sign", "sin", "cos", "tan",
  "asin", "acos", "atan", "exp", "exp2", "log", "log2", "sqrt", "inversesqrt",
  "radians", "degrees", "trunc", "round", "roundEven", "mix", "min", "max",
  "clamp", "pow", "step", "mod", "reflect", "refract", "faceforward",
]);

/** Разбивает список аргументов по запятым верхнего уровня. */
function splitArgs(s) {
  const out = [];
  let depth = 0;
  let cur = "";
  for (const ch of s) {
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    if (ch === ")" || ch === "]" || ch === "}") depth--;
    if (ch === "," && depth === 0) {
      out.push(cur.trim());
      cur = "";
      continue;
    }
    cur += ch;
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

/** Возвращает число компонент выражения: 1 для скаляра, >1 для вектора, 0 — неизвестно. */
function components(expr, symbols) {
  let e = expr.trim();
  while (e.startsWith("(") && e.endsWith(")")) e = e.slice(1, -1).trim();

  // тернарный оператор — берём ветвь "истина"
  const q = e.indexOf("?");
  if (q !== -1) {
    const colon = e.indexOf(":", q);
    if (colon !== -1) return components(e.slice(q + 1, colon), symbols);
  }

  // бинарные операции: любая векторная часть делает результат вектором
  const parts = e.split(/[+\-*/]|(?<![<>!=])=(?!=)/);
  if (parts.length > 1) {
    let best = 1;
    for (const p of parts) {
      const c = components(p, symbols);
      if (c === 0) return 0;
      best = Math.max(best, c);
    }
    return best;
  }

  // swizzle: v.xyz / v.rgb
  const sw = e.match(/^([A-Za-z_]\w*)\.([xyzwrgba]+)$/);
  if (sw) return sw[2].length;

  // конструктор vecN(...)
  const ctor = e.match(/^vec([234])\s*\(/);
  if (ctor) return Number(ctor[1]);

  // вызов функции
  const fn = e.match(/^([A-Za-z_]\w*)\s*\(([\s\S]*)\)$/);
  if (fn) {
    const [, name, rest] = fn;
    if (/^vec[234]$/.test(name)) return Number(name[3]);
    if (name === "mat2" || name === "mat3" || name === "mat4") return Number(name[3]);
    if (SCALAR_FUNCS.has(name)) return 1;
    if (COMPONENT_FUNCS.has(name)) {
      const args = splitArgs(rest);
      const fromArg = args.map((a) => components(a, symbols)).find((c) => c > 0) ?? 1;
      return fromArg;
    }
    return 0;
  }

  if (/^[-+]?\d*\.?\d+([eE][-+]?\d+)?$/.test(e)) return 1;
  if (/^(true|false)$/.test(e)) return 1;

  const ident = e.match(/^[A-Za-z_]\w*$/);
  if (ident) {
    const t = symbols.get(ident[0]);
    if (!t) return 0;
    if (t.startsWith("vec")) return Number(t[3]);
    if (t.startsWith("mat")) return Number(t[3]);
    return 1;
  }

  return 0;
}

for (const shader of shaders) {
  const { code, name } = shader;

  // 1. баланс скобок
  let depth = 0;
  let minDepth = 0;
  for (const ch of code) {
    if (ch === "(") depth++;
    if (ch === ")") depth--;
    minDepth = Math.min(minDepth, depth);
  }
  if (depth !== 0 || minDepth < 0) errors.push(`${name}: несбалансированные круглые скобки`);
  if ((code.match(/{/g) || []).length !== (code.match(/}/g) || []).length) {
    errors.push(`${name}: несбалансированные фигурные скобки`);
  }

  const symbols = collectSymbols(code);

  // 2. pow(вектор, скаляр) — нет такой перегрузки в GLSL ES 3.00
  const call = /\bpow\s*\(/g;
  for (const m of code.matchAll(call)) {
    const open = (m.index ?? 0) + m[0].length - 1;
    let depth = 0;
    let end = -1;
    for (let i = open; i < code.length; i++) {
      if (code[i] === "(") depth++;
      else if (code[i] === ")") {
        depth--;
        if (depth === 0) {
          end = i;
          break;
        }
      }
    }
    if (end === -1) continue;
    const args = splitArgs(code.slice(open + 1, end));
    if (args.length !== 2) continue;
    const a = components(args[0], symbols);
    const b = components(args[1], symbols);
    if (a > 1 && b === 1) {
      const line = code.slice(0, m.index).split("\n").length;
      errors.push(
        `${name}:${line}: pow() с вектором и скаляром — ` +
          `pow(${args[0].trim()}, ${args[1].trim()}); ` +
          `в GLSL ES 3.00 нужен векторный показатель или умножение`
      );
    }
  }
}

if (errors.length > 0) {
  console.error("Проблемы в шейдерах:\n" + errors.map((e) => "  • " + e).join("\n"));
  process.exit(1);
}

console.log(`Шейдеры OK: ${shaders.length} шаблонов, опасных вызовов pow() нет.`);
