/* 麻將牌圖標：使用 FluffyStuff/riichi-mahjong-tiles 的 CC0 向量牌面。
 * 全部牌都以 SVG 圖像顯示，不再用「1萬／東」等文字冒充牌。 */
(function(root){
  'use strict';
  var T = root.ReviewEngine || (typeof require !== 'undefined' ? require('./engine.js') : null);
  var FILES = [
    'Man1','Man2','Man3','Man4','Man5','Man6','Man7','Man8','Man9',
    'Pin1','Pin2','Pin3','Pin4','Pin5','Pin6','Pin7','Pin8','Pin9',
    'Sou1','Sou2','Sou3','Sou4','Sou5','Sou6','Sou7','Sou8','Sou9',
    'Ton','Nan','Shaa','Pei','Haku','Hatsu','Chun'
  ];
  var NAMES = [
    '一萬','二萬','三萬','四萬','五萬','六萬','七萬','八萬','九萬',
    '一筒','二筒','三筒','四筒','五筒','六筒','七筒','八筒','九筒',
    '一索','二索','三索','四索','五索','六索','七索','八索','九索',
    '東','南','西','北','白','發','中'
  ];
  var RED_FILES = { '0m': 'Man5-Dora', '0p': 'Pin5-Dora', '0s': 'Sou5-Dora' };
  var NEXT = (function(){
    var a = [];
    for (var i = 0; i < 34; i++){
      if (i < 27) a[i] = (Math.floor(i / 9) * 9) + ((i % 9 + 1) % 9);
      else if (i < 31) a[i] = 27 + ((i - 27 + 1) % 4);
      else a[i] = 31 + ((i - 31 + 1) % 3);
    }
    return a;
  })();

  function indexOf(tile){ return T.tileIndex(tile); }
  function fileOf(tile){
    if (tile === 'back' || tile === 'Back') return 'Back';
    if (typeof tile === 'string' && RED_FILES[tile]) return RED_FILES[tile];
    return FILES[indexOf(tile)];
  }
  function nameOf(tile){
    if (tile === 'back' || tile === 'Back') return '牌背';
    return NAMES[indexOf(tile)];
  }
  function src(tile){ return 'tiles/' + fileOf(tile) + '.svg'; }
  function code(tile){
    if (tile === 'back') return 'back';
    try { return T.tileText(indexOf(tile)); } catch(e){ return 'back'; }
  }
  function redCode(tile){
    if (typeof tile === 'string' && RED_FILES[tile]) return tile;
    return code(tile);
  }
  function html(tile, cls, title){
    return '<img class="mj-tile ' + (cls || '') + '" src="' + src(tile) + '" alt="' + (title || nameOf(tile)) + '" title="' + (title || nameOf(tile)) + '" draggable="false">';
  }
  /* dora tile for an indicator (指示牌 → 寶牌) */
  function doraIndex(tile){ return NEXT[indexOf(tile)]; }
  function dora(tile){ return T.tileText(NEXT[indexOf(tile)]); }
  function all(){
    return FILES.map(function(_, i){ return { code: T.tileText(i), file: FILES[i], name: NAMES[i] }; });
  }
  function back(cls){ return html('back', cls, '牌背'); }
  root.MahjongTiles = {
    FILES: FILES, NAMES: NAMES, indexOf: indexOf, fileOf: fileOf, nameOf: nameOf, src: src,
    html: html, code: code, redCode: redCode, doraIndex: doraIndex, dora: dora,
    doraCode: function(tile){ return T.tileText(NEXT[indexOf(tile)]); },
    all: all, back: back
  };
})(typeof window !== 'undefined' ? window : globalThis);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.MahjongTiles;
