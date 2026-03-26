/* ai/worker.js — Self-contained Web Worker for 4-player chess AI.
   Has its own move generation, evaluation and search so it does NOT
   depend on the main-thread globals.
   Created with:  new Worker('ai/worker.js')    (classic worker) */
(function () {
  "use strict";

  /* ═══════════════  CONSTANTS  ═══════════════ */
  var ROWS = 14, COLS = 14;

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
  function getCell(b, r, c) { return inBounds(r, c) ? b[r][c] : null; }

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
  function pseudoMoves(b, r, c) {
    var p = getCell(b, r, c);
    if (!p) return [];
    var moves = [];
    var straight = [[1,0],[-1,0],[0,1],[0,-1]];
    var diag = [[1,1],[1,-1],[-1,1],[-1,-1]];

    function slide(dirs) {
      for (var d = 0; d < dirs.length; d++) {
        var dr = dirs[d][0], dc = dirs[d][1];
        var nr = r + dr, nc = c + dc;
        while (inBounds(nr, nc) && isPlayable(nr, nc)) {
          var t = getCell(b, nr, nc);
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
        var t2 = getCell(b, nr2, nc2);
        if (!t2 || t2.color !== p.color) moves.push([nr2, nc2]);
      }
    }
    if (p.type === "k") {
      var dirs = straight.concat(diag);
      for (var k = 0; k < dirs.length; k++) {
        var nr3 = r + dirs[k][0], nc3 = c + dirs[k][1];
        if (!inBounds(nr3, nc3) || !isPlayable(nr3, nc3)) continue;
        var t3 = getCell(b, nr3, nc3);
        if (!t3 || t3.color !== p.color) moves.push([nr3, nc3]);
      }
    }
    if (p.type === "p") {
      var dir = pawnDir(p.color);
      var fr2 = r + dir[0], fc2 = c + dir[1];
      if (inBounds(fr2, fc2) && isPlayable(fr2, fc2) && !getCell(b, fr2, fc2)) {
        moves.push([fr2, fc2]);
        if (!p.moved && isPawnOnHome(r, c, p.color)) {
          var fr3 = fr2 + dir[0], fc3 = fc2 + dir[1];
          if (inBounds(fr3, fc3) && isPlayable(fr3, fc3) && !getCell(b, fr3, fc3)) {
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
        var cr = caps[ci][0], cc = caps[ci][1];
        if (!inBounds(cr, cc) || !isPlayable(cr, cc)) continue;
        var ct = getCell(b, cr, cc);
        if (ct && ct.color !== p.color) moves.push([cr, cc]);
      }
    }
    return moves;
  }

  /* ═══════════════  CHECK DETECTION  ═══════════════ */
  function findKing(b, color) {
    for (var r = 0; r < ROWS; r++)
      for (var c = 0; c < COLS; c++) {
        var p = b[r][c];
        if (p && p.type === "k" && p.color === color) return [r, c];
      }
    return null;
  }

  function squareAttackedBy(b, tr, tc, attacker, elim) {
    for (var r = 0; r < ROWS; r++)
      for (var c = 0; c < COLS; c++) {
        var p = b[r][c];
        if (!p || p.color !== attacker || elim[p.color]) continue;
        var mv = pseudoMoves(b, r, c);
        for (var i = 0; i < mv.length; i++) {
          if (mv[i][0] === tr && mv[i][1] === tc) return true;
        }
      }
    return false;
  }

  function isInCheck(b, color, to, elim) {
    var kp = findKing(b, color);
    if (!kp) return false;
    for (var i = 0; i < to.length; i++) {
      if (to[i] === color || elim[to[i]]) continue;
      if (squareAttackedBy(b, kp[0], kp[1], to[i], elim)) return true;
    }
    return false;
  }

  /* ═══════════════  LEGAL MOVES  ═══════════════ */
  function legalMovesFor(b, r, c, to, elim) {
    var p = getCell(b, r, c);
    if (!p || elim[p.color]) return [];
    var raw = pseudoMoves(b, r, c);
    var legal = [];
    for (var i = 0; i < raw.length; i++) {
      var tr = raw[i][0], tc = raw[i][1];
      var cap = b[tr][tc];
      b[tr][tc] = b[r][c]; b[r][c] = null;
      if (!isInCheck(b, p.color, to, elim)) legal.push([tr, tc]);
      b[r][c] = b[tr][tc]; b[tr][tc] = cap;
    }
    return legal;
  }

  function getAllLegalMoves(b, color, to, elim) {
    var moves = [];
    for (var r = 0; r < ROWS; r++)
      for (var c = 0; c < COLS; c++) {
        var p = b[r][c];
        if (!p || p.color !== color || elim[color]) continue;
        var targets = legalMovesFor(b, r, c, to, elim);
        for (var j = 0; j < targets.length; j++)
          moves.push({ from: [r, c], to: targets[j] });
      }
    return moves;
  }

  /* ═══════════════  EVALUATION  ═══════════════ */
  var PV = { p: 1, n: 3, b: 5, r: 5, q: 9, k: 0 };
  function evaluate(b, color, elim) {
    var my = 0, opp = 0;
    for (var r = 0; r < ROWS; r++) {
      var row = b[r]; if (!row) continue;
      for (var c = 0; c < COLS; c++) {
        var cell = row[c]; if (!cell) continue;
        if (elim[cell.color]) continue;
        var val = cell.promoted ? 1 : (PV[cell.type] || 0);
        if (cell.color === color) my += val; else opp += val;
      }
    }
    return my - opp / 3;
  }

  /* ═══════════════  RICH EVALUATION (for minimax)  ═══════════════ */
  function richEvaluate(b, rootColor, to, elim) {
    var myMat = 0, oppMat = 0;
    for (var r = 0; r < ROWS; r++) {
      var row = b[r]; if (!row) continue;
      for (var c = 0; c < COLS; c++) {
        var cell = row[c]; if (!cell) continue;
        if (elim[cell.color]) continue;
        var val = cell.promoted ? 1 : (PV[cell.type] || 0);
        if (cell.color === rootColor) myMat += val; else oppMat += val;
      }
    }

    // Mobility (our legal move count)
    var myMobility = getAllLegalMoves(b, rootColor, to, elim).length;

    // Check/mate detection
    var checkBonus = 0;
    for (var i = 0; i < to.length; i++) {
      var oc = to[i];
      if (oc === rootColor || elim[oc]) continue;
      if (isInCheck(b, oc, to, elim)) {
        if (getAllLegalMoves(b, oc, to, elim).length === 0) {
          checkBonus += 20; // checkmate
        } else {
          checkBonus += 2;  // check
        }
      }
    }

    // Threat penalty (are we in check?)
    var threatPenalty = 0;
    if (isInCheck(b, rootColor, to, elim)) {
      threatPenalty = -4;
      if (myMobility === 0) threatPenalty = -100; // we're mated
    }

    // King safety: penalise exposed king squares
    var kingSafety = 0;
    var kp = findKing(b, rootColor);
    if (kp) {
      var dirs = [[1,0],[-1,0],[0,1],[0,-1],[1,1],[1,-1],[-1,1],[-1,-1]];
      var exposed = 0;
      for (var d = 0; d < dirs.length; d++) {
        var nr = kp[0] + dirs[d][0], nc = kp[1] + dirs[d][1];
        if (!inBounds(nr, nc)) continue;
        for (var ti = 0; ti < to.length; ti++) {
          if (to[ti] === rootColor || elim[to[ti]]) continue;
          if (squareAttackedBy(b, nr, nc, to[ti], elim)) { exposed++; break; }
        }
      }
      kingSafety = -exposed * 0.5;
    }

    return (myMat - oppMat / 3)
         + myMobility * 0.05
         + checkBonus
         + threatPenalty
         + kingSafety;
  }

  /* ═══════════════  MOVE ORDERING  ═══════════════ */
  function orderMoves(b, moves) {
    var scored = [];
    for (var i = 0; i < moves.length; i++) {
      var sc = 0;
      var captured = b[moves[i].to[0]][moves[i].to[1]];
      if (captured) {
        var mover = b[moves[i].from[0]][moves[i].from[1]];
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

  /* ═══════════════  MAKE / UNMAKE  ═══════════════ */
  function makeMove(b, move) {
    var fr = move.from[0], fc = move.from[1];
    var tr = move.to[0],   tc = move.to[1];
    var piece = b[fr][fc], captured = b[tr][tc];
    var wasMoved = piece.moved;
    b[tr][tc] = piece; b[fr][fc] = null;
    piece.moved = true;
    var wasPromoted = false, oldType = piece.type;
    if (piece.type === "p" && isPromotionSq(tr, tc, piece.color)) {
      piece.type = "q"; piece.promoted = true; wasPromoted = true;
    }
    return { from: move.from, to: move.to, captured: captured, piece: piece,
             wasMoved: wasMoved, wasPromoted: wasPromoted, oldType: oldType };
  }
  function unmakeMove(b, u) {
    b[u.from[0]][u.from[1]] = u.piece;
    b[u.to[0]][u.to[1]]     = u.captured;
    u.piece.moved = u.wasMoved;
    if (u.wasPromoted) { u.piece.type = u.oldType; u.piece.promoted = false; }
  }

  /* ═══════════════  NEXT ACTIVE COLOR  ═══════════════ */
  function nextActive(cur, to, elim) {
    var idx = to.indexOf(cur);
    for (var i = 1; i <= 4; i++) {
      var ni = (idx + i) % 4;
      if (!elim[to[ni]]) return to[ni];
    }
    return null;
  }

  /* ═══════════════  PARANOID ALPHA-BETA  ═══════════════ */
  function ab(b, depth, alpha, beta, curColor, rootColor, to, elim, deadline) {
    if (depth <= 0 || Date.now() >= deadline) return richEvaluate(b, rootColor, to, elim);
    var moves = getAllLegalMoves(b, curColor, to, elim);
    if (!moves.length) {
      // terminal: checkmate or stalemate
      if (isInCheck(b, curColor, to, elim)) {
        if (curColor === rootColor) return -1000;
        return richEvaluate(b, rootColor, to, elim) + 20;
      }
      return richEvaluate(b, rootColor, to, elim);
    }

    moves = orderMoves(b, moves);
    var nc = nextActive(curColor, to, elim);
    var isMax = (curColor === rootColor);

    if (isMax) {
      var v = -1e9;
      for (var i = 0; i < moves.length; i++) {
        if (Date.now() >= deadline) break;
        var u = makeMove(b, moves[i]);
        v = Math.max(v, ab(b, depth - 1, alpha, beta, nc, rootColor, to, elim, deadline));
        unmakeMove(b, u);
        alpha = Math.max(alpha, v);
        if (alpha >= beta) break;
      }
      return v;
    } else {
      var v2 = 1e9;
      for (var j = 0; j < moves.length; j++) {
        if (Date.now() >= deadline) break;
        var u2 = makeMove(b, moves[j]);
        v2 = Math.min(v2, ab(b, depth - 1, alpha, beta, nc, rootColor, to, elim, deadline));
        unmakeMove(b, u2);
        beta = Math.min(beta, v2);
        if (alpha >= beta) break;
      }
      return v2;
    }
  }

  /* ═══════════════  ENTRY: getBestMove  ═══════════════ */
  // Choose best single-ply greedy move for `player` on board `b`.
  function chooseBestGreedyMoveFor(b, player, to, elim) {
    var moves = getAllLegalMoves(b, player, to, elim);
    if (!moves || !moves.length) return null;
    var best = moves[0];
    var bestSc = -1e9;
    for (var i = 0; i < moves.length; i++) {
      var u = makeMove(b, moves[i]);
      var sc = evaluate(b, player, elim);
      unmakeMove(b, u);
      if (sc > bestSc) { bestSc = sc; best = moves[i]; }
    }
    return best;
  }

  function getBestMove(b, color, elim, to, opts) {
    var agent     = (opts && opts.agent) || 'random';
    var hardMax   = (opts && opts.maxDepth)  || 4;
    var timeLimit = (opts && opts.timeLimit) || 2000;
    var deadline  = Date.now() + timeLimit;

    var moves = getAllLegalMoves(b, color, to, elim);
    if (!moves.length) return null;

    // random
    if (agent === 'random') return moves[Math.floor(Math.random() * moves.length)];

    // greedy (1-ply)
    if (agent === 'greedy') {
      var best = moves[0], bestSc = -1e9;
      for (var i = 0; i < moves.length; i++) {
        var u = makeMove(b, moves[i]);
        var sc = evaluate(b, color, elim);
        unmakeMove(b, u);
        if (sc > bestSc) { bestSc = sc; best = moves[i]; }
      }
      return best;
    }

    // greedy2: simulate short sequence of intervening opponents
    if (agent === 'greedy2') {
      var MAX_INTERVENING = (opts && opts.maxIntervening) || 3;
      var bestG = moves[0], bestGS = -1e9;
      for (var mi = 0; mi < moves.length; mi++) {
        var u0 = makeMove(b, moves[mi]);
        var undos = [u0];
        var cur = nextActive(color, to, elim);
        var steps = 0;
        while (cur && cur !== color && steps < MAX_INTERVENING) {
          var oppMove = chooseBestGreedyMoveFor(b, cur, to, elim);
          if (!oppMove) break;
          var uo = makeMove(b, oppMove);
          undos.push(uo);
          cur = nextActive(cur, to, elim);
          steps++;
        }
        var sc2 = evaluate(b, color, elim);
        for (var k = undos.length - 1; k >= 0; k--) unmakeMove(b, undos[k]);
        if (sc2 > bestGS) { bestGS = sc2; bestG = moves[mi]; }
      }
      return bestG;
    }

    // mate agent: prefer immediate checkmates, try to find mate-in-2 via
    // a likely opponent reply, otherwise fall back to greedy2-like scoring
    if (agent === 'mate') {
      var MAX_INTERVENING_M = (opts && opts.maxIntervening) || 3;
      var bestM = moves[0], bestMS = -1e9;
      for (var mi2 = 0; mi2 < moves.length; mi2++) {
        // apply our candidate
        var u0m = makeMove(b, moves[mi2]);
        var undosm = [u0m];

        // immediate mate check
        var immediateMate = false;
        for (var ti = 0; ti < to.length; ti++) {
          var oppc = to[ti];
          if (oppc === color || elim[oppc]) continue;
          if (isInCheck(b, oppc, to, elim) && getAllLegalMoves(b, oppc, to, elim).length === 0) { immediateMate = true; break; }
        }
        if (immediateMate) { for (var kk = undosm.length - 1; kk >= 0; kk--) unmakeMove(b, undosm[kk]); return moves[mi2]; }

        // mate-in-2 detection (assume opponent plays greedy reply)
        var mateIn2 = false;
        var curm = nextActive(color, to, elim);
        if (curm && curm !== color) {
          var oppReply = chooseBestGreedyMoveFor(b, curm, to, elim);
          if (oppReply) {
            var u1m = makeMove(b, oppReply); undosm.push(u1m);
            var ourAfter = getAllLegalMoves(b, color, to, elim);
            for (var im = 0; im < ourAfter.length; im++) {
              var u2m = makeMove(b, ourAfter[im]); undosm.push(u2m);
              for (var t2 = 0; t2 < to.length; t2++) {
                var opp2c = to[t2];
                if (opp2c === color || elim[opp2c]) continue;
                if (isInCheck(b, opp2c, to, elim) && getAllLegalMoves(b, opp2c, to, elim).length === 0) { mateIn2 = true; break; }
              }
              unmakeMove(b, u2m); undosm.pop();
              if (mateIn2) break;
            }
            unmakeMove(b, u1m); undosm.pop();
          }
        }

        // greedy2-like simulation for short opponent replies
        var stepsm = 0; curm = nextActive(color, to, elim);
        while (curm && curm !== color && stepsm < MAX_INTERVENING_M) {
          var oppMoveM = chooseBestGreedyMoveFor(b, curm, to, elim);
          if (!oppMoveM) break;
          var uom = makeMove(b, oppMoveM); undosm.push(uom);
          curm = nextActive(curm, to, elim);
          stepsm++;
        }

        var scm = evaluate(b, color, elim);
        if (mateIn2) scm += 18;
        // small bonus for checks
        var checksCount = 0;
        for (var tc2 = 0; tc2 < to.length; tc2++) {
          var oc2 = to[tc2]; if (oc2 === color || elim[oc2]) continue;
          if (isInCheck(b, oc2, to, elim)) checksCount++;
        }
        scm += checksCount * 3;

        for (var rmi = undosm.length - 1; rmi >= 0; rmi--) unmakeMove(b, undosm[rmi]);
        if (scm > bestMS) { bestMS = scm; bestM = moves[mi2]; }
      }
      return bestM;
    }

    // minimax — iterative deepening paranoid alpha-beta (default for unknown agents)
    moves = orderMoves(b, moves);

    var bestMove = moves[0];
    for (var depth = 1; depth <= hardMax; depth++) {
      if (Date.now() >= deadline) break;
      var bm = moves[0], al = -1e9;
      for (var j = 0; j < moves.length; j++) {
        if (Date.now() >= deadline) break;
        var u2 = makeMove(b, moves[j]);
        var nc = nextActive(color, to, elim);
        var s  = ab(b, depth - 1, -1e9, 1e9, nc, color, to, elim, deadline);
        unmakeMove(b, u2);
        if (s > al) { al = s; bm = moves[j]; }
      }
      if (Date.now() < deadline) bestMove = bm;
    }
    return bestMove;
  }

  /* ═══════════════  MESSAGE HANDLER  ═══════════════ */
  self.onmessage = function (e) {
    var d = e.data || {};
    try {
      var move = getBestMove(d.board, d.color, d.eliminated || {},
                             d.turnOrder || ["yellow","green","red","blue"],
                             d.opts || {});
      self.postMessage({ move: move });
    } catch (err) {
      self.postMessage({ error: String(err) });
    }
  };
})();
