/* ai/agents/minimax.js — Minimax agent (thin wrapper over paranoid search).
   Depends on: ai/search/paranoid.js (ChessAI.search.paranoid).
   Works in both main thread and Web Worker. */
(function () {
  "use strict";
  var _root = (typeof window !== 'undefined') ? window : self;
  var AI = _root.ChessAI = _root.ChessAI || {};
  AI.agents = AI.agents || {};

  AI.agents.minimax = function (color, opts) {
    return AI.search.paranoid(color, opts);
  };

  AI.registerAgent('minimax', 'Minimax', AI.agents.minimax, 20);
})();
