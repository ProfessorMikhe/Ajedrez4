# AI module — 4-player chess

## Architecture

All files are **classic scripts** (IIFE pattern) that extend `window.ChessAI`.
They are loaded via `<script>` tags after `script.js` and can directly access
the game's global functions and variables (`board`, `eliminated`, `legalMovesFor`, etc.).

### Load order (in `index.html`)

```
script.js          ← game globals
ai/eval.js         ← ChessAI.evaluateBoard()
ai/engine.js       ← ChessAI core: getAllLegalMoves, _makeSimMove, getBestMove, getBestMoveAsync
ai/agents/random.js← ChessAI.agents.random()
ai/agents/greedy.js← ChessAI.agents.greedy()
ai/search/minimax.js ← ChessAI.search.paranoid()  (alpha-beta + iterative deepening)
```

### API

```js
// Synchronous (blocks UI — fine for level 0-1, acceptable for level 2 with timeLimit)
var move = ChessAI.getBestMove(color, { level: 0|1|2, maxDepth: 4, timeLimit: 2000 });
// move = { from: [r,c], to: [tr,tc] } or null

// Asynchronous (Web Worker — non-blocking, for heavier search)
ChessAI.getBestMoveAsync(color, { level: 2, maxDepth: 6, timeLimit: 5000 })
  .then(function(move) { /* apply move */ });
```

### Levels

| Level | Agent | Description |
|-------|-------|-------------|
| 0 | `agents/random.js` | Picks a random legal move |
| 1 | `agents/greedy.js` | 1-ply: picks the move with best material evaluation |
| 2+ | `search/minimax.js` | Paranoid alpha-beta with iterative deepening and time limit |

### Worker (`ai/worker.js`)

Self-contained classic Web Worker. Has its own copy of board geometry,
move generation, check detection, evaluation and search.
Created with `new Worker('ai/worker.js')` (no module flag).

Receives:
```js
{ board, color, eliminated, turnOrder, opts: { level, maxDepth, timeLimit } }
```
Returns:
```js
{ move: { from: [r,c], to: [tr,tc] } }   // or { error: "..." }
```

### Move format

```js
{ from: [row, col], to: [row, col] }
```

Compatible with `makeMove(from[0], from[1], to[0], to[1])` in `script.js`.

### Adding new agents

1. Create `ai/agents/myagent.js` as an IIFE.
2. Attach to `ChessAI.agents.myagent = function(color) { ... }`.
3. Use `ChessAI.getAllLegalMoves(color)`, `ChessAI._makeSimMove(move)`,
   `ChessAI._unmakeSimMove(undo)`, `ChessAI.evaluateBoard(board, color)`.
4. Add a `<script>` tag in `index.html` after `engine.js`.
