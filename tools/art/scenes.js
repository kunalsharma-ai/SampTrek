// SampTrek 3D pictures. Every object is built here from the shapes in kit.js (original work).
// The application loads only the finished WebP files, never a 3D library. See README.md.
import { T, arrow, ball, box, check, cone, cyl, gear, glow, gold, group, mat, pawn, plane, put, ring, sheet, shield, slab, steel, tree, tube } from "./kit.js";

const PI = Math.PI;
const shiny = (c) => mat(c, { rough: 0.24, coat: 0.95 });
// SampTrek brand colours (from the logo): violet, purple, pink, blue, cyan, sun.
const C = { violet: "#6d3df5", purple: "#9b5de5", pink: "#f15bb5", blue: "#2f6bff", cyan: "#0bc5ff", sun: "#ffc93d", coral: "#ff7a59", green: "#12b886", navy: "#1b2361" };

/** The SampTrek mark in 3D: three rounded layers and a tick. */
function layers(p, x, y, z, s = 1, cols = [C.blue, C.purple, C.pink]) {
  const g = group(p, x, y, z, [0, PI / 4, 0], s);
  cols.forEach((c, i) => box(g, shiny(c), 0, i * 0.26, 0, 1.1, 0.2, 1.1, 0.09));
  const t = group(g, 0, 0.98, 0, [0, -PI / 4, 0]); check(t, shiny(C.sun), 0, 0.28, 0, 0.78);
  return g;
}
function globe(p, x, y, z, r, c = C.blue) {
  ball(p, shiny(c), x, y, z, r);
  for (let i = 0; i < 4; i++) ring(p, glow("#bfe6ff", 0.7), x, y, z, r * 1.003, r * 0.018, [0, (i * PI) / 4, 0]);
  for (const k of [-0.5, 0, 0.5]) ring(p, glow("#bfe6ff", 0.7), x, y + k * r, z, Math.sqrt(1 - k * k) * r * 1.003, r * 0.018);
  ring(p, gold(), x, y, z, r * 1.32, r * 0.04, [PI / 2.3, 0.3, 0]);
}
function donut(p, x, y, z, r, parts, rot = [0, 0, 0]) {
  const g = group(p, x, y, z, rot); let a = 0;
  for (const [f, c] of parts) { const o = ring(g, shiny(c), 0, 0, 0, r, r * 0.34, [0, 0, a], f * PI * 2 - 0.05); o.castShadow = true; a += f * PI * 2; }
  return g;
}
function screen(p, x, y, z, w, h, rot, draw) {
  const g = group(p, x, y, z, rot); box(g, shiny(C.navy), 0, 0, 0, w, h, 0.12, 0.07); box(g, "#f6f7ff", 0, h * 0.06, 0.05, w * 0.92, h * 0.88, 0.04, 0.04);
  box(g, shiny(C.violet), 0, h * 0.86, 0.08, w * 0.92, h * 0.08, 0.02, 0.02); if (draw) draw(g, w, h); return g;
}
function survey(p, x, y, z, s, rot) {
  const g = group(p, x, y, z, rot ?? [0, 0, 0], s);
  box(g, shiny("#a46b3f"), 0, 0, 0, 1, 1.36, 0.08, 0.06); box(g, "#ffffff", 0, 0.06, 0.05, 0.88, 1.18, 0.03, 0.03); box(g, steel(), 0, 1.28, 0.06, 0.42, 0.16, 0.08, 0.04);
  for (let i = 0; i < 3; i++) { const yy = 0.92 - i * 0.32; box(g, i < 2 ? shiny(C.green) : "#dfe3f3", -0.28, yy, 0.08, 0.16, 0.16, 0.03, 0.03); box(g, "#c9cfee", 0.1, yy + 0.05, 0.08, 0.44, 0.06, 0.02, 0.01); }
  return g;
}
function coins(p, x, z, n, y = 0) { for (let i = 0; i < n; i++) cyl(p, gold(), x, y + i * 0.1, z, 0.24, 0.09, 0.03); }
function rocket(p, x, y, z, s, rot) {
  const g = group(p, x, y, z, rot ?? [0, 0, 0], s);
  cyl(g, "#ffffff", 0, 0.3, 0, 0.28, 0.9, 0.08, 0.28); cone(g, shiny(C.pink), 0, 1.2, 0, 0.28, 0.5); ball(g, shiny(C.cyan), 0, 0.85, 0.26, 0.1);
  for (let i = 0; i < 3; i++) { const a = (i / 3) * PI * 2; const f = group(g, Math.cos(a) * 0.26, 0.3, Math.sin(a) * 0.26, [0, -a, 0]); slab(f, shiny(C.violet), [[0, 0], [0.26, -0.1], [0.26, 0.12], [0, 0.42]], 0.05, 0.02, 0, 0, 0, [0, PI / 2, 0]); }
  cone(g, glow("#ffb02e", 1.6), 0, -0.05, 0, 0.17, 0.36).rotation.x = PI;
  return g;
}

