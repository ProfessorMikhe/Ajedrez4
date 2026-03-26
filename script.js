/* ====================================================================
   Ajedrez a 4 Jugadores – script.js
   Reglas basadas en chess.com/es/terms/ajedrez-de-4-jugadores
   ==================================================================== */

"use strict";

// ── constants ──────────────────────────────────────────────────────
const ROWS = 14, COLS = 14;
// Official mapping: arriba=yellow, derecha=green, abajo=red, izquierda=blue
const TURN_ORDER = ["yellow", "green", "red", "blue"];
const COLOR_NAMES = { red: "Rojo", blue: "Azul", green: "Verde", yellow: "Amarillo" };

// Points for capturing active pieces
const CAPTURE_PTS = { p: 1, n: 3, b: 5, r: 5, q: 9 };

// Unicode piece symbols
const SYM = { r: "\u265C", n: "\u265E", b: "\u265D", q: "\u265B", k: "\u265A", p: "\u265F" };

// ── DOM refs ───────────────────────────────────────────────────────
const boardEl    = document.getElementById("board");
const turnEl     = document.getElementById("turn");
const checkAlert = document.getElementById("check-alert");
const restartBtn = document.getElementById("restart");
const logEl      = document.getElementById("log");
const prevBgBtn  = document.getElementById('prev-bg');
const nextBgBtn  = document.getElementById('next-bg');
const bgIndexDisplay = document.getElementById('bg-index-display');
const muteBtn    = document.getElementById("mute-toggle");

// audio state (WebAudio)
let audioCtx = null;
let soundsEnabled = true;

// ── game state ─────────────────────────────────────────────────────
let board       = [];
let turnIndex   = 0;
let selected    = null;
let legalMoves  = [];
let eliminated  = {};
let scores      = {};
let lastMove    = null;
let gameOver    = false;

// player type: 'human' | 'machine'
let playerType = { red: 'human', blue: 'human', green: 'human', yellow: 'human' };
// AI agent key per player (string, matches registered agent keys)
let aiLevel = { red: 'greedy', blue: 'greedy', green: 'greedy', yellow: 'greedy' };

// ── draw-detection state ───────────────────────────────────────────
let halfmoveClock  = 0;          // half-moves since last capture or pawn move
let positionHistory = {};        // hash → count for triple-repetition

// background color palettes (array of {dark, light})
const colorPalettes = [
  { dark: '#9a9a9a', light: '#e6e6e6' },  // 0 grayscale
  { dark: '#b58863', light: '#f0d9b5' } // 1 classic
];

let currentPaletteIndex = 0;
function applyPaletteIndex(i){
  let idx = Number(i) || 0; if (idx < 0) idx = 0; if (idx >= colorPalettes.length) idx = colorPalettes.length - 1;
  currentPaletteIndex = idx;
  const p = colorPalettes[idx];
  if (boardEl) {
    boardEl.style.setProperty('--cell-dark', p.dark);
    boardEl.style.setProperty('--cell-light', p.light);
  }
  if (bgIndexDisplay) bgIndexDisplay.textContent = String(idx);
}

// ── board geometry ─────────────────────────────────────────────────
function isPlayable(r, c) {
  if (r >= 3 && r <= 10 && c >= 3 && c <= 10) return true;
  if (r <= 2  && c >= 3 && c <= 10) return true;
  if (r >= 11 && c >= 3 && c <= 10) return true;
  if (c <= 2  && r >= 3 && r <= 10) return true;
  if (c >= 11 && r >= 3 && r <= 10) return true;
  return false;
}
function inBounds(r, c) { return r >= 0 && r < ROWS && c >= 0 && c < COLS; }
function get(r, c) { return inBounds(r, c) ? board[r][c] : null; }

// ── pawn helpers ───────────────────────────────────────────────────
function pawnDir(color) {
  // Directions depend on which side the color represents now:
  // yellow -> top -> moves down; green -> right -> moves left;
  // red -> bottom -> moves up; blue -> left -> moves right
  if (color === "yellow") return [1, 0];
  if (color === "green")  return [0, -1];
  if (color === "red")    return [-1, 0];
  if (color === "blue")   return [0, 1];
}

