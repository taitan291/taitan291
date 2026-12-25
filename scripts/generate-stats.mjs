#!/usr/bin/env node
// Generate the terminal image for the GitHub profile README.
//
// Output (in the directory given as the first argument, default "generated"):
//   terminal.svg  - an animated terminal with a profile and the top languages
//
// Environment variables:
//   GITHUB_TOKEN       (required) token used for the GitHub API
//   GITHUB_USER        (required) user whose repositories are counted
//   INCLUDE_PRIVATE    "true" to include private repositories (needs a PAT)
//   EXCLUDE_LANGUAGES  comma separated language names to ignore
//   EXCLUDE_REPOS      comma separated repository names to ignore
//   TOP_N              number of languages to show before "Other" (default 8)
//
// Percentages use the same per-language byte counts as GitHub's language bar
// (REST: GET /repos/{owner}/{repo}/languages, computed by Linguist).

import { readFileSync, realpathSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";

const API = "https://api.github.com";
export function parseList(value) {
  return (value ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------- GitHub API

async function api(path, token) {
  const res = await fetch(`${API}${path}`, {
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "profile-language-stats",
    },
  });
  if (!res.ok) {
    const err = new Error(`GET ${path} -> ${res.status} ${res.statusText}`);
    err.status = res.status;
    throw err;
  }
  return res.json();
}

async function paginate(path, token) {
  const items = [];
  const sep = path.includes("?") ? "&" : "?";
  for (let page = 1; ; page++) {
    const batch = await api(`${path}${sep}per_page=100&page=${page}`, token);
    items.push(...batch);
    if (batch.length < 100) break;
  }
  return items;
}

async function mapLimit(items, limit, fn) {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

export async function collectLanguages({
  user,
  token,
  includePrivate = false,
  excludeRepos = [],
  log = () => {},
}) {
  // /user/repos works only with a user token (PAT) and includes private repos.
  // /users/{user}/repos works with any token but returns public repos only.
  const path = includePrivate
    ? "/user/repos?affiliation=owner&visibility=all"
    : `/users/${encodeURIComponent(user)}/repos?type=owner`;
  const skip = new Set(excludeRepos.map((r) => r.toLowerCase()));

  const repos = (await paginate(path, token)).filter(
    (r) =>
      r.owner.login.toLowerCase() === user.toLowerCase() &&
      !r.fork &&
      !skip.has(r.name.toLowerCase()),
  );
  log(`Counting ${repos.length} repositories (forks excluded)`);

  const perRepo = await mapLimit(repos, 8, async (repo) => {
    try {
      return await api(`/repos/${repo.full_name}/languages`, token);
    } catch (e) {
      // Empty or inaccessible repositories are skipped; anything else
      // (rate limit, auth failure, ...) should fail the run loudly.
      if (e.status === 404 || e.status === 409) return {};
      throw e;
    }
  });

  const totals = new Map();
  for (const langs of perRepo) {
    for (const [name, bytes] of Object.entries(langs)) {
      totals.set(name, (totals.get(name) ?? 0) + bytes);
    }
  }
  return { totals, repoCount: repos.length };
}

// ------------------------------------------------------------- aggregation

export function summarize(totals, { exclude = [], top = 8 } = {}) {
  const skip = new Set(exclude.map((l) => l.toLowerCase()));
  const entries = [...totals]
    .filter(([name]) => !skip.has(name.toLowerCase()))
    .sort((a, b) => b[1] - a[1]);
  const total = entries.reduce((sum, [, bytes]) => sum + bytes, 0);
  if (total === 0) return { total: 0, items: [] };

  const toItem = ([name, bytes]) => ({
    name,
    bytes,
    percent: (bytes / total) * 100,
  });

  const items = entries.slice(0, top).map(toItem);
  const rest = entries.slice(top);
  if (rest.length > 0) {
    const bytes = rest.reduce((sum, [, b]) => sum + b, 0);
    items.push({
      name: "Other",
      bytes,
      percent: (bytes / total) * 100,
    });
  }
  return { total, items };
}

// --------------------------------------------------------------- rendering

const esc = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");

const fmt = (p) => `${p.toFixed(1)}%`;

// Letter outlines, made by build-glyphs.py. Every letter has the same width.
const GLYPHS = JSON.parse(
  readFileSync(new URL("./glyphs.json", import.meta.url), "utf8"),
);
const FONT_SIZE = 17;
const CHAR_W = (GLYPHS.advance / 1000) * FONT_SIZE;

// Catppuccin Mocha. Languages take BAR_COLORS in order of rank.
const COLOR = {
  bg: "#1e1e2e",
  text: "#cdd6f4",
  dim: "#9399b2",
  green: "#a6e3a1",
  blue: "#89b4fa",
  pink: "#f067a6",
};
const BAR_COLORS = [
  "#fab387",
  "#89b4fa",
  "#f38ba8",
  "#94e2d5",
  "#cba6f7",
  "#a6e3a1",
  "#f9e2af",
  "#f5c2e7",
];
const OTHER_COLOR = "#585b70";

// Traced from the hand-drawn icon.
const PLANET =
  "M75 125C74 95 98 67 130 67C170 67 215 92 226 125C236 155 236 180 222 202C210 220 180 224 146 214C110 203 76 165 75 125Z";
const RING =
  "M76 125C62 129 58 149 68 161C80 176 110 184 150 184C185 184 215 181 232 177C262 169 282 156 280 142C277 127 250 122 222 127";

const PROFILE = [
  ["wm", "hyprland"],
  ["editor", "neovim, emacs"],
  ["shell", "zsh"],
  ["input", "skk"],
];
const MAX_NAME_LENGTH = 12; // characters that fit in a legend column

function drawText(x, y, string, color, weight = "regular") {
  const scale = FONT_SIZE / 1000;
  const paths = [...string]
    .map((char, i) =>
      char === " "
        ? ""
        : `<path transform="translate(${((i * CHAR_W) / scale).toFixed(0)})" d="${GLYPHS[weight][char] ?? GLYPHS[weight]["?"]}"/>`,
    )
    .join("");
  return `<g fill="${color}" transform="translate(${x.toFixed(1)} ${y}) scale(${scale})">${paths}</g>`;
}

const shorten = (name) =>
  name.length > MAX_NAME_LENGTH
    ? `${name.slice(0, MAX_NAME_LENGTH - 1).trimEnd()}~`
    : name;

export function renderSvg({ items }) {
  const W = 620;
  const LEFT = 28;
  const INNER_W = W - LEFT * 2;
  const TYPED_X = LEFT + CHAR_W * 2;
  const LINE_H = 28;
  const INFO_X = 288;
  const VALUE_X = INFO_X + CHAR_W * 8;
  const INFO_Y = 84;
  const LANGS_Y = 258;
  const BAR_Y = LANGS_Y + 20;
  const LEGEND_Y = BAR_Y + 42;
  const COLS = 3;
  const COL_GAP = 24;
  const COL_W = (INNER_W - COL_GAP * (COLS - 1)) / COLS;

  const legendRows = Math.max(1, Math.ceil(items.length / COLS));
  const PROMPT_Y = LEGEND_Y + (legendRows - 1) * LINE_H + 42;
  const H = PROMPT_Y + 26;

  // Timeline in seconds.
  const KEY_TIME = 0.09;
  const TYPE_1 = 0.8;
  const OUT_1 = TYPE_1 + "fastfetch".length * KEY_TIME + 0.35;
  const TYPE_2 = OUT_1 + 2.2;
  const OUT_2 = TYPE_2 + "langs".length * KEY_TIME + 0.35;
  const END = OUT_2 + 1.1;

  const show = (delay, content) =>
    `<g class="show" style="animation-delay:${delay.toFixed(2)}s">${content}</g>`;
  const cursor = (y) =>
    `<rect x="${TYPED_X.toFixed(1)}" y="${y - 16}" width="${CHAR_W.toFixed(1)}" height="21" fill="${COLOR.text}"/>`;
  const prompt = (y) =>
    `<path d="M${LEFT + 1} ${y - 12}l5.5 6.5l-5.5 6.5" fill="none" stroke="${COLOR.green}" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>`;

  // A prompt whose command is typed letter by letter from `start`. The cursor
  // is there from `appear` and goes away when the output starts at `end`.
  const typed = (command, y, appear, start, end) => {
    const letters = [...command].map((char, i) =>
      show(
        start + (i + 1) * KEY_TIME,
        drawText(TYPED_X + i * CHAR_W, y, char, COLOR.text),
      ),
    );
    const n = command.length;
    const move = `move-${command} ${(n * KEY_TIME).toFixed(2)}s steps(${n}) ${start.toFixed(2)}s both`;
    const visible = `visible ${(end - appear).toFixed(2)}s step-end ${appear.toFixed(2)}s`;
    return `<style>@keyframes move-${command} { from { transform: none; } to { transform: translateX(${(n * CHAR_W).toFixed(1)}px); } }</style>
  ${show(appear, prompt(y))}
  ${letters.join("\n  ")}
  <g opacity="0" style="animation:${move},${visible}">${cursor(y)}</g>`;
  };

  const info = [
    drawText(INFO_X, INFO_Y, "taitan", COLOR.pink, "bold") +
      drawText(INFO_X + CHAR_W * 6, INFO_Y, "@", COLOR.dim) +
      drawText(INFO_X + CHAR_W * 7, INFO_Y, "nixos", COLOR.pink, "bold"),
    ...PROFILE.map(
      ([key, value], i) =>
        drawText(INFO_X, INFO_Y + (i + 1) * LINE_H, key, COLOR.blue, "bold") +
        drawText(VALUE_X, INFO_Y + (i + 1) * LINE_H, value, COLOR.text),
    ),
  ]
    .map((line, i) => show(OUT_1 + i * 0.12, line))
    .join("\n  ");

  const colorOf = (item, i) =>
    item.name === "Other" ? OTHER_COLOR : BAR_COLORS[i % BAR_COLORS.length];
  let x = LEFT;
  const segments = items
    .map((item, i) => {
      const w = (item.percent / 100) * INNER_W;
      const rect = `<rect x="${x.toFixed(2)}" y="${BAR_Y}" width="${w.toFixed(2)}" height="12" fill="${colorOf(item, i)}"/>`;
      x += w;
      return rect;
    })
    .join("");
  const legend = items
    .map((item, i) => {
      const lx = LEFT + (i % COLS) * (COL_W + COL_GAP);
      const ly = LEGEND_Y + Math.floor(i / COLS) * LINE_H;
      const percent = fmt(item.percent);
      return show(
        OUT_2 + 0.3 + i * 0.06,
        `<rect x="${lx.toFixed(1)}" y="${ly - 11}" width="10" height="10" fill="${colorOf(item, i)}"/>` +
          drawText(lx + CHAR_W * 2, ly, shorten(item.name), COLOR.text) +
          drawText(
            lx + COL_W - percent.length * CHAR_W,
            ly,
            percent,
            COLOR.dim,
          ),
      );
    })
    .join("\n  ");
  const langs =
    items.length === 0
      ? show(OUT_2, drawText(LEFT, LEGEND_Y - 14, "no data", COLOR.dim))
      : `<g class="grow" style="transform-origin:${LEFT}px 0;animation-delay:${OUT_2.toFixed(2)}s">${segments}</g>
  ${legend}`;

  const label = [
    "taitan@nixos",
    ...PROFILE.map(([key, value]) => `${key}: ${value}`),
    `langs: ${items.map((i) => `${i.name} ${fmt(i.percent)}`).join(", ")}`,
  ].join(" / ");

  // Without animation (reduced motion) the image shows the finished screen.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-labelledby="title">
  <title id="title">${esc(label)}</title>
  <style>
    .show { animation: show 0.01s both; }
    .grow { animation: grow 0.8s cubic-bezier(0.2, 0.7, 0.2, 1) both; }
    .draw { stroke-dasharray: 1; animation: draw 1.1s ease-in-out ${OUT_1.toFixed(2)}s both; }
    .ring { animation-delay: ${(OUT_1 + 0.8).toFixed(2)}s; }
    .blink { animation: blink 1.1s step-end infinite; }
    .moon { offset-path: path("${RING}"); offset-distance: 62%; animation: orbit 7s ease-in-out ${END.toFixed(2)}s infinite both; }
    @keyframes show { from { opacity: 0; } }
    @keyframes grow { from { transform: scaleX(0); } }
    @keyframes draw { from { stroke-dashoffset: 1; opacity: 0; } 1% { opacity: 1; } to { stroke-dashoffset: 0; } }
    @keyframes visible { from { opacity: 1; } to { opacity: 0; } }
    @keyframes blink { 50% { opacity: 0; } }
    @keyframes orbit { 0% { offset-distance: 0%; opacity: 0; } 8%, 72% { opacity: 1; } 80%, 100% { offset-distance: 100%; opacity: 0; } }
    @media (prefers-reduced-motion: reduce) { * { animation: none !important; } }
  </style>
  <rect width="${W}" height="${H}" rx="12" fill="${COLOR.bg}"/>
  ${typed("fastfetch", 41, 0, TYPE_1, OUT_1)}
  <g transform="translate(-17 9) scale(0.9)" fill="none" stroke="${COLOR.text}" stroke-width="4" stroke-linecap="round" stroke-linejoin="round">
    <path class="draw" pathLength="1" d="${PLANET}"/>
    <path class="draw ring" pathLength="1" d="${RING}"/>
    <circle class="moon" r="7" fill="${COLOR.pink}" stroke="none"/>
  </g>
  ${info}
  ${typed("langs", LANGS_Y, OUT_1 + 1.0, TYPE_2, OUT_2)}
  ${langs}
  ${show(END, prompt(PROMPT_Y) + `<g class="blink">${cursor(PROMPT_Y)}</g>`)}
</svg>
`;
}

// -------------------------------------------------------------------- main

async function main() {
  const outDir = process.argv[2] ?? "generated";
  const token = process.env.GITHUB_TOKEN;
  const user = process.env.GITHUB_USER;
  if (!token || !user) {
    throw new Error("GITHUB_TOKEN and GITHUB_USER must be set");
  }

  const { totals } = await collectLanguages({
    user,
    token,
    includePrivate: process.env.INCLUDE_PRIVATE === "true",
    excludeRepos: parseList(process.env.EXCLUDE_REPOS),
    log: (m) => console.log(m),
  });

  const stats = summarize(totals, {
    exclude: parseList(process.env.EXCLUDE_LANGUAGES),
    top: Number(process.env.TOP_N) || 8,
  });

  await mkdir(outDir, { recursive: true });
  await writeFile(`${outDir}/terminal.svg`, renderSvg(stats));

  for (const item of stats.items) console.log(`${item.name}: ${fmt(item.percent)}`);
}

// Run only when executed directly (not when imported, e.g. by tests).
// realpath: Node resolves symlinks in import.meta.url but not in argv[1].
const isDirectRun =
  process.argv[1] &&
  import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;

if (isDirectRun) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
