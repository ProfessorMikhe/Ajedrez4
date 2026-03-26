/* ai/engine.js — Core AI orchestrator for 4-player chess.
   Depends on: script.js globals (board, eliminated, ROWS, COLS, TURN_ORDER,
               legalMovesFor, isPromotionSquare, CASTLING, isInCheck).
   Depends on: ai/eval.js (ChessAI.evaluateBoard).
   Loaded AFTER script.js and ai/eval.js via <script> tag.
   Creates / extends the window.ChessAI namespace. */
(function () {
  "use strict";
  var AI = window.ChessAI = window.ChessAI || {};

  /* ────────────────────────────────────────────────
     Agent Registry
     Agents self-register via AI.registerAgent(key, label, fn, order).
     getBestMove looks up agents by key string.
     ──────────────────────────────────────────────── */
  AI.agentRegistry = AI.agentRegistry || [];

  AI.registerAgent = function (key, label, fn, order) {
    // Avoid duplicate keys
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

  /* ────────────────────────────────────────────────
     getAllLegalMoves(color)
     Returns array of { from:[r,c], to:[tr,tc] }
     ──────────────────────────────────────────────── */
  AI.getAllLegalMoves = function (color) {
    var moves = [];
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var p = board[r][c];
        if (!p || p.color !== color || eliminated[color]) continue;
        var targets = legalMovesFor(r, c);
        for (var i = 0; i < targets.length; i++) {
          moves.push({ from: [r, c], to: targets[i] });
        }
      }
    }
    return moves;
  };

  /* ────────────────────────────────────────────────
     _makeSimMove / _unmakeSimMove
     Apply / undo a move on the GLOBAL board (for search).
     Returns an undo object to pass to _unmakeSimMove.
     Handles pawn promotion and castling.
     ──────────────────────────────────────────────── */
  AI._makeSimMove = function (move) {
    var fr = move.from[0], fc = move.from[1];
    var tr = move.to[0],   tc = move.to[1];
    var piece    = board[fr][fc];
    var captured = board[tr][tc];
    var wasMoved = piece.moved;
    var rookUndo = null;

    // castling detection (king moves ≥2 squares)
    var maxDelta = Math.max(Math.abs(tr - fr), Math.abs(tc - fc));
    if (piece.type === "k" && maxDelta >= 2) {
      var options = CASTLING[piece.color];
      if (options) {
        for (var i = 0; i < options.length; i++) {
          var opt = options[i];
          if (opt.kingEnd[0] === tr && opt.kingEnd[1] === tc) {
            var rk = board[opt.rookStart[0]][opt.rookStart[1]];
            if (rk) {
              var rkWas = rk.moved;
              board[opt.rookEnd[0]][opt.rookEnd[1]]     = rk;
              board[opt.rookStart[0]][opt.rookStart[1]]  = null;
              rk.moved = true;
              rookUndo = { rs: opt.rookStart, re: opt.rookEnd, rook: rk, wasMoved: rkWas };
            }
            break;
          }
        }
      }
    }

    board[tr][tc] = piece;
    board[fr][fc] = null;
    piece.moved   = true;

    var wasPromoted = false, oldType = piece.type;
    if (piece.type === "p" && isPromotionSquare(tr, tc, piece.color)) {
      piece.type     = "q";
      piece.promoted = true;
      wasPromoted    = true;
    }

    return {
      from: move.from, to: move.to,
      captured: captured, piece: piece,
      wasMoved: wasMoved, wasPromoted: wasPromoted, oldType: oldType,
      rookUndo: rookUndo
    };
  };

  AI._unmakeSimMove = function (u) {
    var fr = u.from[0], fc = u.from[1];
    var tr = u.to[0],   tc = u.to[1];
    board[fr][fc] = u.piece;
    board[tr][tc] = u.captured;
    u.piece.moved = u.wasMoved;
    if (u.wasPromoted) { u.piece.type = u.oldType; u.piece.promoted = false; }
    if (u.rookUndo) {
      var ru = u.rookUndo;
      board[ru.rs[0]][ru.rs[1]] = ru.rook;
      board[ru.re[0]][ru.re[1]] = null;
      ru.rook.moved = ru.wasMoved;
    }
  };

  /* ────────────────────────────────────────────────
     _nextActiveColor(currentColor)
     ──────────────────────────────────────────────── */
  AI._nextActiveColor = function (cur) {
    var idx = TURN_ORDER.indexOf(cur);
    for (var i = 1; i <= 4; i++) {
      var ni = (idx + i) % 4;
      if (!eliminated[TURN_ORDER[ni]]) return TURN_ORDER[ni];
    }
    return null;
  };

  /* ────────────────────────────────────────────────
     getBestMove(color, opts)
     Synchronous. Returns { from, to } or null.
     opts.agent: string key registered via AI.registerAgent
     opts.maxDepth (for search agents, default 2)
     opts.timeLimit (ms, default 2000)
     ──────────────────────────────────────────────── */
  AI.getBestMove = function (color, opts) {
    opts = opts || {};
    var agentKey = opts.agent || 'random';
    for (var i = 0; i < AI.agentRegistry.length; i++) {
      if (AI.agentRegistry[i].key === agentKey) {
        return AI.agentRegistry[i].fn(color, opts);
      }
    }
    // fallback: first registered agent, or null
    if (AI.agentRegistry.length) return AI.agentRegistry[0].fn(color, opts);
    return null;
  };

  /* ────────────────────────────────────────────────
     getBestMoveAsync(color, opts)  →  Promise<{from,to}>
     Runs search in a Web Worker (non-blocking UI).
     On first call, sends an 'init' message with agent/search
     script paths so the worker can importScripts them.
     ──────────────────────────────────────────────── */
  var _worker = null;

  AI.getBestMoveAsync = function (color, opts) {
    return new Promise(function (resolve, reject) {
      if (!_worker) {
        _worker = new Worker("ai/worker.js");
        _worker.onerror = function (e) { reject(e); };

        // Collect ai/search/* and ai/agents/* script paths (skip tfjs in worker)
        var scripts = [];
        var els = document.querySelectorAll('script[src]');
        for (var i = 0; i < els.length; i++) {
          var src = els[i].getAttribute('src');
          if (!src) continue;
          if (src.indexOf('ai/search/') !== -1 || src.indexOf('ai/agents/') !== -1) {
            if (src.indexOf('tfjs') !== -1) continue; // TF.js not available in worker
            scripts.push(src);
          }
        }
        if (scripts.length) {
          _worker.postMessage({ type: 'init', agentScripts: scripts });
        }
      }
      var data = {
        board:      JSON.parse(JSON.stringify(board)),
        color:      color,
        eliminated: JSON.parse(JSON.stringify(eliminated)),
        turnOrder:  TURN_ORDER.slice(),
        scores:     JSON.parse(JSON.stringify(scores || {})),
        opts:       opts || {}
      };
      _worker.onmessage = function (e) {
        if (e.data && e.data.type === 'ready') return; // init ack
        if (e.data && e.data.error) reject(new Error(e.data.error));
        else resolve(e.data && e.data.move);
      };
      _worker.postMessage(data);
    });
  };

  AI.terminateWorker = function () {
    if (_worker) { _worker.terminate(); _worker = null; }
  };
})();
