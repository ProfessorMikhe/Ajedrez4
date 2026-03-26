/* ai/agents/tfjs.js
   Carga un modelo exportado por el notebook (chess4_nn_weights.json)
   y expone ChessAI.agents.tfjs(color) que evalúa movimientos con la red.
   - Intenta cargar 'training/chess4_nn_weights.json'
   - Si no está disponible, no rompe: cae a un agente random
*/
(function(){
  'use strict';
  var _root = (typeof window !== 'undefined') ? window : self;
  if (!_root.ChessAI) _root.ChessAI = {};
  var ChessAI = _root.ChessAI;
  ChessAI.tfModel = { loaded: false, model: null };

  async function loadCustomJSON(path){
    const res = await fetch(path);
    if (!res.ok) throw new Error('No se pudo cargar: '+path);
    return res.json();
  }

  function buildModelTFJS(){
    // Arquitectura equivalente a la usada en el notebook
    const input = tf.input({shape: [14,14,29]});
    let x = tf.layers.conv2d({filters:32,kernelSize:3,padding:'same',activation:'relu',name:'conv1'}).apply(input);
    x = tf.layers.batchNormalization().apply(x);
    x = tf.layers.conv2d({filters:64,kernelSize:3,padding:'same',activation:'relu',name:'conv2'}).apply(x);
    x = tf.layers.batchNormalization().apply(x);
    x = tf.layers.conv2d({filters:32,kernelSize:3,padding:'same',activation:'relu',name:'conv3'}).apply(x);
    x = tf.layers.globalAveragePooling2d().apply(x);
    x = tf.layers.dense({units:128,activation:'relu',name:'value_fc1'}).apply(x);
    x = tf.layers.dense({units:64,activation:'relu',name:'value_fc2'}).apply(x);
    const out = tf.layers.dense({units:1,activation:'tanh',name:'value_out'}).apply(x);
    return tf.model({inputs: input, outputs: out});
  }

  async function loadWeightsIntoModel(model, json){
    // json.weights is an array of nested arrays; json.layers contains shapes grouped per layer
    const flatShapes = [];
    for (const layer of (json.layers||[])){
      for (const s of layer.shapes) flatShapes.push(s);
    }
    if (flatShapes.length !== json.weights.length) {
      // Fallback: attempt to infer shapes from weights themselves
    }
    const tensors = [];
    for (let i=0;i<json.weights.length;i++){
      const arr = json.weights[i];
      const shape = flatShapes[i] || null;
      const t = shape ? tf.tensor(arr, shape) : tf.tensor(arr);
      tensors.push(t);
    }
    model.setWeights(tensors);
    // dispose tensors after setWeights
    tensors.forEach(t=>t.dispose());
    return model;
  }

  // Encoder: convierte el board JS (objetos) a Float32Array shape [14,14,29]
  function encodeBoardJS(color){
    const ROWS = 14, COLS = 14;
    const channels = 29;
    const tensor = new Float32Array(ROWS * COLS * channels);
    function idx(r,c,ch){ return (r*COLS + c)*channels + ch; }
    for (let r=0;r<14;r++){
      for (let c=0;c<14;c++){
        const p = _root.board[r] && _root.board[r][c];
        if (p){
          const colorIdx = { yellow:0, green:1, red:2, blue:3 }[p.color];
          const typeIdx = { p:0, n:1, b:2, r:3, q:4, k:5 }[p.type];
          if (typeof colorIdx === 'number' && typeof typeIdx === 'number'){
            tensor[idx(r,c, colorIdx*6 + typeIdx)] = 1.0;
          }
        }
        if (typeof _root.isPlayable === 'function' && _root.isPlayable(r,c)) tensor[idx(r,c,24)] = 1.0;
      }
    }
    // eliminated channels
    const elim = _root.eliminated || {};
    const colorKeys = ['yellow','green','red','blue'];
    for (let i=0;i<4;i++) if (elim[colorKeys[i]]){
      for (let r=0;r<14;r++) for (let c=0;c<14;c++) tensor[idx(r,c,25+i)] = 1.0;
    }
    // rotate perspective so that `color` becomes channels 0-5
    if (color && color !== 'yellow'){
      const pi = { yellow:0, green:1, red:2, blue:3 }[color];
      if (pi){
        // perform channel roll for piece channels
        const out = new Float32Array(tensor.length);
        for (let r=0;r<14;r++) for (let c=0;c<14;c++){
          for (let ch=0; ch<24; ch++){
            // compute source channel after roll
            const srcGroup = Math.floor(ch/6);
            const srcIdx = ch % 6;
            const srcGroupFrom = (srcGroup + pi) % 4;
            const srcCh = srcGroupFrom*6 + srcIdx;
            out[idx(r,c,ch)] = tensor[idx(r,c,srcCh)];
          }
          // copy mask and eliminated (rotate eliminated)
          out[idx(r,c,24)] = tensor[idx(r,c,24)];
          for (let e=0;e<4;e++) out[idx(r,c,25+e)] = tensor[idx(r,c,25+((e+pi)%4))];
        }
        return out;
      }
    }
    return tensor;
  }

  // Main loader: try to load TF.js-compatible model first, else load custom JSON
  async function tryLoadModel(){
    try{
      // prefer tf.loadLayersModel if tfjs model exists
      const tfjsPath = 'training/tfjs_model/model.json';
      let resp = await fetch(tfjsPath, {method:'HEAD'});
      if (resp.ok){
        ChessAI.tfModel.model = await tf.loadLayersModel(tfjsPath);
        ChessAI.tfModel.loaded = true;
        console.log('TF.js model loaded from', tfjsPath);
        return;
      }
    }catch(e){ /* ignore */ }
    try{
      const customPath = 'training/chess4_nn_weights.json';
      const json = await loadCustomJSON(customPath);
      const model = buildModelTFJS();
      await loadWeightsIntoModel(model, json);
      ChessAI.tfModel.model = model; ChessAI.tfModel.loaded = true;
      console.log('Custom weights loaded from', customPath);
    }catch(err){
      console.warn('No TF model available in training/:', err.message);
      ChessAI.tfModel.loaded = false; ChessAI.tfModel.model = null;
    }
  }

  // Expose a synchronous agent function compatible with existing API
  ChessAI.agents = ChessAI.agents || {};
  ChessAI.agents.tfjs = function(color){
    // If model not loaded yet, fallback to random
    if (!ChessAI.tfModel.loaded || !ChessAI.tfModel.model) return ChessAI.agents.random(color);
    const model = ChessAI.tfModel.model;
    const moves = ChessAI.getAllLegalMoves(color);
    if (!moves || moves.length === 0) return null;
    let best = null, bestS = -Infinity;
    for (let i=0;i<moves.length;i++){
      const mv = moves[i];
      const undo = ChessAI._makeSimMove(mv);
      // encode global board
      const arr = encodeBoardJS(color);
      const t = tf.tensor(arr, [1,14,14,29]);
      const out = model.predict(t);
      const s = out.dataSync()[0];
      out.dispose(); t.dispose();
      ChessAI._unmakeSimMove(undo);
      if (s > bestS){ bestS = s; best = mv; }
    }
    return best;
  };

  // Kick off loading in background
  if (typeof tf === 'undefined'){
    console.warn('tf (TensorFlow.js) not found — tfjs agent will try to load custom model if available once tf is added.');
  }
  // Attempt load after small delay so tf may be available
  setTimeout(()=>{ if (typeof tf !== 'undefined') tryLoadModel(); else console.warn('TF.js missing: include TF.js via CDN to enable NN agent.'); }, 500);

  ChessAI.registerAgent('neural', 'Neural', function (color) {
    return ChessAI.agents.tfjs ? ChessAI.agents.tfjs(color) : ChessAI.agents.random(color);
  }, 30);
})();