// Promotion: 8th rank from each player's back-rank (1-based counting).
//   Yellow (top,    moves down)  → row index 7
//   Red    (bottom, moves up)    → row index 6
//   Blue   (left,   moves right) → col index 7
//   Green  (right,  moves left)  → col index 6
function isPromotionSquare(r, c, color) {
  if (color === "yellow") return r === 7; // top
  if (color === "red")    return r === 6; // bottom
  if (color === "blue")   return c === 7; // left
  if (color === "green")  return c === 6; // right
  return false;
}

function isPawnOnHomeSquare(r, c, color) {
  if (color === "yellow") return r === 1;
  if (color === "red")    return r === 12;
  if (color === "blue")   return c === 1;
  if (color === "green")  return c === 12;
  return false;
}

// ── castling data ──────────────────────────────────────────────────
// Standard layout: r n b q k b n r  (king at index 4 → col/row offset 7)
// Swapped layout:  r n b k q b n r  (king at index 3 → col/row offset 6)
//
// Yellow (top,   swapped): row 0,  cols 3-10 → K at (0,6)  Rooks at (0,3) and (0,10)
// Green  (right, standard): col 13, rows 3-10 → K at (7,13) Rooks at (3,13) and (10,13)
// Red    (bottom,standard): row 13, cols 3-10 → K at (13,7) Rooks at (13,3) and (13,10)
// Blue   (left,  swapped): col 0,  rows 3-10 → K at (6,0)  Rooks at (3,0) and (10,0)

// Note: coordinates are static on the board. We remap which color name
// refers to which side so that the color identifiers match the
// "official" mapping: arriba=yellow, derecha=green, abajo=red, izquierda=blue.
const CASTLING = {
  // top side — yellow (swapped: king at col 6)
  yellow: [
    { // queenside (toward col 3)
      rookStart: [0, 3], kingEnd: [0, 4], rookEnd: [0, 5],
      emptySquares: [[0,4],[0,5]], kingPath: [[0,5],[0,4]] },
    { // kingside (toward col 10)
      rookStart: [0, 10], kingEnd: [0, 8], rookEnd: [0, 7],
      emptySquares: [[0,7],[0,8],[0,9]], kingPath: [[0,7],[0,8]] }
  ],
  // right side (previously 'blue' coords) now belongs to 'green'
  green: [
    { rookStart: [3, 13], kingEnd: [5, 13], rookEnd: [6, 13],
      emptySquares: [[4,13],[5,13],[6,13]], kingPath: [[6,13],[5,13]] },
    { rookStart: [10, 13], kingEnd: [9, 13], rookEnd: [8, 13],
      emptySquares: [[8,13],[9,13]], kingPath: [[8,13],[9,13]] }
  ],
  // bottom side (previously 'green' coords) now belongs to 'red'
  red: [
    { rookStart: [13, 3], kingEnd: [13, 5], rookEnd: [13, 6],
      emptySquares: [[13,4],[13,5],[13,6]], kingPath: [[13,6],[13,5]] },
    { rookStart: [13, 10], kingEnd: [13, 9], rookEnd: [13, 8],
      emptySquares: [[13,8],[13,9]], kingPath: [[13,8],[13,9]] }
  ],
  // left side — blue (swapped: king at row 6)
  blue: [
    { // toward row 3
      rookStart: [3, 0], kingEnd: [4, 0], rookEnd: [5, 0],
      emptySquares: [[4,0],[5,0]], kingPath: [[5,0],[4,0]] },
    { // toward row 10
      rookStart: [10, 0], kingEnd: [8, 0], rookEnd: [7, 0],
      emptySquares: [[7,0],[8,0],[9,0]], kingPath: [[7,0],[8,0]] }
  ]
};

// ── initialise pieces ──────────────────────────────────────────────
function emptyBoard() {
  board = Array.from({ length: ROWS }, () => Array(COLS).fill(null));
}
function mk(type, color) { return { type, color, moved: false, promoted: false }; }

function initPieces() {
  emptyBoard();
  const maj = ["r", "n", "b", "q", "k", "b", "n", "r"];
  // swapped major pieces where queen and king are exchanged
  const majSwapped = ["r", "n", "b", "k", "q", "b", "n", "r"];

  // Top side (row 0) is now 'yellow' (use swapped order so Q/K are exchanged)
  for (let i = 0; i < 8; i++) board[0][3 + i]  = mk(majSwapped[i], "yellow");
  for (let c = 3; c <= 10; c++) board[1][c]     = mk("p", "yellow");

  // Bottom side (row 13) is now 'red' (standard order)
  for (let i = 0; i < 8; i++) board[13][3 + i]  = mk(maj[i], "red");
  for (let c = 3; c <= 10; c++) board[12][c]     = mk("p", "red");

  // Left side (col 0) is now 'blue' (use swapped order so Q/K are exchanged)
  for (let i = 0; i < 8; i++) board[3 + i][0]   = mk(majSwapped[i], "blue");
  for (let r = 3; r <= 10; r++) board[r][1]      = mk("p", "blue");

  // Right side (col 13) is now 'green' (standard order)
  for (let i = 0; i < 8; i++) board[3 + i][13]  = mk(maj[i], "green");
  for (let r = 3; r <= 10; r++) board[r][12]     = mk("p", "green");
}

