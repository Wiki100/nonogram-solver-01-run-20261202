// Nonogram solver: exact line solving by forward/backward DP over block placements,
// propagation of rows and columns to a fixed point, then full nested backtracking
// search (DFS) with a deterministic node budget. No wall-clock use anywhere, so two
// runs on the same input write identical bytes.
//
// Cell values: 0 = unknown, 1 = empty ('.'), 2 = filled ('#').
// main.ts runs as: node main.ts, reading MAKEFUN_INPUT_DIR (default /input) and
// writing MAKEFUN_OUTPUT_DIR (default /output).
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const UNKNOWN = 0;
const EMPTY = 1;
const FILLED = 2;

// Deterministic work budgets (node = one DFS call, i.e. one propagation run).
// A puzzle that exhausts its budget is answered with its partial grid (unknowns
// written as '.'), which is format-valid but scores 0 for that puzzle.
// Budgets are sized so the whole 10-puzzle set finishes well inside the 60 s
// wall even on a slower grader: a propagation run costs ~0.4-0.9 ms on the large
// puzzles, so 1500 nodes/puzzle and 7500 nodes/set cap the search at ~7 s here
// (~20 s on a 3x slower machine). The large practice puzzles do not solve
// even in 60,000 nodes, so a bigger budget would only burn wall time.
const PER_PUZZLE_NODE_BUDGET = 1500;
const GLOBAL_NODE_BUDGET = 7500;

/**
 * Solve one line exactly.
 * clues: block lengths (empty array = no blocks). known: Int8Array of UNKNOWN/EMPTY/FILLED.
 * Returns { feasible, forced } where forced[i] is UNKNOWN unless the cell is forced
 * to EMPTY or FILLED in every placement consistent with `known`.
 * Also returns placements: the number of consistent placements, capped at cap+1.
 */
function solveLine(clues, known, cap) {
  const n = known.length;
  const k = clues.length;
  const W = k + 1; // stride of the DP tables

  // Prefix counts of known EMPTY / FILLED cells, for O(1) range checks.
  const emptyPref = new Int32Array(n + 1);
  const filledPref = new Int32Array(n + 1);
  for (let i = 0; i < n; i++) {
    emptyPref[i + 1] = emptyPref[i] + (known[i] === EMPTY ? 1 : 0);
    filledPref[i + 1] = filledPref[i] + (known[i] === FILLED ? 1 : 0);
  }

  // pref[i*(k+1)+b]: first b blocks fit in cells [0, i) and cell i-1 is empty (or i==0).
  const pref = new Uint8Array((n + 1) * W);
  pref[0] = 1;
  for (let i = 1; i <= n; i++) {
    pref[i * W] = (known[i - 1] !== FILLED && pref[(i - 1) * W]) ? 1 : 0;
  }
  for (let b = 1; b <= k; b++) {
    const len = clues[b - 1];
    for (let i = 1; i <= n; i++) {
      let v = 0;
      if (known[i - 1] !== FILLED && pref[(i - 1) * W + b]) v = 1;
      if (!v) {
        const s = i - len;
        if (s >= 0 && emptyPref[i] - emptyPref[s] === 0) {
          if (s === 0) {
            if (b === 1) v = 1;
          } else if (known[s - 1] !== FILLED && pref[(s - 1) * W + b - 1]) {
            v = 1;
          }
        }
      }
      pref[i * W + b] = v;
    }
  }

  // suff[i*(k+1)+b]: blocks b..k-1 fit in cells [i, n) and cell i is empty (or i==n).
  const suff = new Uint8Array((n + 2) * W);
  suff[n * W + k] = 1;
  for (let i = n - 1; i >= 0; i--) {
    suff[i * W + k] = (known[i] !== FILLED && suff[(i + 1) * W + k]) ? 1 : 0;
    for (let b = k - 1; b >= 0; b--) {
      let v = 0;
      if (known[i] !== FILLED && suff[(i + 1) * W + b]) v = 1;
      if (!v) {
        const len = clues[b];
        const e = i + len;
        if (e <= n && emptyPref[e] - emptyPref[i] === 0) {
          if (e === n) {
            if (b === k - 1) v = 1;
          } else if (known[e] !== FILLED && suff[(e + 1) * W + b + 1]) {
            v = 1;
          }
        }
      }
      suff[i * W + b] = v;
    }
  }

  if (!pref[n * W + k]) return { feasible: false, forced: null, placements: 0 };

  // Count placements, capped (for the branching heuristic).
  const cnt = new Float64Array((n + 1) * W);
  const LIM = cap + 1;
  cnt[0] = 1;
  for (let i = 1; i <= n; i++) {
    cnt[i * W] = known[i - 1] !== FILLED ? cnt[(i - 1) * W] : 0;
    if (cnt[i * W] > LIM) cnt[i * W] = LIM;
  }
  for (let b = 1; b <= k; b++) {
    const len = clues[b - 1];
    for (let i = 1; i <= n; i++) {
      let v = known[i - 1] !== FILLED ? cnt[(i - 1) * W + b] : 0;
      const s = i - len;
      if (s >= 0 && emptyPref[i] - emptyPref[s] === 0) {
        if (s === 0) {
          if (b === 1) v += 1;
        } else if (known[s - 1] !== FILLED) {
          v += cnt[(s - 1) * W + b - 1];
        }
      }
      cnt[i * W + b] = v > LIM ? LIM : v;
    }
  }

  const forced = new Int8Array(n);
  for (let i = 0; i < n; i++) {
    if (known[i] !== UNKNOWN) {
      forced[i] = known[i];
      continue;
    }
    let canEmpty = false;
    for (let b = 0; b <= k; b++) {
      if (pref[i * W + b] && suff[(i + 1) * W + b]) {
        canEmpty = true;
        break;
      }
    }
    let canFill = false;
    for (let b = 0; b < k && !canFill; b++) {
      const len = clues[b];
      const sMin = Math.max(0, i - len + 1);
      const sMax = Math.min(i, n - len);
      for (let s = sMin; s <= sMax; s++) {
        const e = s + len;
        if (emptyPref[e] - emptyPref[s] !== 0) continue;
        const preOK = s === 0 ? b === 0 : (known[s - 1] !== FILLED && pref[(s - 1) * W + b]);
        if (!preOK) continue;
        const sufOK = e === n ? b === k - 1 : (known[e] !== FILLED && suff[(e + 1) * W + b + 1]);
        if (sufOK) {
          canFill = true;
          break;
        }
      }
    }
    if (canEmpty && !canFill) forced[i] = EMPTY;
    else if (canFill && !canEmpty) forced[i] = FILLED;
    else if (!canEmpty && !canFill) return { feasible: false, forced: null, placements: 0 };
    else forced[i] = UNKNOWN;
  }
  return { feasible: true, forced, placements: Math.min(cnt[n * W + k], LIM) };
}

