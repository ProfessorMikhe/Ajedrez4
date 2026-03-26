/* ai/agents/mate.js — Aggressive mate-seeking agent.
   Behaviour: like `greedy2` but prioritises immediate mate (checkmate) moves.
   - If any legal move immediately checkmates an opponent, play it.
   - If it can force a mate after a (likely) opponent reply, prefer that move.
   - Otherwise falls back to greedy2-style short opponent-response simulation.
*/
(function () {
  "use strict";
  var _root = (typeof window !== 'undefined') ? window : self;
  var AI = _root.ChessAI = _root.ChessAI || {};
  AI.agents = AI.agents || {};

  var MAX_INTERVENING = 3;

  function _chooseBestGreedyMoveFor(player) {
    var moves = AI.getAllLegalMoves(player);
    if (!moves || !moves.length) return null;
    var best = moves[0];
    var bestScore = -Infinity;
    for (var i = 0; i < moves.length; i++) {
      var undo = AI._makeSimMove(moves[i]);
      var score = AI.evaluateBoard(board, player);
      AI._unmakeSimMove(undo);
      if (score > bestScore) { bestScore = score; best = moves[i]; }
    }
    return best;
  }

  AI.agents.mate = function (color) {
    var moves = AI.getAllLegalMoves(color);
    if (!moves || !moves.length) return null;

    // 1) immediate mate: if any move checkmates an opponent right away, play it
    for (var i = 0; i < moves.length; i++) {
      var u0 = AI._makeSimMove(moves[i]);
      var mateFound = false;
      for (var t = 0; t < TURN_ORDER.length; t++) {
        var opp = TURN_ORDER[t];
        if (opp === color || eliminated[opp]) continue;
        if (typeof isInCheck === 'function' && typeof hasAnyLegalMove === 'function') {
          if (isInCheck(opp) && !hasAnyLegalMove(opp)) { mateFound = true; break; }
        }
      }
      AI._unmakeSimMove(u0);
      if (mateFound) return moves[i];
    }

    // 2) Otherwise evaluate moves with mate-awareness
    var best = moves[0];
    var bestScore = -Infinity;

    for (var i = 0; i < moves.length; i++) {
      var initialUndo = AI._makeSimMove(moves[i]);
      var undos = [initialUndo];

      // quick mate-in-2 detection: simulate the next player's greedy reply,
      // then check if we can deliver mate immediately after that reply.
      var cur = AI._nextActiveColor(color);
      var mateIn2 = false;
      if (cur && cur !== color) {
        var oppReply = _chooseBestGreedyMoveFor(cur);
        if (oppReply) {
          var u1 = AI._makeSimMove(oppReply);
          undos.push(u1);
          var ourMoves = AI.getAllLegalMoves(color);
          for (var j = 0; j < ourMoves.length; j++) {
            var u2 = AI._makeSimMove(ourMoves[j]);
            undos.push(u2);
            for (var t2 = 0; t2 < TURN_ORDER.length; t2++) {
              var opp2 = TURN_ORDER[t2];
              if (opp2 === color || eliminated[opp2]) continue;
              if (typeof isInCheck === 'function' && typeof hasAnyLegalMove === 'function') {
                if (isInCheck(opp2) && !hasAnyLegalMove(opp2)) { mateIn2 = true; }
              }
              if (mateIn2) break;
            }
            AI._unmakeSimMove(u2); undos.pop();
            if (mateIn2) break;
          }
          AI._unmakeSimMove(u1); undos.pop();
        }
      }

      // simulate intervening players as greedy replies (like greedy2)
      var steps = 0;
      cur = AI._nextActiveColor(color);
      while (cur && cur !== color && steps < MAX_INTERVENING) {
        var oppMove = _chooseBestGreedyMoveFor(cur);
        if (!oppMove) break;
        var u = AI._makeSimMove(oppMove);
        undos.push(u);
        cur = AI._nextActiveColor(cur);
        steps++;
      }

      var score = AI.evaluateBoard(board, color);
      if (mateIn2) score += 18; // value close to the +20 mate reward

      // small incentives: number of opponents currently in check
      var checks = 0;
      for (var tt = 0; tt < TURN_ORDER.length; tt++) {
        var oc = TURN_ORDER[tt];
        if (oc === color || eliminated[oc]) continue;
        if (typeof isInCheck === 'function' && isInCheck(oc)) checks++;
      }
      score += checks * 3;

      // undo
      for (var k = undos.length - 1; k >= 0; k--) AI._unmakeSimMove(undos[k]);

      if (score > bestScore) { bestScore = score; best = moves[i]; }
    }

    return best;
  };

  AI.registerAgent('mate', 'Mate', AI.agents.mate, 12);
})();