// ── attack / check logic ──────────────────────────────────────────

/** Raw pseudo-legal moves for piece at (r,c). Ignores check. */
function pseudoMoves(r, c) {
  const p = get(r, c);
  if (!p) return [];
  const moves = [];
  const straight = [[1,0],[-1,0],[0,1],[0,-1]];
  const diag     = [[1,1],[1,-1],[-1,1],[-1,-1]];

  function slide(dirs) {
    for (const [dr, dc] of dirs) {
      let nr = r + dr, nc = c + dc;
      while (inBounds(nr, nc) && isPlayable(nr, nc)) {
        const t = get(nr, nc);
        if (!t) { moves.push([nr, nc]); }
        else { if (t.color !== p.color) moves.push([nr, nc]); break; }
        nr += dr; nc += dc;
      }
    }
  }

  if (p.type === "r" || p.type === "q") slide(straight);
  if (p.type === "b" || p.type === "q") slide(diag);

  if (p.type === "n") {
    for (const [dr, dc] of [[2,1],[2,-1],[-2,1],[-2,-1],[1,2],[1,-2],[-1,2],[-1,-2]]) {
      const nr = r + dr, nc = c + dc;
      if (!inBounds(nr, nc) || !isPlayable(nr, nc)) continue;
      const t = get(nr, nc);
      if (!t || t.color !== p.color) moves.push([nr, nc]);
    }
  }

  if (p.type === "k") {
    for (const [dr, dc] of [...straight, ...diag]) {
      const nr = r + dr, nc = c + dc;
      if (!inBounds(nr, nc) || !isPlayable(nr, nc)) continue;
      const t = get(nr, nc);
      if (!t || t.color !== p.color) moves.push([nr, nc]);
    }
  }

  if (p.type === "p") {
    const [dr, dc] = pawnDir(p.color);
    const fr = r + dr, fc = c + dc;
    if (inBounds(fr, fc) && isPlayable(fr, fc) && !get(fr, fc)) {
      moves.push([fr, fc]);
      if (!p.moved && isPawnOnHomeSquare(r, c, p.color)) {
        const fr2 = fr + dr, fc2 = fc + dc;
        if (inBounds(fr2, fc2) && isPlayable(fr2, fc2) && !get(fr2, fc2)) {
          moves.push([fr2, fc2]);
        }
      }
    }
    let d1, d2;
    if (p.color === "yellow" || p.color === "red") {
      // vertical movers (top / bottom): capture diagonally ±1 column
      d1 = [r + dr, c + 1]; d2 = [r + dr, c - 1];
    } else {
      // horizontal movers (left / right): capture diagonally ±1 row
      d1 = [r + 1, c + dc]; d2 = [r - 1, c + dc];
    }
    for (const [nr, nc] of [d1, d2]) {
      if (!inBounds(nr, nc) || !isPlayable(nr, nc)) continue;
      const t = get(nr, nc);
      if (t && t.color !== p.color) moves.push([nr, nc]);
    }
  }

  return moves;
}

/** Can any active piece of `attackerColor` attack square (tr, tc)? */
function squareAttackedBy(tr, tc, attackerColor) {
  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const p = get(r, c);
      if (!p || p.color !== attackerColor || eliminated[p.color]) continue;
      if (pseudoMoves(r, c).some(([mr, mc]) => mr === tr && mc === tc)) return true;
    }
  }
  return false;
}

/** Is the king of `color` currently in check? */
function isInCheck(color) {
  let kr = -1, kc = -1;
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const p = get(r, c);
      if (p && p.type === "k" && p.color === color) { kr = r; kc = c; }
    }
  if (kr < 0) return false;
  for (const col of TURN_ORDER) {
    if (col === color || eliminated[col]) continue;
    if (squareAttackedBy(kr, kc, col)) return true;
  }
  return false;
}

