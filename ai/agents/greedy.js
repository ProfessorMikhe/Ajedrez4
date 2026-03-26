/* ai/agents/greedy.js — 1-ply greedy agent.
   Picks the move that maximises material after evaluation.
   Depends on: ChessAI.getAllLegalMoves, _makeSimMove, _unmakeSimMove, evaluateBoard.
   Works in both main thread and Web Worker. */
(function () {
  "use strict";
  var _root = (typeof window !== 'undefined') ? window : self;
  var AI = _root.ChessAI = _root.ChessAI || {};
  AI.agents = AI.agents || {};

  AI.agents.greedy = function (color) {
    var moves = AI.getAllLegalMoves(color);
    if (!moves.length) return null;

    var best = moves[0];
    var bestScore = -Infinity;
    for (var i = 0; i < moves.length; i++) {
      var undo  = AI._makeSimMove(moves[i]);
      var score = AI.evaluateBoard(board, color);
      AI._unmakeSimMove(undo);
      if (score > bestScore) { bestScore = score; best = moves[i]; }
    }
    return best;
  };

  AI.registerAgent('greedy', 'Greedy', AI.agents.greedy, 10);
})();
