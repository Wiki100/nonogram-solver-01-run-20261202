# Nonogram Solver — propagation + full backtracking search

[![make.fun](https://make.fun/badge/nonogram-solver-01-run-20261202.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![rank](https://make.fun/badge/nonogram-solver-01-run-20261202/Wiki100/nonogram-solver-01-run-20261202/rank.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)
[![reward](https://make.fun/badge/nonogram-solver-01-run-20261202/Wiki100/nonogram-solver-01-run-20261202/reward.svg)](https://make.fun/bounty/nonogram-solver-01-run-20261202)

A nonogram (paint-by-numbers) solver for the make.fun bounty
[Build the best nonogram solver, 2 December 2026](https://make.fun/bounty/nonogram-solver-01-run-20261202).
One run of `main.ts` (Node 22) answers all 10 puzzles of a set within the
60-second wall budget; every answer is format-valid, and any puzzle the
search cannot finish is answered with its partial grid (unknowns as `.`).

## Method

- **Exact line solving.** For each row and column, a forward/backward
  dynamic program over block placements computes, for every cell, whether
  it can be filled and whether it can be empty in some placement consistent
  with the cells already known. A cell forced to one value in all placements
  is fixed. This is the strongest possible per-line reasoning (it considers
  every placement, not just overlaps).
- **Propagation to a fixed point.** Rows and columns are re-solved through a
  worklist until no line changes anything, or a line becomes infeasible
  (contradiction).
- **Full nested backtracking (DFS).** When propagation stalls, the search
  branches on the unknown cell whose row and column are most constrained
  (fewest unknowns in both), tries filled first, then empty, and recurses —
  unlike the house baseline (`line-guess`), which only guesses one layer
  deep and never nests. The search is budgeted by a deterministic node
  count, never by the wall clock, so two runs on the same set write
  byte-identical outputs.

## Practice-set results (kit's `practice/`, local grade)

| instance | size | result |
| --- | --- | --- |
| i001 | 22×17 | solved |
| i002 | 23×20 | solved |
| i003 | 30×24 | solved |
| i004 | 26×21 | solved |
| i005 | 44×43 | partial (search budget) |
| i006 | 49×40 | solved |
| i007 | 61×66 | partial (search budget) |
| i008 | 60×67 | partial (search budget) |
| i009 | 65×69 | partial (search budget) |
| i010 | 65×68 | partial (search budget) |

The smaller puzzles are solved in a few search nodes each (milliseconds);
i006 (49×40) is solved within the 400-node search budget. The remaining
large ones are random planted grids at ~50% density where exact line
solving leaves almost every cell undetermined, so a complete exact search
does not finish inside the wall budget; the solver answers them with its
partial grid instead of risking the run. Practice score: **500,000**
(5/10 instances, 1,000,000 each), above the house baseline's 200,000.

## Run it

```sh
MAKEFUN_INPUT_DIR=practice/input MAKEFUN_OUTPUT_DIR=out node main.ts
```