/** Find king position for a colour */
function findKing(color) {
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const p = get(r, c);
      if (p && p.type === "k" && p.color === color) return [r, c];
    }
  return null;
}

// ── castling move generation ───────────────────────────────────────
function getCastlingMoves(r, c) {
  const p = get(r, c);
  if (!p || p.type !== "k" || p.moved || eliminated[p.color]) return [];
  if (isInCheck(p.color)) return [];

  const options = CASTLING[p.color];
  if (!options) return [];
  const result = [];

  for (const opt of options) {
    const rook = get(opt.rookStart[0], opt.rookStart[1]);
    if (!rook || rook.type !== "r" || rook.color !== p.color || rook.moved) continue;

    // all squares between king and rook must be empty
    let clear = true;
    for (const [er, ec] of opt.emptySquares) {
      if (get(er, ec)) { clear = false; break; }
    }
    if (!clear) continue;

    // king must not pass through or land on an attacked square
    let safe = true;
    for (const [kr, kc] of opt.kingPath) {
      for (const col of TURN_ORDER) {
        if (col === p.color || eliminated[col]) continue;
        if (squareAttackedBy(kr, kc, col)) { safe = false; break; }
      }
      if (!safe) break;
    }
    if (!safe) continue;

    result.push(opt.kingEnd);
  }
  return result;
}

// ── legal move generation ──────────────────────────────────────────

function legalMovesFor(r, c) {
  const p = get(r, c);
  if (!p || eliminated[p.color]) return [];

  const raw = pseudoMoves(r, c);
  const legal = [];

  for (const [tr, tc] of raw) {
    const captured = board[tr][tc];
    board[tr][tc] = board[r][c];
    board[r][c] = null;
    const ok = !isInCheck(p.color);
    board[r][c] = board[tr][tc];
    board[tr][tc] = captured;
    if (ok) legal.push([tr, tc]);
  }

  // add castling moves for king
  if (p.type === "k") {
    for (const m of getCastlingMoves(r, c)) legal.push(m);
  }

  return legal;
}

function hasAnyLegalMove(color) {
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const p = get(r, c);
      if (p && p.color === color && !eliminated[color]) {
        if (legalMovesFor(r, c).length > 0) return true;
      }
    }
  return false;
}

// ── scoring helpers ────────────────────────────────────────────────
function addPoints(color, pts, reason) {
  scores[color] += pts;
  addLog(`${COLOR_NAMES[color]} +${pts} (${reason})`);
  renderScores();
}

function capturePoints(piece) {
  if (!piece) return 0;
  if (piece.promoted) return 1;
  return CAPTURE_PTS[piece.type] || 0;
}

// ── multi-check bonus ──────────────────────────────────────────────
// After moving a piece to (tr,tc), check if it simultaneously gives check
// to 2 or 3 enemy kings.
//   Queen:  +1 for 2 kings, +5 for 3 kings
//   Other:  +5 for 2 kings, +20 for 3 kings
function checkMultiCheckBonus(tr, tc, moverColor) {
  const piece = get(tr, tc);
  if (!piece) return;

  const attackedMoves = pseudoMoves(tr, tc);
  const checkedKings = [];

  for (const col of TURN_ORDER) {
    if (col === moverColor || eliminated[col]) continue;
    const kpos = findKing(col);
    if (!kpos) continue;
    if (attackedMoves.some(([mr, mc]) => mr === kpos[0] && mc === kpos[1])) {
      checkedKings.push(col);
    }
  }

  if (checkedKings.length >= 2) {
    const isQueen = piece.type === "q";
    let pts;
    if (checkedKings.length === 2) {
      pts = isQueen ? 1 : 5;
    } else {
      pts = isQueen ? 5 : 20;
    }
    const names = checkedKings.map(c => COLOR_NAMES[c]).join(", ");
    const pieceName = isQueen ? "dama" : SYM[piece.type];
    addPoints(moverColor, pts,
      `jaque múltiple con ${pieceName} a ${checkedKings.length} reyes: ${names}`);
    try{ playSound('multi-check'); }catch(e){}
  }
}