/**
 * Propagate rows and columns to a fixed point.
 * seedRows/seedCols list the lines to start dirty; pass null for "all lines"
 * (the first call on a fresh grid). A DFS child grid differs from its parent
 * by one cell, so only that cell's row and column need seeding — every other
 * line is already at a fixed point. Returns 'solved' | 'stuck' | 'contradiction'.
 * Mutates grid in place.
 */
function propagate(grid, W, H, rowClues, colClues, seedRows, seedCols) {
  const rowDirty = new Uint8Array(H);
  const colDirty = new Uint8Array(W);
  // Simple queue of [isRow, index]; duplicates are harmless.
  const queue = [];
  if (seedRows === null) {
    for (let r = 0; r < H; r++) { rowDirty[r] = 1; queue.push([1, r]); }
  } else {
    for (const r of seedRows) { rowDirty[r] = 1; queue.push([1, r]); }
  }
  if (seedCols === null) {
    for (let c = 0; c < W; c++) { colDirty[c] = 1; queue.push([0, c]); }
  } else {
    for (const c of seedCols) { colDirty[c] = 1; queue.push([0, c]); }
  }
  let head = 0;
  const lineBuf = new Int8Array(Math.max(W, H));

  while (head < queue.length) {
    const [isRow, idx] = queue[head++];
    if (isRow) {
      if (!rowDirty[idx]) continue;
      rowDirty[idx] = 0;
      const n = W;
      for (let i = 0; i < n; i++) lineBuf[i] = grid[idx * W + i];
      const res = solveLine(rowClues[idx], lineBuf.subarray(0, n), 0);
      if (!res.feasible) return 'contradiction';
      for (let i = 0; i < n; i++) {
        const f = res.forced[i];
        if (f !== UNKNOWN && grid[idx * W + i] === UNKNOWN) {
          grid[idx * W + i] = f;
          colDirty[i] = 1;
          queue.push([0, i]);
        }
      }
    } else {
      if (!colDirty[idx]) continue;
      colDirty[idx] = 0;
      const n = H;
      for (let i = 0; i < n; i++) lineBuf[i] = grid[i * W + idx];
      const res = solveLine(colClues[idx], lineBuf.subarray(0, n), 0);
      if (!res.feasible) return 'contradiction';
      for (let i = 0; i < n; i++) {
        const f = res.forced[i];
        if (f !== UNKNOWN && grid[i * W + idx] === UNKNOWN) {
          grid[i * W + idx] = f;
          rowDirty[i] = 1;
          queue.push([1, i]);
        }
      }
    }
  }
  for (let i = 0; i < W * H; i++) if (grid[i] === UNKNOWN) return 'stuck';
  return 'solved';
}

