/* ai/agents/random.js — Random legal-move agent.
   Depends on: ChessAI.getAllLegalMoves (engine.js).
   Works in both main thread and Web Worker. */
(function () {
  "use strict";
  var _root = (typeof window !== 'undefined') ? window : self;
  var AI = _root.ChessAI = _root.ChessAI || {};
  AI.agents = AI.agents || {};

  AI.agents.random = function (color) {
    var moves = AI.getAllLegalMoves(color);
    if (!moves.length) return null;
    return moves[Math.floor(Math.random() * moves.length)];
  };

  AI.registerAgent('random', 'Random', AI.agents.random, 0);
})();