// ── make a move ────────────────────────────────────────────────────
function makeMove(sr, sc, tr, tc) {
  const mover  = get(sr, sc);
  const target = get(tr, tc);
  const currentColor = mover.color;

  // ── detect castling (king moves 2+ squares along one axis) ──
  const maxDelta = Math.max(Math.abs(tr - sr), Math.abs(tc - sc));
  let isCastling = false;
  if (mover.type === "k" && maxDelta >= 2) {
    isCastling = true;
    const options = CASTLING[currentColor];
    for (const opt of options) {
      if (opt.kingEnd[0] === tr && opt.kingEnd[1] === tc) {
        // move rook
        const rook = get(opt.rookStart[0], opt.rookStart[1]);
        board[opt.rookEnd[0]][opt.rookEnd[1]] = rook;
        board[opt.rookStart[0]][opt.rookStart[1]] = null;
        rook.moved = true;
        addLog(`${COLOR_NAMES[currentColor]} enroca.`);
        try{ playSound('castle'); }catch(e){}
        break;
      }
    }
  }

  // ── capture scoring (only active pieces give points) ──
  if (target && target.color !== mover.color && !isCastling) {
    if (!eliminated[target.color]) {
      const pts = capturePoints(target);
      if (pts > 0) addPoints(currentColor, pts, `captura ${SYM[target.type]}`);
    }
  }

  // play capture/move sound
  try{
    if (target && target.color !== mover.color && !isCastling) playSound('capture');
    else if (isCastling) {/* castle handled above */}
    else playSound('move');
  }catch(e){}

  // ── 50-move clock: reset on capture or pawn move, else increment ──
  const isCapture = target && target.color !== mover.color && !isCastling;
  const isPawnMove = mover.type === "p";
  if (isCapture || isPawnMove) halfmoveClock = 0;
  else halfmoveClock++;

  // move piece
  board[tr][tc] = mover;
  board[sr][sc] = null;
  mover.moved = true;
  lastMove = { from: [sr, sc], to: [tr, tc] };

  // pawn promotion
  if (mover.type === "p" && isPromotionSquare(tr, tc, mover.color)) {
    mover.type = "q";
    mover.promoted = true;
    addLog(`${COLOR_NAMES[mover.color]} corona un peón → ♛`);
    try{ playSound('promote'); }catch(e){}
  }

  // ── multi-check bonus ──
  checkMultiCheckBonus(tr, tc, currentColor);

  // ── check / checkmate detection (collect eliminations first) ──
  const toEliminate = [];
  for (const col of TURN_ORDER) {
    if (col === currentColor || eliminated[col]) continue;
    if (isInCheck(col)) {
      if (!hasAnyLegalMove(col)) {
        addPoints(currentColor, 20, `¡mate a ${COLOR_NAMES[col]}!`);
        toEliminate.push(col);
      }
    }
  }
  // perform eliminations after scoring to avoid interfering with checks to other players
  for (const col of toEliminate) eliminatePlayer(col);

  // ── draw condition checks (only if game not already over) ──
  if (!gameOver) {
    // Record position for triple-repetition
    const hash = boardHash();
    positionHistory[hash] = (positionHistory[hash] || 0) + 1;
    if (positionHistory[hash] >= 3) {
      endGameDraw("triple repetición de posición");
    }
  }
  if (!gameOver && halfmoveClock >= 200) {
    // 50 complete turns × 4 players = 200 half-moves
    endGameDraw("regla de 50 movimientos sin captura ni movimiento de peón");
  }
  if (!gameOver && isInsufficientMaterial()) {
    endGameDraw("material insuficiente (solo quedan reyes)");
  }

  if (!gameOver) advanceTurn();
}

function eliminatePlayer(color) {
  eliminated[color] = true;
  addLog(`${COLOR_NAMES[color]} eliminado.`);
  try{ playSound('mate'); }catch(e){}
  checkGameEnd();
}

function checkGameEnd() {
  const alive = TURN_ORDER.filter(c => !eliminated[c]);
  if (alive.length <= 1) {
    endGameByPoints();
  }
}

// ── board hash for repetition detection ────────────────────────────
function boardHash() {
  let h = '';
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const p = board[r][c];
      h += p ? (p.color[0] + p.type + (p.promoted ? 'P' : '')) : '.';
    }
  h += '|' + TURN_ORDER[turnIndex];
  return h;
}

// ── insufficient material check ────────────────────────────────────
function isInsufficientMaterial() {
  for (let r = 0; r < ROWS; r++)
    for (let c = 0; c < COLS; c++) {
      const p = board[r][c];
      if (p && p.type !== 'k') return false;
    }
  return true;
}

