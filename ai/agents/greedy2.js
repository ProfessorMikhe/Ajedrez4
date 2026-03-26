/* ai/agents/greedy2.js — Greedy agent with short opponent-response simulation.
   For each legal move, applies it, simulates up to `MAX_INTERVENING` intervening
   opponents choosing a 1-ply greedy reply, then evaluates the resulting board
   from the original player's perspective. Picks the move with best resulting
   evaluation. Does not modify existing `greedy` agent.
   Depends on: ChessAI.getAllLegalMoves, _makeSimMove, _unmakeSimMove,
             _nextActiveColor, evaluateBoard.
*/
(function () {
  "use strict";
  var _root = (typeof window !== 'undefined') ? window : self;
  var AI = _root.ChessAI = _root.ChessAI || {};
  AI.agents = AI.agents || {};

  // Max number of intervening players to simulate before it's our turn again.
  var MAX_INTERVENING = 3;

  // Choose the best single-ply greedy move for `player` (from their perspective).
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

  // Main agent: try each of our legal moves, simulate opponents' greedy replies
  // in turn until it would be our turn again (or MAX_INTERVENING reached), and
  // evaluate the final board from our perspective.
  AI.agents.greedy2 = function (color) {
    var moves = AI.getAllLegalMoves(color);
    if (!moves || !moves.length) return null;

    var best = moves[0];
    var bestScore = -Infinity;

    for (var i = 0; i < moves.length; i++) {
      // apply our candidate move
      var initialUndo = AI._makeSimMove(moves[i]);
      var undos = [initialUndo];

      // simulate intervening players
      var cur = AI._nextActiveColor(color);
      var steps = 0;
      while (cur && cur !== color && steps < MAX_INTERVENING) {
        var oppMove = _chooseBestGreedyMoveFor(cur);
        if (!oppMove) break; // opponent has no moves (e.g., eliminated or checkmated)
        var u = AI._makeSimMove(oppMove);
        undos.push(u);
        cur = AI._nextActiveColor(cur);
        steps++;
      }

      // evaluate resulting position from our color's perspective
      var score = AI.evaluateBoard(board, color);

      // undo all simulated moves in reverse order
      for (var j = undos.length - 1; j >= 0; j--) AI._unmakeSimMove(undos[j]);

      if (score > bestScore) { bestScore = score; best = moves[i]; }
    }

    return best;
  };

  AI.registerAgent('greedy2', 'Greedy+', AI.agents.greedy2, 15);
})();
