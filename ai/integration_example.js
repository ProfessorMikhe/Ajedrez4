// ai/integration_example.js
// Examples for opts.getLegalMoves and opts.makeMoveSimulation expected by AI modules.

// Example move format used here: { from: [r,c], to: [r,c], promotion?: 'q', captureValue?: number }

export function getLegalMoves_example(board, color) {
  // Placeholder: in your `script.js` you already have a function that computes pseudoMoves/legalMoves.
  // Return an array of move objects for `color`. This example returns an empty array.
  return [];
}

export function makeMoveSimulation_example(board, move) {
  // Simple deep clone + apply move. This is safe but not efficient.
  const clone = JSON.parse(JSON.stringify(board));
  const [fr, fc] = move.from;
  const [tr, tc] = move.to;
  clone[tr][tc] = clone[fr][fc];
  clone[fr][fc] = null;
  if (move.promotion && clone[tr][tc]) clone[tr][tc].type = move.promotion;
  return clone;
}

// Example usage with engine:
// import { getBestMove } from './engine.js';
// import { getLegalMoves_example, makeMoveSimulation_example } from './integration_example.js';
// const move = await getBestMove(board, color, { level:1, getLegalMoves: getLegalMoves_example, makeMoveSimulation: makeMoveSimulation_example });

export default { getLegalMoves_example, makeMoveSimulation_example };


// 1. Crear ai/agents/miagente.js
// 2. Example agent implementation and register using the above functions. 
// You can replace the logic inside `miagente` with your own AI logic, 
// using `opts.getLegalMoves` and `opts.makeMoveSimulation` to interact with 
// the game state. Don't forget to register your agent with a unique name and 
// appropriate level for testing against other agents!
// 3. Añadir <script src="ai/agents/miagente.js"></script> en index.html (después de engine.js)
/*(function () {
  var AI = window.ChessAI = window.ChessAI || {};
  AI.agents = AI.agents || {};

  AI.agents.miagente = function (color) {
    // tu lógica aquí
  };

  AI.registerAgent('miagente', 'Mi Agente', AI.agents.miagente, 25);
})();*/