// ── end game: draw conditions → +10 pts to active players ──────────
function endGameDraw(reason) {
  if (gameOver) return;
  addLog(`Partida terminada: ${reason}.`);
  for (const col of TURN_ORDER) {
    if (!eliminated[col]) addPoints(col, 10, reason);
  }
  endGameByPoints();
}

// ── end game: declare winner by highest score ──────────────────────
function endGameByPoints() {
  if (gameOver) return;
  gameOver = true;
  // Find winner(s) by highest score
  let maxPts = -1;
  for (const col of TURN_ORDER) {
    if (scores[col] > maxPts) maxPts = scores[col];
  }
  const winners = TURN_ORDER.filter(c => scores[c] === maxPts);
  if (winners.length === 1) {
    addLog(`¡${COLOR_NAMES[winners[0]]} GANA con ${maxPts} puntos!`);
  } else {
    const names = winners.map(c => COLOR_NAMES[c]).join(', ');
    addLog(`¡Empate entre ${names} con ${maxPts} puntos!`);
  }
  renderScores();
}

function advanceTurn() {
  for (let i = 1; i <= 4; i++) {
    turnIndex = (turnIndex + 1) % 4;
    const col = TURN_ORDER[turnIndex];
    if (eliminated[col]) continue;

    // stalemate: not in check but no legal moves
    if (!isInCheck(col) && !hasAnyLegalMove(col)) {
      for (const other of TURN_ORDER) {
        if (other !== col && !eliminated[other]) {
          addPoints(other, 10, `ahogado de ${COLOR_NAMES[col]}`);
        }
      }
      eliminatePlayer(col);
      continue;
    }
    return;
  }
}

// ── rendering ──────────────────────────────────────────────────────
function render() {
  boardEl.innerHTML = "";
  const currentColor = TURN_ORDER[turnIndex];

  for (let r = 0; r < ROWS; r++) {
    for (let c = 0; c < COLS; c++) {
      const cell = document.createElement("div");
      cell.className = "cell";

      if (!isPlayable(r, c)) {
        cell.classList.add("blank");
        boardEl.appendChild(cell);
        continue;
      }

      cell.classList.add((r + c) % 2 === 0 ? "light" : "dark");
      cell.dataset.r = r;
      cell.dataset.c = c;

      if (lastMove) {
        const [fr, fc] = lastMove.from, [tr2, tc2] = lastMove.to;
        if (r === fr && c === fc) cell.classList.add("last-from");
        if (r === tr2 && c === tc2) cell.classList.add("last-to");
      }

      const piece = board[r][c];
      if (piece) {
        // map internal piece type to icon filename
        const TYPE_MAP = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
        // choose promoted queen icon when appropriate
        let typeName = TYPE_MAP[piece.type] || piece.type || 'piece';
        if (piece.promoted && piece.type === 'q') typeName = 'queenpromoted';

        // use gray icon for eliminated players (mate), otherwise the player's color
        const iconColor = eliminated[piece.color] ? 'gray' : piece.color;

        // preserve existing cell classes for styling/overlays
        if (eliminated[piece.color]) cell.classList.add('pc-dead');
        else cell.classList.add('pc-' + piece.color);

        // create image element referencing the prepared SVG icons
        const img = document.createElement('img');
        img.className = 'piece';
        img.src = `assets/icons/${typeName}-${iconColor}.svg`;
        img.alt = `${COLOR_NAMES[piece.color]} ${typeName}`;
        if (piece.promoted) img.classList.add('promoted');
        cell.appendChild(img);
      }

      if (!gameOver) cell.addEventListener("click", onCellClick);
      boardEl.appendChild(cell);
    }
  }

  if (!gameOver && isInCheck(currentColor)) {
    checkAlert.classList.remove("hidden");
    checkAlert.textContent = `¡JAQUE a ${COLOR_NAMES[currentColor]}!`;
  } else {
    checkAlert.classList.add("hidden");
  }

  updateTurnDisplay();
  highlightSelected();
}

function highlightSelected() {
  if (!selected) return;
  const [sr, sc] = selected;
  const cells = boardEl.children;
  const selIdx = sr * COLS + sc;
  if (cells[selIdx]) cells[selIdx].classList.add("sel");
  for (const [mr, mc] of legalMoves) {
    const idx = mr * COLS + mc;
    const cell = cells[idx];
    if (!cell) continue;
    const t = get(mr, mc);
    cell.classList.add(t && t.color !== get(sr, sc).color ? "capture" : "highlight");
  }
}

