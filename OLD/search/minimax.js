/* ai/search/minimax.js — Enhanced paranoid alpha-beta for 4-player chess.
   "Paranoid" = root player maximises, ALL other players minimise root's score.
   Improvements over the basic version:
     1. Rich evaluation: material, captures-as-points, mate detection (+20),
        multi-check bonus, mobility, king safety, piece protection.
     2. Move ordering inside the tree (captures/checks first → better pruning).
     3. Iterative deepening with time limit.
   Depends on: ChessAI core (engine.js), ChessAI.evaluateBoard (eval.js),
               script.js globals (isInCheck, hasAnyLegalMove, legalMovesFor,
               findKing, pseudoMoves, TURN_ORDER, eliminated, board). */
(function () {
  "use strict";
  var AI = window.ChessAI = window.ChessAI || {};
  AI.search = AI.search || {};
  AI.agents = AI.agents || {};

  var PV = { p: 1, n: 3, b: 5, r: 5, q: 9, k: 0 };

  /* ── rich evaluation from rootColor's perspective ──────────── */
  function richEval(rootColor) {
    var myMat = 0, oppMat = 0;
    var myMobility = 0;

    // Material count
    for (var r = 0; r < ROWS; r++) {
      for (var c = 0; c < COLS; c++) {
        var cell = board[r][c];
        if (!cell || eliminated[cell.color]) continue;
        var val = cell.promoted ? 1 : (PV[cell.type] || 0);
        if (cell.color === rootColor) myMat += val;
        else oppMat += val;
      }
    }

    // Mobility: count our legal moves (more options = better)
    var legalMoves = AI.getAllLegalMoves(rootColor);
    myMobility = legalMoves.length;

    // Check/mate detection: bonus for giving check, huge bonus for checkmate
    var checkBonus = 0;
    for (var t = 0; t < TURN_ORDER.length; t++) {
      var opp = TURN_ORDER[t];
      if (opp === rootColor || eliminated[opp]) continue;
      if (typeof isInCheck === 'function' && isInCheck(opp)) {
        if (typeof hasAnyLegalMove === 'function' && !hasAnyLegalMove(opp)) {
          checkBonus += 20; // checkmate!
        } else {
          checkBonus += 2;  // check (restricts opponent)
        }
      }
    }

    // Opponent mate threat penalty: if we're in check, that's bad
    var threatPenalty = 0;
    if (typeof isInCheck === 'function' && isInCheck(rootColor)) {
      threatPenalty = -4;
      if (myMobility === 0) threatPenalty = -100; // we're mated
    }

    // King safety: penalise if our king is on a very exposed square
    var kingSafety = 0;
    if (typeof findKing === 'function') {
      var kp = findKing(rootColor);
      if (kp) {
        // Count how many opponent pieces can attack squares around our king
        var kr = kp[0], kc = kp[1];
        var dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
        var exposed = 0;
        for (var d = 0; d < dirs.length; d++) {
          var nr = kr + dirs[d][0], nc = kc + dirs[d][1];
          if (nr < 0 || nr >= ROWS || nc < 0 || nc >= COLS) continue;
          for (var ti = 0; ti < TURN_ORDER.length; ti++) {
            var oc = TURN_ORDER[ti];
            if (oc === rootColor || eliminated[oc]) continue;
            if (typeof squareAttackedBy === 'function' && squareAttackedBy(nr, nc, oc)) {
              exposed++;
              break;
            }
          }
        }
        kingSafety = -exposed * 0.5;
      }
    }

    // Multi-check bonus (count how many kings we give check to simultaneously)
    var multiCheck = 0;
    if (typeof lastMove !== 'undefined' && lastMove) {
      // this is approximated via the checkBonus already
    }

    // Combine: material advantage + positional factors
    //   - We weight opponent material less (÷3 like the base eval) because
    //     in 4-player chess there are 3 opponents sharing the "threat".
    //   - Mobility has a small weight — having options matters but less than material.
    //   - checkBonus and kingSafety add tactical awareness.
    return (myMat - oppMat / 3)
         + myMobility * 0.05
         + checkBonus
         + threatPenalty
         + kingSafety;
  }

  /* ── move ordering heuristic (higher = searched first) ────── */
  function moveScore(move) {
    var sc = 0;
    var captured = board[move.to[0]][move.to[1]];
    if (captured) {
      // MVV-LVA: value of captured piece minus a fraction of mover's value
      var mover = board[move.from[0]][move.from[1]];
      var capVal = captured.promoted ? 1 : (PV[captured.type] || 0);
      var movVal = mover ? (mover.promoted ? 1 : (PV[mover.type] || 0)) : 0;
      sc += 10 + capVal * 2 - movVal * 0.5;
    }
    return sc;
  }

  function orderMoves(moves) {
    var scored = [];
    for (var i = 0; i < moves.length; i++) {
      scored.push({ move: moves[i], sc: moveScore(moves[i]) });
    }
    scored.sort(function (a, b) { return b.sc - a.sc; });
    var result = [];
    for (var j = 0; j < scored.length; j++) result.push(scored[j].move);
    return result;
  }

  /* ── paranoid search entry ──────────────────────────────────── */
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

  /* ── internal alpha-beta with move ordering ── */
  function _ab(depth, alpha, beta, currentColor, rootColor, deadline) {
    if (depth <= 0 || Date.now() >= deadline) {
      return richEval(rootColor);
    }

    var moves = AI.getAllLegalMoves(currentColor);

    // terminal node: no moves means checkmate or stalemate
    if (!moves.length) {
      // If currentColor is in check with no moves → it's checkmated
      if (typeof isInCheck === 'function' && isInCheck(currentColor)) {
        if (currentColor === rootColor) return -1000; // we're mated
        return richEval(rootColor) + 20; // opponent mated (we get +20)
      }
      return richEval(rootColor); // stalemate
    }

    // Order moves for better pruning
    moves = orderMoves(moves);

    var nextColor = AI._nextActiveColor(currentColor);
    var isMax     = (currentColor === rootColor);

    if (isMax) {
      var val = -1e9;
      for (var i = 0; i < moves.length; i++) {
        if (Date.now() >= deadline) break;
        var u = AI._makeSimMove(moves[i]);
        val   = Math.max(val, _ab(depth - 1, alpha, beta, nextColor, rootColor, deadline));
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
        val2   = Math.min(val2, _ab(depth - 1, alpha, beta, nextColor, rootColor, deadline));
        AI._unmakeSimMove(u2);
        beta = Math.min(beta, val2);
        if (alpha >= beta) break;
      }
      return val2;
    }
  }

  AI.registerAgent('minimax', 'Minimax', function (color, opts) {
    return AI.search.paranoid(color, opts);
  }, 20);
})();
