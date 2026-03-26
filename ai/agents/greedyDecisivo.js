/* ai/agents/greedyDecisivo.js — GreedyDecisivo agent
   Behaviour: Like `greedy2` but switches mode based on material and
   cumulative scoreboard:
     - If it has a material advantage and is NOT the top scorer → aggressive
       (seek captures and mate opportunities).
     - If it IS the top scorer → ultra-defensive (avoid exposing pieces).
   Works in both main thread and the Web Worker.
*/
(function () {
  "use strict";
  var _root = (typeof window !== 'undefined') ? window : self;
  var AI = _root.ChessAI = _root.ChessAI || {};
  AI.agents = AI.agents || {};

  var PV = { p: 1, n: 3, b: 5, r: 5, q: 9, k: 0 };
  var MAX_INTERVENING = 3;

  function materialMap() {
    var b = _root.board || [];
    var elim = _root.eliminated || {};
    var map = { yellow: 0, green: 0, red: 0, blue: 0 };
    for (var r = 0; r < (b.length || 0); r++) {
      for (var c = 0; c < (b[r] ? b[r].length : 0); c++) {
        var p = b[r][c];
        if (!p || elim[p.color]) continue;
        map[p.color] += p.promoted ? 1 : (PV[p.type] || 0);
      }
    }
    return map;
  }

  function chooseBestGreedyMoveFor(player) {
    var moves = AI.getAllLegalMoves(player);
    if (!moves || !moves.length) return null;
    var best = moves[0], bestScore = -Infinity;
    for (var i = 0; i < moves.length; i++) {
      var u = AI._makeSimMove(moves[i]);
      var score = AI.evaluateBoard(_root.board, player);
      AI._unmakeSimMove(u);
      if (score > bestScore) { bestScore = score; best = moves[i]; }
    }
    return best;
  }

  function countPotentialCaptures(victimColor) {
    var cnt = 0;
    var TO = _root.TURN_ORDER || ["yellow","green","red","blue"];
    for (var t = 0; t < TO.length; t++) {
      var opp = TO[t]; if (opp === victimColor || (_root.eliminated && _root.eliminated[opp])) continue;
      var mv = AI.getAllLegalMoves(opp);
      for (var k = 0; k < mv.length; k++) {
        var tr = mv[k].to[0], tc = mv[k].to[1];
        var target = _root.board[tr] && _root.board[tr][tc];
        if (target && target.color === victimColor) cnt++;
      }
    }
    return cnt;
  }

  AI.agents.greedyDecisivo = function (color, opts) {
    var moves = AI.getAllLegalMoves(color);
    if (!moves || !moves.length) return null;

    // material & score context
    var mats = materialMap();
    var myMat = mats[color] || 0;
    var others = ( _root.TURN_ORDER || ["yellow","green","red","blue"]).filter(c=>c!==color);
    var maxOppMat = Math.max.apply(null, others.map(function(c){ return mats[c] || 0; }));

    var scMap = _root.scores || {};
    var myScore = scMap[color] || 0;
    var maxOtherScore = Math.max.apply(null, others.map(function(c){ return scMap[c] || 0; }));

    var hasMaterialAdv = myMat > maxOppMat;
    var isTopScorer = myScore >= maxOtherScore;

    var mode = 'normal';
    if (hasMaterialAdv && !isTopScorer) mode = 'aggressive';
    else if (isTopScorer) mode = 'defensive';

    var best = moves[0], bestS = -Infinity;

    // configuration (defaults can be overridden via AI.greedyDecisivoConfig or opts.greedyDecisivoConfig)
    var _globalCfg = AI.greedyDecisivoConfig || {};
    var _localCfg  = (opts && opts.greedyDecisivoConfig) || {};
    var def = {
      aggressive: { capWeight: 3, checkWeight: 4 },
      defensive:  { vulnerabilityPenalty: 6, materialBonus: 0.02 },
      normal:     { capWeight: 1.5, checkWeight: 2 }
    };
    function g(path, fallback) {
      // path: 'aggressive.capWeight'
      var parts = path.split('.');
      var v = _localCfg;
      for (var i = 0; i < parts.length; i++) { if (v && typeof v === 'object' && parts[i] in v) v = v[parts[i]]; else { v = undefined; break; } }
      if (v !== undefined) return v;
      v = _globalCfg;
      for (var j = 0; j < parts.length; j++) { if (v && typeof v === 'object' && parts[j] in v) v = v[parts[j]]; else { v = undefined; break; } }
      if (v !== undefined) return v;
      // fallback from def
      v = def;
      var parts2 = path.split('.');
      for (var k = 0; k < parts2.length; k++) { if (v && typeof v === 'object' && parts2[k] in v) v = v[parts2[k]]; else { v = undefined; break; } }
      return v !== undefined ? v : fallback;
    }

    var agCap = g('aggressive.capWeight');
    var agCheck = g('aggressive.checkWeight');
    var defVuln = g('defensive.vulnerabilityPenalty');
    var defMat  = g('defensive.materialBonus');
    var nmCap = g('normal.capWeight');
    var nmCheck = g('normal.checkWeight');

    for (var mi = 0; mi < moves.length; mi++) {
      var u0 = AI._makeSimMove(moves[mi]);
      var undos = [u0];

      // immediate mate check
      var immediateMate = false;
      var TO = _root.TURN_ORDER || ["yellow","green","red","blue"];
      for (var ti = 0; ti < TO.length; ti++) {
        var oc = TO[ti];
        if (oc === color || (_root.eliminated && _root.eliminated[oc])) continue;
        if (typeof _root.isInCheck === 'function' && typeof _root.hasAnyLegalMove === 'function') {
          if (_root.isInCheck(oc) && !_root.hasAnyLegalMove(oc)) { immediateMate = true; break; }
        }
      }
      if (immediateMate) { for (var kk = undos.length - 1; kk >= 0; kk--) AI._unmakeSimMove(undos[kk]); return moves[mi]; }

      // simulate intervening greedy replies
      var cur = AI._nextActiveColor(color);
      var steps = 0;
      while (cur && cur !== color && steps < MAX_INTERVENING) {
        var oppMove = chooseBestGreedyMoveFor(cur);
        if (!oppMove) break;
        var uo = AI._makeSimMove(oppMove); undos.push(uo);
        cur = AI._nextActiveColor(cur);
        steps++;
      }

      var sc = AI.evaluateBoard(_root.board, color);

      // metrics
      var capVal = 0; if (u0 && u0.captured) capVal = (u0.captured.promoted ? 1 : (PV[u0.captured.type] || 0));
      var checksCount = 0;
      for (var tc2 = 0; tc2 < TO.length; tc2++) {
        var oc2 = TO[tc2]; if (oc2 === color || (_root.eliminated && _root.eliminated[oc2])) continue;
        if (typeof _root.isInCheck === 'function' && _root.isInCheck(oc2)) checksCount++;
      }

      var vulnerability = countPotentialCaptures(color);

      // mode adjustments
      if (mode === 'aggressive') {
        sc += capVal * agCap;           // favour captures
        sc += checksCount * agCheck;    // favour checks
      } else if (mode === 'defensive') {
        sc -= vulnerability * defVuln;  // penalise exposing pieces
        sc += (myMat * defMat);         // slight reward for retaining material
      } else {
        sc += capVal * nmCap;
        sc += checksCount * nmCheck;
      }

      for (var rmi = undos.length - 1; rmi >= 0; rmi--) AI._unmakeSimMove(undos[rmi]);
      if (sc > bestS) { bestS = sc; best = moves[mi]; }
    }

    return best;
  };

  AI.registerAgent('greedyDecisivo', 'Greedy Decisivo', AI.agents.greedyDecisivo, 16);
})();
