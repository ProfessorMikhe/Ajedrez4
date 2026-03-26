// tests/greedyDecisivo_playtest.js
// Small playtest harness to evaluate `greedyDecisivo` decisions under
// different weight configurations. Run with: `node tests/greedyDecisivo_playtest.js`

const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.resolve(__dirname, '..');
const workerPath = path.join(root, 'ai', 'worker.js');
const agentPath  = path.join(root, 'ai', 'agents', 'greedyDecisivo.js');

function loadWorkerContext() {
  const workerSrc = fs.readFileSync(workerPath, 'utf8');
  const sandbox = { console: console }; // keep console
  sandbox.self = sandbox; // self === global object inside worker

  // postMessage will capture outputs
  sandbox.lastMessages = [];
  sandbox.postMessage = function (m) { sandbox.lastMessages.push(m); };

  const context = vm.createContext(sandbox);

  // importScripts implementation for the simulated worker environment
  sandbox.importScripts = function () {
    for (var i = 0; i < arguments.length; i++) {
      var rel = arguments[i];
      var p = path.isAbsolute(rel) ? rel : path.join(root, rel);
      if (!fs.existsSync(p)) {
        throw new Error('Script not found: ' + p);
      }
      var code = fs.readFileSync(p, 'utf8');
      vm.runInContext(code, context, { filename: p });
    }
  };

  // Run worker.js inside the sandbox
  vm.runInContext(workerSrc, context, { filename: workerPath });
  return context;
}

function makeEmptyBoard() {
  const ROWS = 14, COLS = 14;
  const b = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
  return b;
}

function setPiece(board, r, c, type, color) {
  board[r][c] = { type: type, color: color, moved: false, promoted: false };
}

function prettyMove(m) {
  if (!m) return 'null';
  return `[${m.from[0]},${m.from[1]}] -> [${m.to[0]},${m.to[1]}]`;
}

function runScenario(ctx, scenario, cfgOverrides, label) {
  // init agent(s)
  ctx.lastMessages = [];
  ctx.self.onmessage({ data: { type: 'init', agentScripts: ['ai/agents/greedyDecisivo.js'] } });

  // prepare compute message
  const msg = {
    board: scenario.board,
    eliminated: scenario.eliminated || {},
    turnOrder: scenario.turnOrder || ["yellow","green","red","blue"],
    color: scenario.color,
    scores: scenario.scores || {},
    opts: { agent: 'greedyDecisivo', greedyDecisivoConfig: cfgOverrides || {} }
  };

  ctx.lastMessages = [];
  ctx.self.onmessage({ data: msg });
  const out = ctx.lastMessages.slice();
  return out;
}

function buildScenario() {
  const board = makeEmptyBoard();
  // Place kings (to avoid missing-king edgecases)
  setPiece(board, 0, 0, 'k', 'yellow');
  setPiece(board, 0, 13, 'k', 'green');
  setPiece(board, 13, 13, 'k', 'red');
  setPiece(board, 13, 0, 'k', 'blue');

  // Setup tactical situation:
  // Yellow rook at 6,6 can capture green pawn at 6,7.
  // If it captures, red queen at 7,7 may be able to capture it later.
  setPiece(board, 6, 6, 'r', 'yellow');
  setPiece(board, 6, 7, 'p', 'green');
  setPiece(board, 7, 7, 'q', 'red');

  // Ensure no other interfering pieces.
  return board;
}

function main() {
  const ctx = loadWorkerContext();
  const board = buildScenario();

  const scenario = {
    board: board,
    eliminated: {},
    turnOrder: ["yellow","green","red","blue"],
    color: 'yellow',
    scores: { yellow: 2, green: 8, red: 5, blue: 4 }
  };

  console.log('Scenario: material advantage for yellow but not top scorer (scores)', scenario.scores);

  // Default config (as coded in agent)
  var outDefault = runScenario(ctx, scenario, null, 'default');
  console.log('Default config -> worker.postMessage outputs:', outDefault);
  if (outDefault[0] && outDefault[0].move) console.log('Move:', prettyMove(outDefault[0].move));

  // Aggressive stronger (increase cap weight)
  var aggressiveCfg = { aggressive: { capWeight: 10, checkWeight: 8 } };
  var outAgg = runScenario(ctx, scenario, aggressiveCfg, 'aggressive+');
  console.log('\nAggressive override -> outputs:', outAgg);
  if (outAgg[0] && outAgg[0].move) console.log('Move:', prettyMove(outAgg[0].move));

  // Defensive stronger (increase vulnerability penalty)
  var defensiveCfg = { defensive: { vulnerabilityPenalty: 100, materialBonus: 0.01 } };
  var outDef = runScenario(ctx, scenario, defensiveCfg, 'defensive+');
  console.log('\nDefensive override -> outputs:', outDef);
  if (outDef[0] && outDef[0].move) console.log('Move:', prettyMove(outDef[0].move));
}

main();