function renderScores() {
  for (const col of TURN_ORDER) {
    const el = document.getElementById("score-" + col);
    if (!el) continue;
    el.querySelector("b").textContent = scores[col];
    el.classList.toggle("elim", !!eliminated[col]);
  }
}

function updateTurnDisplay() {
  const col = TURN_ORDER[turnIndex];
  turnEl.textContent = COLOR_NAMES[col];
  turnEl.style.color = gameOver ? "#888" : `var(--${col})`;
  if (gameOver) turnEl.textContent = "Partida terminada";
}

function addLog(msg) {
  const p = document.createElement("p");
  p.textContent = msg;
  logEl.prepend(p);
}

// ── AI integration ─────────────────────────────────────────────────
let aiThinking = false;   // guard to avoid double-fire

function tryAIMove() {
  if (gameOver || aiThinking) return;
  const col = TURN_ORDER[turnIndex];
  if (playerType[col] !== 'machine') return;

  aiThinking = true;
  // Small delay so the board renders before the AI thinks
  setTimeout(() => {
    try {
      if (typeof ChessAI !== 'undefined' && ChessAI.getBestMove) {
        const move = ChessAI.getBestMove(col, { agent: aiLevel[col] || 'random' });
        if (move) {
          makeMove(move.from[0], move.from[1], move.to[0], move.to[1]);
          selected = null; legalMoves = [];
          render();
          aiThinking = false;
          // Chain: if the next player is also a machine, keep going
          tryAIMove();
          return;
        }
      }
    } catch (e) {
      console.error('AI error:', e);
    }
    aiThinking = false;
  }, 150);
}

// ── input ──────────────────────────────────────────────────────────
function onCellClick(e) {
  if (gameOver) return;
  // Block clicks when it's a machine's turn
  const currentColor = TURN_ORDER[turnIndex];
  if (playerType[currentColor] === 'machine') return;
  const el = e.currentTarget;
  if (el.classList.contains("blank")) return;
  const r = Number(el.dataset.r), c = Number(el.dataset.c);
  const piece = get(r, c);

  if (selected) {
    if (legalMoves.some(([mr, mc]) => mr === r && mc === c)) {
      makeMove(selected[0], selected[1], r, c);
      selected = null; legalMoves = [];
      render(); return;
    }
    if (piece && piece.color === currentColor && !eliminated[piece.color]) {
      selected = [r, c]; legalMoves = legalMovesFor(r, c);
      try{ playSound('select'); }catch(e){}
      render(); return;
    }
    selected = null; legalMoves = [];
    render(); return;
  }

  if (piece && piece.color === currentColor && !eliminated[currentColor]) {
    selected = [r, c]; legalMoves = legalMovesFor(r, c);
    render();
  }
}

// After a human move completes (click → makeMove → render), check if next is AI
// We hook into render: after every render, try AI
const _origRender = render;
render = function () {
  _origRender();
  // Defer AI to next tick so the board paints first
  if (!gameOver) setTimeout(tryAIMove, 0);
};

// ── restart ────────────────────────────────────────────────────────
function restart() {
  eliminated = { red: false, blue: false, green: false, yellow: false };
  scores     = { red: 0, blue: 0, green: 0, yellow: 0 };
  turnIndex       = 0;
  selected        = null;
  legalMoves      = [];
  lastMove        = null;
  gameOver        = false;
  halfmoveClock   = 0;
  positionHistory = {};
  logEl.innerHTML = "";
  initPieces();
  // apply selected palette (default currentPaletteIndex)
  applyPaletteIndex(currentPaletteIndex);
  renderScores();
  render();
}

restartBtn.addEventListener("click", restart);