/* ---------- Large pictures ---------- */
const HERO = { w: 1120, h: 900, samples: 72 };
export const heroes = {
  /** Public website: a project travels from the brief, through the gate and the field, up to the report. */
  site: [(s) => {
    const X = (i) => -2.45 + i * 1.22, H = (i) => 0.42 + i * 0.5, top = (i) => 0.32 + H(i);
    cyl(s, "#ffffff", 0, 0, 0, 3.7, 0.26, 0.12); cyl(s, "#e6dcff", 0, 0.26, 0, 3.45, 0.04, 0.015); ring(s, glow("#9b7bff", 0.9), 0, 0.31, 0, 3.28, 0.022);
    [C.blue, "#4d5cf6", C.violet, C.purple, C.pink].forEach((c, i) => { box(s, shiny(c), X(i), 0.28, 0, 1.12, H(i), 1.7, 0.12); box(s, "#ffffff", X(i), 0.28 + H(i), 0, 0.94, 0.045, 1.5, 0.02); for (let k = 0; k < i + 1; k++) box(s, glow("#f2eaff", 0.7), X(i) - 0.36 + k * 0.18, 0.42, 0.855, 0.09, 0.09, 0.02, 0.02); });
    survey(s, X(0), top(0), 0.05, 0.62, [0, 0.3, 0]);
    const h = group(s, X(1), top(1) + 0.5, 0.05, [0, 0.22, 0]); shield(h, shiny(C.green), 0, 0, 0, 0.9, 0.2); shield(h, "#d6fff1", 0, 0, 0.1, 0.68, 0.14); check(h, shiny(C.green), 0, 0, 0.2, 0.42);
    pawn(s, shiny(C.blue), X(2) - 0.24, -0.2, 0.7, "#ffd9bd", top(2)); pawn(s, shiny(C.coral), X(2) + 0.2, 0.25, 0.62, "#e9b994", top(2)); pawn(s, shiny(C.sun), X(2) + 0.28, -0.42, 0.55, "#ffe1c9", top(2));
    donut(s, X(3), top(3) + 0.55, 0.05, 0.36, [[0.62, C.cyan], [0.24, C.sun], [0.14, "#ffffff"]], [0, 0.3, 0]);
    layers(s, X(4), top(4), 0, 0.62);
    globe(s, 2.25, 0.78, 1.2, 0.46, C.blue);
    plane(s, "#ffffff", "#d9ccff", -1.4, 3.15, 0.3, 0.75, [-0.25, 1.15, 0.25]); tube(s, glow("#c4b0ff", 0.8), [[-3.1, 2.4, 0.1], [-2.7, 2.72, 0.15], [-2.2, 2.9, 0.2], [-1.88, 3.02, 0.24]], 0.018);
    for (const [x, z, k] of [[-2.7, -1.7, 1.1], [-1.95, 1.75, 0.8], [2.6, -1.6, 1.2], [2.95, 0.95, 0.9]]) tree(s, x, z, k, "#38c79a", 0.28);
    coins(s, 0.75, 2.05, 3, 0.3); coins(s, 1.2, 2.2, 1, 0.3);
    screen(s, -0.4, 0.3, 1.85, 1.0, 0.62, [-0.15, 0.15, 0], (g, w, hh) => { for (const [i, v] of [0.3, 0.5, 0.42, 0.68, 0.8].entries()) box(g, shiny(i === 4 ? C.pink : C.violet), -w * 0.34 + i * w * 0.17, hh * 0.14, 0.08, w * 0.1, hh * v * 0.8, 0.03, 0.02); });
  }, { ...HERO, w: 1440, h: 1160, view: 7.3, look: [0, 1.5, 0], from: [2.2, 3.6, 9] }],
  /** Sign-in and the welcome: the project manager's desk with the live project on the screen. */
  desk: [(s) => {
    cyl(s, "#ffffff", 0, 0, 0, 3.3, 0.26, 0.12); cyl(s, "#efe6ff", 0, 0.26, 0, 3.05, 0.04, 0.015); ring(s, glow("#a98bff", 0.9), 0, 0.31, 0, 2.9, 0.022);
    const d = group(s, 0, 0.3, -0.2); box(d, shiny("#f3efff"), 0, 0.95, 0, 3.6, 0.14, 1.6, 0.06); for (const x of [-1.6, 1.6]) for (const z of [-0.65, 0.65]) cyl(d, steel(), x, 0, z, 0.06, 0.95, 0.02);
    screen(d, -0.15, 1.12, -0.35, 2.0, 1.25, [0, 0, 0], (g, w, h) => {
      for (const [i, v] of [0.25, 0.42, 0.36, 0.58, 0.72, 0.64].entries()) box(g, shiny([C.blue, C.violet, C.purple, C.pink, C.pink, C.sun][i]), -w * 0.38 + i * w * 0.11, h * 0.14, 0.08, w * 0.07, h * v * 0.7, 0.03, 0.02);
      const q = donut(g, w * 0.3, h * 0.48, 0.09, 0.2, [[0.7, C.cyan], [0.3, "#e2e6fb"]]); q.scale.z = 0.4;
    });
    box(d, shiny(C.navy), -0.15, 1.09, -0.35, 0.34, 0.12, 0.2, 0.04);
    box(d, "#ffffff", -0.1, 1.09, 0.38, 1.2, 0.05, 0.42, 0.03); for (let i = 0; i < 3; i++) box(d, "#d8dcf2", -0.1, 1.14, 0.3 + i * 0.09, 1.04, 0.02, 0.05, 0.01);
    survey(d, 1.25, 1.09, 0.2, 0.42, [-1.25, 0, -0.25]);
    cyl(d, shiny(C.coral), -1.35, 1.09, 0.3, 0.17, 0.32, 0.04); ring(d, shiny(C.coral), -1.16, 1.25, 0.3, 0.1, 0.03, [0, 0, 0]);
    globe(s, 1.75, 2.95, -0.85, 0.42, C.blue);
    pawn(s, shiny(C.violet), 0.2, 1.35, 1.05, "#ffd9bd", 0.3);
    const h = group(s, -2.2, 0.3, 0.9, [0, 0.45, 0]); shield(h, shiny(C.green), 0, 0.62, 0, 0.82, 0.2); check(h, "#ffffff", 0, 0.62, 0.14, 0.42);
    layers(s, 2.25, 0.3, 1.0, 0.5);
    tree(s, -2.55, -0.6, 1.3, "#38c79a", 0.3); tree(s, 2.6, -0.2, 1.0, "#4fd6ae", 0.3);
  }, { ...HERO, view: 6.4, look: [0, 1.45, 0], from: [2.4, 3.6, 9] }],
};

