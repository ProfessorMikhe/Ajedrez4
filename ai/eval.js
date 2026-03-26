/* ai/eval.js — Heuristic board evaluation for 4-player chess.
   Standalone IIFE. Attaches to window.ChessAI namespace.
   Loaded after script.js via <script> tag. */
(function () {
  "use strict";
  var AI = window.ChessAI = window.ChessAI || {};

  var PIECE_VAL = { p: 1, n: 3, b: 5, r: 5, q: 9, k: 0 };

  /**
   * Evaluate a board from `color`'s point of view.
   * @param {Array[]} boardArr  14×14 board (or any rectangular array)
   * @param {string}  color     evaluating player
   * @param {Object}  [opts]    { pieceValues, eliminated }
   * @returns {number}
   */
  AI.evaluateBoard = function (boardArr, color, opts) {
    opts = opts || {};
    var PV   = opts.pieceValues || PIECE_VAL;
    var elim = opts.eliminated  || (typeof eliminated !== "undefined" ? eliminated : {});

    var my = 0, opp = 0;
    for (var r = 0; r < boardArr.length; r++) {
      var row = boardArr[r];
      if (!row) continue;
      for (var c = 0; c < row.length; c++) {
        var cell = row[c];
        if (!cell) continue;
        if (elim[cell.color]) continue;          // dead pieces ignored
        var val = cell.promoted ? 1 : (PV[cell.type] || 0);
        if (cell.color === color) my += val;
        else opp += val;
      }
    }
    return my - opp / 3;
  };
})();