// ── player-type panel ──────────────────────────────────────────────
const playerPanel = document.getElementById('player-panel');
function renderPlayerPanel() {
  if (!playerPanel) return;
  playerPanel.innerHTML = '<h3>Jugadores</h3>';
  for (const col of TURN_ORDER) {
    const row = document.createElement('div');
    row.className = 'pp-row';
    const dot = document.createElement('span');
    dot.className = `dot ${col}-dot`;
    row.appendChild(dot);
    const label = document.createElement('span');
    label.textContent = ` ${COLOR_NAMES[col]}: `;
    row.appendChild(label);
    const btn = document.createElement('button');
    btn.className = 'pp-btn';
    btn.textContent = playerType[col] === 'human' ? 'Humano' : 'Máquina';

    // AI level selector (hidden when human) — built from agent registry
    const lvlSel = document.createElement('select');
    lvlSel.className = 'pp-lvl';
    const registry = (window.ChessAI && ChessAI.agentRegistry) || [];
    for (const entry of registry) {
      const o = document.createElement('option');
      o.value = entry.key; o.textContent = entry.label;
      if (entry.key === aiLevel[col]) o.selected = true;
      lvlSel.appendChild(o);
    }
    lvlSel.style.display = playerType[col] === 'machine' ? '' : 'none';
    lvlSel.addEventListener('change', () => { aiLevel[col] = lvlSel.value; });

    btn.addEventListener('click', () => {
      playerType[col] = playerType[col] === 'human' ? 'machine' : 'human';
      btn.textContent = playerType[col] === 'human' ? 'Humano' : 'Máquina';
      lvlSel.style.display = playerType[col] === 'machine' ? '' : 'none';
    });
    row.appendChild(btn);
    row.appendChild(lvlSel);
    playerPanel.appendChild(row);
  }
}
// Delay rendering the player panel until agents have registered (they are
// loaded after this script). Poll briefly and fall back to sensible defaults.
function initPlayerPanel() {
  var attempts = 0, maxAttempts = 20;
  function tryRender() {
    attempts++;
    var reg = (window.ChessAI && ChessAI.agentRegistry);
    if (Array.isArray(reg) && reg.length) {
      renderPlayerPanel();
    } else if (attempts < maxAttempts) {
      setTimeout(tryRender, 100);
    } else {
      // fallback registry so the UI isn't empty
      window.ChessAI = window.ChessAI || {};
      ChessAI.agentRegistry = ChessAI.agentRegistry || [
        { key: 'random', label: 'Random' },
        { key: 'greedy', label: 'Greedy' },
        { key: 'minimax', label: 'Minimax' },
        { key: 'neural', label: 'Neural' }
      ];
      renderPlayerPanel();
    }
  }
  tryRender();
}
initPlayerPanel();
// Prev/Next palette handlers (no logging)
if (prevBgBtn) prevBgBtn.addEventListener('click', ()=>{
  const next = (currentPaletteIndex - 1 + colorPalettes.length) % colorPalettes.length;
  applyPaletteIndex(next);
  render();
});
if (nextBgBtn) nextBgBtn.addEventListener('click', ()=>{
  const next = (currentPaletteIndex + 1) % colorPalettes.length;
  applyPaletteIndex(next);
  render();
});

// --- Audio helpers (uses WebAudio) ---
function initAudio(){ if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)(); }
function playTone(freq, type = 'sine', dur = 0.12, gain = 0.12){
  if (!soundsEnabled) return; initAudio(); const t0 = audioCtx.currentTime; const o = audioCtx.createOscillator(); const g = audioCtx.createGain(); o.type = type; o.frequency.value = freq; g.gain.setValueAtTime(gain, t0); g.gain.exponentialRampToValueAtTime(0.001, t0 + dur); o.connect(g); g.connect(audioCtx.destination); o.start(t0); o.stop(t0 + dur + 0.02);
}
function playSound(name){ if (!soundsEnabled) return; switch(name){ case 'select': playTone(880,'sine',0.06,0.07); break; case 'move': playTone(660,'sine',0.09,0.08); break; case 'capture': playTone(440,'square',0.12,0.12); break; case 'check': playTone(1100,'sine',0.14,0.14); break; case 'multi-check': playTone(1200,'sawtooth',0.18,0.16); break; case 'mate': playTone(200,'sine',0.6,0.18); break; case 'promote': playTone(1400,'triangle',0.18,0.14); break; case 'castle': playTone(900,'sine',0.12,0.12); break; default: playTone(700,'sine',0.08,0.07);} }

// mute toggle restore
if (muteBtn){ const saved = localStorage.getItem('aj4_sounds'); if (saved === 'off'){ soundsEnabled = false; muteBtn.textContent = 'Sonidos: OFF'; } muteBtn.addEventListener('click', ()=>{ soundsEnabled = !soundsEnabled; muteBtn.textContent = `Sonidos: ${soundsEnabled? 'ON':'OFF'}`; localStorage.setItem('aj4_sounds', soundsEnabled? 'on':'off'); if (soundsEnabled) initAudio(); }); }

restart();