/* ---------- One object per section ---------- */
const P = { w: 420, h: 420, samples: 56, view: 3.1, look: [0, 0.92, 0], from: [4.4, 4.2, 9] };
const pad = (s, c, c2) => { cyl(s, c, 0, 0, 0, 1.3, 0.16, 0.07); cyl(s, c2, 0, 0.16, 0, 1.1, 0.035, 0.015); };
export const props = {
  dashboard: [(s) => { pad(s, "#ffffff", "#dcd3ff"); screen(s, -0.05, 0.2, -0.1, 1.7, 1.15, [0, 0.12, 0], (g, w, h) => { for (const [i, v] of [0.32, 0.5, 0.44, 0.7].entries()) box(g, shiny([C.blue, C.violet, C.purple, C.pink][i]), -w * 0.34 + i * w * 0.14, h * 0.14, 0.08, w * 0.09, h * v * 0.7, 0.03, 0.02); const q = donut(g, w * 0.26, h * 0.46, 0.09, 0.17, [[0.66, C.cyan], [0.34, "#e2e6fb"]]); q.scale.z = 0.4; }); box(s, shiny(C.navy), 0, 0.2, 0.25, 0.5, 0.08, 0.32, 0.03); tube(s, gold(), [[-0.95, 1.55, 0.45], [-0.5, 1.75, 0.45], [-0.1, 1.7, 0.42], [0.45, 2.05, 0.4]], 0.035); ball(s, gold(), 0.45, 2.05, 0.4, 0.09); }, P],
  projects: [(s) => { pad(s, "#ffffff", "#e3d6ff"); layers(s, 0, 0.2, 0, 1.0); }, P],
  clients: [(s) => { pad(s, "#ffffff", "#d3ccff"); box(s, "#ffffff", -0.35, 0.2, -0.25, 0.95, 1.5, 0.75, 0.07); for (let i = 0; i < 9; i++) box(s, i % 4 === 1 ? "#ffcf70" : shiny("#5b4df0"), -0.62 + (i % 3) * 0.27, 0.56 + Math.floor(i / 3) * 0.36, 0.13, 0.16, 0.2, 0.03, 0.02); box(s, shiny("#7c3aed"), -0.35, 1.7, -0.25, 1.05, 0.1, 0.85, 0.04); pawn(s, "#7c3aed", 0.42, 0.42, 0.8, "#ffe1c9", 0.2); pawn(s, "#4f46e5", 0.9, 0.02, 0.62, "#e9b994", 0.2); }, P],
  vendors: [(s) => { pad(s, "#ffffff", "#bdf0de"); const c = (x, y, z, k, m) => { box(s, m, x, y, z, k, k, k, 0.05); box(s, "#ffffff", x, y, z + k / 2 + 0.004, k * 0.2, k, 0.02, 0.005); box(s, "#ffffff", x, y + k, z, k * 0.2, 0.014, k, 0.005); }; c(-0.45, 0.2, 0.05, 0.82, shiny("#0d9488")); c(0.5, 0.2, 0.2, 0.7, shiny("#10b981")); c(-0.02, 1.02, 0.08, 0.62, shiny("#ffb02e")); pawn(s, shiny(C.blue), 0.85, -0.55, 0.62, "#ffd9bd", 0.2); }, P],
  fieldwork: [(s) => { pad(s, "#ffffff", "#c6f0ff"); globe(s, 0, 1.05, 0, 0.62, C.blue); for (const [x, z, c] of [[-0.85, 0.55, C.coral], [0.85, 0.5, C.sun], [0.15, 0.95, C.pink]]) pawn(s, shiny(c), x, z, 0.42, "#ffe1c9", 0.2); }, P],
  reports: [(s) => { pad(s, "#ffffff", "#c9d4f5"); for (const [i, h] of [0.5, 0.82, 1.16, 1.52].entries()) box(s, shiny([C.navy, C.blue, C.violet, C.cyan][i]), -0.66 + i * 0.44, 0.2, -0.05, 0.33, h, 0.33, 0.06); tube(s, gold(), [[-0.85, 0.95, 0.35], [-0.3, 1.22, 0.35], [0.1, 1.4, 0.3], [0.55, 1.92, 0.25]], 0.04); ball(s, gold(), 0.55, 1.92, 0.25, 0.1); }, P],
  finance: [(s) => { pad(s, "#ffffff", "#ffe7b8"); sheet(s, -0.25, 0.2, -0.1, 1.0, 1.4, { head: C.violet, ink: "#d4ccf5", rot: [0, 0.18, 0], lines: 5 }); coins(s, 0.62, 0.45, 4, 0.2); coins(s, 0.95, 0.0, 2, 0.2); const g = group(s, 0.25, 0.75, 0.35, [0, 0.25, 0]); cyl(g, shiny(C.green), 0, 0, -0.06, 0.26, 0.12, 0.04, 0.26, [PI / 2, 0, 0]); check(g, "#ffffff", 0, 0, 0.1, 0.3); }, P],
  workspace: [(s) => { pad(s, "#ffffff", "#ffd6ec"); const b = (x, y, z, w, c, r) => { const g = group(s, x, y, z, r); box(g, shiny(c), 0, 0, 0, w, w * 0.62, 0.18, 0.12); for (let i = 0; i < 3; i++) ball(g, "#ffffff", -w * 0.22 + i * w * 0.22, w * 0.31, 0.1, 0.06); slab(g, shiny(c), [[-0.1, 0], [0.16, 0], [-0.14, -0.2]], 0.12, 0.02, -w * 0.25, 0.02, 0); }; b(-0.25, 0.95, -0.1, 1.15, C.violet, [0, 0.2, 0]); b(0.45, 0.45, 0.4, 0.85, C.pink, [0, -0.1, 0]); pawn(s, shiny(C.blue), -0.85, 0.5, 0.55, "#ffd9bd", 0.2); }, P],
  help: [(s) => { pad(s, "#ffffff", "#ffd8c7"); const g = group(s, 0, 1.02, 0, [0, 0.2, 0]); ring(g, "#ffffff", 0, 0, 0, 0.62, 0.24, [0, 0, 0]); for (let i = 0; i < 4; i++) ring(g, shiny("#f4572f"), 0, 0, 0, 0.62, 0.25, [0, 0, (i * PI) / 2 + 0.45], 0.68); }, P],
  admin: [(s) => { pad(s, "#ffffff", "#d5deee"); gear(s, shiny("#3f63a8"), -0.22, 1.06, 0, 0.82, 10, 0.26, [0, 0.15, 0]); gear(s, shiny(C.purple), 0.72, 0.62, 0.35, 0.46, 8, 0.2, [0, 0.15, 0.2]); }, P],
  appearance: [(s) => { pad(s, "#ffffff", "#ffd3e6"); const h = new T.Shape(); h.absellipse(0, 0, 0.95, 0.76, 0, PI * 2); const o = new T.Path(); o.absellipse(0.42, -0.3, 0.16, 0.15, 0, PI * 2, true); const g = group(s, 0, 1, 0, [-0.35, 0.15, 0.1]); slab(g, "#fff1dc", h, 0.1, 0.05, 0, 0, 0, undefined, [o]); for (const [x, y, c] of [[-0.55, 0.22, C.pink], [-0.15, 0.46, C.sun], [0.32, 0.38, C.cyan], [-0.6, -0.2, C.violet], [-0.2, -0.46, C.green]]) ball(g, shiny(c), x, y, 0.1, 0.15, [1, 1, 0.55]); const b = group(s, 0.72, 0.55, 0.55, [0.1, 0, -0.45]); cyl(b, shiny(C.violet), 0, 0, 0, 0.055, 0.95, 0.02, 0.075); cyl(b, steel(), 0, 0.95, 0, 0.08, 0.16, 0.01); cone(b, shiny(C.pink), 0, 1.1, 0, 0.09, 0.3); }, P],
  account: [(s) => { pad(s, "#ffffff", "#c6d3f5"); shield(s, shiny("#2450d8"), -0.05, 1.08, 0, 1.4, 0.2, [0, 0.12, 0]); shield(s, shiny("#7fa9ff"), -0.03, 1.08, 0.14, 1.08, 0.16, [0, 0.12, 0]); check(s, "#ffffff", -0.02, 1.08, 0.31, 0.72, [0, 0.12, 0]); }, P],
  gate: [(s) => { pad(s, "#ffffff", "#c9f5e4"); const g = group(s, 0, 0.2, -0.2); for (const x of [-0.75, 0.75]) box(g, shiny(C.navy), x, 0, 0, 0.22, 1.5, 0.3, 0.06); box(g, shiny(C.violet), 0, 1.45, 0, 1.75, 0.22, 0.32, 0.08); for (const x of [-0.75, 0.75]) for (let i = 0; i < 4; i++) ball(g, glow(i % 2 ? "#6ee7b7" : "#a5f3fc", 1), x, 0.3 + i * 0.3, 0.16, 0.04); const h = group(s, 0, 1.0, 0.2, [0, 0.1, 0]); shield(h, shiny(C.green), 0, 0, 0, 0.62, 0.18); check(h, "#ffffff", 0, 0, 0.12, 0.32); pawn(s, shiny(C.blue), 0.1, 0.8, 0.5, "#ffd9bd", 0.2); }, P],
  quota: [(s) => { pad(s, "#ffffff", "#c6f0ff"); donut(s, 0, 1.0, 0, 0.56, [[0.45, C.violet], [0.3, C.cyan], [0.15, C.pink], [0.1, "#e2e6fb"]], [0, 0.15, 0]); }, P],
  link: [(s) => { pad(s, "#ffffff", "#cfe0ff"); for (const [x, y, z, c, k] of [[0, 0.72, 0, C.blue, 0.62], [-0.78, 0.36, 0.42, C.cyan, 0.42], [0.8, 0.36, 0.32, C.violet, 0.42], [0.1, 1.62, -0.1, C.sun, 0.4]]) box(s, shiny(c), x, y - k / 2 + 0.05, z, k, k, k, 0.09); tube(s, steel(), [[-0.6, 0.42, 0.34], [-0.35, 0.6, 0.18], [-0.2, 0.74, 0.05]], 0.05); tube(s, steel(), [[0.62, 0.42, 0.25], [0.38, 0.6, 0.12], [0.2, 0.74, 0.02]], 0.05); tube(s, steel(), [[0, 1, 0], [0.04, 1.2, -0.03], [0.1, 1.5, -0.1]], 0.05); }, P],
  survey: [(s) => { pad(s, "#ffffff", "#f6e1c9"); survey(s, -0.05, 0.2, 0, 1.05, [-0.1, 0.2, 0]); }, P],
  rocket: [(s) => { pad(s, "#ffffff", "#ffd6ec"); rocket(s, 0, 0.42, 0, 1.05, [0, 0.3, 0.12]); for (const [x, z] of [[-0.6, 0.5], [0.55, 0.6], [-0.2, -0.65]]) ball(s, "#ffffff", x, 0.3, z, 0.16, [1.3, 0.8, 1]); }, P],
  team: [(s) => { pad(s, "#ffffff", "#cfdcf2"); pawn(s, shiny(C.purple), -0.68, -0.3, 0.95, "#e9b994", 0.2); pawn(s, shiny(C.pink), 0.68, -0.3, 0.95, "#ffe1c9", 0.2); pawn(s, shiny(C.blue), 0, 0.3, 1.25, "#ffd9bd", 0.2); }, P],
  bell: [(s) => { pad(s, "#ffffff", "#ffe6b0"); const g = group(s, 0, 0.45, 0, [0, 0, -0.14]); const pts = [[0, 1.25], [0.12, 1.24], [0.34, 1.12], [0.46, 0.85], [0.5, 0.45], [0.62, 0.22], [0.74, 0.1], [0.72, 0.02], [0, 0.02]].map(([a, b]) => new T.Vector2(a, b)); put(g, new T.LatheGeometry(new T.SplineCurve(pts).getPoints(60).reverse(), 72), mat("#ffb02e", { rough: 0.22, coat: 1, side: T.DoubleSide })); ball(g, shiny("#e07a10"), 0, -0.02, 0, 0.17); ball(g, shiny("#ffb02e"), 0, 1.3, 0, 0.12); ball(s, shiny("#f0435c"), 0.6, 1.56, 0.4, 0.2); }, P],
  time: [(s) => { pad(s, "#ffffff", "#ffdcb8"); const g = group(s, 0, 1.02, 0, [0, 0.18, 0]); cyl(g, shiny("#ff7a2f"), 0, 0, -0.14, 0.8, 0.28, 0.08, 0.8, [PI / 2, 0, 0]); cyl(g, "#ffffff", 0, 0, 0.1, 0.65, 0.07, 0.03, 0.65, [PI / 2, 0, 0]); box(g, "#22306b", 0, 0, 0.2, 0.08, 0.44, 0.05, 0.03); box(g, "#22306b", 0.15, -0.04, 0.2, 0.34, 0.08, 0.05, 0.03); ball(g, shiny("#ff7a2f"), 0, 0, 0.21, 0.08); cyl(g, steel(), 0, 0.82, 0, 0.11, 0.14, 0.03); for (const x of [-1, 1]) ball(g, shiny("#ffb02e"), x * 0.52, 0.72, 0, 0.18); }, P],
  trophy: [(s) => { pad(s, "#ffffff", "#ffe6b0"); box(s, shiny(C.navy), 0, 0.2, 0, 0.8, 0.3, 0.8, 0.07); const pts = [[0, 0], [0.32, 0], [0.3, 0.06], [0.1, 0.16], [0.09, 0.38], [0.3, 0.52], [0.5, 0.8], [0.56, 1.2], [0.5, 1.2], [0.42, 0.82], [0, 0.62]].map(([a, b]) => new T.Vector2(a, b)); put(s, new T.LatheGeometry(new T.CatmullRomCurve3(pts.map((v) => new T.Vector3(v.x, v.y, 0)), false, "catmullrom", 0.2).getPoints(80).map((v) => new T.Vector2(Math.max(0, v.x), v.y)), 72), mat("#f6c65b", { metal: 0.85, rough: 0.2, side: T.DoubleSide }), 0, 0.5, 0); for (const x of [-1, 1]) ring(s, gold(), x * 0.58, 1.38, 0, 0.23, 0.045, [0, 0, 0]); }, P],
  database: [(s) => { pad(s, "#ffffff", "#c8d8ff"); for (let i = 0; i < 3; i++) { cyl(s, shiny([C.violet, C.blue, C.cyan][i]), -0.05, 0.2 + i * 0.5, 0, 0.78, 0.44, 0.1); ball(s, glow("#d9fff0", 0.9), 0.32, 0.42 + i * 0.5, 0.71, 0.045); ball(s, glow("#ffe08a", 0.9), 0.47, 0.42 + i * 0.5, 0.62, 0.045); } }, P],
  mail: [(s) => { pad(s, "#ffffff", "#ffd9d0"); const g = group(s, 0, 0.98, 0, [-0.12, 0.18, 0]); box(g, "#ffffff", 0, -0.55, 0, 1.6, 1.08, 0.2, 0.09); slab(g, shiny("#ff6b57"), [[-0.72, 0.42], [0.72, 0.42], [0, -0.16]], 0.05, 0.05, 0, 0, 0.13); ball(g, shiny("#ffb02e"), 0.76, 0.5, 0.14, 0.2); }, P],
  empty: [(s) => { pad(s, "#ffffff", "#d9def5"); const m = "#e9b98a", n = "#d39a66"; box(s, n, 0, 0.2, 0, 1.3, 0.06, 1, 0.02); box(s, m, 0, 0.2, 0.5, 1.3, 0.78, 0.06, 0.02); box(s, n, 0, 0.2, -0.5, 1.3, 0.78, 0.06, 0.02); box(s, m, -0.63, 0.2, 0, 0.06, 0.78, 1, 0.02); box(s, m, 0.63, 0.2, 0, 0.06, 0.78, 1, 0.02); box(s, m, 0, 0.93, 0.72, 1.28, 0.05, 0.46, 0.02, [0.5, 0, 0]); box(s, m, 0.86, 0.9, 0, 0.46, 0.05, 0.98, 0.02, [0, 0, -0.5]); box(s, m, -0.86, 0.9, 0, 0.46, 0.05, 0.98, 0.02, [0, 0, 0.5]); ball(s, shiny(C.violet), 0.05, 1.42, 0, 0.2); ball(s, shiny("#ffb02e"), -0.34, 1.72, 0.05, 0.11); ball(s, shiny(C.pink), 0.42, 1.78, -0.05, 0.13); }, P],
  import: [(s) => { pad(s, "#ffffff", "#c2edde"); box(s, shiny("#1f74e8"), 0, 0.2, 0.05, 1.7, 0.5, 1.05, 0.12); box(s, "#0f3f86", 0, 0.62, 0.05, 1.42, 0.1, 0.8, 0.04); sheet(s, -0.3, 0.55, -0.12, 0.72, 0.8, { head: "#17a673", ink: "#bfe9d9", rot: [-0.12, 0.1, 0], lines: 3 }); arrow(s, shiny("#17b07a"), 0.3, 1.42, 0.12, 0.98, [0, 0.12, PI]); }, P],
};