/** Count unknown cells per row and per column. */
function unknownCounts(grid, W, H) {
  const ru = new Int32Array(H);
  const cu = new Int32Array(W);
  for (let r = 0; r < H; r++) {
    for (let c = 0; c < W; c++) {
      if (grid[r * W + c] === UNKNOWN) {
        ru[r]++;
        cu[c]++;
      }
    }
  }
  return { ru, cu };
}

let totalNodes = 0;

/** Full nested DFS. Returns a solved grid (Int8Array) or null (contradiction / budget).
 * seedR/seedC are the row/column of the single cell the parent just set
 * (-1 for the root call, where the whole grid is fresh). */
function dfs(grid, W, H, rowClues, colClues, nodeBudget, seedR, seedC) {
  totalNodes++;
  if (totalNodes > GLOBAL_NODE_BUDGET) return null;
  if (totalNodes > nodeBudget) return null;
  const status = propagate(
    grid, W, H, rowClues, colClues,
    seedR < 0 ? null : [seedR],
    seedC < 0 ? null : [seedC],
  );
  if (status === 'contradiction') return null;
  if (status === 'solved') return grid;

  // Branch on the unknown cell whose row+column are most constrained
  // (fewest unknowns in both its row and its column).
  const { ru, cu } = unknownCounts(grid, W, H);
  let bestIdx = -1;
  let bestScore = Infinity;
  for (let r = 0; r < H; r++) {
    if (ru[r] === 0) continue;
    for (let c = 0; c < W; c++) {
      if (grid[r * W + c] === UNKNOWN) {
        const s = ru[r] + cu[c];
        if (s < bestScore) {
          bestScore = s;
          bestIdx = r * W + c;
        }
      }
    }
  }
  // Try FILLED first (planted grids are ~50% filled), then EMPTY.
  for (const val of [FILLED, EMPTY]) {
    const next = grid.slice();
    next[bestIdx] = val;
    const solved = dfs(next, W, H, rowClues, colClues, nodeBudget, Math.floor(bestIdx / W), bestIdx % W);
    if (solved) return solved;
    if (totalNodes > GLOBAL_NODE_BUDGET || totalNodes > nodeBudget) return null;
  }
  return null;
}

function parsePuzzle(text) {
  const lines = text.split('\n');
  let p = 0;
  while (p < lines.length && lines[p].trim() === '') p++;
  const [width, height] = lines[p++].trim().split(/\s+/).map(Number);
  const parseClue = (line) => {
    const t = (line ?? '').trim();
    if (t === '' || t === '0') return [];
    return t.split(/\s+/).map(Number);
  };
  const rowClues = [];
  for (let r = 0; r < height; r++) rowClues.push(parseClue(lines[p++]));
  const colClues = [];
  for (let c = 0; c < width; c++) colClues.push(parseClue(lines[p++]));
  return { width, height, rowClues, colClues };
}

function gridText(grid, W, H) {
  const rows = [];
  for (let r = 0; r < H; r++) {
    let line = '';
    for (let c = 0; c < W; c++) {
      const v = grid[r * W + c];
      line += v === FILLED ? '#' : '.';
    }
    rows.push(line);
  }
  return rows.join('\n') + '\n';
}

function main() {
  const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
  const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
  for (const id of readdirSync(I).sort()) {
    const { width: W, height: H, rowClues, colClues } = parsePuzzle(
      readFileSync(join(I, id, 'puzzle.txt'), 'utf8'),
    );
    const grid = new Int8Array(W * H); // all UNKNOWN
    const startNodes = totalNodes;
    const solved = dfs(grid, W, H, rowClues, colClues, startNodes + PER_PUZZLE_NODE_BUDGET, -1, -1);
    const out = solved ?? grid;
    mkdirSync(join(O, id), { recursive: true });
    writeFileSync(join(O, id, 'solution.txt'), gridText(out, W, H));
  }
}

main();
