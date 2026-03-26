/* ai/worker.js — Web Worker for 4-player chess AI.
   Contains its own board infrastructure (move generation, evaluation, search).
   Agents are loaded dynamically via importScripts — NO per-agent edits needed.
   Created with:  new Worker('ai/worker.js')    (classic worker) */
(function () {
  "use strict";

  /* ═══════════════  CONSTANTS  ═══════════════ */
  var ROWS = 14, COLS = 14;

  // Per-request state (set from incoming messages)
  var _board = null;
  var _eliminated = {};
  var _turnOrder = ["yellow", "green", "red", "blue"];
  var _scores = {};

  /* ═══════════════  BOARD GEOMETRY  ═══════════════ */
  function isPlayable(r, c) {
    if (r >= 3 && r <= 10 && c >= 3 && c <= 10) return true;
    if (r <= 2  && c >= 3 && c <= 10) return true;
    if (r >= 11 && c >= 3 && c <= 10) return true;
    if (c <= 2  && r >= 3 && r <= 10) return true;
    if (c >= 11 && r >= 3 && r <= 10) return true;
    return false;
  }
  function inBounds(r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS; }
  function getCell(r, c) { return inBounds(r, c) ? _board[r][c] : null; }

  /* ═══════════════  PAWN HELPERS  ═══════════════ */
  function pawnDir(color) {
    if (color === "yellow") return [1, 0];
    if (color === "green")  return [0, -1];
    if (color === "red")    return [-1, 0];
    if (color === "blue")   return [0, 1];
    return [0, 0];
  }
  function isPawnOnHome(r, c, color) {
    if (color === "yellow") return r === 1;
    if (color === "red")    return r === 12;
    if (color === "blue")   return c === 1;
    if (color === "green")  return c === 12;
    return false;
  }
  function isPromotionSq(r, c, color) {
    if (color === "yellow") return r === 7;
    if (color === "red")    return r === 6;
    if (color === "blue")   return c === 7;
    if (color === "green")  return c === 6;
    return false;
  }

  /* ═══════════════  PSEUDO-LEGAL MOVES  ═══════════════ */
  function pseudoMoves(r, c) {
    var p = getCell(r, c);
    if (!p) return [];
    var moves = [];
    var straight = [[1,0],[-1,0],[0,1],[0,-1]];
    var diag = [[1,1],[1,-1],[-1,1],[-1,-1]];

    function slide(dirs) {
      for (var d = 0; d < dirs.length; d++) {
        var dr = dirs[d][0], dc = dirs[d][1];
        var nr = r + dr, nc = c + dc;
        while (inBounds(nr, nc) && isPlayable(nr, nc)) {
          var t = getCell(nr, nc);
          if (!t) { moves.push([nr, nc]); }
          else { if (t.color !== p.color) moves.push([nr, nc]); break; }
          nr += dr; nc += dc;
        }
      }
    }
    if (p.type === "r" || p.type === "q") slide(straight);
    if (p.type === "b" || p.type === "q") slide(diag);
    if (p.type === "n") {
      var jumps = [[2,1],[2,-1],[-2,1],[-2,-1],[1,2],[1,-2],[-1,2],[-1,-2]];
      for (var j = 0; j < jumps.length; j++) {
        var nr2 = r + jumps[j][0], nc2 = c + jumps[j][1];
        if (!inBounds(nr2, nc2) || !isPlayable(nr2, nc2)) continue;
        var t2 = getCell(nr2, nc2);
        if (!t2 || t2.color !== p.color) moves.push([nr2, nc2]);
      }
    }
    if (p.type === "k") {
      var dirs = straight.concat(diag);
      for (var k = 0; k < dirs.length; k++) {
        var nr3 = r + dirs[k][0], nc3 = c + dirs[k][1];
        if (!inBounds(nr3, nc3) || !isPlayable(nr3, nc3)) continue;
        var t3 = getCell(nr3, nc3);
        if (!t3 || t3.color !== p.color) moves.push([nr3, nc3]);
      }
    }
    if (p.type === "p") {
      var dir = pawnDir(p.color);
      var fr2 = r + dir[0], fc2 = c + dir[1];
      if (inBounds(fr2, fc2) && isPlayable(fr2, fc2) && !getCell(fr2, fc2)) {
        moves.push([fr2, fc2]);
        if (!p.moved && isPawnOnHome(r, c, p.color)) {
          var fr3 = fr2 + dir[0], fc3 = fc2 + dir[1];
          if (inBounds(fr3, fc3) && isPlayable(fr3, fc3) && !getCell(fr3, fc3)) {
            moves.push([fr3, fc3]);
          }
        }
      }
      var caps;
      if (p.color === "yellow" || p.color === "red") {
        caps = [[r + dir[0], c + 1], [r + dir[0], c - 1]];
      } else {
        caps = [[r + 1, c + dir[1]], [r - 1, c + dir[1]]];
      }
      for (var ci = 0; ci < caps.length; ci++) {
        var cr = caps[ci][0], cc2 = caps[ci][1];
        if (!inBounds(cr, cc2) || !isPlayable(cr, cc2)) continue;
        var ct = getCell(cr, cc2);
        if (ct && ct.color !== p.color) moves.push([cr, cc2]);
      }
    }
    return moves;
  }

  /* ═══════════════  CHECK DETECTION  ═══════════════ */
  function _findKing(color) {
    for (var r = 0; r < ROWS; r++)
      for (var c = 0; c < COLS; c++) {
        var p = _board[r][c];
        if (p && p.type === "k" && p.color === color) return [r, c];
      }
    return null;
  }

  function _squareAttackedBy(tr, tc, attacker) {
    for (var r = 0; r < ROWS; r++)
      for (var c = 0; c < COLS; c++) {
        var p = _board[r][c];
        if (!p || p.color !== attacker || _eliminated[p.color]) continue;
        var mv = pseudoMoves(r, c);
        for (var i = 0; i < mv.length; i++) {
          if (mv[i][0] === tr && mv[i][1] === tc) return true;
        }
      }
    return false;
  }

  function _isInCheck(color) {
    var kp = _findKing(color);
    if (!kp) return false;
    for (var i = 0; i < _turnOrder.length; i++) {
      if (_turnOrder[i] === color || _eliminated[_turnOrder[i]]) continue;
      if (_squareAttackedBy(kp[0], kp[1], _turnOrder[i])) return true;
    }
    return false;
  }

  /* ═══════════════  LEGAL MOVES  ═══════════════ */
  function _legalMovesFor(r, c) {
    var p = getCell(r, c);
    if (!p || _eliminated[p.color]) return [];
    var raw = pseudoMoves(r, c);
    var legal = [];
    for (var i = 0; i < raw.length; i++) {
      var tr = raw[i][0], tc = raw[i][1];
      var cap = _board[tr][tc];
      _board[tr][tc] = _board[r][c]; _board[r][c] = null;
      if (!_isInCheck(p.color)) legal.push([tr, tc]);
      _board[r][c] = _board[tr][tc]; _board[tr][tc] = cap;
    }
    return legal;
  }

  function _getAllLegalMoves(color) {
    var moves = [];
    for (var r = 0; r < ROWS; r++)
      for (var c = 0; c < COLS; c++) {
        var p = _board[r][c];
        if (!p || p.color !== color || _eliminated[color]) continue;
        var targets = _legalMovesFor(r, c);
        for (var j = 0; j < targets.length; j++)
          moves.push({ from: [r, c], to: targets[j] });
      }
    return moves;
  }

  function _hasAnyLegalMove(color) {
    for (var r = 0; r < ROWS; r++)
      for (var c = 0; c < COLS; c++) {
        var p = _board[r][c];
        if (p && p.color === color && !_eliminated[color]) {
          if (_legalMovesFor(r, c).length > 0) return true;
        }
      }
    return false;
  }

  /* ═══════════════  EVALUATION  ═══════════════ */
  var PV = { p: 1, n: 3, b: 5, r: 5, q: 9, k: 0 };
  function evaluate(boardArr, color, elim) {
    var my = 0, opp = 0;
    for (var r = 0; r < ROWS; r++) {
      var row = boardArr[r]; if (!row) continue;
      for (var c = 0; c < COLS; c++) {
        var cell = row[c]; if (!cell) continue;
        if (elim[cell.color]) continue;
        var val = cell.promoted ? 1 : (PV[cell.type] || 0);
        if (cell.color === color) my += val; else opp += val;
      }
    }
    return my - opp / 3;
  }

  /* ═══════════════  MAKE / UNMAKE  ═══════════════ */
  function _makeSimMove(move) {
    var fr = move.from[0], fc = move.from[1];
    var tr = move.to[0],   tc = move.to[1];
    var piece = _board[fr][fc], captured = _board[tr][tc];
    var wasMoved = piece.moved;
    _board[tr][tc] = piece; _board[fr][fc] = null;
    piece.moved = true;
    var wasPromoted = false, oldType = piece.type;
    if (piece.type === "p" && isPromotionSq(tr, tc, piece.color)) {
      piece.type = "q"; piece.promoted = true; wasPromoted = true;
    }
    return { from: move.from, to: move.to, captured: captured, piece: piece,
             wasMoved: wasMoved, wasPromoted: wasPromoted, oldType: oldType };
  }
  function _unmakeSimMove(u) {
    _board[u.from[0]][u.from[1]] = u.piece;
    _board[u.to[0]][u.to[1]]     = u.captured;
    u.piece.moved = u.wasMoved;
    if (u.wasPromoted) { u.piece.type = u.oldType; u.piece.promoted = false; }
  }

  /* ═══════════════  NEXT ACTIVE COLOR  ═══════════════ */
  function _nextActive(cur) {
    var idx = _turnOrder.indexOf(cur);
    for (var i = 1; i <= 4; i++) {
      var ni = (idx + i) % 4;
      if (!_eliminated[_turnOrder[ni]]) return _turnOrder[ni];
    }
    return null;
  }

  /* ═══════════════════════════════════════════════════════════════
     EXPOSE GLOBALS & ChessAI SHIM
     Imported agents and search modules expect:
       - Globals: board, eliminated, TURN_ORDER, ROWS, COLS,
                  isInCheck(), hasAnyLegalMove(), findKing(),
                  squareAttackedBy(), legalMovesFor(),
                  isPlayable(), isPromotionSquare()
       - ChessAI.getAllLegalMoves, _makeSimMove, _unmakeSimMove,
                 _nextActiveColor, evaluateBoard,
                 registerAgent, agentRegistry, agents, search
     ═══════════════════════════════════════════════════════════════ */

  // Expose constants and per-request state as globals
  self.ROWS = ROWS;
  self.COLS = COLS;
  Object.defineProperty(self, 'board',      { get: function () { return _board; },      configurable: true });
  Object.defineProperty(self, 'eliminated', { get: function () { return _eliminated; }, configurable: true });
  Object.defineProperty(self, 'TURN_ORDER', { get: function () { return _turnOrder; },  configurable: true });
  Object.defineProperty(self, 'scores',     { get: function () { return _scores; },    configurable: true });

  // Global helper functions (same signatures as script.js)
  self.isPlayable         = isPlayable;
  self.isPromotionSquare  = isPromotionSq;
  self.findKing           = _findKing;
  self.squareAttackedBy   = _squareAttackedBy;
  self.isInCheck          = _isInCheck;
  self.hasAnyLegalMove    = _hasAnyLegalMove;
  self.legalMovesFor      = _legalMovesFor;
  self.pseudoMoves        = pseudoMoves;

  // ChessAI namespace
  var AI = self.ChessAI = self.ChessAI || {};
  AI.agents = AI.agents || {};
  AI.search = AI.search || {};
  AI.agentRegistry = AI.agentRegistry || [];

  AI.registerAgent = function (key, label, fn, order) {
    for (var i = 0; i < AI.agentRegistry.length; i++) {
      if (AI.agentRegistry[i].key === key) {
        AI.agentRegistry[i] = { key: key, label: label, fn: fn, order: order || 0 };
        AI.agentRegistry.sort(function (a, b) { return a.order - b.order; });
        return;
      }
    }
    AI.agentRegistry.push({ key: key, label: label, fn: fn, order: order || 0 });
    AI.agentRegistry.sort(function (a, b) { return a.order - b.order; });
  };

  AI.getAllLegalMoves  = function (color) { return _getAllLegalMoves(color); };
  AI._makeSimMove     = function (move)  { return _makeSimMove(move); };
  AI._unmakeSimMove   = function (undo)  { _unmakeSimMove(undo); };
  AI._nextActiveColor = function (cur)   { return _nextActive(cur); };
  AI.evaluateBoard    = function (boardArr, color) {
    return evaluate(boardArr, color, _eliminated);
  };

  /* ═══════════════  BUILT-IN FALLBACK AGENT  ═══════════════ */
  AI.registerAgent('random', 'Random', function (color) {
    var moves = _getAllLegalMoves(color);
    if (!moves.length) return null;
    return moves[Math.floor(Math.random() * moves.length)];
  }, 0);

  /* ═══════════════  MESSAGE HANDLER  ═══════════════ */
  self.onmessage = function (e) {
    var d = e.data || {};

    // ── init: load external agent / search scripts ──
    if (d.type === 'init') {
      if (d.agentScripts && d.agentScripts.length) {
        try {
          for (var s = 0; s < d.agentScripts.length; s++) {
            importScripts(d.agentScripts[s]);
          }
        } catch (err) {
          self.postMessage({ type: 'error', error: 'Agent load failed: ' + String(err) });
        }
      }
      self.postMessage({ type: 'ready' });
      return;
    }

    // ── compute: find best move ──
    _board      = d.board;
    _eliminated = d.eliminated || {};
    _turnOrder  = d.turnOrder  || ["yellow", "green", "red", "blue"];
    _scores     = d.scores     || {};

    try {
      var opts     = d.opts || {};
      var agentKey = opts.agent || 'random';
      var move     = null;

      // Look up registered agent
      for (var i = 0; i < AI.agentRegistry.length; i++) {
        if (AI.agentRegistry[i].key === agentKey) {
          move = AI.agentRegistry[i].fn(d.color, opts);
          break;
        }
      }

      // Ultimate fallback: random
      if (move === null || move === undefined) {
        var moves = _getAllLegalMoves(d.color);
        if (moves.length) move = moves[Math.floor(Math.random() * moves.length)];
      }

      self.postMessage({ move: move });
    } catch (err) {
      self.postMessage({ error: String(err) });
    }
  };
})();
