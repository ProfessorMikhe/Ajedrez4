/* ai/search/paranoid.js — Paranoid alpha-beta search for 4-player chess.
   "Paranoid" = root player maximises, ALL other players minimise root's score.
   Features:
     1. Rich evaluation: material, mate detection (+20), check bonus,
        mobility, king safety.
     2. Move ordering (captures first → better pruning).
     3. Iterative deepening with time limit.
   Works in BOTH main thread and Web Worker (uses ChessAI.* API + globals).
   Does NOT register any agent — that is done by agents/minimax.js.
*/
(function () {
  "use strict";
  var _root = (typeof window !== 'undefined') ? window : self;
  var AI = _root.ChessAI = _root.ChessAI || {};
  AI.search = AI.search || {};

  var PV = { p: 1, n: 3, b: 5, r: 5, q: 9, k: 0 };

  /* ── rich evaluation from rootColor's perspective ──────────── */
  function richEval(rootColor) {
    var b = _root.board;
    var elim = _root.eliminated || {};
    var TO = _root.TURN_ORDER || [];
    var R = _root.ROWS || 14, C = _root.COLS || 14;

    var myMat = 0, oppMat = 0;
    for (var r = 0; r < R; r++) {
      for (var c = 0; c < C; c++) {
        var cell = b[r] && b[r][c];
        if (!cell || elim[cell.color]) continue;
        var val = cell.promoted ? 1 : (PV[cell.type] || 0);
        if (cell.color === rootColor) myMat += val;
        else oppMat += val;
      }
    }

    // Mobility
    var myMobility = AI.getAllLegalMoves(rootColor).length;

    // Check/mate detection
    var checkBonus = 0;
    for (var t = 0; t < TO.length; t++) {
      var opp = TO[t];
      if (opp === rootColor || elim[opp]) continue;
      if (typeof _root.isInCheck === 'function' && _root.isInCheck(opp)) {
        if (typeof _root.hasAnyLegalMove === 'function' && !_root.hasAnyLegalMove(opp)) {
          checkBonus += 20;
        } else {
          checkBonus += 2;
        }
      }
    }

    // Threat penalty
    var threatPenalty = 0;
    if (typeof _root.isInCheck === 'function' && _root.isInCheck(rootColor)) {
      threatPenalty = -4;
      if (myMobility === 0) threatPenalty = -100;
    }

    // King safety
    var kingSafety = 0;
    if (typeof _root.findKing === 'function') {
      var kp = _root.findKing(rootColor);
      if (kp) {
        var dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
        var exposed = 0;
        for (var d = 0; d < dirs.length; d++) {
          var nr = kp[0] + dirs[d][0], nc = kp[1] + dirs[d][1];
          if (nr < 0 || nr >= R || nc < 0 || nc >= C) continue;
          for (var ti = 0; ti < TO.length; ti++) {
            var oc = TO[ti];
            if (oc === rootColor || elim[oc]) continue;
            if (typeof _root.squareAttackedBy === 'function' && _root.squareAttackedBy(nr, nc, oc)) {
              exposed++;
              break;
            }
          }
        }
        kingSafety = -exposed * 0.5;
      }
    }

    return (myMat - oppMat / 3)
         + myMobility * 0.05
         + checkBonus
         + threatPenalty
         + kingSafety;
  }

  /* ── move ordering heuristic ────── */
  function orderMoves(moves) {
    var b = _root.board;
    var scored = [];
    for (var i = 0; i < moves.length; i++) {
      var sc = 0;
      var captured = b[moves[i].to[0]] && b[moves[i].to[0]][moves[i].to[1]];
      if (captured) {
        var mover = b[moves[i].from[0]] && b[moves[i].from[0]][moves[i].from[1]];
        var capVal = captured.promoted ? 1 : (PV[captured.type] || 0);
        var movVal = mover ? (mover.promoted ? 1 : (PV[mover.type] || 0)) : 0;
        sc = 10 + capVal * 2 - movVal * 0.5;
      }
      scored.push({ idx: i, sc: sc });
    }
    scored.sort(function (a, ba) { return ba.sc - a.sc; });
    var result = [];
    for (var j = 0; j < scored.length; j++) result.push(moves[scored[j].idx]);
    return result;
  }

  /* ── internal alpha-beta ── */
  function _ab(depth, alpha, beta, currentColor, rootColor, deadline) {
    if (depth <= 0 || Date.now() >= deadline) return richEval(rootColor);

    var moves = AI.getAllLegalMoves(currentColor);

    if (!moves.length) {
      if (typeof _root.isInCheck === 'function' && _root.isInCheck(currentColor)) {
        if (currentColor === rootColor) return -1000;
        return richEval(rootColor) + 20;
      }
      return richEval(rootColor);
    }

    moves = orderMoves(moves);
    var nextColor = AI._nextActiveColor(currentColor);
    var isMax = (currentColor === rootColor);

    if (isMax) {
      var val = -1e9;
      for (var i = 0; i < moves.length; i++) {
        if (Date.now() >= deadline) break;
        var u = AI._makeSimMove(moves[i]);
        val = Math.max(val, _ab(depth - 1, alpha, beta, nextColor, rootColor, deadline));
        AI._unmakeSimMove(u);
        alpha = Math.max(alpha, val);
        if (alpha >= beta) break;
      }
      return val;
    } else {
      var val2 = 1e9;
      for (var j = 0; j < moves.length; j++) {
        if (Date.now() >= deadline) break;
        var u2 = AI._makeSimMove(moves[j]);
        val2 = Math.min(val2, _ab(depth - 1, alpha, beta, nextColor, rootColor, deadline));
        AI._unmakeSimMove(u2);
        beta = Math.min(beta, val2);
        if (alpha >= beta) break;
      }
      return val2;
    }
  }

  /* ── paranoid search entry point ── */
  AI.search.paranoid = function (color, opts) {
    opts = opts || {};
    var hardMax   = opts.maxDepth  || 4;
    var timeLimit = opts.timeLimit || 2500;
    var deadline  = Date.now() + timeLimit;

    var rootMoves = AI.getAllLegalMoves(color);
    if (!rootMoves.length) return null;

    rootMoves = orderMoves(rootMoves);
    var bestMove = rootMoves[0];

    for (var depth = 1; depth <= hardMax; depth++) {
      if (Date.now() >= deadline) break;
      var best  = rootMoves[0];
      var alpha = -1e9;
      for (var i = 0; i < rootMoves.length; i++) {
        if (Date.now() >= deadline) break;
        var undo  = AI._makeSimMove(rootMoves[i]);
        var next  = AI._nextActiveColor(color);
        var score = _ab(depth - 1, alpha, 1e9, next, color, deadline);
        AI._unmakeSimMove(undo);
        if (score > alpha) { alpha = score; best = rootMoves[i]; }
      }
      if (Date.now() < deadline) bestMove = best;
    }

    return bestMove;
  };
})();
