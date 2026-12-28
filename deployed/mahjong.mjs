var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __commonJS = (cb, mod) => function __require2() {
  return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// miniprogram/hall/match.js
var require_match = __commonJS({
  "miniprogram/hall/match.js"(exports, module) {
    var defaultMinDealerMa = 20;
    var legacyMinDealerMa = 6;
    var maxInitialDealerMa = 136;
    var bloodCaps = [5, 6, 7];
    var legacyBloodCaps = [3, 4, 5];
    function validMinDealerMa(count) {
      return Number.isInteger(count) && count >= 0 && count <= maxInitialDealerMa;
    }
    module.exports = {
      bloodCaps,
      legacyBloodCaps,
      practiceRoundLimits: [4, 8, 16, 32],
      roundLimits: [4, 8, 12, 16, 32],
      defaultRoundLimit: 8,
      defaultMinDealerMa,
      legacyMinDealerMa,
      maxInitialDealerMa,
      validMinDealerMa
    };
  }
});

// miniprogram/mahjong/match.js
var require_match2 = __commonJS({
  "miniprogram/mahjong/match.js"(exports, module) {
    module.exports = require_match();
  }
});

// miniprogram/mahjong/engine/tiles.js
var require_tiles = __commonJS({
  "miniprogram/mahjong/engine/tiles.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.TERMINAL_HONOR_INDICES = exports.TILE_IDS = void 0;
    exports.isTileId = isTileId;
    exports.tileIndex = tileIndex5;
    exports.tileFromIndex = tileFromIndex;
    exports.tileLabel = tileLabel;
    exports.tileShortLabel = tileShortLabel;
    exports.isHonorIndex = isHonorIndex;
    exports.isSuitedIndex = isSuitedIndex;
    exports.suitOfIndex = suitOfIndex;
    exports.rankOfIndex = rankOfIndex;
    exports.isTerminalIndex = isTerminalIndex;
    exports.isTerminalOrHonorIndex = isTerminalOrHonorIndex;
    exports.nextDora = nextDora3;
    exports.emptyCounts = emptyCounts;
    exports.countsFromTiles = countsFromTiles5;
    exports.tilesFromCounts = tilesFromCounts;
    exports.physicalTilesForMeld = physicalTilesForMeld;
    exports.isClosedHand = isClosedHand2;
    exports.knownPhysicalCounts = knownPhysicalCounts2;
    exports.validatePhysicalCounts = validatePhysicalCounts;
    exports.parseCompactTiles = parseCompactTiles;
    exports.TILE_IDS = [
      "1m",
      "2m",
      "3m",
      "4m",
      "5m",
      "6m",
      "7m",
      "8m",
      "9m",
      "1p",
      "2p",
      "3p",
      "4p",
      "5p",
      "6p",
      "7p",
      "8p",
      "9p",
      "1s",
      "2s",
      "3s",
      "4s",
      "5s",
      "6s",
      "7s",
      "8s",
      "9s",
      "east",
      "south",
      "west",
      "north",
      "red",
      "green",
      "white"
    ];
    var TILE_INDEX = new Map(exports.TILE_IDS.map((tile, index) => [tile, index]));
    var HONOR_LABELS = {
      east: "\u4E1C",
      south: "\u5357",
      west: "\u897F",
      north: "\u5317",
      red: "\u4E2D",
      green: "\u53D1",
      white: "\u767D"
    };
    var SUIT_LABELS = {
      m: "\u4E07",
      p: "\u7B52",
      s: "\u7D22"
    };
    var HONOR_DORA = [
      "east",
      "south",
      "west",
      "north",
      "red",
      "green",
      "white"
    ];
    exports.TERMINAL_HONOR_INDICES = [
      0,
      8,
      9,
      17,
      18,
      26,
      27,
      28,
      29,
      30,
      31,
      32,
      33
    ];
    function isTileId(value) {
      return typeof value === "string" && TILE_INDEX.has(value);
    }
    function tileIndex5(tile) {
      var _a;
      return (_a = TILE_INDEX.get(tile)) !== null && _a !== void 0 ? _a : -1;
    }
    function tileFromIndex(index) {
      const tile = exports.TILE_IDS[index];
      if (!tile) {
        throw new RangeError(`\u672A\u77E5\u724C\u7D22\u5F15\uFF1A${index}`);
      }
      return tile;
    }
    function tileLabel(tile) {
      if (tile in HONOR_LABELS)
        return HONOR_LABELS[tile];
      const rank = tile.slice(0, 1);
      const suit = tile.slice(1);
      return `${rank}${SUIT_LABELS[suit]}`;
    }
    function tileShortLabel(tile) {
      if (tile in HONOR_LABELS)
        return HONOR_LABELS[tile];
      return tileLabel(tile);
    }
    function isHonorIndex(index) {
      return index >= 27;
    }
    function isSuitedIndex(index) {
      return index >= 0 && index < 27;
    }
    function suitOfIndex(index) {
      if (!isSuitedIndex(index))
        return null;
      return Math.floor(index / 9);
    }
    function rankOfIndex(index) {
      if (!isSuitedIndex(index))
        return null;
      return index % 9 + 1;
    }
    function isTerminalIndex(index) {
      const rank = rankOfIndex(index);
      return rank === 1 || rank === 9;
    }
    function isTerminalOrHonorIndex(index) {
      return isHonorIndex(index) || isTerminalIndex(index);
    }
    function nextDora3(indicator) {
      const index = tileIndex5(indicator);
      if (index < 27) {
        const suitStart = Math.floor(index / 9) * 9;
        const next = suitStart + (index - suitStart + 1) % 9;
        return tileFromIndex(next);
      }
      const honorPosition = HONOR_DORA.indexOf(indicator);
      return HONOR_DORA[(honorPosition + 1) % HONOR_DORA.length];
    }
    function emptyCounts() {
      return Array.from({ length: exports.TILE_IDS.length }, () => 0);
    }
    function countsFromTiles5(tiles10) {
      const counts = emptyCounts();
      for (const tile of tiles10)
        counts[tileIndex5(tile)] += 1;
      return counts;
    }
    function tilesFromCounts(counts) {
      const tiles10 = [];
      counts.forEach((count, index) => {
        for (let copy = 0; copy < count; copy += 1)
          tiles10.push(tileFromIndex(index));
      });
      return tiles10;
    }
    function physicalTilesForMeld(meld) {
      const count = meld.kind === "pon" ? 3 : 4;
      return Array.from({ length: count }, () => meld.tile);
    }
    function isClosedHand2(melds) {
      return melds.every((meld) => meld.kind === "concealedKan");
    }
    function knownPhysicalCounts2({ concealedTiles, melds, doraIndicators = [], publicTiles = [], opponentDiscards = [], opponentMelds = [] }) {
      return countsFromTiles5([
        ...concealedTiles,
        ...melds.flatMap(physicalTilesForMeld),
        ...doraIndicators,
        ...publicTiles,
        ...opponentDiscards,
        ...opponentMelds.flatMap(physicalTilesForMeld)
      ]);
    }
    function validatePhysicalCounts(counts) {
      const issues = [];
      counts.forEach((count, index) => {
        if (count > 4) {
          issues.push({
            code: "TOO_MANY_COPIES",
            message: `${tileLabel(tileFromIndex(index))}\u51FA\u73B0\u4E86${count}\u5F20\uFF0C\u540C\u4E00\u79CD\u724C\u6700\u591A4\u5F20\u3002`
          });
        }
      });
      return issues;
    }
    function parseCompactTiles(input) {
      var _a;
      const result = [];
      const chunks = input.trim().split(/\s+/).filter(Boolean);
      const honorMap = {
        E: "east",
        S: "south",
        W: "west",
        N: "north",
        C: "red",
        F: "green",
        P: "white",
        \u4E1C: "east",
        \u5357: "south",
        \u897F: "west",
        \u5317: "north",
        \u4E2D: "red",
        \u53D1: "green",
        \u767D: "white"
      };
      for (const chunk of chunks) {
        const suited = chunk.match(/^([1-9]+)([mps])$/i);
        if (suited) {
          for (const rank of suited[1])
            result.push(`${rank}${suited[2].toLowerCase()}`);
          continue;
        }
        for (const character of chunk) {
          const honor = (_a = honorMap[character.toUpperCase()]) !== null && _a !== void 0 ? _a : honorMap[character];
          if (!honor)
            throw new Error(`\u65E0\u6CD5\u8BC6\u522B\u724C\u7EC4\uFF1A${chunk}`);
          result.push(honor);
        }
      }
      return result;
    }
  }
});

// miniprogram/mahjong/engine/decompose.js
var require_decompose = __commonJS({
  "miniprogram/mahjong/engine/decompose.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.decomposeStandard = decomposeStandard;
    exports.isSevenPairs = isSevenPairs;
    exports.dragonPairCount = dragonPairCount;
    exports.isKokushi = isKokushi;
    exports.isPureNineGates = isPureNineGates;
    var tiles_js_1 = require_tiles();
    function componentFromMeld(meld) {
      return {
        type: meld.kind === "pon" ? "triplet" : "kong",
        tile: (0, tiles_js_1.tileIndex)(meld.tile),
        concealed: meld.kind === "concealedKan",
        source: meld.kind
      };
    }
    function decomposeStandard(concealedCounts, fixedMelds = []) {
      const work = [...concealedCounts];
      const neededMelds = 4 - fixedMelds.length;
      if (neededMelds < 0)
        return [];
      const results = [];
      const components = [];
      function visit(index, pair) {
        while (index < 34 && work[index] === 0)
          index += 1;
        if (index >= 34) {
          if (pair !== null && components.length === neededMelds) {
            results.push({
              melds: [...fixedMelds.map(componentFromMeld), ...components],
              pair
            });
          }
          return;
        }
        if (components.length > neededMelds)
          return;
        if (pair === null && work[index] >= 2) {
          work[index] -= 2;
          visit(index, index);
          work[index] += 2;
        }
        if (components.length < neededMelds && work[index] >= 3) {
          work[index] -= 3;
          components.push({
            type: "triplet",
            tile: index,
            concealed: true,
            source: "hand"
          });
          visit(index, pair);
          components.pop();
          work[index] += 3;
        }
        if (components.length < neededMelds && index < 27 && index % 9 <= 6 && work[index + 1] > 0 && work[index + 2] > 0) {
          work[index] -= 1;
          work[index + 1] -= 1;
          work[index + 2] -= 1;
          components.push({
            type: "sequence",
            start: index,
            concealed: true
          });
          visit(index, pair);
          components.pop();
          work[index] += 1;
          work[index + 1] += 1;
          work[index + 2] += 1;
        }
      }
      visit(0, null);
      return deduplicateDecompositions(results);
    }
    function decompositionKey(decomposition) {
      const melds = decomposition.melds.map((meld) => meld.type === "sequence" ? `s${meld.start}` : `${meld.type === "kong" ? "k" : "t"}${meld.tile}${meld.concealed ? "c" : "o"}`).sort().join(",");
      return `${melds}|p${decomposition.pair}`;
    }
    function deduplicateDecompositions(decompositions) {
      const seen = /* @__PURE__ */ new Set();
      return decompositions.filter((decomposition) => {
        const key = decompositionKey(decomposition);
        if (seen.has(key))
          return false;
        seen.add(key);
        return true;
      });
    }
    function isSevenPairs(counts) {
      if (counts.reduce((total2, count) => total2 + count, 0) !== 14)
        return false;
      return counts.reduce((pairs, count) => pairs + Math.floor(count / 2), 0) === 7;
    }
    function dragonPairCount(counts) {
      return counts.filter((count) => count === 4).length;
    }
    function isKokushi(counts) {
      const required = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
      if (counts.reduce((total2, count) => total2 + count, 0) !== 14)
        return false;
      if (required.some((index) => counts[index] === 0))
        return false;
      if (counts.some((count, index) => count > 0 && !required.includes(index)))
        return false;
      return required.some((index) => counts[index] >= 2);
    }
    function isPureNineGates(counts, winTile) {
      if (counts.reduce((total2, count) => total2 + count, 0) !== 14)
        return false;
      const winIndex = (0, tiles_js_1.tileIndex)(winTile);
      if (winIndex < 0 || winIndex >= 27 || counts[winIndex] === 0)
        return false;
      const suit = Math.floor(winIndex / 9);
      if (counts.some((count, index) => count > 0 && (index >= 27 || Math.floor(index / 9) !== suit))) {
        return false;
      }
      const beforeWin = [...counts];
      beforeWin[winIndex] -= 1;
      const start = suit * 9;
      const expected = [3, 1, 1, 1, 1, 1, 1, 1, 3];
      return expected.every((count, offset) => beforeWin[start + offset] === count);
    }
  }
});

// miniprogram/mahjong/engine/types.js
var require_types = __commonJS({
  "miniprogram/mahjong/engine/types.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.DEFAULT_CONTEXT = exports.MELD_KINDS = void 0;
    exports.MELD_KINDS = ["pon", "openKan", "concealedKan", "addedKan"];
    exports.DEFAULT_CONTEXT = {
      winMethod: "ron",
      riichi: false,
      firstRon: false,
      firstTsumo: false,
      rinshan: false,
      robbingKan: false,
      haitei: false,
      heavenly: false,
      earthly: false,
      redDie: 1,
      whiteDie: 1
    };
  }
});

// miniprogram/mahjong/engine/scoring.js
var require_scoring = __commonJS({
  "miniprogram/mahjong/engine/scoring.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.validateWinContext = validateWinContext;
    exports.scoreWinningHand = scoreWinningHand;
    exports.qualifiedFourthSetWaits = qualifiedFourthSetWaits;
    exports.describeFullHand = describeFullHand;
    var decompose_js_1 = require_decompose();
    var tiles_js_1 = require_tiles();
    var types_js_1 = require_types();
    var qualification = (code, label, fan) => ({
      code,
      label,
      fan,
      category: "qualification"
    });
    var bonus = (code, label, fan) => ({
      code,
      label,
      fan,
      category: "bonus"
    });
    function sumFan(entries) {
      return entries.reduce((total2, entry) => total2 + entry.fan, 0);
    }
    function allPhysicalTiles(concealedTiles, melds) {
      return [...concealedTiles, ...melds.flatMap(tiles_js_1.physicalTilesForMeld)];
    }
    function doraCount(tiles10, indicators) {
      const doraTargets = indicators.map(tiles_js_1.nextDora);
      return tiles10.reduce((total2, tile) => total2 + doraTargets.filter((target) => target === tile).length, 0);
    }
    function qualifiedFourthSetWaits(melds, indicators) {
      const fixedTiles = melds.flatMap(tiles_js_1.physicalTilesForMeld);
      const fixedDora = doraCount(fixedTiles, indicators);
      return tiles_js_1.TILE_IDS.filter((wait) => {
        if (fixedTiles.includes(wait)) return false;
        const score = scoreWinningHand({
          concealedTiles: [wait, wait],
          melds,
          winTile: wait,
          context: { winMethod: "tsumo" }
        });
        return score.legal && score.totalFan + fixedDora >= 6;
      });
    }
    function suitFacts(counts) {
      const suits = /* @__PURE__ */ new Set();
      let hasHonors = false;
      let hasSuited = false;
      counts.forEach((count, index) => {
        if (count === 0)
          return;
        if ((0, tiles_js_1.isHonorIndex)(index)) {
          hasHonors = true;
        } else {
          hasSuited = true;
          const suit = (0, tiles_js_1.suitOfIndex)(index);
          if (suit !== null)
            suits.add(suit);
        }
      });
      return { suits, hasHonors, hasSuited };
    }
    function compositionQualifications(counts) {
      const entries = [];
      const facts = suitFacts(counts);
      if (facts.suits.size === 1 && facts.hasSuited) {
        entries.push(facts.hasHonors ? qualification("half-flush", "\u6DF7\u4E00\u8272", 3) : qualification("full-flush", "\u6E05\u4E00\u8272", 6));
      }
      const used = counts.map((count, index) => ({ count, index })).filter(({ count }) => count > 0);
      const allHonors = used.length > 0 && used.every(({ index }) => (0, tiles_js_1.isHonorIndex)(index));
      const allTerminalOrHonor = used.length > 0 && used.every(({ index }) => (0, tiles_js_1.isTerminalOrHonorIndex)(index));
      const hasTerminal = used.some(({ index }) => (0, tiles_js_1.isTerminalIndex)(index));
      if (allHonors) {
        entries.push(qualification("all-honors", "\u5B57\u4E00\u8272", 20));
      } else if (allTerminalOrHonor && facts.hasHonors && hasTerminal) {
        entries.push(qualification("mixed-terminals", "\u6DF7\u8001\u5934", 9));
      } else if (allTerminalOrHonor && !facts.hasHonors && hasTerminal) {
        entries.push(qualification("pure-terminals", "\u6E05\u8001\u5934", 15));
      }
      return entries;
    }
    function isTripletLike(component) {
      return component.type === "triplet" || component.type === "kong";
    }
    function componentContainsTerminalOrHonor(component) {
      if (component.type === "sequence") {
        const rank = (0, tiles_js_1.rankOfIndex)(component.start);
        return rank === 1 || rank === 7;
      }
      return (0, tiles_js_1.isTerminalOrHonorIndex)(component.tile);
    }
    function sequenceKeys(decomposition) {
      return new Set(decomposition.melds.filter((component) => component.type === "sequence").map((component) => `${(0, tiles_js_1.suitOfIndex)(component.start)}:${(0, tiles_js_1.rankOfIndex)(component.start)}`));
    }
    function evaluateStandard(counts, decomposition, concealedCounts, winTile, melds) {
      const qualifications = compositionQualifications(counts);
      const absorbed = [];
      let absorbsMenzen = false;
      const allTriplets = decomposition.melds.every(isTripletLike);
      const tripletTiles = new Set(decomposition.melds.filter(isTripletLike).map((component) => component.tile));
      if (allTriplets)
        qualifications.push(qualification("all-triplets", "\u5BF9\u5BF9\u80E1", 3));
      const dragonTriplets = [31, 32, 33].filter((index) => tripletTiles.has(index));
      if (dragonTriplets.length === 3) {
        qualifications.push(qualification("big-three-dragons", "\u5927\u4E09\u5143", 15));
      } else if (dragonTriplets.length === 2 && [31, 32, 33].includes(decomposition.pair)) {
        qualifications.push(qualification("small-three-dragons", "\u5C0F\u4E09\u5143", 10));
      }
      const windTriplets = [27, 28, 29, 30].filter((index) => tripletTiles.has(index));
      const bigFour = windTriplets.length === 4;
      if (bigFour) {
        qualifications.push(qualification("big-four-winds", "\u5927\u56DB\u559C", 20));
      } else if (windTriplets.length === 3 && [27, 28, 29, 30].includes(decomposition.pair)) {
        qualifications.push(qualification("small-four-winds", "\u5C0F\u56DB\u559C", 15));
        removeQualification(qualifications, "half-flush", absorbed);
      }
      const sequences = sequenceKeys(decomposition);
      for (let suit = 0; suit < 3; suit += 1) {
        if (sequences.has(`${suit}:1`) && sequences.has(`${suit}:4`) && sequences.has(`${suit}:7`)) {
          qualifications.push(qualification("straight", "\u4E00\u6761\u9F99", 3));
          break;
        }
      }
      for (let start = 1; start <= 7; start += 1) {
        if (sequences.has(`0:${start}`) && sequences.has(`1:${start}`) && sequences.has(`2:${start}`)) {
          qualifications.push(qualification("three-color-straight", "\u4E09\u8272\u540C\u987A", 3));
          break;
        }
      }
      const allOutside = decomposition.melds.every(componentContainsTerminalOrHonor) && (0, tiles_js_1.isTerminalOrHonorIndex)(decomposition.pair);
      if (allOutside) {
        const facts = suitFacts(counts);
        if (facts.hasHonors && facts.hasSuited) {
          qualifications.push(qualification("mixed-outside", "\u6DF7\u5168\u5E26\u5E7A\u4E5D", 3));
        } else if (!facts.hasHonors && facts.hasSuited) {
          qualifications.push(qualification("pure-outside", "\u7EAF\u5168\u5E26\u5E7A\u4E5D", 9));
        }
      }
      const allConcealedTriplets = decomposition.melds.every((component) => isTripletLike(component) && component.concealed);
      if (allConcealedTriplets) {
        qualifications.push(qualification("tycoon", "\u56DB\u6697\u523B\uFF08\u5927\u5BCC\u8C6A\uFF09", 10));
        absorbsMenzen = true;
        removeQualification(qualifications, "all-triplets", absorbed);
      }
      if ((0, decompose_js_1.isPureNineGates)(concealedCounts, winTile) && melds.length === 0) {
        qualifications.push(qualification("pure-nine-gates", "\u7EAF\u6B63\u4E5D\u83B2\u5B9D\u706F", 20));
        removeQualification(qualifications, "full-flush", absorbed);
        removeQualification(qualifications, "half-flush", absorbed);
        removeQualification(qualifications, "straight", absorbed);
        absorbsMenzen = true;
      }
      const allKans = decomposition.melds.length === 4 && decomposition.melds.every((component) => component.type === "kong");
      if (allKans) {
        qualifications.push(qualification("eighteen-arhats", "\u5341\u516B\u7F57\u6C49", 18));
        removeQualification(qualifications, "all-triplets", absorbed);
      }
      if (!bigFour && hasQualification(qualifications, "all-honors")) {
        removeQualification(qualifications, "all-triplets", absorbed);
      }
      if (!bigFour && hasQualification(qualifications, "mixed-terminals")) {
        removeQualification(qualifications, "all-triplets", absorbed);
        removeQualification(qualifications, "mixed-outside", absorbed);
      }
      if (hasQualification(qualifications, "pure-terminals")) {
        removeQualification(qualifications, "all-triplets", absorbed);
        removeQualification(qualifications, "pure-outside", absorbed);
      }
      if (bigFour) {
        removeQualification(qualifications, "all-honors", absorbed);
        removeQualification(qualifications, "half-flush", absorbed);
        removeQualification(qualifications, "mixed-terminals", absorbed);
        removeQualification(qualifications, "mixed-outside", absorbed);
      }
      return {
        shape: "standard",
        decomposition,
        qualifications,
        absorbed,
        absorbsMenzen
      };
    }
    function hasQualification(entries, code) {
      return entries.some((entry) => entry.code === code);
    }
    function removeQualification(entries, code, absorbed) {
      const index = entries.findIndex((entry) => entry.code === code);
      if (index < 0)
        return;
      const [removed] = entries.splice(index, 1);
      absorbed.push(removed.label);
    }
    function sevenPairsCandidate(counts) {
      const dragons = (0, decompose_js_1.dragonPairCount)(counts);
      const levels = [
        qualification("seven-pairs", "\u4E03\u5BF9", 5),
        qualification("dragon-seven-pairs", "\u9F99\u4E03\u5BF9", 9),
        qualification("double-dragon-seven-pairs", "\u53CC\u9F99\u4E03", 17),
        qualification("triple-dragon-seven-pairs", "\u4E09\u9F99\u4E03", 33)
      ];
      return {
        shape: "seven-pairs",
        qualifications: [levels[Math.min(dragons, 3)], ...compositionQualifications(counts)],
        absorbed: ["\u95E8\u6E05"],
        absorbsMenzen: true
      };
    }
    function contextQualifications(context) {
      const entries = [];
      if (context.heavenly)
        entries.push(qualification("heavenly", "\u5929\u80E1", 44));
      if (context.earthly)
        entries.push(qualification("earthly", "\u5730\u80E1", 22));
      return {
        entries,
        absorbsMenzen: context.heavenly || context.earthly
      };
    }
    function contextBonuses(context, closed) {
      const bonuses = [];
      if (context.riichi)
        bonuses.push(context.openRiichi ? bonus("open-riichi", "\u660E\u724C\u7ACB\u76F4", 4) : bonus("riichi", "\u7ACB\u76F4", 2));
      if (context.riichiDiscarder && context.winMethod === "ron")
        bonuses.push(bonus("riichi-discarder", "\u7ACB\u76F4\u653E\u70AE", 2));
      if (context.kanDiscard && context.winMethod === "ron")
        bonuses.push(bonus("kan-discard", "\u6760\u70AE", 2));
      if (context.firstRon && context.winMethod === "ron")
        bonuses.push(bonus("first-ron", "\u521D\u70AE", 2));
      if (context.firstTsumo && context.winMethod === "tsumo") {
        bonuses.push(bonus("first-tsumo", "\u521D\u6478", 2));
      }
      if (context.rinshan)
        bonuses.push(bonus("rinshan", "\u6760\u4E0A\u5F00\u82B1", 2));
      if (context.robbingKan)
        bonuses.push(bonus("robbing-kan", "\u62A2\u6760\u80E1", 2));
      if (context.haitei)
        bonuses.push(bonus("haitei", "\u6D77\u5E95\u635E\u6708", 2));
      if (!closed && context.riichi) {
        return bonuses.filter((entry) => entry.code !== "riichi" && entry.code !== "open-riichi");
      }
      return bonuses;
    }
    function finishCandidate({ candidate, context, closed, dora }) {
      const contextYaku = contextQualifications(context);
      const qualifications = [...candidate.qualifications, ...contextYaku.entries];
      const absorbed = [...candidate.absorbed];
      const absorbsMenzen = candidate.absorbsMenzen || contextYaku.absorbsMenzen;
      if (dora >= 3) {
        qualifications.push(qualification("three-dora", `\u4E09\u5B9D\u724C\uFF08${dora}\u5F20\uFF09`, dora));
      }
      const bonuses = contextBonuses(context, closed);
      if (closed && !absorbsMenzen)
        bonuses.unshift(bonus("closed-hand", "\u95E8\u6E05", 2));
      if (closed && absorbsMenzen && !absorbed.includes("\u95E8\u6E05"))
        absorbed.push("\u95E8\u6E05");
      if (dora > 0 && dora < 3)
        bonuses.push(bonus("dora", `\u5B9D\u724C\xD7${dora}`, dora));
      const legal = qualifications.length > 0;
      const totalFan = sumFan(qualifications) + sumFan(bonuses);
      const pointsPerPayer = legal ? totalFan * 2 : 0;
      const payerCount = context.winMethod === "tsumo" ? 3 : 1;
      return {
        legal,
        shape: candidate.shape,
        decomposition: candidate.decomposition || null,
        qualifications,
        bonuses,
        absorbed,
        totalFan,
        pointsPerPayer,
        payerCount,
        totalIncome: pointsPerPayer * payerCount,
        doraCount: dora,
        reason: legal ? `${qualifications.map((entry) => entry.label).join("\uFF0B")}\u53D6\u5F97\u80E1\u724C\u8D44\u683C\u3002` : "\u5B8C\u6210\u4E86\u724C\u5F62\uFF0C\u4F46\u6CA1\u6709\u8D44\u683C\u540D\u76EE\uFF1B\u95E8\u6E05\u3001\u7ACB\u76F4\u548C\u5C11\u4E8E\u4E09\u5F20\u5B9D\u724C\u90FD\u4E0D\u80FD\u5355\u72EC\u80E1\u724C\u3002"
      };
    }
    function invalidBreakdown(reason) {
      return {
        legal: false,
        shape: "none",
        qualifications: [],
        bonuses: [],
        absorbed: [],
        totalFan: 0,
        pointsPerPayer: 0,
        payerCount: 0,
        totalIncome: 0,
        doraCount: 0,
        reason
      };
    }
    function compareScores(left, right) {
      if (left.legal !== right.legal)
        return left.legal ? -1 : 1;
      if (left.totalFan !== right.totalFan)
        return right.totalFan - left.totalFan;
      if (left.qualifications.length !== right.qualifications.length) {
        return right.qualifications.length - left.qualifications.length;
      }
      return left.reason.localeCompare(right.reason, "zh-CN");
    }
    function validateWinContext(context, closed, meldCount) {
      const issues = [];
      const dice = [context.redDie, context.whiteDie];
      if (dice.some((die) => !Number.isInteger(die) || die < 1 || die > 6)) {
        issues.push("\u9AB0\u5B50\u70B9\u6570\u5FC5\u987B\u662F1\u81F36\u7684\u6574\u6570\u3002");
      }
      if (context.riichi && !closed)
        issues.push("\u5DF2\u7ECF\u5931\u53BB\u95E8\u6E05\u65F6\u4E0D\u80FD\u7ACB\u76F4\u3002");
      if (context.firstRon && (!context.riichi || context.winMethod !== "ron")) {
        issues.push("\u521D\u70AE\u53EA\u5728\u5DF2\u7ACB\u76F4\u4E14\u5403\u80E1\u65F6\u6210\u7ACB\u3002");
      }
      if (context.firstTsumo && (!context.riichi || context.winMethod !== "tsumo")) {
        issues.push("\u521D\u6478\u53EA\u5728\u5DF2\u7ACB\u76F4\u4E14\u81EA\u6478\u65F6\u6210\u7ACB\u3002");
      }
      if (context.firstRon && context.firstTsumo) {
        issues.push("\u540C\u4E00\u6B21\u548C\u724C\u4E0D\u80FD\u540C\u65F6\u662F\u521D\u70AE\u548C\u521D\u6478\u3002");
      }
      if (context.rinshan && context.winMethod !== "tsumo") {
        issues.push("\u6760\u4E0A\u5F00\u82B1\u5FC5\u987B\u662F\u81EA\u6478\u3002");
      }
      if (context.robbingKan && context.winMethod !== "ron") {
        issues.push("\u62A2\u6760\u80E1\u5FC5\u987B\u662F\u5403\u80E1\u3002");
      }
      if (context.haitei && context.winMethod !== "tsumo") {
        issues.push("\u672C\u89C4\u5219\u53EA\u627F\u8BA4\u81EA\u6478\u7684\u6D77\u5E95\u635E\u6708\uFF0C\u4E0D\u627F\u8BA4\u6CB3\u5E95\u635E\u9C7C\u3002");
      }
      if (context.heavenly && context.earthly) {
        issues.push("\u5929\u80E1\u4E0E\u5730\u80E1\u4E0D\u80FD\u540C\u65F6\u6210\u7ACB\u3002");
      }
      if ((context.heavenly || context.earthly) && meldCount > 0) {
        issues.push("\u5929\u80E1\u6216\u5730\u80E1\u53D1\u751F\u5728\u4EFB\u4F55\u78B0\u6760\u4E4B\u524D\uFF0C\u4E0D\u80FD\u5E26\u6709\u526F\u9732\u3002");
      }
      if (context.earthly && context.winMethod !== "ron") {
        issues.push("\u5730\u80E1\u53EA\u627F\u8BA4\u975E\u5E84\u5BB6\u5403\u80E1\u5E84\u5BB6\u7B2C\u4E00\u5F20\u5F03\u724C\u3002");
      }
      if ((context.heavenly || context.earthly) && context.riichi) {
        issues.push("\u5929\u80E1\u6216\u5730\u80E1\u53D1\u751F\u5728\u7ACB\u76F4\u4E4B\u524D\uFF0C\u4E0D\u80FD\u540C\u65F6\u8BA1\u7B97\u7ACB\u76F4\u3002");
      }
      return issues;
    }
    function scoreWinningHand(input) {
      var _a, _b, _c;
      const melds = [...(_a = input.melds) !== null && _a !== void 0 ? _a : []];
      const doraIndicators = [...(_b = input.doraIndicators) !== null && _b !== void 0 ? _b : []];
      const context = { ...types_js_1.DEFAULT_CONTEXT, ...(_c = input.context) !== null && _c !== void 0 ? _c : {} };
      const expectedConcealed = 14 - melds.length * 3;
      if (input.concealedTiles.length !== expectedConcealed) {
        return invalidBreakdown(`\u5F53\u524D\u526F\u9732\u6570\u8981\u6C42\u548C\u724C\u65F6\u6709${expectedConcealed}\u5F20\u6697\u724C\uFF0C\u5B9E\u9645\u4E3A${input.concealedTiles.length}\u5F20\u3002`);
      }
      if (!input.concealedTiles.includes(input.winTile)) {
        return invalidBreakdown("\u548C\u724C\u5F20\u4E0D\u5728\u6700\u7EC8\u6697\u724C\u4E2D\u3002");
      }
      const concealedCounts = (0, tiles_js_1.countsFromTiles)(input.concealedTiles);
      const fullTiles = allPhysicalTiles(input.concealedTiles, melds);
      const fullCounts = (0, tiles_js_1.countsFromTiles)(fullTiles);
      const closed = (0, tiles_js_1.isClosedHand)(melds);
      const contextIssues = validateWinContext(context, closed, melds.length);
      if (contextIssues.length > 0)
        return invalidBreakdown(contextIssues.join(" "));
      const dora = doraCount(fullTiles, doraIndicators);
      const candidates = [];
      if (melds.length === 0 && (0, decompose_js_1.isKokushi)(concealedCounts)) {
        candidates.push({
          shape: "kokushi",
          qualifications: [
            qualification("kokushi", "\u56FD\u58EB\u65E0\u53CC", 13 + Math.max(context.redDie, context.whiteDie))
          ],
          absorbed: ["\u95E8\u6E05"],
          absorbsMenzen: true
        });
      }
      if (melds.length === 0 && (0, decompose_js_1.isSevenPairs)(concealedCounts)) {
        candidates.push(sevenPairsCandidate(concealedCounts));
      }
      for (const decomposition of (0, decompose_js_1.decomposeStandard)(concealedCounts, melds)) {
        candidates.push(evaluateStandard(fullCounts, decomposition, concealedCounts, input.winTile, melds));
      }
      if (candidates.length === 0)
        return invalidBreakdown("\u5F53\u524D\u724C\u5F20\u4E0D\u80FD\u7EC4\u6210\u627F\u8BA4\u7684\u5B8C\u6210\u5F62\u3002");
      const completed = candidates.map((candidate) => finishCandidate({ candidate, context, closed, dora }));
      completed.sort(compareScores);
      return completed[0];
    }
    function describeFullHand(concealedTiles, melds) {
      const counts = (0, tiles_js_1.countsFromTiles)(allPhysicalTiles(concealedTiles, melds));
      return (0, tiles_js_1.tilesFromCounts)(counts);
    }
  }
});

// miniprogram/mahjong/engine/shanten.js
var require_shanten = __commonJS({
  "miniprogram/mahjong/engine/shanten.js"(exports) {
    "use strict";
    Object.defineProperty(exports, "__esModule", { value: true });
    exports.standardShanten = standardShanten;
    exports.sevenPairsShanten = sevenPairsShanten;
    exports.kokushiShanten = kokushiShanten;
    exports.calculateShanten = calculateShanten;
    exports.isCompleteShape = isCompleteShape;
    exports.clearShantenCache = clearShantenCache;
    exports.countHonorTiles = countHonorTiles;
    var tiles_js_1 = require_tiles();
    var standardCache = /* @__PURE__ */ new Map();
    function standardKey(counts, fixedMelds) {
      return `${fixedMelds}:${counts.join("")}`;
    }
    function standardShanten(counts, fixedMelds = 0) {
      const cacheKey = standardKey(counts, fixedMelds);
      const cached = standardCache.get(cacheKey);
      if (cached !== void 0)
        return cached;
      const work = [...counts];
      let minimum = 8;
      function visit(index, melds, taatsu, pairs) {
        while (index < 34 && work[index] === 0)
          index += 1;
        if (index >= 34) {
          const boundedMelds = Math.min(melds, 4);
          const head = pairs > 0 ? 1 : 0;
          const extraPairs = Math.max(0, pairs - head);
          const boundedTaatsu = Math.min(taatsu + extraPairs, 4 - boundedMelds);
          minimum = Math.min(minimum, 8 - boundedMelds * 2 - boundedTaatsu - head);
          return;
        }
        if (melds > 4 || taatsu > 4)
          return;
        if (work[index] >= 3) {
          work[index] -= 3;
          visit(index, melds + 1, taatsu, pairs);
          work[index] += 3;
        }
        if (index < 27 && index % 9 <= 6 && work[index + 1] > 0 && work[index + 2] > 0) {
          work[index] -= 1;
          work[index + 1] -= 1;
          work[index + 2] -= 1;
          visit(index, melds + 1, taatsu, pairs);
          work[index] += 1;
          work[index + 1] += 1;
          work[index + 2] += 1;
        }
        if (work[index] >= 2) {
          work[index] -= 2;
          visit(index, melds, taatsu, pairs + 1);
          work[index] += 2;
        }
        if (index < 27 && index % 9 <= 7 && work[index + 1] > 0) {
          work[index] -= 1;
          work[index + 1] -= 1;
          visit(index, melds, taatsu + 1, pairs);
          work[index] += 1;
          work[index + 1] += 1;
        }
        if (index < 27 && index % 9 <= 6 && work[index + 2] > 0) {
          work[index] -= 1;
          work[index + 2] -= 1;
          visit(index, melds, taatsu + 1, pairs);
          work[index] += 1;
          work[index + 2] += 1;
        }
        work[index] -= 1;
        visit(index, melds, taatsu, pairs);
        work[index] += 1;
      }
      visit(0, fixedMelds, 0, 0);
      standardCache.set(cacheKey, minimum);
      return minimum;
    }
    function sevenPairsShanten(counts, fixedMelds = 0) {
      if (fixedMelds > 0)
        return Number.POSITIVE_INFINITY;
      const pairUnits = counts.reduce((total2, count) => total2 + Math.floor(count / 2), 0);
      return 6 - Math.min(pairUnits, 7);
    }
    function kokushiShanten(counts, fixedMelds = 0) {
      if (fixedMelds > 0)
        return Number.POSITIVE_INFINITY;
      let unique = 0;
      let hasPair = false;
      for (const index of tiles_js_1.TERMINAL_HONOR_INDICES) {
        if (counts[index] > 0)
          unique += 1;
        if (counts[index] > 1)
          hasPair = true;
      }
      return 13 - unique - (hasPair ? 1 : 0);
    }
    function calculateShanten(counts, fixedMelds = 0) {
      return Math.min(standardShanten(counts, fixedMelds), sevenPairsShanten(counts, fixedMelds), kokushiShanten(counts, fixedMelds));
    }
    function isCompleteShape(counts, fixedMelds = 0) {
      return calculateShanten(counts, fixedMelds) === -1;
    }
    function clearShantenCache() {
      standardCache.clear();
    }
    function countHonorTiles(counts) {
      return counts.reduce((total2, count, index) => total2 + ((0, tiles_js_1.isHonorIndex)(index) ? count : 0), 0);
    }
  }
});

// miniprogram/mahjong/engine/ma-payments.js
var require_ma_payments = __commonJS({
  "miniprogram/mahjong/engine/ma-payments.js"(exports, module) {
    function forEachMaTransfer(hit, dealer, bill, transfer) {
      const { to, payers, amount, liability } = bill;
      for (const from of payers) {
        if (liability) {
          const recipient = hit === to ? dealer : to;
          const shares = hit === to || hit === from ? 3 : 1;
          transfer(from, recipient, shares * amount);
        } else {
          if (hit === to) transfer(from, dealer, amount);
          if (hit === from) transfer(dealer, to, amount);
        }
      }
    }
    module.exports = { forEachMaTransfer };
  }
});

// miniprogram/mahjong/engine/routes.js
var require_routes = __commonJS({
  "miniprogram/mahjong/engine/routes.js"(exports, module) {
    var { standardShanten, kokushiShanten } = require_shanten();
    var straights2 = [];
    for (let suit = 0; suit < 3; suit++)
      straights2.push(Array.from({ length: 9 }, (_, i) => suit * 9 + i));
    for (let start = 0; start < 7; start++) {
      straights2.push(
        [0, 9, 18].flatMap((suit) => [0, 1, 2].map((i) => suit + start + i))
      );
    }
    function routeDistance(counts, fixed, meldSuitMask, seen, doraCount, generic) {
      if (doraCount >= 3) return generic;
      let pairs = 0, liveSingles = 0, kinds = 0, pairKinds = 0, tripletKinds = 0;
      for (let i = 0; i < 34; i++) {
        const n = counts[i];
        pairs += Math.floor(n / 2);
        liveSingles += Number(n % 2 === 1 && seen[i] < 4);
        kinds += Number(n > 0);
        pairKinds += Number(n >= 2);
        tripletKinds += Number(n >= 3);
      }
      const setsNeeded = 4 - fixed;
      const retained = Math.min(kinds, setsNeeded + 1) + Math.min(pairKinds, setsNeeded + 1) + Math.min(tripletKinds, setsNeeded);
      let best = 3 * setsNeeded + 1 - retained;
      if (!fixed) {
        const seven = 6 - pairs + Math.max(0, 7 - pairs - liveSingles);
        best = Math.min(best, seven, kokushiShanten(counts));
      }
      for (let suit = 0; suit < 3; suit++) {
        if (meldSuitMask & ~(1 << suit)) continue;
        const suited = counts.slice();
        for (let i = 0; i < 27; i++) if (Math.floor(i / 9) !== suit) suited[i] = 0;
        best = Math.min(best, standardShanten(suited, fixed));
      }
      if (fixed <= 1 && best > generic) {
        for (const pattern of straights2) {
          let missing = 0;
          for (const i of pattern) if (!counts[i]) missing += seen[i] >= 4 ? 14 : 1;
          if (missing > best || missing > 3) continue;
          const rest = counts.slice();
          for (const i of pattern) if (rest[i]) rest[i]--;
          best = Math.min(best, missing + standardShanten(rest, 3 + fixed));
        }
      }
      return Math.max(generic, best);
    }
    function straightCoverage(counts) {
      return Math.max(...straights2.map((pattern) => pattern.reduce((n, tile) => n + Number(counts[tile] > 0), 0)));
    }
    module.exports = { routeDistance, straightCoverage };
  }
});

// miniprogram/mahjong/engine/risk-features.js
var require_risk_features = __commonJS({
  "miniprogram/mahjong/engine/risk-features.js"(exports, module) {
    var { tileIndex: tileIndex5 } = require_tiles();
    function opponentView(player, wallCount) {
      const river = Array(34).fill(0), riverSuit = [0, 0, 0], meldSuit = [0, 0, 0];
      for (const tile of player.river) {
        const i = tileIndex5(tile);
        river[i]++;
        if (i < 27) riverSuit[Math.floor(i / 9)]++;
      }
      for (const meld of player.melds) {
        if (meld.kind === "concealedKan") continue;
        const i = tileIndex5(meld.tile);
        if (i < 27) meldSuit[Math.floor(i / 9)]++;
      }
      const turns = Math.min(1, Math.max(0, (82 - wallCount) / 80));
      return {
        river,
        riverSuit,
        meldSuit,
        sets: player.melds.length,
        riverCount: player.river.length,
        ready: Number(player.riichi),
        turns,
        passed: new Set(player.passedDiscards || [])
      };
    }
    function tileShape(i, seen) {
      const copies = Math.max(0, 4 - seen[i]);
      let sequences = 0, ways = 0;
      if (i < 27) {
        const base = i - i % 9;
        for (let s = Math.max(base, i - 2); s <= Math.min(i, base + 6); s++) {
          const a = s === i ? s + 1 : s, b = s + 2 === i ? s + 1 : s + 2;
          const pairs = (4 - seen[a]) * (4 - seen[b]);
          if (pairs > 0) {
            ways++;
            sequences += pairs / 16;
          }
        }
      }
      return { copies, ways, sequences };
    }
    function features2(i, tile, shape, view, dora) {
      const { copies, ways, sequences } = shape, { sets: sets2, ready, turns, river, riverSuit, meldSuit } = view;
      const honor = Number(i >= 27), suit = Math.floor(i / 9), r = i % 9;
      const inside = Number(!honor && r > 0 && r < 8), passed = Number(view.passed.has(tile));
      const same = honor ? 0 : meldSuit[suit];
      const others = meldSuit.reduce((a, b) => a + b, 0) - same;
      const color = Number(!honor && same > 0 && !others);
      const outside3 = Number(
        !honor && !same && others > 0 && meldSuit.filter((n) => n).length === 1
      );
      const suitRatio = honor ? 0 : (riverSuit[suit] + 1) / (view.riverCount + 4);
      const inRiver = Number(river[i] > 0);
      const side = honor ? 0 : Number(r >= 3 && river[i - 3] > 0 || r <= 5 && river[i + 3] > 0);
      return [
        1,
        turns,
        turns * turns,
        Number(sets2 === 1),
        Number(sets2 === 2),
        Number(sets2 >= 3),
        ready,
        turns * ready,
        turns * sets2,
        honor,
        inside,
        Number(copies === 0),
        Number(copies === 1),
        Number(copies === 2),
        ways / 3,
        sequences / 3,
        honor * Number(copies === 0),
        outside3,
        color,
        color * Math.min(same, 3),
        outside3 * Math.min(others, 3),
        suitRatio,
        color * suitRatio,
        Number(sets2 >= 2) * suitRatio,
        inRiver,
        side,
        passed,
        Number(dora[i] > 0),
        ready * honor,
        ready * color,
        ready * passed,
        sets2 * honor,
        Number(honor && copies >= 2),
        Number(!ways && !copies)
      ];
    }
    var weights2 = [
      -9.888157,
      4.983286,
      -0.951531,
      3.25862,
      3.630117,
      3.702184,
      5.755402,
      -1.288033,
      0.350155,
      -1.530294,
      -0.203753,
      -0.811045,
      -0.720721,
      -0.415156,
      0.591515,
      0.898673,
      -0.526183,
      0.129658,
      -0.370657,
      0.332958,
      -1.266041,
      -2.811721,
      4.485299,
      0.914447,
      -2.717567,
      -0.139901,
      -2.645238,
      0.922104,
      0.029467,
      0,
      -1.558192,
      0.142191,
      1.235477,
      -2.522002
    ];
    function ronChance(i, tile, shape, view, dora) {
      const values = features2(i, tile, shape, view, dora);
      let logOdds = 0;
      for (let j = 0; j < weights2.length; j++) logOdds += weights2[j] * values[j];
      return 1 / (1 + Math.exp(-logOdds));
    }
    module.exports = { opponentView, tileShape, ronChance };
  }
});

// miniprogram/mahjong/engine/call-rules.js
var require_call_rules = __commonJS({
  "miniprogram/mahjong/engine/call-rules.js"(exports, module) {
    var windTiles = ["east", "south", "west", "north"];
    var dragonTiles = ["red", "green", "white"];
    var minWallForRiichi = 4;
    var minWallForPon = 5;
    var minWallForKan = 2;
    module.exports = { windTiles, dragonTiles, minWallForRiichi, minWallForPon, minWallForKan };
  }
});

// miniprogram/mahjong/engine/bot-defense.js
var require_bot_defense = __commonJS({
  "miniprogram/mahjong/engine/bot-defense.js"(exports, module) {
    var { TILE_IDS: TILE_IDS4, tileIndex: tileIndex5 } = require_tiles();
    var { qualifiedFourthSetWaits } = require_scoring();
    var { opponentView, tileShape, ronChance } = require_risk_features();
    var { windTiles, dragonTiles, minWallForPon, minWallForKan } = require_call_rules();
    function addHonorCosts(costs, player, exposed, remaining, wallSize) {
      if (player.riichi || exposed.length < 2 || player.melds.length === 4 || wallSize < minWallForKan) return;
      for (const family of [windTiles, dragonTiles]) {
        const called = exposed.filter((m) => family.includes(m.tile));
        if (called.length !== 2) continue;
        const missing = family.filter((tile) => !called.some((m) => m.tile === tile));
        for (const tile of missing) {
          const i = tileIndex5(tile);
          const copies = remaining[i];
          const kanOnly = wallSize < minWallForPon;
          if (copies < (kanOnly ? 3 : 2)) continue;
          const fourthWind = missing.find((other) => other !== tile);
          if (fourthWind && remaining[tileIndex5(fourthWind)] < 2 && !player.melds.some((m) => m.tile === fourthWind)) continue;
          const pairWeight = kanOnly ? 0.25 : copies * (copies - 1) / 6;
          const draws = Math.min(1, wallSize / 24);
          costs[i] += 2 * pairWeight * draws * (fourthWind ? 0.7 : 1);
        }
      }
    }
    function fourthSetCost(melds, tile, remaining, wallSize, indicators) {
      const copies = remaining[tileIndex5(tile)];
      if (copies < 2 || wallSize < minWallForKan) return 0;
      let cost2 = 0;
      for (const kind of ["pon", "openKan"]) {
        if (kind === "pon" ? wallSize < minWallForPon : copies < 3) continue;
        const waits = qualifiedFourthSetWaits([...melds, { kind, tile }], indicators);
        const live = waits.reduce((n, wait) => n + remaining[tileIndex5(wait)], 0);
        const callWeight = kind === "pon" ? copies * (copies - 1) / 6 : 0.25;
        cost2 = Math.max(cost2, 2 * callWeight * Math.min(1, live / 12) * Math.min(1, wallSize / 24));
      }
      return cost2;
    }
    function discardDanger(g, seat, seen, dora) {
      const remaining = seen.map((n) => Math.max(0, 4 - n));
      const shapeRisk = TILE_IDS4.map((_, i) => {
        const same = remaining[i];
        let risk3 = 0.04 + 0.43 * same / 3 + 0.24 * same * (same - 1) / 6;
        if (i < 27) {
          const suitStart = i - i % 9;
          for (let start = Math.max(suitStart, i - 2); start <= Math.min(i, suitStart + 6); start++) {
            const other = [start, start + 1, start + 2].filter((j) => j !== i);
            risk3 += 0.24 * remaining[other[0]] * remaining[other[1]] / 16;
          }
        }
        return risk3;
      });
      const held = [...new Set(g.players[seat].hand)].map(tileIndex5);
      const shapes = held.map((i) => tileShape(i, seen));
      const honorCosts = Array(34).fill(0);
      const fourthCosts = Array(34).fill(0);
      const forecast = Array(34).fill(0);
      const costs = Array(34).fill(0);
      let pressure = 0;
      const declaredCosts = Array(34).fill(0);
      for (let other = 0; other < 4; other++) {
        if (other === seat) continue;
        const p = g.players[other];
        const sets2 = p.melds.length;
        const exposed = p.melds.filter((m) => m.kind !== "concealedKan");
        addHonorCosts(honorCosts, p, exposed, remaining, g.wall.length);
        if (!p.riichi && sets2 === 3 && exposed.length === 3) {
          for (const i of held) fourthCosts[i] += fourthSetCost(exposed, TILE_IDS4[i], remaining, g.wall.length, g.indicators);
        }
        const suits = /* @__PURE__ */ new Set();
        let publicDora = 0;
        for (const m of exposed) {
          const i = tileIndex5(m.tile);
          if (i < 27) suits.add(Math.floor(i / 9));
          publicDora += dora[i] * (m.kind === "pon" ? 3 : 4);
        }
        const late = Math.max(0, 1 - g.wall.length / 60);
        const alert = p.riichi ? 1 : Math.min(
          0.8,
          late * late * 0.16 + Math.max(0, sets2 - 1) * 0.06 + sets2 * late * 0.06
        );
        const stakes = 1 + Math.min(publicDora, 6) * 0.12;
        pressure += alert * stakes;
        if (g.discards > 0) {
          const publicView2 = opponentView(p, g.wall.length);
          for (let k = 0; k < held.length; k++) {
            const i = held[k];
            forecast[i] += ronChance(i, TILE_IDS4[i], shapes[k], publicView2, dora) * stakes * (p.riichi ? 0.4 : 1);
          }
        }
        if (!alert) continue;
        for (let i = 0; i < 34; i++) {
          let risk3 = shapeRisk[i];
          if (suits.size === 1 && exposed.length >= 2) {
            risk3 *= i >= 27 || suits.has(Math.floor(i / 9)) ? 1.45 : 0.48;
          }
          if (p.river.includes(TILE_IDS4[i])) risk3 *= 0.8;
          if (p.passedDiscards?.includes(TILE_IDS4[i])) risk3 *= 0.1;
          const cost2 = alert * stakes * risk3 * (1 + 0.2 * dora[i]);
          costs[i] += cost2;
          if (p.riichi) declaredCosts[i] += cost2;
        }
      }
      if (g.discards > 0) {
        for (const i of held) {
          costs[i] = 0.15 * costs[i] + 0.85 * declaredCosts[i] + 4 * forecast[i];
        }
      }
      return { costs, pressure, forecast, honorCosts, fourthCosts };
    }
    module.exports = { discardDanger, fourthSetCost };
  }
});

// miniprogram/mahjong/engine/bot.js
var require_bot = __commonJS({
  "miniprogram/mahjong/engine/bot.js"(exports, module) {
    var {
      TILE_IDS: TILE_IDS4,
      TERMINAL_HONOR_INDICES,
      countsFromTiles: countsFromTiles5,
      knownPhysicalCounts: knownPhysicalCounts2,
      tileIndex: tileIndex5,
      nextDora: nextDora3,
      isClosedHand: isClosedHand2,
      tilesFromCounts
    } = require_tiles();
    var { calculateShanten } = require_shanten();
    var { routeDistance, straightCoverage } = require_routes();
    var { discardDanger } = require_bot_defense();
    var { scoreWinningHand } = require_scoring();
    function completions(counts, fixed, missing) {
      const found = /* @__PURE__ */ new Map();
      function add(holes2) {
        const sorted = holes2.slice().sort((a, b) => a - b);
        found.set(sorted.join(","), sorted);
      }
      const work = counts.slice();
      const holes = [];
      function use(group, start, pairUsed) {
        const taken = [];
        const before = holes.length;
        for (const i of group) {
          if (work[i]) {
            work[i]--;
            taken.push(i);
          } else holes.push(i);
        }
        if (holes.length <= missing) visit(start, pairUsed);
        for (const i of taken) work[i]++;
        holes.length = before;
      }
      function visit(i, pairUsed) {
        while (i < 34 && !work[i]) i++;
        if (i === 34) {
          if (pairUsed && holes.length === missing) add(holes);
          if (!pairUsed && holes.length + 2 === missing)
            for (let j = 0; j < 34; j++) add([...holes, j, j]);
          return;
        }
        if (!pairUsed) use([i, i], i, true);
        use([i, i, i], i, pairUsed);
        if (i < 27) {
          const suit = i - i % 9;
          for (let s = Math.max(suit, i - 2); s <= Math.min(i, suit + 6); s++)
            use([s, s + 1, s + 2], i, pairUsed);
        }
      }
      visit(0, false);
      if (!fixed) {
        const odd = [];
        for (let i = 0; i < 34; i++) if (counts[i] % 2) odd.push(i);
        if (odd.length === missing) add(odd);
        if (!odd.length && missing === 2) for (let i = 0; i < 34; i++) add([i, i]);
        if (TERMINAL_HONOR_INDICES.reduce((n, i) => n + counts[i], 0) === 14 - missing) {
          for (const pair of TERMINAL_HONOR_INDICES) {
            const needed = [];
            for (const i of TERMINAL_HONOR_INDICES)
              for (let n = counts[i]; n < (i === pair ? 2 : 1); n++) needed.push(i);
            if (needed.length === missing) add(needed);
          }
        }
      }
      return [...found.values()];
    }
    function visibility(g, seat) {
      return knownPhysicalCounts2({
        concealedTiles: g.players[seat].hand,
        melds: g.players[seat].melds,
        doraIndicators: g.indicators,
        publicTiles: g.players.flatMap((p, i) => i !== seat && p.openHand ? p.river.concat(p.openHand) : p.river),
        opponentMelds: g.players.flatMap(
          (p, i) => i === seat ? [] : p.melds
        )
      });
    }
    function shapeValue(counts, melds, shanten6, dora) {
      const pairs = counts.reduce((n, c) => n + Math.floor(c / 2), 0);
      const suits = [0, 0, 0];
      let honors = 0, links = 0, treasure = 0, sets2 = 0;
      for (let i = 0; i < 34; i++) {
        const n = counts[i];
        if (!n) continue;
        if (i < 27) {
          suits[Math.floor(i / 9)] += n;
          if (i % 9 < 8) links += Math.min(n, counts[i + 1]);
          if (i % 9 < 7) links += 0.45 * Math.min(n, counts[i + 2]);
        } else honors += n;
        treasure += n * dora[i];
        if (n >= 3) sets2++;
      }
      const meldSuits = /* @__PURE__ */ new Set();
      for (const m of melds) {
        const i = tileIndex5(m.tile);
        if (i < 27) meldSuits.add(Math.floor(i / 9));
        treasure += (m.kind === "pon" ? 3 : 4) * dora[i];
      }
      const offSuit = Math.min(
        ...suits.map(
          (n, s) => [...meldSuits].some((k) => k !== s) ? 13 : suits.reduce((a, b) => a + b) - n
        )
      );
      const seven = melds.length ? 0 : Math.max(0, pairs - 2) * 13;
      const flush = Math.max(0, 5 - offSuit) * 9;
      const triplets = (sets2 + melds.length) * 5 + Math.min(pairs, 4) * 2;
      return -15 * shanten6 + Math.max(seven, flush, triplets) + Math.min(3, treasure) * 7 + 0.8 * pairs + 0.7 * links + (offSuit === 0 && !honors ? 2 : 0) + (isClosedHand2(melds) ? 4 : 0);
    }
    function evaluator(g, seen, dora) {
      const fillCache = /* @__PURE__ */ new Map();
      function fills(counts, fixed, missing) {
        const key = fixed + "/" + missing + "/" + counts.join("");
        if (!fillCache.has(key))
          fillCache.set(key, completions(counts, fixed, missing));
        return fillCache.get(key);
      }
      function forMelds(melds) {
        const scores = /* @__PURE__ */ new Map();
        const suits = melds.reduce((mask, m) => {
          const i = tileIndex5(m.tile);
          return i < 27 ? mask | 1 << Math.floor(i / 9) : mask;
        }, 0);
        const exposedDora = melds.reduce(
          (n, m) => n + (m.kind === "pon" ? 3 : 4) * dora[tileIndex5(m.tile)],
          0
        );
        function unit(counts, win) {
          const key = counts.join("") + "/" + win;
          if (scores.has(key)) return scores.get(key);
          const input = {
            concealedTiles: tilesFromCounts(counts),
            winTile: TILE_IDS4[win],
            melds,
            doraIndicators: g.indicators
          };
          function fan(winMethod) {
            const r = scoreWinningHand({
              ...input,
              context: { winMethod }
            });
            return r.legal ? r.totalFan : 0;
          }
          const ron = fan("ron"), tsumo = fan("tsumo");
          const value = (ron + tsumo) / 2;
          scores.set(key, value);
          return value;
        }
        function waits(counts) {
          let copies = 0, points = 0;
          for (const [i] of fills(counts, melds.length, 1)) {
            const live = 4 - seen[i];
            if (live <= 0) continue;
            counts[i]++;
            const fan = unit(counts, i);
            counts[i]--;
            if (fan) {
              copies += live;
              points += fan * live;
            }
          }
          return { copies, points };
        }
        function nextWaits(counts) {
          const best = Array(34).fill(0);
          for (let cut = 0; cut < 34; cut++) {
            if (!counts[cut]) continue;
            counts[cut]--;
            const value = Array(34).fill(0);
            for (const [a, b] of fills(counts, melds.length, 2)) {
              if (seen[a] >= 4 || seen[b] + Number(a === b) >= 4) continue;
              counts[a]++;
              counts[b]++;
              value[a] += (4 - seen[b] - Number(a === b)) * unit(counts, b);
              if (a !== b) value[b] += (4 - seen[a]) * unit(counts, a);
              counts[a]--;
              counts[b]--;
            }
            counts[cut]++;
            for (let i = 0; i < 34; i++) best[i] = Math.max(best[i], value[i]);
          }
          return best;
        }
        return function evaluate(hand, canDeclare = false) {
          const counts = countsFromTiles5(hand);
          const shanten6 = calculateShanten(counts, melds.length);
          const shape = shapeValue(counts, melds, shanten6, dora);
          if (shanten6 === 0) {
            const { copies, points } = waits(counts);
            if (copies) {
              let declare = canDeclare;
              if (canDeclare && copies <= 2 && g.wall.length >= 4) {
                const future2 = nextWaits(counts);
                const unseen = seen.reduce((n, c) => n + Math.max(0, 4 - c), 0);
                const gain = future2.reduce(
                  (n, v, i) => n + Math.max(0, v - points) * (4 - seen[i]),
                  0
                );
                const draws = Math.min(4, Math.floor(g.wall.length / 4));
                if (unseen && draws * gain / unseen > 2 * copies) declare = false;
              }
              const value = 125 + 8 * Math.sqrt(points + (declare ? 2 * copies : 0)) + 2 * copies;
              return {
                value,
                declare,
                silentValue: 125 + 8 * Math.sqrt(points) + 2 * copies,
                copies
              };
            }
          }
          const future = shanten6 <= 1 ? nextWaits(counts).reduce(
            (total2, v, i) => total2 + (4 - seen[i]) * Math.sqrt(v),
            0
          ) : 0;
          return {
            value: shape + Math.min(85, 3 * Math.sqrt(future)) - 16 * (routeDistance(
              counts,
              melds.length,
              suits,
              seen,
              exposedDora + counts.reduce((n, c, i) => n + c * dora[i], 0),
              shanten6
            ) - shanten6),
            declare: false
          };
        };
      }
      return forMelds;
    }
    function discardPlans(hand, evaluate, ready = []) {
      const plans = [];
      for (const tile of new Set(hand)) {
        const rest = hand.slice();
        rest.splice(rest.indexOf(tile), 1);
        const { value, declare, silentValue, copies } = evaluate(
          rest,
          ready.includes(tile)
        );
        plans.push({ kind: declare ? "riichi" : "discard", tile, value, copies });
        if (declare)
          plans.push({ kind: "discard", tile, value: silentValue, copies });
      }
      return plans;
    }
    function liveProgress(plan, player, seen, dora) {
      const counts = countsFromTiles5(player.hand);
      counts[tileIndex5(plan.tile)]--;
      const fixed = player.melds.length;
      const suitBit = (i) => i < 27 ? 1 << Math.floor(i / 9) : 0;
      const mask = player.melds.reduce((m, x) => m | suitBit(tileIndex5(x.tile)), 0);
      const held = player.melds.reduce(
        (s, x) => s + (x.kind === "pon" ? 3 : 4) * dora[tileIndex5(x.tile)],
        0
      ) + counts.reduce((s, n, i) => s + n * dora[i], 0);
      const steps = (m, suits, treasure) => routeDistance(counts, m, suits, seen, treasure, calculateShanten(counts, m));
      const before = steps(fixed, mask, held);
      if (before <= 1) return null;
      let outs = 0;
      for (let i = 0; i < 34; i++) {
        const live = 4 - seen[i];
        if (!live) continue;
        seen[i]++;
        counts[i]++;
        if (steps(fixed, mask, held + dora[i]) < before) outs += live;
        counts[i]--;
        if (counts[i] >= 2 && fixed < 4) {
          counts[i] -= 2;
          if (steps(fixed + 1, mask | suitBit(i), held + dora[i]) < before)
            outs += live;
          counts[i] += 2;
        }
        seen[i]--;
      }
      return { before, outs };
    }
    function chooseAction(g, seat, options, responding) {
      const p = g.players[seat];
      if (options.some((o) => o.kind === "win")) return { kind: "win" };
      if (p.riichi && !responding && !options.some((o) => o.kind === "concealedKan"))
        return { kind: "discard", tile: g.drawn };
      if (responding && !options.some((o) => o.kind === "pon" || o.kind === "openKan"))
        return { kind: "pass" };
      const seen = visibility(g, seat);
      const dora = countsFromTiles5(g.indicators.map(nextDora3));
      const danger3 = discardDanger(g, seat, seen, dora);
      const assess = evaluator(g, seen, dora);
      const current = assess(p.melds);
      let plans;
      if (responding) plans = [{ kind: "pass", value: current(p.hand).value }];
      else if (p.riichi)
        plans = [
          {
            kind: "discard",
            tile: g.drawn,
            value: current(p.hand.slice(0, -1)).value
          }
        ];
      else
        plans = discardPlans(
          p.hand,
          current,
          options.filter((o) => o.kind === "riichi").map((o) => o.tile)
        );
      for (const option of options) {
        const kind = option.kind;
        if (!["pon", "openKan", "addedKan", "concealedKan"].includes(kind)) continue;
        const tile = responding ? g.pending.tile : option.tile;
        const hand = p.hand.slice();
        const take = { pon: 2, openKan: 3, addedKan: 1, concealedKan: 4 }[kind];
        for (let n = 0; n < take; n++) hand.splice(hand.indexOf(tile), 1);
        const melds = kind === "addedKan" ? p.melds.map(
          (m) => m.kind === "pon" && m.tile === tile ? { kind, tile } : m
        ) : [...p.melds, { kind, tile }];
        const after = assess(melds);
        const bonus = { pon: 0, openKan: 9, addedKan: 9, concealedKan: 18 }[kind];
        if (kind === "pon") {
          for (const cut of discardPlans(hand, after))
            plans.push({ kind, tile, cut: cut.tile, value: cut.value });
        } else plans.push({ kind, tile, value: after(hand).value + bonus });
      }
      const bestAttack = Math.max(...plans.map((plan) => plan.value));
      const push = Math.max(0, Math.min(1, (bestAttack - 25) / 165));
      const lossWeight = 8 + 34 * (1 - push) ** 2;
      const horizon = Math.min(1, g.wall.length / (bestAttack >= 125 ? 4 : 12));
      const late = Math.max(0, 1 - g.wall.length / 32);
      const safetyPremium = 5 * late * (1 - push) ** 2;
      let best, bestNet = -Infinity;
      for (const plan of plans) {
        if (plan.kind === "riichi" && !g.wall.length) continue;
        let risk3 = 0;
        if (plan.kind === "discard" || plan.kind === "riichi" || plan.kind === "pon") {
          const i = tileIndex5(plan.cut || plan.tile);
          risk3 = danger3.costs[i] + Math.max(danger3.honorCosts[i], danger3.fourthCosts[i]) + safetyPremium * danger3.forecast[i];
        }
        if (plan.kind === "addedKan") {
          const i = tileIndex5(plan.tile);
          risk3 = danger3.costs[i] + safetyPremium * danger3.forecast[i];
        }
        const lock = plan.kind === "riichi" ? danger3.pressure * Math.min(g.wall.length / 4, 5) / plan.copies : 0;
        const net = horizon * plan.value - lossWeight * risk3 - lock;
        plan.net = net;
        if (net > bestNet) {
          best = plan;
          bestNet = net;
        }
      }
      if (best.kind === "discard" && !best.copies && !p.riichi && g.wall.length >= 12) {
        const close = plans.filter(
          (plan) => plan.kind === "discard" && !plan.copies && bestNet - plan.net <= 5
        ).sort((a, b) => b.net - a.net).slice(0, 3);
        if (close.length > 1) {
          const leader = liveProgress(best, p, seen, dora);
          if (leader) {
            let score = bestNet;
            for (const candidate of close.slice(1)) {
              const next = liveProgress(candidate, p, seen, dora);
              if (!next || next.before !== leader.before) continue;
              const value = candidate.net + 0.65 * (next.outs - leader.outs) / (1 + danger3.pressure);
              if (value > score) {
                best = candidate;
                score = value;
              }
            }
          }
        }
      }
      return { kind: best.kind, ...best.tile ? { tile: best.tile } : {} };
    }
    var noDora = Array(34).fill(0);
    function exchangeValue(kept, seen) {
      const generic = calculateShanten(kept);
      const qualifying = routeDistance(kept, 0, 0, seen, 0, generic);
      const straight = Math.max(0, straightCoverage(kept) - 6);
      return shapeValue(kept, [], generic, noDora) - 32 * qualifying + 4 * straight ** 2;
    }
    module.exports = { chooseAction, exchangeValue };
  }
});

// miniprogram/mahjong/fair/sha256.js
var require_sha256 = __commonJS({
  "miniprogram/mahjong/fair/sha256.js"(exports, module) {
    var __defProp2 = Object.defineProperty;
    var __getOwnPropDesc2 = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames2 = Object.getOwnPropertyNames;
    var __hasOwnProp2 = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name in all)
        __defProp2(target, name, { get: all[name], enumerable: true });
    };
    var __copyProps2 = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames2(from))
          if (!__hasOwnProp2.call(to, key) && key !== except)
            __defProp2(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc2(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toCommonJS = (mod) => __copyProps2(__defProp2({}, "__esModule", { value: true }), mod);
    var hash_entry_exports = {};
    __export(hash_entry_exports, {
      sha256: () => sha256
    });
    module.exports = __toCommonJS(hash_entry_exports);
    function isBytes(a) {
      return a instanceof Uint8Array || ArrayBuffer.isView(a) && a.constructor.name === "Uint8Array";
    }
    function abytes(b, ...lengths) {
      if (!isBytes(b))
        throw new Error("Uint8Array expected");
      if (lengths.length > 0 && !lengths.includes(b.length))
        throw new Error("Uint8Array expected of length " + lengths + ", got length=" + b.length);
    }
    function aexists(instance, checkFinished = true) {
      if (instance.destroyed)
        throw new Error("Hash instance has been destroyed");
      if (checkFinished && instance.finished)
        throw new Error("Hash#digest() has already been called");
    }
    function aoutput(out, instance) {
      abytes(out);
      const min = instance.outputLen;
      if (out.length < min) {
        throw new Error("digestInto() expects output buffer of length at least " + min);
      }
    }
    function clean(...arrays) {
      for (let i = 0; i < arrays.length; i++) {
        arrays[i].fill(0);
      }
    }
    function createView(arr) {
      return new DataView(arr.buffer, arr.byteOffset, arr.byteLength);
    }
    function rotr(word, shift) {
      return word << 32 - shift | word >>> shift;
    }
    function utf8ToBytes(str) {
      if (typeof str !== "string")
        throw new Error("string expected");
      return new Uint8Array(new TextEncoder().encode(str));
    }
    function toBytes(data) {
      if (typeof data === "string")
        data = utf8ToBytes(data);
      abytes(data);
      return data;
    }
    var Hash = class {
    };
    function createHasher(hashCons) {
      const hashC = (msg) => hashCons().update(toBytes(msg)).digest();
      const tmp = hashCons();
      hashC.outputLen = tmp.outputLen;
      hashC.blockLen = tmp.blockLen;
      hashC.create = () => hashCons();
      return hashC;
    }
    function setBigUint64(view, byteOffset, value, isLE) {
      if (typeof view.setBigUint64 === "function")
        return view.setBigUint64(byteOffset, value, isLE);
      const _32n = BigInt(32);
      const _u32_max = BigInt(4294967295);
      const wh = Number(value >> _32n & _u32_max);
      const wl = Number(value & _u32_max);
      const h = isLE ? 4 : 0;
      const l = isLE ? 0 : 4;
      view.setUint32(byteOffset + h, wh, isLE);
      view.setUint32(byteOffset + l, wl, isLE);
    }
    function Chi(a, b, c) {
      return a & b ^ ~a & c;
    }
    function Maj(a, b, c) {
      return a & b ^ a & c ^ b & c;
    }
    var HashMD = class extends Hash {
      constructor(blockLen, outputLen, padOffset, isLE) {
        super();
        this.finished = false;
        this.length = 0;
        this.pos = 0;
        this.destroyed = false;
        this.blockLen = blockLen;
        this.outputLen = outputLen;
        this.padOffset = padOffset;
        this.isLE = isLE;
        this.buffer = new Uint8Array(blockLen);
        this.view = createView(this.buffer);
      }
      update(data) {
        aexists(this);
        data = toBytes(data);
        abytes(data);
        const { view, buffer, blockLen } = this;
        const len = data.length;
        for (let pos = 0; pos < len; ) {
          const take = Math.min(blockLen - this.pos, len - pos);
          if (take === blockLen) {
            const dataView = createView(data);
            for (; blockLen <= len - pos; pos += blockLen)
              this.process(dataView, pos);
            continue;
          }
          buffer.set(data.subarray(pos, pos + take), this.pos);
          this.pos += take;
          pos += take;
          if (this.pos === blockLen) {
            this.process(view, 0);
            this.pos = 0;
          }
        }
        this.length += data.length;
        this.roundClean();
        return this;
      }
      digestInto(out) {
        aexists(this);
        aoutput(out, this);
        this.finished = true;
        const { buffer, view, blockLen, isLE } = this;
        let { pos } = this;
        buffer[pos++] = 128;
        clean(this.buffer.subarray(pos));
        if (this.padOffset > blockLen - pos) {
          this.process(view, 0);
          pos = 0;
        }
        for (let i = pos; i < blockLen; i++)
          buffer[i] = 0;
        setBigUint64(view, blockLen - 8, BigInt(this.length * 8), isLE);
        this.process(view, 0);
        const oview = createView(out);
        const len = this.outputLen;
        if (len % 4)
          throw new Error("_sha2: outputLen should be aligned to 32bit");
        const outLen = len / 4;
        const state = this.get();
        if (outLen > state.length)
          throw new Error("_sha2: outputLen bigger than state");
        for (let i = 0; i < outLen; i++)
          oview.setUint32(4 * i, state[i], isLE);
      }
      digest() {
        const { buffer, outputLen } = this;
        this.digestInto(buffer);
        const res = buffer.slice(0, outputLen);
        this.destroy();
        return res;
      }
      _cloneInto(to) {
        to || (to = new this.constructor());
        to.set(...this.get());
        const { blockLen, buffer, length, finished, destroyed, pos } = this;
        to.destroyed = destroyed;
        to.finished = finished;
        to.length = length;
        to.pos = pos;
        if (length % blockLen)
          to.buffer.set(buffer);
        return to;
      }
      clone() {
        return this._cloneInto();
      }
    };
    var SHA256_IV = /* @__PURE__ */ Uint32Array.from([
      1779033703,
      3144134277,
      1013904242,
      2773480762,
      1359893119,
      2600822924,
      528734635,
      1541459225
    ]);
    var SHA256_K = /* @__PURE__ */ Uint32Array.from([
      1116352408,
      1899447441,
      3049323471,
      3921009573,
      961987163,
      1508970993,
      2453635748,
      2870763221,
      3624381080,
      310598401,
      607225278,
      1426881987,
      1925078388,
      2162078206,
      2614888103,
      3248222580,
      3835390401,
      4022224774,
      264347078,
      604807628,
      770255983,
      1249150122,
      1555081692,
      1996064986,
      2554220882,
      2821834349,
      2952996808,
      3210313671,
      3336571891,
      3584528711,
      113926993,
      338241895,
      666307205,
      773529912,
      1294757372,
      1396182291,
      1695183700,
      1986661051,
      2177026350,
      2456956037,
      2730485921,
      2820302411,
      3259730800,
      3345764771,
      3516065817,
      3600352804,
      4094571909,
      275423344,
      430227734,
      506948616,
      659060556,
      883997877,
      958139571,
      1322822218,
      1537002063,
      1747873779,
      1955562222,
      2024104815,
      2227730452,
      2361852424,
      2428436474,
      2756734187,
      3204031479,
      3329325298
    ]);
    var SHA256_W = /* @__PURE__ */ new Uint32Array(64);
    var SHA256 = class extends HashMD {
      constructor(outputLen = 32) {
        super(64, outputLen, 8, false);
        this.A = SHA256_IV[0] | 0;
        this.B = SHA256_IV[1] | 0;
        this.C = SHA256_IV[2] | 0;
        this.D = SHA256_IV[3] | 0;
        this.E = SHA256_IV[4] | 0;
        this.F = SHA256_IV[5] | 0;
        this.G = SHA256_IV[6] | 0;
        this.H = SHA256_IV[7] | 0;
      }
      get() {
        const { A, B, C, D, E, F, G, H } = this;
        return [A, B, C, D, E, F, G, H];
      }
      // prettier-ignore
      set(A, B, C, D, E, F, G, H) {
        this.A = A | 0;
        this.B = B | 0;
        this.C = C | 0;
        this.D = D | 0;
        this.E = E | 0;
        this.F = F | 0;
        this.G = G | 0;
        this.H = H | 0;
      }
      process(view, offset) {
        for (let i = 0; i < 16; i++, offset += 4)
          SHA256_W[i] = view.getUint32(offset, false);
        for (let i = 16; i < 64; i++) {
          const W15 = SHA256_W[i - 15];
          const W2 = SHA256_W[i - 2];
          const s0 = rotr(W15, 7) ^ rotr(W15, 18) ^ W15 >>> 3;
          const s1 = rotr(W2, 17) ^ rotr(W2, 19) ^ W2 >>> 10;
          SHA256_W[i] = s1 + SHA256_W[i - 7] + s0 + SHA256_W[i - 16] | 0;
        }
        let { A, B, C, D, E, F, G, H } = this;
        for (let i = 0; i < 64; i++) {
          const sigma1 = rotr(E, 6) ^ rotr(E, 11) ^ rotr(E, 25);
          const T1 = H + sigma1 + Chi(E, F, G) + SHA256_K[i] + SHA256_W[i] | 0;
          const sigma0 = rotr(A, 2) ^ rotr(A, 13) ^ rotr(A, 22);
          const T2 = sigma0 + Maj(A, B, C) | 0;
          H = G;
          G = F;
          F = E;
          E = D + T1 | 0;
          D = C;
          C = B;
          B = A;
          A = T1 + T2 | 0;
        }
        A = A + this.A | 0;
        B = B + this.B | 0;
        C = C + this.C | 0;
        D = D + this.D | 0;
        E = E + this.E | 0;
        F = F + this.F | 0;
        G = G + this.G | 0;
        H = H + this.H | 0;
        this.set(A, B, C, D, E, F, G, H);
      }
      roundClean() {
        clean(SHA256_W);
      }
      destroy() {
        this.set(0, 0, 0, 0, 0, 0, 0, 0);
        clean(this.buffer);
      }
    };
    var sha256 = /* @__PURE__ */ createHasher(() => new SHA256());
  }
});

// miniprogram/mahjong/fair/protocol.js
var require_protocol = __commonJS({
  "miniprogram/mahjong/fair/protocol.js"(exports, module) {
    var { sha256 } = require_sha256();
    var { TILE_IDS: TILE_IDS4 } = require_tiles();
    var format = "985-wall-v1";
    function hash(fields) {
      const utf8 = unescape(encodeURIComponent(JSON.stringify(fields)));
      const bytes = new Uint8Array(utf8.length);
      for (let i = 0; i < bytes.length; i++) bytes[i] = utf8.charCodeAt(i);
      return Array.from(sha256(bytes), (b) => b.toString(16).padStart(2, "0")).join("");
    }
    var commitment = (ticket, secret) => hash([format, "offer", ticket, secret]);
    var derive = (ticket, secret, shares) => hash([format, "seed", ticket, secret, shares]);
    function integers(key, domain) {
      let counter = 0, remaining = "";
      return (limit) => {
        const cutoff = 4294967296 - 4294967296 % limit;
        while (true) {
          if (!remaining) remaining = hash([format, domain, key, counter++]);
          const n = parseInt(remaining.slice(0, 8), 16);
          remaining = remaining.slice(8);
          if (n < cutoff) return n % limit;
        }
      };
    }
    function wall(key, domain = "wall") {
      const ids = domain === "sichuan" ? TILE_IDS4.slice(0, 27) : TILE_IDS4;
      const next = integers(key, domain), deck = ids.flatMap((tile) => [tile, tile, tile, tile]);
      for (let i = deck.length - 1; i > 0; i--) {
        const j = next(i + 1);
        [deck[i], deck[j]] = [deck[j], deck[i]];
      }
      return deck;
    }
    function dice(key, domain) {
      const next = integers(key, domain);
      return [1 + next(6), 1 + next(6)];
    }
    module.exports = { format, hash, commitment, derive, integers, wall, dice };
  }
});

// miniprogram/mahjong/engine/table.js
var require_table = __commonJS({
  "miniprogram/mahjong/engine/table.js"(exports, module) {
    var { defaultMinDealerMa, legacyMinDealerMa } = require_match2();
    var {
      TILE_IDS: TILE_IDS4,
      tileIndex: tileIndex5,
      countsFromTiles: countsFromTiles5,
      isClosedHand: isClosedHand2,
      isTerminalOrHonorIndex,
      tileLabel
    } = require_tiles();
    var { scoreWinningHand, qualifiedFourthSetWaits } = require_scoring();
    var { calculateShanten, clearShantenCache, kokushiShanten } = require_shanten();
    var { decomposeStandard, isKokushi, isSevenPairs } = require_decompose();
    var { forEachMaTransfer } = require_ma_payments();
    var { chooseAction, exchangeValue } = require_bot();
    var { windTiles, dragonTiles, minWallForRiichi, minWallForPon, minWallForKan } = require_call_rules();
    var SEATS = [0, 1, 2, 3];
    var names = ["\u4F60", "\u4E0B\u5BB6", "\u5BF9\u5BB6", "\u4E0A\u5BB6"];
    var count = (hand, tile) => hand.filter((t) => t === tile).length;
    var fair3 = require_protocol();
    var die = () => 1 + Math.floor(Math.random() * 6);
    var sorted = (hand) => hand.slice().sort((a, b) => tileIndex5(a) - tileIndex5(b));
    var unique = (hand) => Array.from(new Set(hand));
    function without(hand, tile, n = 1) {
      const copy = hand.slice();
      for (let i = 0; i < n; i++) {
        const index = copy.indexOf(tile);
        if (index < 0) throw Error("\u624B\u4E2D\u6CA1\u6709\u8BE5\u724C");
        copy.splice(index, 1);
      }
      return copy;
    }
    function firstDealer(roll = die) {
      let eligible = SEATS.slice();
      while (eligible.length > 1) {
        const rolls = eligible.map(() => roll() + roll());
        eligible = eligible.filter((_, i) => rolls[i] === Math.max(...rolls));
      }
      return eligible[0];
    }
    function shuffledWall() {
      const wall = TILE_IDS4.flatMap((t) => [t, t, t, t]);
      for (let i = wall.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [wall[i], wall[j]] = [wall[j], wall[i]];
      }
      return wall;
    }
    function dealerAfterRound(round) {
      const wins = round.results;
      if (!wins || !wins.length) return round.nextDealer ?? round.dealer;
      if (wins.length === 1) return wins[0].seat;
      if (wins.length === 2 && wins.every((win) => win.seat !== round.dealer)) return wins[0].source;
      return round.dealer;
    }
    function newRound(previous, minDealerMa = previous ? previous.minDealerMa ?? legacyMinDealerMa : defaultMinDealerMa, proof) {
      clearShantenCache();
      const wall = proof ? fair3.wall(proof.key) : shuffledWall();
      const dealerRng = proof && fair3.integers(proof.key, "dealer");
      const dealer = proof?.dealer ?? (previous ? dealerAfterRound(previous) : firstDealer(dealerRng ? () => 1 + dealerRng(6) : die));
      const dealerMaCount = previous && Number.isInteger(previous.dealerMaCount) ? Math.max(minDealerMa, previous.dealerMaCount + (dealer === previous.dealer ? 2 : -2)) : minDealerMa;
      const players = SEATS.map((seat) => ({
        hand: sorted(wall.splice(0, seat === dealer ? 14 : 13)),
        melds: [],
        river: [],
        riichi: false,
        sinceRiichi: 0,
        missedPon: [],
        missedFan: -1,
        score: previous ? previous.players[seat].score : 0
      }));
      return {
        players,
        ...proof ? { wallKey: proof.key } : {},
        openingScores: players.map((p) => p.score),
        dealer,
        dealerMaCount,
        minDealerMa,
        kongPayments: [],
        deferKongs: true,
        turn: dealer,
        wall,
        phase: "exchange",
        round: previous ? previous.round + 1 : 1,
        indicators: [],
        dice: [],
        drawn: null,
        rinshan: false,
        discards: 0,
        firstDiscard: false,
        event: { seat: dealer, text: "\u5F00\u5C40" },
        results: [],
        nextDealer: dealer
      };
    }
    function validExchange(tiles10) {
      return tiles10.length === 3 && (tiles10.every((t) => isTerminalOrHonorIndex(tileIndex5(t))) || ["m", "p", "s"].some(
        (s) => tiles10.every((t) => t.length === 2 && t[1] === s)
      ));
    }
    function suggestExchange(hand) {
      const tiles10 = sorted(hand);
      const seen = countsFromTiles5(tiles10);
      const kept = seen.slice();
      let best, bestValue = -Infinity;
      for (let a = 0; a < tiles10.length - 2; a++) {
        if (a && tiles10[a] === tiles10[a - 1]) continue;
        for (let b = a + 1; b < tiles10.length - 1; b++) {
          if (b > a + 1 && tiles10[b] === tiles10[b - 1]) continue;
          for (let c = b + 1; c < tiles10.length; c++) {
            if (c > b + 1 && tiles10[c] === tiles10[c - 1]) continue;
            const picks = [tiles10[a], tiles10[b], tiles10[c]];
            if (!validExchange(picks)) continue;
            for (const tile of picks) kept[tileIndex5(tile)]--;
            const value = exchangeValue(kept, seen);
            for (const tile of picks) kept[tileIndex5(tile)]++;
            if (value > bestValue) {
              bestValue = value;
              best = picks;
            }
          }
        }
      }
      return best;
    }
    function exchange2(g, picks) {
      return exchangeAll(g, g.players.map((p, i) => i === 0 ? picks : suggestExchange(p.hand)));
    }
    function exchangeAll(g, chosen) {
      if (g.phase !== "exchange" || chosen.length !== 4 || !chosen.every(validExchange))
        throw Error("\u8BF7\u9009\u62E9\u540C\u95E8\u4E09\u5F20\u6216\u4E09\u5F20\u5E7A\u4E5D\u5B57\u724C");
      const rest = g.players.map(
        (p, i) => chosen[i].reduce((h, t) => without(h, t), p.hand)
      );
      g.dice = g.wallKey ? fair3.dice(g.wallKey, "exchange") : [die(), die()];
      const offset = Math.ceil(g.dice[0] / 2);
      g.players.forEach((p, i) => {
        p.hand = sorted(rest[i].concat(chosen[(i + offset) % 4]));
      });
      g.receivedBySeat = g.players.map((_, i) => chosen[(i + offset) % 4]);
      g.received = g.receivedBySeat[0];
      g.indicators.push(g.wall.pop());
      g.phase = "turn";
      g.drawn = g.players[g.dealer].hand[g.players[g.dealer].hand.length - 1];
      g.event = { seat: g.dealer, text: "\u6362\u724C\u5B8C\u6210" };
    }
    function score(g, seat, tile, source, extra = [], wallAfterDraw = g.wall.length, kokushiDice) {
      const p = g.players[seat];
      const self = source === null;
      return scoreWinningHand({
        concealedTiles: self ? p.hand : p.hand.concat(tile),
        melds: p.melds,
        winTile: tile,
        doraIndicators: g.indicators.concat(extra),
        context: {
          winMethod: self ? "tsumo" : "ron",
          riichiDiscarder: !self && g.players[source].riichi,
          kanDiscard: !self && g.phase === "response" && g.rinshan,
          ...kokushiDice ? { redDie: kokushiDice[0], whiteDie: kokushiDice[1] } : {},
          riichi: p.riichi,
          openRiichi: !!p.openHand,
          firstRon: !self && p.riichi && p.sinceRiichi === 0,
          firstTsumo: self && p.riichi && p.sinceRiichi === 1,
          heavenly: self && !g.discards && !g.rinshan && !p.melds.length && seat === g.dealer,
          earthly: !self && g.firstDiscard && g.phase !== "rob" && seat !== g.dealer,
          rinshan: self && g.rinshan,
          haitei: self && wallAfterDraw < 4,
          robbingKan: !self && g.phase === "rob"
        }
      });
    }
    function shapes(hand, melds, win) {
      if (count(hand, win) + melds.filter((m) => m.tile === win).reduce((n, m) => n + (m.kind === "pon" ? 3 : 4), 0) >= 4)
        return [];
      const counts = countsFromTiles5(hand.concat(win));
      const ways = decomposeStandard(counts, melds);
      if (!melds.length && (isKokushi(counts) || isSevenPairs(counts)))
        ways.push({ melds: [] });
      return ways;
    }
    function unchangedKan(p, tile) {
      const before = without(p.hand, tile);
      const after = without(p.hand, tile, 4);
      const melds = p.melds.concat({ tile, kind: "concealedKan" });
      let ready = false;
      for (const win of TILE_IDS4) {
        const ways = shapes(before, p.melds, win);
        if (Boolean(ways.length) !== Boolean(shapes(after, melds, win).length))
          return false;
        if (ways.some(
          (d) => !d.melds.some(
            (m) => m.type === "triplet" && m.tile === tileIndex5(tile) && m.source === "hand"
          )
        ))
          return false;
        ready = ready || ways.length > 0;
      }
      return ready;
    }
    function canRiichiAfter(g, tile) {
      const { hand, melds } = g.players[g.turn];
      const rest = without(hand, tile);
      if (calculateShanten(countsFromTiles5(rest), melds.length) !== 0) return false;
      return TILE_IDS4.some((winTile) => {
        if (!shapes(rest, melds, winTile).length) return false;
        const concealedTiles = rest.concat(winTile);
        return ["tsumo", "ron"].some((winMethod) => scoreWinningHand({
          concealedTiles,
          melds,
          winTile,
          doraIndicators: g.indicators,
          context: { winMethod, riichi: true }
        }).legal);
      });
    }
    function turnOptions(g) {
      if (g.phase !== "turn") return [];
      const p = g.players[g.turn];
      const opts = [];
      if (g.drawn && score(g, g.turn, g.drawn, null).legal)
        opts.push({ kind: "win" });
      if (g.drawn && g.wall.length >= minWallForKan) {
        for (const tile of unique(p.hand)) {
          if (count(p.hand, tile) === 4 && (!p.riichi || g.drawn === tile && unchangedKan(p, tile)))
            opts.push({ kind: "concealedKan", tile });
          if (p.melds.some((m) => m.kind === "pon" && m.tile === tile))
            opts.push({ kind: "addedKan", tile });
        }
      }
      if (g.wall.length >= minWallForRiichi && !p.riichi && isClosedHand2(p.melds)) {
        for (const tile of unique(p.hand))
          if (canRiichiAfter(g, tile)) opts.push({ kind: "riichi", tile });
      }
      return opts;
    }
    function endDraw(g, seat) {
      if (!g.deferKongs) for (const bill of g.kongPayments || []) {
        pay(g, { ...bill, amount: -bill.amount });
      }
      g.kongPayments = [];
      g.pending = null;
      g.drawn = null;
      g.phase = "ended";
      g.event = { seat, text: "\u6D41\u5C40" };
    }
    function draw(g, seat, supplement = false) {
      g.firstDiscard = false;
      if (!g.wall.length) return endDraw(g, seat);
      const p = g.players[seat];
      p.missedFan = -1;
      p.missedPon = [];
      if (p.riichi) p.sinceRiichi++;
      else p.passedDiscards = [];
      g.drawn = supplement ? g.wall.pop() : g.wall.shift();
      p.hand = sorted(p.hand).concat(g.drawn);
      g.turn = seat;
      g.rinshan = supplement;
      g.phase = "turn";
    }
    function payment(g, to, source, amount) {
      const seats2 = source === null ? SEATS.filter((i) => i !== to) : [source];
      const payers = seats2.filter((seat) => {
        const { hand, melds } = g.players[seat];
        return hand.length !== 13 || kokushiShanten(countsFromTiles5(hand), melds.length) !== 0;
      });
      return { to, payers, amount };
    }
    function pay(g, { to, payers, amount }) {
      for (const from of payers) {
        g.players[from].score -= amount;
        g.players[to].score += amount;
      }
    }
    var kongPoints = { openKan: 3, addedKan: 1, concealedKan: 2 };
    function bookKong(g, kind, to, source) {
      if (!g.kongPayments) return;
      const bill = { kind, ...payment(g, to, source, kongPoints[kind]) };
      g.kongPayments.push(bill);
      if (!g.deferKongs) pay(g, bill);
    }
    function legacyScores(g) {
      const scores = g.players.map((p) => p.score);
      if (g.deferKongs && g.phase !== "ended") {
        for (const { to, payers, amount } of g.kongPayments) {
          for (const from of payers) {
            scores[from] -= amount;
            scores[to] += amount;
          }
        }
      }
      return scores;
    }
    function dealerMaDeltas(dealer, hits, payments) {
      const delta = [0, 0, 0, 0];
      for (const bill of payments) {
        hits.forEach((count2, hit) => {
          if (!count2) return;
          forEachMaTransfer(hit, dealer, bill, (from, to, amount) => {
            delta[from] -= count2 * amount;
            delta[to] += count2 * amount;
          });
        });
      }
      return delta;
    }
    function settleDealerMa(g, winPayments) {
      const count2 = g.dealerMaCount;
      if (!count2) return;
      const fresh = g.wall.length < count2;
      const drawn = fresh ? [] : g.wall.splice(0, count2);
      while (drawn.length < count2) {
        const deck = g.wallKey ? fair3.wall(g.wallKey, "ma" + drawn.length) : shuffledWall();
        drawn.push(...deck.slice(0, count2 - drawn.length));
      }
      const hits = [0, 0, 0, 0];
      const cards = drawn.map((tile) => {
        const index = tileIndex5(tile);
        const offset = (index < 27 ? index % 9 : index - 27) % 4;
        const seat = (g.dealer + offset) % 4;
        hits[seat]++;
        return { tile, seat };
      });
      const winDelta = dealerMaDeltas(g.dealer, hits, winPayments);
      const kongDelta = dealerMaDeltas(g.dealer, hits, g.kongPayments || []);
      const delta = winDelta.map((value, i) => value + kongDelta[i]);
      g.players.forEach((player, seat) => {
        player.score += delta[seat];
      });
      g.dealerMa = { cards, delta, kongDelta, fresh };
    }
    function qualifiesFourthSet(handTiles, melds, indicators) {
      if (handTiles.length !== 1 || melds.length !== 4) return false;
      const [wait] = handTiles;
      const hand = scoreWinningHand({
        concealedTiles: [wait, wait],
        melds,
        winTile: wait,
        doraIndicators: indicators,
        context: { winMethod: "tsumo" }
      });
      return hand.legal && hand.totalFan >= 6;
    }
    function recordHonorCall(player, tile, payer) {
      const family = windTiles.includes(tile) ? windTiles : dragonTiles.includes(tile) ? dragonTiles : null;
      if (!family) return;
      const called = player.melds.filter((m) => m.kind !== "concealedKan" && family.includes(m.tile));
      if (called.length === 3) player.honorLiability = { payer, reason: family === windTiles ? "fourWinds" : "threeDragons" };
    }
    function winLiability(g, player, source, result, tile) {
      if (source !== null) return g.phase === "rob" ? { payer: source, reason: "rob" } : null;
      const honor = player.honorLiability;
      if (honor) {
        const codes = honor.reason === "fourWinds" ? ["big-four-winds", "small-four-winds"] : ["big-three-dragons"];
        if (result.qualifications.some((q) => codes.includes(q.code))) return honor;
      }
      if (g.rinshan && Number.isInteger(g.openKanPayer)) return { payer: g.openKanPayer, reason: "rinshan" };
      if (Number.isInteger(player.fourthSetPayer) && result.totalFan >= 6 && (!player.fourthSetWaits || player.fourthSetWaits.includes(tile))) {
        return { payer: player.fourthSetPayer, reason: "fourthSet" };
      }
      return null;
    }
    function declareWins(g, winners, source, tile) {
      const rolls = [];
      for (const seat of winners) {
        const { hand, melds } = g.players[seat];
        const complete = source === null ? hand : hand.concat(tile);
        if (!melds.length && isKokushi(countsFromTiles5(complete))) rolls.push({ seat, dice: null });
      }
      if (!rolls.length) return settle(g, winners, source, tile);
      g.kokushi = { winners, source, tile, winPhase: g.phase, rolls, index: 0 };
      g.phase = "kokushiRoll";
      g.event = { seat: rolls[0].seat, text: "\u56FD\u58EB\u65E0\u53CC\uFF0C\u7B49\u5F85\u6447\u9AB0" };
    }
    function rollKokushi(g) {
      if (g.phase !== "kokushiRoll" || actor(g) === null) throw Error("\u5F53\u524D\u4E0D\u80FD\u6447\u9AB0\u5B50");
      const roll = g.kokushi.rolls[g.kokushi.index];
      roll.dice = g.wallKey ? fair3.dice(g.wallKey, "kokushi" + g.kokushi.index) : [die(), die()];
      g.event = { seat: roll.seat, text: "\u56FD\u58EB\u65E0\u53CC\uFF0C\u6447\u5F97 " + roll.dice.join("\u3001") + " \u70B9" };
    }
    function advanceKokushi(g) {
      if (g.phase !== "kokushiRoll" || actor(g) !== null) throw Error("\u5C1A\u65E0\u5F85\u7ED3\u7B97\u7684\u9AB0\u70B9");
      const pending = g.kokushi;
      pending.index++;
      if (pending.index < pending.rolls.length) {
        g.event = { seat: pending.rolls[pending.index].seat, text: "\u56FD\u58EB\u65E0\u53CC\uFF0C\u7B49\u5F85\u6447\u9AB0" };
        return;
      }
      g.phase = pending.winPhase;
      delete g.kokushi;
      settle(g, pending.winners, pending.source, pending.tile, pending.rolls);
    }
    function settle(g, winners, source, tile, rolls = []) {
      const self = source === null;
      const wallAfterDraw = g.wall.length;
      const winPayments = [];
      for (const seat of winners) {
        const p = g.players[seat];
        const extraForTable = self && g.players.every((player) => player.riichi);
        const extraCount = Number(p.riichi) + Number(extraForTable || !self && g.players[source].riichi);
        const available = Math.min(extraCount, g.wall.length);
        const extra = g.wall.splice(g.wall.length - available, available).reverse();
        const dice = rolls.find((roll) => roll.seat === seat)?.dice;
        const result = score(g, seat, tile, source, extra, wallAfterDraw, dice);
        if (!result.legal) throw Error("\u80E1\u724C\u8D44\u683C\u65E0\u6548");
        const liability = winLiability(g, p, source, result, tile);
        const bill = payment(g, seat, liability ? liability.payer : source, result.pointsPerPayer);
        if (liability) bill.liability = liability;
        result.payerCount = bill.payers.length;
        const amount = bill.amount * (liability ? 3 : 1);
        result.totalIncome = amount * bill.payers.length;
        winPayments.push(bill);
        pay(g, { ...bill, amount });
        const riichiPayers = self ? bill.payers.filter((from) => g.players[from].riichi) : [];
        let riichiPayment;
        if (riichiPayers.length) {
          riichiPayment = { payers: riichiPayers, amount: 4 };
          const extraBill = { to: seat, ...riichiPayment };
          pay(g, extraBill);
          winPayments.push(extraBill);
          result.totalIncome += extraBill.amount * riichiPayers.length;
        }
        const concealed = sorted(self ? p.hand : p.hand.concat(tile));
        g.results.push({ seat, source, tile, concealed, extra, result, ...dice ? { kokushiDice: dice } : {}, ...liability ? { liability } : {}, payers: bill.payers, ...riichiPayment ? { riichiPayment } : {} });
      }
      if (g.deferKongs) for (const bill of g.kongPayments) pay(g, bill);
      settleDealerMa(g, winPayments);
      g.nextDealer = dealerAfterRound(g);
      g.event = { seat: winners[0], text: self ? "\u81EA\u6478" : "\u80E1\u724C", voice: "win", fromDiscard: !self && g.phase === "response" };
      g.phase = "ended";
    }
    function legalClaims(g, candidates) {
      return candidates.filter((kind) => (kind !== "pon" || g.wall.length >= minWallForPon) && (kind !== "openKan" || g.wall.length >= minWallForKan));
    }
    function activeResponses(g) {
      if (!g.pending || g.phase !== "response" && g.phase !== "rob") return [];
      const { seats: seats2, answers } = g.pending;
      const remaining = seats2.filter((info) => !answers.some((a) => a.seat === info.seat));
      const winners = remaining.filter((info) => info.options.includes("win"));
      if (winners.length) return winners.map((info) => {
        const meldsAfterWin = legalClaims(g, info.options).filter((kind) => kind === "pon" || kind === "openKan");
        return { ...info, options: ["win"], ...meldsAfterWin.length ? { meldsAfterWin } : {} };
      });
      if (answers.some((a) => a.choice === "win")) return [];
      return remaining.slice(0, 1).map((info) => ({ ...info, options: legalClaims(g, info.options) }));
    }
    function responseOptions(g, seat = actor(g)) {
      return activeResponses(g).find((info) => info.seat === seat)?.options || [];
    }
    function responses(g, source, tile, kind) {
      const seats2 = [];
      for (let d = 1; d < 4; d++) {
        const seat = (source + d) % 4, p = g.players[seat], options = [];
        const result = score(g, seat, tile, source);
        if (result.legal && result.totalFan > p.missedFan && (kind !== "concealedKan" || result.shape === "kokushi"))
          options.push("win");
        if (kind === "discard" && !p.riichi) {
          const n = count(p.hand, tile);
          if (n >= 2 && !p.missedPon.includes(tile)) options.push("pon");
          if (n === 3) options.push("openKan");
        }
        const allowed = legalClaims(g, options);
        if (allowed.length) seats2.push({ seat, options: allowed, fan: result.totalFan });
      }
      g.pending = { source, tile, kind, seats: seats2, answers: [] };
      if (!seats2.length) resolve(g);
    }
    function takeTurn(g, action) {
      if (g.phase !== "turn") throw Error("\u8FD8\u6CA1\u8F6E\u5230\u51FA\u724C");
      const seat = g.turn, p = g.players[seat], { kind, tile } = action;
      if (kind !== "discard" && !turnOptions(g).some((o) => o.kind === (kind === "openRiichi" ? "riichi" : kind) && o.tile === tile))
        throw Error("\u5F53\u524D\u4E0D\u53EF\u6267\u884C\u8BE5\u64CD\u4F5C");
      if (kind === "win") return declareWins(g, [seat], null, g.drawn);
      if (kind === "addedKan" || kind === "concealedKan") {
        g.phase = "rob";
        return responses(g, seat, tile, kind);
      }
      if (!p.hand.includes(tile) || p.riichi && g.drawn !== tile)
        throw Error("\u53EA\u80FD\u6253\u51FA\u5408\u6CD5\u624B\u724C");
      p.hand = sorted(without(p.hand, tile));
      if (Number.isInteger(p.fourthPonSource)) {
        if (qualifiesFourthSet(p.hand, p.melds, g.indicators)) p.fourthSetPayer = p.fourthPonSource;
        delete p.fourthPonSource;
      }
      delete g.openKanPayer;
      if (kind === "riichi" || kind === "openRiichi") {
        p.riichi = true;
        if (kind === "openRiichi") p.openHand = p.hand.slice();
        p.riichiRiverIndex = p.river.length;
      }
      p.river.push(tile);
      g.discards++;
      g.firstDiscard = g.discards === 1 && seat === g.dealer && !p.melds.length;
      g.drawn = null;
      g.phase = "response";
      g.event = {
        seat,
        text: kind === "openRiichi" ? "\u660E\u724C\u7ACB\u76F4" : kind === "riichi" ? "\u7ACB\u76F4" : tileLabel(tile),
        voice: tile,
        tile
      };
      responses(g, seat, tile, "discard");
    }
    function respond(g, choice, seat = actor(g), passWin = false) {
      if (!["rob", "response"].includes(g.phase)) throw Error("\u6CA1\u6709\u5F85\u54CD\u5E94\u7684\u724C");
      const q = g.pending;
      const info = activeResponses(g).find((entry) => entry.seat === seat);
      const combined = passWin && info?.meldsAfterWin?.length;
      const options = combined ? info.options.concat(info.meldsAfterWin) : info?.options || [];
      if (!info || choice !== "pass" && !options.includes(choice))
        throw Error("\u5F53\u524D\u4E0D\u80FD\u6267\u884C\u8BE5\u54CD\u5E94");
      const p = g.players[info.seat];
      if (options.includes("win") && choice !== "win")
        p.missedFan = Math.max(p.missedFan, info.fan);
      if (options.includes("pon") && choice === "pass" && !p.missedPon.includes(q.tile))
        p.missedPon.push(q.tile);
      const original2 = q.seats.find((entry) => entry.seat === seat);
      if (!combined && choice === "pass" && options.includes("win") && original2.options.length > 1) {
        original2.options = original2.options.filter((kind) => kind !== "win");
      } else {
        q.answers.push({ seat, choice });
      }
      if (!activeResponses(g).length) resolve(g);
    }
    function revealKanIndicator(g) {
      g.indicators.push(g.wall.pop());
      for (const player of g.players) player.passedDiscards = [];
    }
    function resolve(g) {
      const { source, tile, kind, answers } = g.pending;
      const winners = g.pending.seats.filter((info) => answers.some((a) => a.seat === info.seat && a.choice === "win")).map((info) => info.seat);
      if (winners.length) {
        if (kind !== "discard")
          g.players[source].hand = without(g.players[source].hand, tile);
        declareWins(g, winners, source, tile);
      } else if (kind === "discard") {
        for (const seat of SEATS) {
          const player = g.players[seat];
          if (seat === source) continue;
          const passed = player.passedDiscards || (player.passedDiscards = []);
          if (!passed.includes(tile)) passed.push(tile);
        }
        const claim = answers.find(
          (a) => a.choice === "pon" || a.choice === "openKan"
        );
        if (!claim) draw(g, (source + 1) % 4);
        else {
          const p = g.players[claim.seat], pon = claim.choice === "pon";
          const fourthSet = p.hand.length === 4 && p.melds.length === 3;
          p.hand = without(p.hand, tile, pon ? 2 : 3);
          p.melds.push(pon ? { tile, kind: claim.choice } : { tile, kind: claim.choice, from: source });
          recordHonorCall(p, tile, source);
          p.passedDiscards = [];
          g.players[source].river.pop();
          g.turn = claim.seat;
          g.firstDiscard = false;
          g.phase = "turn";
          g.rinshan = false;
          g.drawn = null;
          if (fourthSet) {
            p.fourthSetSource = source;
            p.fourthSetWaits = qualifiedFourthSetWaits(p.melds, g.indicators);
            if (p.fourthSetWaits.length) p.fourthSetPayer = source;
          }
          if (!pon) {
            g.openKanPayer = source;
            bookKong(g, claim.choice, claim.seat, source);
            revealKanIndicator(g);
            draw(g, claim.seat, true);
          }
          g.event = {
            seat: claim.seat,
            text: pon ? "\u78B0" : "\u660E\u6760",
            voice: pon ? "pon" : "kong",
            tile
          };
        }
      } else {
        const p = g.players[source];
        if (kind === "addedKan") {
          p.hand = without(p.hand, tile);
          p.melds.find((m) => m.tile === tile && m.kind === "pon").kind = kind;
        } else {
          p.hand = without(p.hand, tile, 4);
          p.melds.push({ kind, tile });
        }
        if (p.openHand) p.openHand = p.hand.slice();
        if (tile !== g.drawn) delete g.openKanPayer;
        revealKanIndicator(g);
        bookKong(g, kind, source, null);
        draw(g, source, true);
        g.event = {
          seat: source,
          text: kind === "addedKan" ? "\u52A0\u6760" : "\u6697\u6760",
          voice: "kong"
        };
      }
      g.pending = null;
    }
    function actor(g) {
      if (g.phase === "kokushiRoll") {
        const roll = g.kokushi.rolls[g.kokushi.index];
        return roll.dice ? null : roll.seat;
      }
      if (g.phase === "turn") return g.turn;
      if (g.phase === "response" || g.phase === "rob")
        return activeResponses(g)[0]?.seat ?? null;
      return null;
    }
    function avoidOpenWait(g, seat, action) {
      if (action.kind !== "discard" && action.kind !== "riichi" || g.players[seat].riichi) return action;
      const open = g.players.filter((p, i) => i !== seat && p.openHand);
      if (!open.length) return action;
      const feeds = (tile) => open.some((p) => scoreWinningHand({
        concealedTiles: p.openHand.concat(tile),
        melds: p.melds,
        winTile: tile,
        doraIndicators: g.indicators,
        context: { winMethod: "ron", riichi: true, openRiichi: true }
      }).legal);
      if (!feeds(action.tile)) return action;
      const { hand, melds } = g.players[seat];
      let best = Infinity, safe;
      for (const tile of unique(hand)) {
        if (tile === action.tile || feeds(tile)) continue;
        const distance2 = calculateShanten(countsFromTiles5(without(hand, tile)), melds.length);
        if (distance2 < best) {
          best = distance2;
          safe = tile;
        }
      }
      return safe ? { kind: "discard", tile: safe } : action;
    }
    function autoStep(g, seat = actor(g), recordChoice) {
      if (g.phase === "kokushiRoll") return actor(g) === null ? advanceKokushi(g) : rollKokushi(g);
      if (seat === null) {
        if (g.pending && (g.phase === "response" || g.phase === "rob")) resolve(g);
        return;
      }
      const responding = g.phase !== "turn";
      const options = responding ? responseOptions(g, seat).map((kind) => ({ kind })) : turnOptions(g);
      const action = avoidOpenWait(g, seat, chooseAction(g, seat, options, responding));
      if (recordChoice) recordChoice(responding ? ["respond", action.kind, seat] : ["takeTurn", action]);
      return responding ? respond(g, action.kind, seat) : takeTurn(g, action);
    }
    module.exports = {
      qualifiesFourthSet,
      legacyScores,
      endDraw,
      newRound,
      exchange: exchange2,
      exchangeAll,
      validExchange,
      suggestExchange,
      turnOptions,
      activeResponses,
      responseOptions,
      takeTurn,
      respond,
      actor,
      autoStep,
      avoidOpenWait,
      rollKokushi,
      advanceKokushi,
      names,
      sorted
    };
  }
});

// miniprogram/mahjong/peak-rank.js
var require_peak_rank = __commonJS({
  "miniprogram/mahjong/peak-rank.js"(exports, module) {
    module.exports = {
      names: ["\u9752\u94DC", "\u767D\u94F6", "\u9EC4\u91D1", "\u94C2\u91D1", "\u94BB\u77F3", "\u738B\u8005", "\u6700\u5F3A\u738B\u8005"],
      borders: [880, 960, 1040, 1120, 1200, 1280, 1360],
      protection: 30
    };
  }
});

// miniprogram/history-window.js
var require_history_window = __commonJS({
  "miniprogram/history-window.js"(exports, module) {
    var historyDays = 30;
    var dayMs3 = 864e5;
    var beijingOffset = 8 * 36e5;
    function dayStart(timestamp) {
      return Math.floor((timestamp + beijingOffset) / dayMs3) * dayMs3 - beijingOffset;
    }
    function historyStart(timestamp) {
      return dayStart(timestamp) - (historyDays - 1) * dayMs3;
    }
    function historyExpiry(timestamp) {
      return dayStart(timestamp) + historyDays * dayMs3;
    }
    function beijingMinute(timestamp) {
      return new Date(timestamp + beijingOffset).toISOString().slice(0, 16).replace("T", " ");
    }
    module.exports = { historyDays, dayMs: dayMs3, dayStart, historyStart, historyExpiry, beijingMinute };
  }
});

// miniprogram/mahjong/emotes.js
var require_emotes = __commonJS({
  "miniprogram/mahjong/emotes.js"(exports, module) {
    var expressions = [
      { kind: "ponder", label: "\u6211\u67E5\u67E5", animated: true },
      { kind: "startled", label: "\u8FD9\u4E5F\u884C\uFF1F", animated: true },
      { kind: "giggle", label: "\u7B11\u53D1\u8D22\u4E86", animated: true },
      { kind: "angry", label: "\u6380\u684C\u4E86", animated: true },
      { kind: "incense", label: "\u62DC\u4E00\u62DC", animated: true },
      { kind: "wish", label: "\u6765\u5F20\u597D\u7684", animated: true },
      { kind: "peek", label: "\u4E0D\u6562\u770B", animated: true },
      { kind: "speechless", label: "\u6211\u6CA1\u4E86", animated: true },
      { kind: "sweat", label: "\u597D\u9669\u554A", animated: true },
      { kind: "clap", label: "\u6253\u5F97\u597D", animated: true },
      { kind: "confident", label: "\u62FF\u634F\u4E86", animated: true },
      { kind: "rose", label: "\u627F\u8BA9\u4E86", animated: true }
    ];
    var interactions = [
      { kind: "bomb", label: "\u6254\u70B8\u5F39", reply: "\u70B8\u56DE\u53BB", pair: "\u6709\u6765\u6709\u56DE" },
      { kind: "egg", label: "\u6254\u9E21\u86CB", reply: "\u8FD8\u4E00\u86CB", pair: "\u52A0\u4E2A\u86CB" },
      { kind: "toast", label: "\u78B0\u4E2A\u676F", reply: "\u78B0\u56DE\u53BB", pair: "\u5E72\u676F\uFF01" },
      { kind: "high-five", label: "\u51FB\u4E2A\u638C", reply: "\u51FB\u638C", pair: "\u9ED8\u5951\uFF01" },
      { kind: "flower", label: "\u9001\u6735\u82B1", reply: "\u56DE\u6735\u82B1", pair: "\u82B1\u5F00\u4E24\u6735" },
      { kind: "tea", label: "\u656C\u676F\u8336", reply: "\u56DE\u656C\u8336", pair: "\u4EE5\u8336\u4F1A\u53CB" },
      { kind: "clover", label: "\u9001\u597D\u8FD0", reply: "\u9001\u597D\u8FD0", pair: "\u53CC\u500D\u597D\u8FD0" },
      { kind: "trophy", label: "\u5C01\u4F60\u96C0\u795E", reply: "\u56DE\u4E2A\u5956", pair: "\u68CB\u9022\u5BF9\u624B" }
    ];
    var quickPhrases = [
      { kind: "inspect", label: "\u6211\u8981\u9A8C\u724C", recording: "/table-audio/quick-voice/movie/inspect.mp3" },
      { kind: "all-clear", label: "\u724C\u6CA1\u6709\u95EE\u9898", recording: "/table-audio/quick-voice/movie/all-clear.mp3" },
      { kind: "shine-shoes", label: "\u7ED9\u6211\u64E6\u76AE\u978B", recording: "/table-audio/quick-voice/movie/shine-shoes.mp3" },
      { kind: "bad-swap", label: "\u6362\u7684\u5565\u724C\u554A\uFF0C\u6CA1\u6362\u5BF9\u8FC7\u4E00\u6B21" },
      { kind: "bad-draw", label: "\u724C\u6765\u7684\u6709\u95EE\u9898\uFF0C\u6211\u6253\u7684\u6CA1\u95EE\u9898" },
      { kind: "godfather", label: "\u4E49\u7236\u5728\u4E0A\uFF0C\u53D7\u6211\u4E00\u62DC" },
      { kind: "regret", label: "\u540E\u6094\u5B66\u4F1A\u8FD9\u4E2A\u9EBB\u5C06\u4E86" },
      { kind: "heartburn", label: "\u5FEB\u70B9\u513F\u5457\uFF0C\u6162\u5F97\u6211\u70E7\u5FC3" },
      { kind: "mystery-code", label: "\u8FD9\u724C\u90A3\u4E48\u597D\uFF1F\u6211\u5199\u7684\u4EE3\u7801\u90FD\u4E0D\u77E5\u9053" },
      { kind: "key-tile", label: "\u8FD9\u5F20\u5F88\u5173\u952E\uFF0C\u6211\u5F97\u60F3\u4E00\u60F3" },
      { kind: "honor-warning", label: "\u522B\u51B2\u52A8\uFF0C\u4E09\u5143\u56DB\u559C\u8981\u5305\u7684" },
      { kind: "going-home", label: "\u628A\u94B1\u8FD8\u6211\uFF0C\u6211\u8981\u56DE\u5BB6" },
      { kind: "chocolate", label: "\u662F\u4EBA\u4F60\u5C31\u505A\u4E2A\u4EBA\uFF0C\u662F\u72D7\u4F60\u5C31\u5403\u5DE7\u514B\u529B" },
      { kind: "reshuffle", label: "\u4E0B\u4E00\u628A\uFF0C\u91CD\u6D17\u5427\uFF0C\u8FD9\u600E\u4E48\u6253" },
      { kind: "pass-hu", label: "\u6211\u5F03\u80E1\u4E86\uFF0C\u6211\u5F03\u80E1\u4E86\u8FD8\u4E0D\u884C\u5417" }
    ];
    module.exports = { expressions, interactions, quickPhrases };
  }
});

// miniprogram/mahjong/exchange-clock.js
var require_exchange_clock = __commonJS({
  "miniprogram/mahjong/exchange-clock.js"(exports, module) {
    // Milliseconds since all four selections were accepted.
    const diceEnd = 500
    const flightEnd = diceEnd + 480
    const flipEnd = flightEnd + 230
    const revealEnd = flipEnd + 530
    const landed = revealEnd + 260
    module.exports = {diceEnd, flightEnd, flipEnd, revealEnd, landed, glowEnd:landed + 3000}
  }
});

// miniprogram/mahjong/sichuan.js
var require_sichuan = __commonJS({
  "miniprogram/mahjong/sichuan.js"(exports, module) {
    var engine3;
    var loading;
    function install(factory) {
      engine3 = factory(require_tiles(), require_decompose(), require_protocol());
      return engine3;
    }
    function load() {
      if (engine3) return Promise.resolve(engine3);
      if (!loading) {
        const path = "../sichuan/engine.js";
        const source = typeof __require.async === "function" ? __require.async("../sichuan/engine.js") : Promise.resolve(__require(path));
        loading = source.then(install).catch((error) => {
          loading = null;
          throw error;
        });
      }
      return loading;
    }
    function get() {
      if (!engine3) throw Error("\u5DDD\u9EBB\u89C4\u5219\u52A0\u8F7D\u4E2D\uFF0C\u8BF7\u91CD\u8BD5");
      return engine3;
    }
    module.exports = { install, load, get };
  }
});

// miniprogram/sichuan/guide.js
var require_guide = __commonJS({
  "miniprogram/sichuan/guide.js"(exports, module) {
    module.exports = [
      { "title": "\u5F00\u5C40\u6362\u4E09\u5F20", "body": "108 \u5F20\u4E07\u3001\u7B52\u3001\u7D22\uFF0C\u65E0\u5B57\u724C\u3002\u5148\u9009\u540C\u4E00\u95E8\u7684\u4E09\u5F20\u724C\uFF0C\u56DB\u5BB6\u6309\u540C\u4E00\u65B9\u5411\u4EA4\u6362\u3002\u7EA2\u9AB0 1\u30012 \u4ECE\u4E0B\u5BB6\u6536\uFF0C3\u30014 \u4ECE\u5BF9\u5BB6\u6536\uFF0C5\u30016 \u4ECE\u4E0A\u5BB6\u6536\u3002" },
      { "title": "\u5B9A\u7F3A", "body": "\u6362\u5B8C\u540E\u9009\u4E00\u95E8\u8981\u6253\u5149\u7684\u82B1\u8272\uFF0C\u56DB\u5BB6\u90FD\u9009\u597D\u624D\u516C\u5F00\u3002\u624B\u91CC\u6709\u7F3A\u95E8\u724C\u5FC5\u987B\u5148\u6253\uFF0C\u7F3A\u95E8\u724C\u4E0D\u80FD\u78B0\u3001\u6760\u3001\u80E1\u3002\u53EF\u4EE5\u78B0\u3001\u6760\uFF0C\u4E0D\u80FD\u5403\u3002" },
      { "title": "\u8840\u6218\u5230\u5E95", "body": "\u6253\u5B8C\u7F3A\u95E8\u540E\uFF0C\u56DB\u7EC4\u987A\u5B50\u6216\u523B\u5B50\u52A0\u4E00\u5BF9\u5C06\uFF0C\u6216\u4E03\u5BF9\uFF0C\u5373\u53EF\u80E1\u3002\u53EF\u4E00\u70AE\u591A\u54CD\u3002\u80E1\u724C\u540E\u4E0D\u518D\u6478\u6253\uFF0C\u4E5F\u4E0D\u518D\u53C2\u4E0E\u65B0\u7684\u80E1\u5206\u548C\u6760\u5206\u3002\u4E09\u5BB6\u80E1\u724C\u6216\u724C\u5899\u6478\u5B8C\uFF0C\u672C\u5C40\u7ED3\u675F\u3002" },
      { "title": "\u80E1\u724C\u8BA1\u5206", "body": "\u5E73\u80E1 0 \u756A 1 \u5206\uFF0C\u6BCF\u52A0 1 \u756A\u7FFB\u500D\u3002\u70B9\u70AE\u8005\u4ED8\uFF0C\u81EA\u6478\u7531\u5176\u4F59\u672A\u80E1\u8005\u5404\u4ED8\u4E00\u4EFD\u3002\u8FC7\u80E1\u540E\u5230\u81EA\u5DF1\u4E0B\u6B21\u6478\u724C\u524D\uFF0C\u53EA\u80FD\u63A5\u66F4\u9AD8\u756A\u7684\u70AE\u3002" },
      { "title": "\u5929\u80E1\u548C\u5730\u80E1", "expanded": true, "body": "\u6362\u724C\u5B9A\u7F3A\u540E\uFF0C\u5E84\u5BB6\u672A\u6253\u724C\u3001\u672A\u5F00\u6760\u5C31\u80E1\u7B97\u5929\u80E1\u3002\u95F2\u5BB6\u672C\u4EBA\u9996\u6B21\u6478\u724C\u5373\u81EA\u6478\u7B97\u5730\u80E1\uFF0C\u5176\u4ED6\u4EBA\u78B0\u3001\u6760\u6216\u80E1\u90FD\u4E0D\u5F71\u54CD\u3002\u4E24\u8005\u76F4\u63A5\u5C01\u9876\u3002" },
      { "title": "\u95E8\u6E05\u548C\u4E2D\u5F20", "expanded": true, "body": "\u672A\u78B0\u3001\u672A\u660E\u6760\u3001\u672A\u52A0\u6760\u7B97\u95E8\u6E05\uFF0C\u52A0 1 \u756A\u3002\u6697\u6760\u4E0D\u7834\u95E8\u6E05\uFF0C\u4E03\u5BF9\u7CFB\u5217\u4E0D\u91CD\u590D\u52A0\u95E8\u6E05\u3002\u5168\u624B\u8FDE\u540C\u78B0\u6760\u90FD\u6CA1\u6709\u4E00\u548C\u4E5D\u7B97\u4E2D\u5F20\uFF0C\u52A0 1 \u756A\u3002" },
      { "title": "\u5341\u516B\u7F57\u6C49", "expanded": true, "body": "\u5F00\u51FA\u56DB\u526F\u6760\uFF0C\u5269\u4E0B\u4E00\u5BF9\u5C06\uFF0C\u8BA1 6 \u756A\u3002\u5DF2\u542B\u91D1\u94A9\u9493\u548C\u56DB\u6839\uFF0C\u6309\u672C\u684C\u5C01\u9876\uFF0C\u6760\u5206\u53E6\u7B97\u3002" },
      { "title": "\u724C\u578B\u548C\u52A0\u756A", "body": "\u78B0\u78B0\u80E1 1 \u756A\uFF0C\u4E03\u5BF9\u3001\u91D1\u94A9\u9493\u3001\u5E26\u5E7A\u4E5D\u5404 2 \u756A\uFF0C\u5C06\u5BF9\u3001\u9F99\u4E03\u5BF9\u5404 3 \u756A\uFF0C\u57FA\u7840\u724C\u578B\u53D6\u6700\u9AD8\u3002\u6E05\u4E00\u8272\u53E6\u52A0 2 \u756A\u3002\u56DB\u5F20\u76F8\u540C\u7B97\u4E00\u6839\uFF0C\u52A0 1 \u756A\uFF0C\u9F99\u4E03\u5BF9\u5DF2\u8BA1\u7684\u4E00\u6839\u9664\u5916\u3002\u81EA\u6478\u3001\u6760\u4E0A\u82B1\u3001\u6760\u4E0A\u70AE\u3001\u62A2\u52A0\u6760\u3001\u6D77\u5E95\u80E1\u5404\u52A0 1 \u756A\u3002" },
      { "title": "\u522E\u98CE\u4E0B\u96E8", "body": "\u660E\u6760\u7531\u70B9\u6760\u8005\u4ED8 2 \u5206\uFF0C\u6697\u6760\u7531\u5176\u4F59\u672A\u80E1\u8005\u5404\u4ED8 2 \u5206\uFF0C\u52A0\u6760\u5404\u4ED8 1 \u5206\u3002\u88AB\u62A2\u6760\u4E0D\u8BA1\u6760\u5206\u3002" },
      { "title": "\u6478\u5B8C\u67E5\u724C", "body": "\u8FD8\u6709\u7F3A\u95E8\u724C\u7684\u662F\u82B1\u732A\uFF0C\u5411\u6BCF\u5BB6\u975E\u82B1\u732A\u4ED8\u5C01\u9876\u5206\u3002\u5176\u4F59\u672A\u80E1\u8005\u4E2D\uFF0C\u672A\u542C\u8005\u6309\u542C\u724C\u8005\u6700\u9AD8\u53EF\u80E1\u7684\u724C\u578B\u5206\u8D54\u4ED8\u3002\u6240\u6709\u672A\u542C\u8005\uFF08\u542B\u82B1\u732A\uFF09\u9000\u56DE\u5DF2\u6536\u6760\u5206\u3002" },
      { "title": "\u4E0B\u4E00\u5C40\u5750\u5E84", "body": "\u9996\u4F4D\u80E1\u724C\u8005\u5750\u5E84\u3002\u9996\u6B21\u80E1\u724C\u5C31\u662F\u4E00\u70AE\u591A\u54CD\u65F6\uFF0C\u70B9\u70AE\u8005\u5750\u5E84\u3002\u65E0\u4EBA\u80E1\u724C\u5219\u539F\u5E84\u8FDE\u5E84\u3002" }
    ];
  }
});

// miniprogram/sichuan/engine.js
var require_engine = __commonJS({
  "miniprogram/sichuan/engine.js"(exports, module) {
    module.exports = function createRules2(tiles10, shapes, fair3) {
      const { TILE_IDS: TILE_IDS4, tileIndex: tileIndex5, tileLabel, countsFromTiles: countsFromTiles5 } = tiles10;
      const faces = TILE_IDS4.slice(0, 27);
      const suits = ["m", "p", "s"];
      const seats2 = [0, 1, 2, 3];
      const sorted = (hand) => hand.slice().sort((a, b) => tileIndex5(a) - tileIndex5(b));
      const count = (hand, tile) => hand.filter((t) => t === tile).length;
      const active = (g) => seats2.filter((i) => !g.players[i].won);
      function remove(hand, tile, n = 1) {
        const rest = hand.slice();
        for (let i = 0; i < n; i++) {
          const index = rest.indexOf(tile);
          if (index < 0) throw Error("\u624B\u4E2D\u6CA1\u6709\u8BE5\u724C");
          rest.splice(index, 1);
        }
        return rest;
      }
      function newRound(previous, cap, { key, dealer, bloodVersion = 2 }) {
        const wall = fair3.wall(key, "sichuan");
        const first = dealer ?? previous?.nextDealer ?? fair3.integers(key, "dealer")(4);
        const players = seats2.map((i) => ({
          hand: sorted(wall.splice(0, i === first ? 14 : 13)),
          river: [],
          melds: [],
          missing: null,
          draws: 0,
          won: false,
          riichi: false,
          score: previous?.players[i].score ?? 0,
          passed: -1
        }));
        return {
          variant: "sichuan",
          bloodVersion,
          cap,
          round: (previous?.round || 0) + 1,
          players,
          wallKey: key,
          wall,
          openingScores: players.map((p) => p.score),
          turn: first,
          dealer: first,
          nextDealer: first,
          dealerMaCount: 0,
          minDealerMa: 0,
          indicators: [],
          dice: [],
          drawn: null,
          phase: "exchange",
          results: [],
          kongPayments: [],
          adjustments: [],
          discards: 0,
          event: { seat: first, text: "\u5F00\u5C40" }
        };
      }
      function validExchange(chosen) {
        return chosen.length === 3 && chosen.every((t) => faces.includes(t) && t[1] === chosen[0][1]);
      }
      function bySize(hand) {
        return suits.map((s) => ({ s, group: hand.filter((t) => t[1] === s) })).sort((a, b) => a.group.length - b.group.length);
      }
      const suggestSuit = (hand) => bySize(hand)[0].s;
      function suggestExchange(hand) {
        return bySize(hand).find((x) => x.group.length >= 3).group.slice(0, 3);
      }
      function exchangeAll(g, picks) {
        if (g.phase !== "exchange" || picks.length !== 4 || !picks.every(validExchange)) throw Error("\u8BF7\u9009\u62E9\u540C\u95E8\u4E09\u5F20");
        const kept = g.players.map((p, i) => picks[i].reduce((h, t) => remove(h, t), p.hand));
        g.dice = fair3.dice(g.wallKey, "exchange");
        const offset = Math.ceil(g.dice[0] / 2);
        g.receivedBySeat = seats2.map((i) => picks[(i + offset) % 4]);
        g.players.forEach((p, i) => {
          p.hand = sorted(kept[i].concat(g.receivedBySeat[i]));
        });
        g.phase = "dingque";
        g.event = { seat: g.dealer, text: "\u6362\u724C\u5B8C\u6210" };
      }
      function chooseSuit(g, seat, suit) {
        if (g.phase !== "dingque" || !seats2.includes(seat) || !suits.includes(suit) || g.players[seat].missing)
          throw Error("\u8BF7\u91CD\u65B0\u786E\u8BA4\u5B9A\u7F3A");
        g.players[seat].missing = suit;
        if (g.players.every((p) => p.missing)) {
          g.phase = "turn";
          g.drawn = g.players[g.dealer].hand[13];
          g.event = { seat: g.dealer, text: "\u6362\u724C\u5B8C\u6210" };
        }
      }
      const entry = (code, label, fan) => ({ code, label, fan });
      const terminal = (id) => id % 9 === 0 || id % 9 === 8;
      function score(player, hand, cap, context = {}) {
        const { melds, missing } = player;
        if (!missing || hand.length + melds.length * 3 !== 14 || hand.some((t) => t[1] === missing)) return null;
        const counts = countsFromTiles5(hand);
        const seven = !melds.length && shapes.isSevenPairs(counts);
        const parts = shapes.decomposeStandard(counts, melds);
        if (!seven && !parts.length) return null;
        const all = counts.slice();
        for (const meld of melds) all[tileIndex5(meld.tile)] += meld.kind === "pon" ? 3 : 4;
        if (all.some((n) => n > 4)) return null;
        const pure = all.every((n, i) => !n || Math.floor(i / 9) === Math.floor(tileIndex5(hand[0]) / 9));
        const allPongs = parts.find((part) => part.melds.every((m) => m.type !== "sequence"));
        const yao = parts.find((part) => terminal(part.pair) && part.melds.every((m) => m.type === "sequence" ? m.start % 9 === 0 || m.start % 9 === 6 : terminal(m.tile)));
        const jiang = all.every((n, i) => !n || [1, 4, 7].includes(i % 9));
        let roots = all.filter((n) => n === 4).length;
        let base = entry("plain", "\u5E73\u80E1", 0);
        const expanded = !context.legacy;
        const opening = expanded && context.self && (context.heavenly || context.earthly);
        if (opening) base = context.heavenly ? entry("heavenly", "\u5929\u80E1", cap) : entry("earthly", "\u5730\u80E1", cap);
        else if (expanded && melds.length === 4 && melds.every((m) => m.kind !== "pon")) {
          base = entry("four-kongs", "\u5341\u516B\u7F57\u6C49", 6);
          roots = 0;
        } else if (seven) {
          base = entry("pairs", "\u4E03\u5BF9", 2);
          if (roots) {
            base = entry("dragon", "\u9F99\u4E03\u5BF9", 3);
            roots--;
          }
        } else if (jiang && allPongs) base = entry("jiang", "\u5C06\u5BF9", 3);
        else if (yao) base = entry("yao", "\u5E26\u5E7A\u4E5D", 2);
        else if (melds.length === 4) base = entry("hook", "\u91D1\u94A9\u9493", 2);
        else if (allPongs) base = entry("pongs", "\u78B0\u78B0\u80E1", 1);
        const qualifications = [base], bonuses = [];
        if (!opening) {
          if (pure) qualifications.push(entry("pure", "\u6E05\u4E00\u8272", 2));
          if (expanded && !seven && melds.every((m) => m.kind === "concealedKan")) bonuses.push(entry("closed", "\u95E8\u6E05", 1));
          if (expanded && !all.some((n, i) => n && terminal(i))) bonuses.push(entry("middle", "\u4E2D\u5F20", 1));
          if (roots) bonuses.push(entry("root", roots + "\u6839", roots));
          if (context.self) bonuses.push(entry("self", "\u81EA\u6478", 1));
          if (context.kong) bonuses.push(entry("kong", context.self ? "\u6760\u4E0A\u82B1" : "\u6760\u4E0A\u70AE", 1));
          if (context.rob) bonuses.push(entry("robbing-kan", "\u62A2\u6760\u80E1", 1));
          if (context.last) bonuses.push(entry("last", context.self ? "\u6D77\u5E95\u635E\u6708" : "\u6D77\u5E95\u70AE", 1));
        }
        const rawFan = qualifications.concat(bonuses).reduce((n, b) => n + b.fan, 0);
        const totalFan = Math.min(rawFan, cap);
        return {
          qualifications,
          bonuses,
          totalFan,
          rawFan,
          pointsPerPayer: 2 ** totalFan,
          shape: seven ? "seven-pairs" : "standard",
          decomposition: seven ? null : base.code === "yao" ? yao : allPongs || parts[0]
        };
      }
      function waits(player, hand, cap, bloodVersion = 2) {
        if (player.won || !player.missing || hand.length + player.melds.length * 3 !== 13 || hand.some((t) => t[1] === player.missing)) return [];
        const out = [];
        for (const tile of faces) {
          if (tile[1] === player.missing) continue;
          const result = score(player, hand.concat(tile), cap, { legacy: bloodVersion !== 2 });
          if (result) out.push({ tile, fan: result.totalFan, amount: result.pointsPerPayer });
        }
        return out;
      }
      function payment(g, bill) {
        for (const i of bill.payers) {
          g.players[i].score -= bill.amount;
          g.players[bill.to].score += bill.amount;
        }
      }
      function adjust(g, label, from, to, amount) {
        const bill = { label, to, payers: [from], amount };
        payment(g, bill);
        g.adjustments.push(bill);
      }
      function endWall(g) {
        const remaining = active(g);
        const pigs = remaining.filter((i) => g.players[i].hand.some((t) => t[1] === g.players[i].missing));
        const ready = remaining.map((i) => ({ i, amount: Math.max(0, ...waits(g.players[i], g.players[i].hand, g.cap, g.bloodVersion || 1).map((w) => w.amount)) }));
        for (const i of pigs) for (const j of seats2) if (!pigs.includes(j)) adjust(g, "\u67E5\u82B1\u732A", i, j, 2 ** g.cap);
        for (const { i, amount } of ready) {
          if (amount) continue;
          if (!pigs.includes(i)) {
            for (const w of ready) if (w.amount) adjust(g, "\u67E5\u5927\u53EB", i, w.i, w.amount);
          }
          for (const k of g.kongPayments) if (k.to === i) for (const payer of k.payers) adjust(g, "\u9000\u7A0E", i, payer, k.amount);
        }
        g.phase = "ended";
        g.drawn = null;
        g.event = { seat: g.turn, text: "\u724C\u5899\u6478\u5B8C", drawReason: "wall" };
      }
      function draw(g, seat, supplement = false) {
        if (!g.wall.length) return endWall(g);
        const p = g.players[seat];
        g.drawn = supplement ? g.wall.pop() : g.wall.shift();
        if (g.bloodVersion === 2) p.draws++;
        p.hand = p.hand.concat(g.drawn);
        p.passed = -1;
        g.turn = seat;
        g.phase = "turn";
        g.supplement = supplement;
      }
      function advance(g, from) {
        let next = (from + 1) % 4;
        while (g.players[next].won) next = (next + 1) % 4;
        draw(g, next);
      }
      function winScore(g, seat, source, tile, rob = false) {
        const p = g.players[seat];
        return score(
          p,
          source === null ? p.hand : p.hand.concat(tile),
          g.cap,
          {
            self: source === null,
            kong: !rob && g.supplement,
            rob,
            last: !g.wall.length,
            legacy: g.bloodVersion !== 2,
            heavenly: seat === g.dealer && !g.discards && p.draws === 0,
            earthly: seat !== g.dealer && p.draws === 1
          }
        );
      }
      function win(g, winners, source, tile, rob = false) {
        if (!g.results.length) g.nextDealer = winners.length > 1 ? source : winners[0];
        if (rob) {
          g.players[source].hand = sorted(remove(g.players[source].hand, tile));
          g.players[source].river.push(tile);
        }
        for (const seat of winners) {
          const p = g.players[seat], result = winScore(g, seat, source, tile, rob);
          const payers = source === null ? active(g).filter((i) => i !== seat) : [source];
          payment(g, { payers, to: seat, amount: result.pointsPerPayer });
          result.totalIncome = result.pointsPerPayer * payers.length;
          p.won = true;
          g.results.push({ seat, source, tile, riverIndex: source === null ? null : g.players[source].river.length - 1, extra: [], payers, result, concealed: sorted(source === null ? p.hand : p.hand.concat(tile)) });
        }
        g.drawn = null;
        g.event = { seat: winners[0], text: source === null ? "\u81EA\u6478" : "\u80E1\u724C", voice: "win", fromDiscard: source !== null && !rob, winners };
        if (g.results.length === 3) g.phase = "ended";
        else advance(g, winners[winners.length - 1]);
      }
      function kong(g, seat, kind, tile, source) {
        const p = g.players[seat];
        if (kind === "addedKan") {
          p.hand = sorted(remove(p.hand, tile));
          p.melds.find((m) => m.kind === "pon" && m.tile === tile).kind = kind;
        } else {
          p.hand = sorted(remove(p.hand, tile, kind === "openKan" ? 3 : 4));
          p.melds.push({ kind, tile });
        }
        const payers = kind === "openKan" ? [source] : active(g).filter((i) => i !== seat);
        const bill = { kind, to: seat, payers, amount: kind === "addedKan" ? 1 : 2 };
        payment(g, bill);
        g.kongPayments.push(bill);
        g.event = { seat, text: { openKan: "\u660E\u6760", addedKan: "\u52A0\u6760", concealedKan: "\u6697\u6760" }[kind], voice: "kong" };
        draw(g, seat, true);
      }
      function activeResponses(g) {
        if (!g.pending) return [];
        const { seats: offers, answers } = g.pending;
        const left = offers.filter((o) => !answers.some((a) => a.seat === o.seat));
        const wins = left.filter((o) => o.options.includes("win"));
        if (wins.length) return wins.map((o) => ({
          seat: o.seat,
          options: ["win"],
          ...o.options.length > 1 ? { meldsAfterWin: o.options.filter((k) => k !== "win") } : {}
        }));
        if (answers.some((a) => a.choice === "win")) return [];
        return left.slice(0, 1);
      }
      function actor(g) {
        return g.phase === "turn" ? g.turn : activeResponses(g)[0]?.seat ?? null;
      }
      function resolve(g) {
        const { source, kind, tile, seats: offers, answers } = g.pending;
        g.pending = null;
        const winners = offers.filter((o) => answers.some((a) => a.seat === o.seat && a.choice === "win")).map((o) => o.seat);
        if (winners.length) return win(g, winners, source, tile, kind === "addedKan");
        if (kind === "addedKan") return kong(g, source, kind, tile);
        const claim = answers.find((a) => a.choice === "pon" || a.choice === "openKan");
        if (!claim) return advance(g, source);
        g.players[source].river.pop();
        if (claim.choice === "openKan") return kong(g, claim.seat, "openKan", tile, source);
        const p = g.players[claim.seat];
        p.hand = remove(p.hand, tile, 2);
        p.melds.push({ kind: "pon", tile });
        g.phase = "turn";
        g.turn = claim.seat;
        g.drawn = null;
        g.supplement = false;
        g.event = { seat: g.turn, text: "\u78B0", voice: "pon" };
      }
      function offer(g, tile, kind) {
        const source = g.turn, offers = [];
        const rob = kind === "addedKan";
        for (let distance2 = 1; distance2 <= 3; distance2++) {
          const seat = (source + distance2) % 4, p = g.players[seat];
          if (p.won || tile[1] === p.missing) continue;
          const options = [];
          const result = winScore(g, seat, source, tile, rob);
          if (result && result.totalFan > p.passed) options.push("win");
          if (!rob && g.wall.length && count(p.hand, tile) >= 2) {
            options.push("pon");
            if (count(p.hand, tile) === 3) options.push("openKan");
          }
          if (options.length) offers.push({ seat, options });
        }
        g.pending = { kind, source, tile, seats: offers, answers: [] };
        g.phase = rob ? "rob" : "response";
        if (!offers.length) resolve(g);
      }
      function respond(g, choice, seat, passWin = false) {
        const info = activeResponses(g).find((o) => o.seat === seat);
        if (!info || !(choice === "pass" || info.options.includes(choice) || passWin && info.meldsAfterWin?.includes(choice)))
          throw Error("\u5F53\u524D\u4E0D\u53EF\u6267\u884C\u8BE5\u64CD\u4F5C");
        const q = g.pending;
        if (choice !== "win" && info.options.includes("win")) {
          g.players[seat].passed = winScore(g, seat, q.source, q.tile, q.kind === "addedKan").totalFan;
          if (choice === "pass" && info.meldsAfterWin && !passWin) {
            q.seats.find((o) => o.seat === seat).options = info.meldsAfterWin;
            return;
          }
        }
        q.answers.push({ seat, choice });
        if (!activeResponses(g).length) resolve(g);
      }
      function mustDiscard(p, tile) {
        return tile[1] === p.missing || !p.hand.some((t) => t[1] === p.missing);
      }
      function turnOptions(g) {
        if (g.phase !== "turn") return [];
        const p = g.players[g.turn], options = [];
        if (g.drawn && winScore(g, g.turn, null, g.drawn)) options.push({ kind: "win", tile: g.drawn });
        if (g.drawn && g.wall.length) {
          for (const tile of new Set(p.hand)) {
            if (tile[1] === p.missing) continue;
            if (count(p.hand, tile) === 4) options.push({ kind: "concealedKan", tile });
            else if (p.melds.some((m) => m.kind === "pon" && m.tile === tile)) options.push({ kind: "addedKan", tile });
          }
        }
        return options;
      }
      function takeTurn(g, { kind, tile }) {
        if (g.phase !== "turn") throw Error("\u8FD8\u6CA1\u8F6E\u5230\u51FA\u724C");
        const p = g.players[g.turn];
        if (kind === "discard") {
          if (!p.hand.includes(tile) || !mustDiscard(p, tile)) throw Error("\u8BF7\u5148\u6253\u5B8C\u5B9A\u7F3A\u82B1\u8272");
          p.hand = sorted(remove(p.hand, tile));
          p.river.push(tile);
          g.discards++;
          g.drawn = null;
          g.event = { seat: g.turn, tile, text: tileLabel(tile), voice: tile };
          return offer(g, tile, kind);
        }
        if (!turnOptions(g).some((o) => o.kind === kind && o.tile === tile)) throw Error("\u5F53\u524D\u4E0D\u53EF\u6267\u884C\u8BE5\u64CD\u4F5C");
        if (kind === "win") return win(g, [g.turn], null, g.drawn);
        if (kind === "addedKan") return offer(g, tile, kind);
        kong(g, g.turn, kind, tile);
      }
      function discard(player) {
        const counts = countsFromTiles5(player.hand);
        function weight(t) {
          const i = tileIndex5(t);
          let value = (counts[i] - 1) * 5;
          for (const d of [-2, -1, 1, 2]) {
            if (Math.floor((i + d) / 9) === Math.floor(i / 9) && counts[i + d]) value += 3 - Math.abs(d);
          }
          return value;
        }
        return player.hand.filter((t) => mustDiscard(player, t)).sort((a, b) => weight(a) - weight(b))[0];
      }
      function autoStep(g, seat = actor(g), record) {
        if (g.phase === "turn") {
          const action = turnOptions(g)[0] || { kind: "discard", tile: discard(g.players[seat]) };
          record?.(["takeTurn", action]);
          return takeTurn(g, action);
        }
        const options = activeResponses(g).find((o) => o.seat === seat).options;
        const choice = ["win", "openKan", "pon"].find((kind) => options.includes(kind)) || "pass";
        record?.(["respond", choice, seat]);
        respond(g, choice, seat);
      }
      const guide = require_guide();
      return {
        guide,
        guideFor: (version) => version === 2 ? guide : guide.filter((row) => !row.expanded),
        newRound,
        exchangeAll,
        validExchange,
        suggestExchange,
        chooseSuit,
        suggestSuit,
        score,
        waits,
        winScore,
        turnOptions,
        activeResponses,
        actor,
        respond,
        takeTurn,
        autoStep,
        mustDiscard
      };
    };
  }
});

// miniprogram/mahjong/fair/wall-tree.js
var require_wall_tree = __commonJS({
  "miniprogram/mahjong/fair/wall-tree.js"(exports, module) {
    var { hash, format, wall } = require_protocol();
    function build(key, digest = hash, variant) {
      const deck = wall(key, variant), salts = deck.map((_, i) => digest([format, "salt", key, i])), nodes = new Array(512);
      for (let i = 0; i < 256; i++) nodes[256 + i] = i < deck.length ? digest([format, "leaf", i, deck[i], salts[i]]) : digest([format, "pad", i]);
      for (let i = 255; i > 0; i--) nodes[i] = digest([format, "node", nodes[i * 2], nodes[i * 2 + 1]]);
      return { deck, salts, nodes };
    }
    function siblings(start, length, visit) {
      let left = start + 256, right = left + length - 1;
      while (left > 1) {
        if (left % 2) visit(left - 1);
        if (right % 2 === 0) visit(right + 1);
        left = Math.floor(left / 2);
        right = Math.floor(right / 2);
      }
    }
    function open(tree, start, length) {
      const path = [];
      siblings(start, length, (i) => path.push(tree.nodes[i]));
      return { start, tiles: tree.deck.slice(start, start + length), salts: tree.salts.slice(start, start + length), path };
    }
    function check(root, start, tiles10, proof, unordered = false, size = 136) {
      if (!proof || proof.start !== start || !Number.isInteger(start) || start < 0 || !tiles10.length || start + tiles10.length > size || proof.tiles?.length !== tiles10.length || proof.salts?.length !== tiles10.length || !Array.isArray(proof.path) || proof.path.length > 16) return false;
      const observed = unordered ? tiles10.slice().sort() : tiles10;
      const supplied = unordered ? proof.tiles.slice().sort() : proof.tiles;
      if (observed.some((t, i) => t !== supplied[i])) return false;
      const nodes = [];
      proof.tiles.forEach((t, i) => {
        nodes[256 + start + i] = hash([format, "leaf", start + i, t, proof.salts[i]]);
      });
      let used = 0;
      siblings(start, tiles10.length, (i) => {
        nodes[i] = proof.path[used++];
      });
      if (used !== proof.path.length) return false;
      for (let i = 255; i > 0; i--) if (nodes[i * 2] && nodes[i * 2 + 1]) nodes[i] = hash([format, "node", nodes[i * 2], nodes[i * 2 + 1]]);
      return nodes[1] === root;
    }
    function position(g) {
      if (g.phase === "exchange") return { start: 13 * g.viewSeat + (g.viewSeat > (g.dealer + g.viewSeat) % 4 ? 1 : 0), tiles: g.players[0].hand, deal: true };
      if (g.phase !== "turn" || g.actor !== 0 || !g.drawn || g.event.text === "\u6362\u724C\u5B8C\u6210") return null;
      const blood2 = g.variant === "sichuan";
      const size = blood2 ? 108 : 136;
      const tail = blood2 ? g.kongPayments.length : 2 * g.indicators.length - 1;
      const supplement = g.event.seat === 0 && g.event.voice === "kong";
      return { start: supplement ? size - tail : size - 1 - tail - g.wallCount, tiles: [g.drawn], deal: false };
    }
    module.exports = { build, open, check, position };
  }
});

// miniprogram/mahjong/fair/verify.js
var require_verify = __commonJS({
  "miniprogram/mahjong/fair/verify.js"(exports, module) {
    var standard2 = require_table();
    var { bloodCaps, legacyBloodCaps } = require_match2();
    var { hash, format, commitment, derive } = require_protocol();
    function fingerprint(h) {
      return hash([format, h.id, h.round, h.ticket, h.commit, h.shares, h.dealer, h.minimum, h.ma, h.scores, h.wallHash, ...h.variant ? [h.variant, h.cap] : [], ...h.bloodVersion ? [h.bloodVersion] : []]);
    }
    function face(p, ended, score) {
      return [
        p.handCount ?? p.hand.length,
        score,
        !!p.riichi,
        p.river,
        p.melds.map((m) => [m.kind, m.tile ?? null]),
        ended ? p.revealedHand || p.hand : null,
        ...p.openHand ? [p.openHand] : []
      ];
    }
    function stateDigest(g, seat, fromEngine) {
      const scores = standard2.legacyScores(g);
      const abs = (i) => fromEngine || i == null ? i : (i + seat) % 4;
      const players = fromEngine ? [0, 1, 2, 3].map((i) => g.players[(seat + i) % 4]) : g.players;
      const drawn = fromEngine ? g.phase === "turn" && g.turn === seat ? g.drawn : null : g.drawn;
      const bills = (rows) => rows.map((r) => [r.label || r.kind, abs(r.to), r.payers.map(abs), r.amount]);
      const blood2 = g.variant === "sichuan" ? [
        g.variant,
        g.cap,
        players.map((p, i) => [g.phase === "dingque" && i !== 0 ? null : p.missing, p.won]),
        g.results.map((w) => [w.payers.map(abs), w.result.totalFan, w.result.pointsPerPayer, w.result.totalIncome]),
        bills(g.adjustments),
        bills(g.kongPayments)
      ] : [];
      return hash([
        format,
        "view",
        seat,
        g.round,
        g.phase,
        abs(g.turn),
        abs(g.dealer),
        fromEngine ? g.wall.length : g.wallCount,
        players[0].hand,
        drawn,
        g.dice,
        g.indicators,
        fromEngine ? g.receivedBySeat?.[seat] || [] : g.received || [],
        players.map((p, i) => face(p, g.phase === "ended", scores[fromEngine ? (seat + i) % 4 : i])),
        [abs(g.event.seat), g.event.text, g.event.tile ?? null],
        g.results.map((w) => [abs(w.seat), abs(w.source), w.tile, w.extra]),
        g.dealerMa?.cards.map((c) => [c.tile, abs(c.seat)]) || [],
        ...blood2
      ]);
    }
    var hex = (s) => typeof s === "string" && /^[a-f0-9]{64}$/.test(s);
    function replayMove(g, m, rules) {
      if (!Array.isArray(m)) throw Error("\u65E0\u6548\u64CD\u4F5C\u8BB0\u5F55");
      switch (m[0]) {
        case "chooseSuit":
          return rules.chooseSuit(g, m[1], m[2]);
        case "exchangeAll":
          return rules.exchangeAll(g, m[1]);
        case "takeTurn":
          return rules.takeTurn(g, m[1]);
        case "respond":
          return rules.respond(g, m[1], m[2], m[3]);
        case "rollKokushi":
          return rules.rollKokushi(g);
        case "advanceKokushi":
          return rules.advanceKokushi(g);
        case "endDraw":
          return rules.endDraw(g, m[1]);
        // A pending response with no remaining actor is settled by the engine.
        case "autoStep":
          if (g.phase === "response" && rules.actor(g) === null || g.phase === "rob" && rules.actor(g) === null) return rules.autoStep(g, null);
      }
      throw Error("\u672A\u77E5\u64CD\u4F5C\u8BB0\u5F55");
    }
    function verify(record, final) {
      if (!record || !record.opened || !record.observed[0]) throw Error("\u672C\u673A\u7F3A\u5C11\u5F00\u5C40\u51ED\u8BC1");
      const proof = final.wallProof, h = proof?.header;
      if (record.conflict || !h || fingerprint(h) !== record.lock || h.format !== format) throw Error("\u5F00\u5C40\u51ED\u8BC1\u4E0D\u4E00\u81F4");
      if (record.high > proof.index) throw Error("\u7EC8\u5C40\u8BB0\u5F55\u4E0D\u5B8C\u6574");
      replayDeal(final, record.seat, (g, i) => {
        const digest = record.observed[i];
        if (digest && digest !== stateDigest(g, record.seat, true)) throw Error("\u7B2C " + i + " \u6B65\u4E0E\u672C\u673A\u6536\u5230\u7684\u724C\u9762\u4E0D\u7B26");
      });
      return Object.keys(record.observed).length;
    }
    function replayDeal(final, seat, visit) {
      const proof = final.wallProof, h = proof.header;
      if (!hex(proof.secret) || commitment(h.ticket, proof.secret) !== h.commit) throw Error("\u6D17\u724C\u968F\u673A\u6570\u5C01\u6761\u4E0D\u4E00\u81F4");
      if (!Array.isArray(h.shares) || h.shares.length !== 4 || !h.shares.every((s) => s === null || hex(s))) throw Error("\u968F\u673A\u6570\u6E05\u5355\u5F02\u5E38");
      const validCap = legacyBloodCaps.includes(h.cap) || h.bloodVersion === 2 && bloodCaps.includes(h.cap);
      if (h.variant !== final.variant || h.cap !== final.cap || h.variant && (h.variant !== "sichuan" || !validCap)) throw Error("\u73A9\u6CD5\u4E0E\u5F00\u5C40\u51ED\u8BC1\u4E0D\u7B26");
      if ((h.bloodVersion ?? 1) !== (final.bloodVersion ?? 1) || h.bloodVersion !== void 0 && (h.variant !== "sichuan" || h.bloodVersion !== 2))
        throw Error("\u8BA1\u756A\u7248\u672C\u4E0E\u5F00\u5C40\u51ED\u8BC1\u4E0D\u7B26");
      const rules = h.variant === "sichuan" ? require_sichuan().get() : standard2;
      const key = derive(h.ticket, proof.secret, h.shares);
      if (require_wall_tree().build(key, void 0, h.variant).nodes[1] !== h.wallHash) throw Error("\u724C\u5899\u4E0E\u5F00\u5C40\u627F\u8BFA\u4E0D\u4E00\u81F4");
      if (final.phase !== "ended" || !Array.isArray(proof.moves) || proof.moves.length !== proof.index || proof.index > 1024) throw Error("\u7EC8\u5C40\u8BB0\u5F55\u4E0D\u5B8C\u6574");
      const options = h.round === 1 ? { key } : { key, dealer: h.dealer };
      if (h.variant === "sichuan") options.bloodVersion = h.bloodVersion || 1;
      const g = rules.newRound(null, h.cap ?? h.minimum, options);
      if (g.dealer !== h.dealer) throw Error("\u5E84\u4F4D\u4E0E\u5F00\u5C40\u9AB0\u70B9\u4E0D\u7B26");
      Object.assign(g, { round: h.round, dealerMaCount: h.ma, openingScores: h.scores.slice() });
      g.players.forEach((p, i) => {
        p.score = h.scores[i];
      });
      for (let i = 0; i <= proof.index; i++) {
        visit(g, i);
        if (i < proof.index) {
          if (g.phase === "ended") throw Error("\u7ED3\u7B97\u540E\u4ECD\u6709\u64CD\u4F5C");
          replayMove(g, proof.moves[i], rules);
        }
      }
      if (g.phase !== "ended" || stateDigest(g, seat, true) !== stateDigest(final, seat, false))
        throw Error("\u91CD\u7B97\u7EC8\u5C40\u4E0E\u724C\u9762\u4E0D\u7B26");
    }
    function replayHands(frames, id, round, drawSeats) {
      const final = frames[frames.length - 1], h = final?.wallProof?.header, seat = final?.viewSeat;
      if (!h || h.format !== format || h.id !== id || h.round !== round || final.phase !== "ended" || !Number.isInteger(seat) || seat < 0 || seat > 3 || frames[0].wallProof?.index !== 0)
        throw Error("\u56DE\u653E\u7F3A\u5C11\u5B8C\u6574\u724C\u5C40\u8BB0\u5F55");
      const lock = fingerprint(h), hands = [];
      replayDeal(final, seat, (g, i) => {
        let snapshot;
        while (hands.length < frames.length && frames[hands.length].wallProof?.index === i) {
          const frame = frames[hands.length];
          if (frame.viewSeat !== seat || frame.round !== round || fingerprint(frame.wallProof.header) !== lock || stateDigest(g, seat, true) !== stateDigest(frame, seat, false)) throw Error("\u56DE\u653E\u724C\u9762\u4E0E\u64CD\u4F5C\u8BB0\u5F55\u4E0D\u7B26");
          if (!snapshot) snapshot = [0, 1, 2, 3].map((n) => g.players[(seat + n) % 4].hand.slice());
          if (drawSeats) {
            const hand = g.players[g.turn]?.hand;
            drawSeats.push(g.phase === "turn" && g.drawn && hand?.[hand.length - 1] === g.drawn ? (g.turn - seat + 4) % 4 : -1);
          }
          hands.push(snapshot);
        }
      });
      if (hands.length !== frames.length) throw Error("\u56DE\u653E\u4E0E\u64CD\u4F5C\u8BB0\u5F55\u672A\u5BF9\u9F50");
      return hands;
    }
    module.exports = { fingerprint, stateDigest, verify, replayHands, replayDeal };
  }
});

// server/replay-storage.mjs
import { createHash as createReplayHash } from "node:crypto";
import { gzipSync, gunzipSync } from "node:zlib";
function initializeArchives(db) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_replay_archives(
    room TEXT NOT NULL, round INTEGER NOT NULL, person TEXT NOT NULL,
    format INTEGER NOT NULL, frames INTEGER NOT NULL, digest BLOB NOT NULL, content BLOB NOT NULL,
    PRIMARY KEY(room,round,person));
    CREATE TABLE IF NOT EXISTS mahjong_peak_frames(
      room TEXT NOT NULL, round INTEGER NOT NULL, person TEXT NOT NULL,
      version INTEGER NOT NULL, frame TEXT NOT NULL, finished INTEGER,
      PRIMARY KEY(room,round,person,version)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS mahjong_peak_finished ON mahjong_peak_frames(finished) WHERE finished IS NOT NULL;
    CREATE TABLE IF NOT EXISTS mahjong_peak_archives(
      room TEXT NOT NULL, round INTEGER NOT NULL, person TEXT NOT NULL,
      format INTEGER NOT NULL, frames INTEGER NOT NULL, digest BLOB NOT NULL, content BLOB NOT NULL,
      PRIMARY KEY(room,round,person))`);
}
function replayDigest(key, bytes) {
  return createReplayHash("sha256").update(JSON.stringify(key)).update(bytes).digest();
}
function unpack(key, archive) {
  if (archive.format !== 1) throw Error("\u65E0\u6CD5\u8BC6\u522B\u7684\u56DE\u653E\u683C\u5F0F");
  const bytes = gunzipSync(archive.content);
  if (!replayDigest(key, bytes).equals(archive.digest)) throw Error("\u56DE\u653E\u6821\u9A8C\u5931\u8D25");
  const rows = JSON.parse(bytes);
  if (rows.length !== archive.frames) throw Error("\u56DE\u653E\u5E27\u6570\u4E0D\u7B26");
  return rows;
}
var ordinary = { frames: "mahjong_frames", archives: "mahjong_replay_archives" };
function replayRows(db, room, round, person) {
  return storedRows(ordinary, db, room, round, person);
}
function storedRows({ frames, archives }, db, room, round, person) {
  const key = [room, round, person];
  const archive = db.prepare(`SELECT * FROM ${archives} WHERE room=? AND round=? AND person=?`).get(...key);
  const rows = db.prepare(`SELECT version,frame FROM ${frames}
    WHERE room=? AND round=? AND person=? ORDER BY version`).all(...key);
  return archive ? unpack(key, archive).concat(rows).sort((a, b) => a.version - b.version) : rows;
}

// server/mahjong-peak.mjs
var import_table4 = __toESM(require_table(), 1);
var import_protocol2 = __toESM(require_protocol(), 1);
var import_match2 = __toESM(require_match2(), 1);
import { randomBytes as randomBytes3, randomUUID as randomUUID3 } from "node:crypto";
import { Worker, parentPort, workerData } from "node:worker_threads";

// server/peak-challenge.mjs
import { createHash, randomInt as randomInt2 } from "node:crypto";

// server/peak-daily.mjs
import { randomBytes, randomUUID, randomInt } from "node:crypto";

// server/easy-bot.mjs
var import_table = __toESM(require_table(), 1);
var import_bot = __toESM(require_bot(), 1);
var import_tiles = __toESM(require_tiles(), 1);
var import_shanten = __toESM(require_shanten(), 1);
function connections(hand, indicators = []) {
  const counts = import_tiles.default.countsFromTiles(hand);
  const bonuses = import_tiles.default.countsFromTiles(indicators.map(import_tiles.default.nextDora));
  return (tile) => {
    const i = import_tiles.default.tileIndex(tile);
    let value = 4 * (counts[i] - 1) + 2 * bonuses[i];
    if (i < 27) for (const gap of [-2, -1, 1, 2]) {
      if (Math.floor((i + gap) / 9) === Math.floor(i / 9) && counts[i + gap]) value += 3 - Math.abs(gap);
    }
    return value;
  };
}
function easyExchange(hand) {
  const value = connections(hand);
  let best, low = Infinity;
  for (let i = 0; i < hand.length - 2; i++) for (let j = i + 1; j < hand.length - 1; j++) for (let k = j + 1; k < hand.length; k++) {
    const group = [hand[i], hand[j], hand[k]];
    if (!import_table.default.validExchange(group)) continue;
    const total2 = value(hand[i]) + value(hand[j]) + value(hand[k]);
    if (total2 < low) {
      low = total2;
      best = group;
    }
  }
  return best;
}
function easyAction(view, seat, options, responding) {
  if (options.some((o) => o.kind === "win")) return { kind: "win" };
  const p = view.players[seat];
  const counts = import_tiles.default.countsFromTiles(p.hand);
  if (responding || p.riichi || options.length || import_shanten.default.calculateShanten(counts, p.melds.length) <= 0)
    return import_bot.default.chooseAction(view, seat, options, responding);
  const value = connections(p.hand, view.indicators);
  let tile, low = Infinity;
  for (const t of new Set(p.hand)) {
    const i = import_tiles.default.tileIndex(t);
    counts[i]--;
    const distance2 = import_shanten.default.calculateShanten(counts, p.melds.length);
    counts[i]++;
    const cost2 = distance2 * 10 + value(t);
    if (cost2 < low) {
      low = cost2;
      tile = t;
    }
  }
  return { kind: "discard", tile };
}
function easyActionV2(view, seat, options, responding) {
  if (view.discards < 30 || view.wall.length <= 32 || view.players.filter((p) => p.riichi).length >= 2)
    return import_bot.default.chooseAction(view, seat, options, responding);
  return easyAction(view, seat, options, responding);
}

// server/peak-bots.mjs
var import_table2 = __toESM(require_table(), 1);
var import_bot3 = __toESM(require_bot(), 1);

// tools/terminator/twelfth.mjs
var import_tiles4 = __toESM(require_tiles(), 1);
var import_bot2 = __toESM(require_bot(), 1);
var import_routes2 = __toESM(require_routes(), 1);
var import_shanten4 = __toESM(require_shanten(), 1);

// tools/terminator/reconsider.mjs
var import_tiles2 = __toESM(require_tiles(), 1);
var import_shanten2 = __toESM(require_shanten(), 1);
var import_routes = __toESM(require_routes(), 1);
var import_bot_defense = __toESM(require_bot_defense(), 1);
var import_risk_features = __toESM(require_risk_features(), 1);
var import_scoring = __toESM(require_scoring(), 1);
var import_ma_payments = __toESM(require_ma_payments(), 1);
var { TILE_IDS, countsFromTiles, tileIndex, nextDora, knownPhysicalCounts } = import_tiles2.default;
function distance(player, seen, dora, tile) {
  const counts = countsFromTiles(player.hand);
  counts[tileIndex(tile)]--;
  const fixed = player.melds.length;
  const generic = import_shanten2.default.calculateShanten(counts, fixed);
  let treasure = counts.reduce((sum2, n, i) => sum2 + n * dora[i], 0), mask = 0;
  for (const m of player.melds) {
    const i = tileIndex(m.tile);
    treasure += (m.kind === "pon" ? 3 : 4) * dora[i];
    if (i < 27) mask |= 1 << Math.floor(i / 9);
  }
  return { generic, route: import_routes.default.routeDistance(counts, fixed, mask, seen, treasure, generic) };
}

// tools/terminator/tenth.mjs
var import_tiles3 = __toESM(require_tiles(), 1);
var import_shanten3 = __toESM(require_shanten(), 1);
var import_scoring2 = __toESM(require_scoring(), 1);
function projectPon(view, seat, source) {
  const tile = view.pending.tile;
  if (!Number.isInteger(source) || source === seat || view.players[source]?.river.at(-1) !== tile) return;
  const hand = view.players[seat].hand.slice();
  for (let i = 0; i < 2; i++) {
    const j = hand.indexOf(tile);
    if (j < 0) return;
    hand.splice(j, 1);
  }
  const players = view.players.map((p, i) => {
    if (i === seat) return { ...p, hand, melds: p.melds.concat({ kind: "pon", tile }), passedDiscards: [] };
    if (i === source) return { ...p, river: p.river.slice(0, -1) };
    const passed = p.passedDiscards || [];
    return { ...p, passedDiscards: passed.includes(tile) ? passed : passed.concat(tile) };
  });
  return { ...view, players, options: [], drawn: null, pending: null };
}
function liveWaits(player, indicators, seen, cut) {
  const { melds } = player, hand = player.hand.slice();
  if (cut) hand.splice(hand.indexOf(cut), 1);
  let copies = 0, maxFan = 0;
  if (import_shanten3.default.calculateShanten(import_tiles3.default.countsFromTiles(hand), melds.length) === 0) {
    for (const [i, winTile] of import_tiles3.default.TILE_IDS.entries()) {
      const left = 4 - seen[i];
      if (left <= 0) continue;
      let fan = 0;
      const cards = { concealedTiles: hand.concat(winTile), melds, winTile, doraIndicators: indicators };
      for (const winMethod of ["ron", "tsumo"]) {
        const result = import_scoring2.default.scoreWinningHand({ ...cards, context: { winMethod } });
        if (result.legal) fan = Math.max(fan, result.totalFan);
      }
      if (fan > 0) {
        copies += left;
        maxFan = Math.max(maxFan, fan);
      }
    }
  }
  return { copies, maxFan };
}

// tools/terminator/twelfth.mjs
function twelfthChoice(view, seat, source, classic2) {
  const keep = { classic: classic2, selected: classic2 };
  const self = view.players[seat];
  if (!view.pending || self.melds.length || self.riichi || classic2.kind !== "pon" || view.options.some((o) => o.kind === "win")) return keep;
  const tile = view.pending.tile;
  const honor = import_tiles4.default.tileIndex(tile) >= 27;
  const counts = import_tiles4.default.countsFromTiles(self.hand);
  const pairs = counts.reduce((n, x) => n + (x >> 1), 0);
  if (pairs > 2) return keep;
  const seen = import_tiles4.default.knownPhysicalCounts({
    concealedTiles: self.hand,
    melds: self.melds,
    doraIndicators: view.indicators,
    publicTiles: view.players.flatMap((p) => p.river),
    opponentMelds: view.players.flatMap((p, i) => i === seat ? [] : p.melds)
  });
  if (liveWaits(self, view.indicators, seen).copies) return keep;
  if (!view.options.some((o) => o.kind === "pon")) return keep;
  const next = projectPon(view, seat, source);
  if (!next) return keep;
  const cut = import_bot2.default.chooseAction(next, seat, [], false).tile;
  const after = liveWaits(next.players[seat], view.indicators, seen, cut);
  const dora = import_tiles4.default.countsFromTiles(view.indicators.map(import_tiles4.default.nextDora));
  const treasure = counts.reduce((n, c, i) => n + c * dora[i], 0);
  const before = import_routes2.default.routeDistance(counts, 0, 0, seen, treasure, import_shanten4.default.calculateShanten(counts));
  const projected = distance(next.players[seat], seen, dora, cut).route;
  const review = { pairs, cut, after, before, projected };
  if (after.copies) return keep;
  const straight = !honor && import_routes2.default.straightCoverage(counts) >= 7;
  if (projected < before && !straight) return keep;
  return { classic: classic2, selected: { kind: "pass" }, review: { ...review, reason: projected >= before ? "stay-closed" : "keep-straight" } };
}

// tools/terminator/seven-wait.mjs
var import_tiles5 = __toESM(require_tiles(), 1);
var import_bot_defense2 = __toESM(require_bot_defense(), 1);
var import_risk_features2 = __toESM(require_risk_features(), 1);
var weights = [
  0.397487,
  1.001135,
  0.158517,
  0.500879,
  0.152458,
  -0.070945,
  -0.362329,
  -1.262467,
  -0.809961,
  0.386016,
  0.706016,
  -0.02369,
  -0.702576,
  0.023889,
  0.467106,
  9338e-6,
  0.542772,
  1.07834,
  -0.404239,
  -0.15668,
  -0.776758,
  1.17119,
  0.224081,
  1.841984,
  -0.339132,
  0.559243,
  0.037047,
  0.824601
];
var sum = (a) => a.reduce((x, y) => x + y, 0);
var blendedWeights = Object.freeze([
  0.515863,
  0.363968,
  0.224209,
  -0.324139,
  -0.259034,
  0.563441,
  -0.823762,
  -0.990883,
  -0.80421,
  0.457824,
  1.202193,
  0.421592,
  -0.571005,
  0.651763,
  0.867604,
  0.114178,
  0.926041,
  0.125248,
  0.058403,
  -0.368431,
  -0.746267,
  1.156149,
  0.423746,
  2.326204,
  -0.032818,
  -0.202311,
  0.519892,
  0.140432
]);
function waitComparison(view, seat, options, classic2) {
  const p = view.players[seat];
  if (classic2.kind !== "riichi" || p.melds.length) return;
  const held = import_tiles5.default.countsFromTiles(p.hand);
  const odd = (tile) => held[import_tiles5.default.tileIndex(tile)] % 2;
  if (sum(held.map((n) => n >> 1)) !== 6 || !odd(classic2.tile)) return;
  const other = options.find((o) => o.kind === "riichi" && o.tile !== classic2.tile && odd(o.tile));
  if (!other) return;
  const opponents = view.players.filter((_, j) => j !== seat);
  const seen = import_tiles5.default.knownPhysicalCounts({
    concealedTiles: p.hand,
    melds: p.melds,
    doraIndicators: view.indicators,
    publicTiles: view.players.flatMap((q) => q.river),
    opponentMelds: opponents.flatMap((q) => q.melds)
  });
  if (seen[import_tiles5.default.tileIndex(classic2.tile)] >= 4) return;
  const dora = import_tiles5.default.countsFromTiles(view.indicators.map(import_tiles5.default.nextDora));
  const danger3 = import_bot_defense2.default.discardDanger(view, seat, seen, dora);
  const ready = sum(opponents.map((q) => Number(q.riichi)));
  const wall = view.wall.length;
  const publicViews = opponents.map((q) => import_risk_features2.default.opponentView(q, wall));
  function features2(tile) {
    const i = import_tiles5.default.tileIndex(tile), rank = i % 9, suit = Math.floor(i / 9);
    const honor = Number(i >= 27), edge = Number(!honor && (rank === 0 || rank === 8));
    const center = Number(!honor && rank >= 2 && rank <= 6);
    const shape = import_risk_features2.default.tileShape(i, seen);
    const chance = sum(publicViews.map((v) => import_risk_features2.default.ronChance(i, tile, shape, v, dora)));
    const available = (d) => !honor && rank + d >= 0 && rank + d < 9 ? 4 - seen[i + d] : 0;
    const adjacent = available(-1) + available(1), wide = available(-2) + available(2);
    const same = (t) => !honor && Math.floor(import_tiles5.default.tileIndex(t) / 9) === suit;
    const suits = opponents.map((o) => o.river.filter(same).length);
    const near = opponents.map((o) => o.river.filter((t) => same(t) && Math.abs(import_tiles5.default.tileIndex(t) - i) <= 2).length);
    const colors = sum(opponents.map((o) => o.melds.filter((m) => same(m.tile)).length));
    const passed = opponents.filter((q) => q.passedDiscards?.includes(tile)).length;
    const rivers = opponents.filter((q) => q.river.includes(tile)).length;
    const cost2 = danger3.costs[i] + Math.max(danger3.honorCosts[i], danger3.fourthCosts[i]);
    const live = 4 - seen[i];
    return [
      live,
      dora[i],
      Number(held[i] === 3),
      edge,
      center,
      honor,
      shape.sequences,
      adjacent / 4,
      wide / 4,
      Math.min(2, cost2),
      Math.min(0.3, chance) * 10,
      passed,
      rivers,
      sum(suits) / 10,
      Math.min(...suits) / 3,
      Math.max(...suits) / 3,
      sum(near) / 5,
      Math.min(...near),
      Math.max(...near) / 3,
      colors,
      honor * wall / 60,
      honor * ready,
      center * ready,
      cost2 * Number(ready > 0),
      chance * Number(!ready) * 10,
      dora[i] * wall / 60,
      live * wall / 60,
      live * ready
    ];
  }
  const from = features2(other.tile), to = features2(classic2.tile);
  return { other, x: to.map((v, i) => v - from[i]), copies: [from[0], to[0]] };
}
function sevenWaitChoice(view, seat, classic2, blended = false) {
  const choice = waitComparison(view, seat, view.options, classic2);
  if (choice) {
    const { x, other, copies } = choice;
    const model = blended ? blendedWeights : weights;
    const margin = sum(model.map((w, i) => w * x[i]));
    if (margin > (blended ? 0.5 : 0)) return {
      classic: classic2,
      selected: { kind: "riichi", tile: other.tile },
      previous: classic2,
      review: { reason: "rank-seven-waits", copies, margin }
    };
  }
  return { classic: classic2, selected: classic2 };
}

// tools/sparrow/player.mjs
var import_scoring3 = __toESM(require_scoring(), 1);
var import_shanten5 = __toESM(require_shanten(), 1);
var import_tiles9 = __toESM(require_tiles(), 1);

// tools/sparrow/view.mjs
var import_tiles6 = __toESM(require_tiles(), 1);
var { tileIndex: tileIndex2, countsFromTiles: countsFromTiles2, nextDora: nextDora2, TILE_IDS: TILE_IDS2 } = import_tiles6.default;
function observe(g, seat) {
  const me = g.players[seat];
  const seen = countsFromTiles2([...me.hand, ...g.indicators]);
  const dora = countsFromTiles2(g.indicators.map(nextDora2));
  const rivals = [];
  for (const [s, p] of g.players.entries()) {
    const river = countsFromTiles2(p.river);
    const suits = [0, 0, 0, 0], called = [0, 0, 0, 0];
    let treasure = 0;
    for (let i = 0; i < 34; i++) {
      seen[i] += river[i];
      suits[Math.floor(i / 9)] += river[i];
    }
    for (const m of p.melds) {
      if (m.kind === "concealedKan" && s !== seat) continue;
      const i = tileIndex2(m.tile), n = m.kind === "pon" ? 3 : 4;
      seen[i] += n;
      called[Math.floor(i / 9)]++;
      treasure += dora[i] * n;
    }
    if (s !== seat)
      rivals.push({
        s,
        river,
        suits,
        called,
        treasure,
        n: p.melds.length,
        ready: +p.riichi,
        passed: new Set(p.passedDiscards || []),
        turns: p.river.length
      });
  }
  return {
    hand: me.hand.slice(),
    melds: me.melds.map(({ kind, tile }) => ({ kind, tile })),
    locked: me.riichi,
    drawn: g.phase === "turn" ? g.drawn : null,
    claim: g.pending?.kind === "discard" ? g.pending.tile : void 0,
    indicators: g.indicators.slice(),
    left: g.wall.length,
    live: seen.map((n) => 4 - n),
    dora,
    rivals
  };
}
function features({ left, live, dora }, p, i) {
  const s = Math.floor(i / 9), r = i % 9, honor = s === 3;
  const reach = (k) => !honor && r + k >= 0 && r + k < 9 ? live[i + k] : 0;
  const a = reach(-2), b = reach(-1), c = reach(1), d = reach(2);
  const colors = p.called[0] + p.called[1] + p.called[2];
  return [
    Math.min(1, left / 80),
    p.ready,
    p.n / 4,
    p.treasure / 4,
    +honor,
    +(!honor && (r === 0 || r === 8)),
    live[i] / 3,
    Math.max(a * b, b * c, c * d) / 16,
    (a * b + b * c + c * d) / 48,
    +!!dora[i],
    +p.passed.has(TILE_IDS2[i]),
    +!!p.river[i],
    p.called[s] / 4,
    (colors - (honor ? 0 : p.called[s])) / 4,
    p.suits[s] / (p.turns + 1),
    p.suits[3] / (p.turns + 1),
    +(!honor && (r >= 3 && p.river[i - 3] > 0 || r <= 5 && p.river[i + 3] > 0)),
    +(!honor && (r >= 1 && p.river[i - 1] > 0 || r <= 7 && p.river[i + 1] > 0)),
    +(!honor && p.called[s] > 0 && colors === p.called[s]),
    +(!honor && colors > 0 && !p.called[s]),
    +(!honor && r >= 2 && r <= 6),
    p.turns / 20
  ];
}

// tools/sparrow/attack.mjs
var import_tiles7 = __toESM(require_tiles(), 1);
var { tileIndex: tileIndex3, isClosedHand, countsFromTiles: countsFromTiles3, isTerminalOrHonorIndex: outside } = import_tiles7.default;
var indices = Array.from({ length: 34 }, (_, i) => i);
var ends = indices.filter(outside);
var sets = indices.map((i) => [i, i, i]);
for (let i = 0; i < 27; i++) if (i % 9 < 7) sets.push([i, i + 1, i + 2]);
var straights = [];
for (let s = 0; s < 27; s += 9) straights.push(indices.slice(s, s + 9));
for (let i = 0; i < 7; i++) straights.push([0, 9, 18].flatMap((s) => [s + i, s + i + 1, s + i + 2]));
function attack(v, hand, melds, cut) {
  const h = countsFromTiles3(hand), held = indices.filter((i) => h[i]);
  const { live, dora } = v;
  const closed = isClosedHand(melds);
  const routes3 = Array.from({ length: 35 }, () => new Float64Array(6));
  const fixed = melds.map((m) => tileIndex3(m.tile));
  let bonus = 0;
  for (const m of melds) bonus += dora[tileIndex3(m.tile)] * (m.kind === "pon" ? 3 : 4);
  const target = new Int8Array(34);
  const limit = 5;
  function credit(n, weight, fan) {
    if (n < 1 || n > limit) return;
    const value = weight * (fan + 1.5 + (closed ? 2.7 : 0));
    if (!cut) routes3[34][n] += value;
    else for (const i of held) if (h[i] > target[i]) routes3[i][n] += value;
  }
  function fill(group, n, w) {
    for (const i of group) {
      const need = ++target[i] - h[i];
      if (need > 0) {
        n++;
        w *= Math.max(0, live[i] + 1 - need) / need;
      }
    }
    if (group.length === 3 && group[0] === group[2] && target[group[0]] > h[group[0]]) w *= 1.9;
    return [n, w];
  }
  function undo(group) {
    for (const i of group) target[i]--;
  }
  const pairs = held.map((i) => [i, i]);
  const available = sets.filter((g) => g.some((i) => h[i]));
  function search(groups, eyes, k2, fan, n = 0, w = 1, treasure = bonus, first = 0) {
    if (!k2) {
      for (const pair of eyes) {
        const i = pair[0];
        if (target[i] >= h[i] && n + 2 > limit) continue;
        const [m, p] = fill(pair, n, w);
        const extra = treasure + 2 * dora[i];
        if (p && (fan || extra >= 3)) credit(m, p, fan + extra);
        undo(pair);
      }
      return;
    }
    for (let j = first; j < groups.length; j++) {
      const g = groups[j];
      const [a, b, c] = g;
      if (target[a] >= h[a] && target[b] >= h[b] && target[c] >= h[c]) continue;
      const [m, p] = fill(g, n, w);
      if (p && m <= limit)
        search(groups, eyes, k2 - 1, fan, m, p, treasure + dora[a] + dora[b] + dora[c], j);
      undo(g);
    }
  }
  const k = 4 - fixed.length;
  for (let s = 0; s < 3; s++) {
    const suit = (i) => i >= 27 || Math.floor(i / 9) === s;
    if (fixed.every(suit) && hand.length - hand.filter((t) => suit(tileIndex3(t))).length <= limit) {
      search(
        available.filter((g) => suit(g[0])),
        pairs.filter((g) => suit(g[0])),
        k,
        closed ? 5 : 3
      );
    }
  }
  if (fixed.every(outside)) {
    search(
      available.filter((g) => outside(g[0]) || outside(g[2])),
      pairs.filter((g) => outside(g[0])),
      k,
      closed ? 5 : 3
    );
  }
  search(
    available.filter((g) => g[0] === g[2]),
    pairs,
    k,
    3
  );
  if (k >= 3) {
    for (const line of straights) {
      const [n, w] = fill(line, 0, 1);
      if (w && n <= limit)
        search(
          available,
          pairs,
          k - 3,
          closed ? 5 : 3,
          n,
          w,
          bonus + line.reduce((a, i) => a + dora[i], 0)
        );
      undo(line);
    }
  }
  if (bonus + held.reduce((a, i) => a + dora[i] * h[i], 0) >= 2) search(available, pairs, k, 0);
  if (!fixed.length) {
    let seven = function(start, needed, p, value) {
      if (!needed) return credit(7 - units, p, value);
      for (let j = start; j <= odd.length - needed; j++) {
        const i = odd[j];
        target[i] += 2;
        seven(j + 1, needed - 1, p * live[i], value + 2 * dora[i] + (target[i] === 4 ? 4 : 0));
        target[i] -= 2;
      }
    };
    const [n, w] = fill(ends, 0, 1);
    if (w && n <= limit)
      for (const i of ends) {
        const [m, p] = fill([i], n, w);
        credit(m, p, 18);
        target[i]--;
      }
    undo(ends);
    const odd = [];
    let units = 0, fan = 5;
    for (const i of held) {
      target[i] = h[i] - h[i] % 2;
      units += target[i] / 2;
      fan += target[i] * dora[i] + (target[i] === 4 ? 4 : 0);
      if (h[i] % 2 && live[i]) odd.push(i);
    }
    if (units >= 2) seven(0, 7 - units, 1, fan);
  }
  return routes3;
}

// tools/sparrow/risk.mjs
var import_tiles8 = __toESM(require_tiles(), 1);

// tools/sparrow/risk.json
var risk_default = [[[0.913601, 0.38518, 1.138274, 0.390316, 0.202574, 0.017544, -1.581231, 0.08511, 0.218992, 0.635128, -0.110918, 0.063099, -0.545075, -1.176788, -0.366643, 0.15394, -0.090493, 0.121813, 0.072018, -0.173747, 0.080139, 0.20348], [-0.133146, -0.060496, 0.047721, -0.036009, -0.13492, -0.115476, 0.078551, -0.189225, -0.051429, -0.147937, -0.128628, -0.205549, -0.185299, -0.102399, -0.024777, -0.102026, 8185e-6, -0.211839, -0.141938, -0.145496, -0.064216, -0.217987], [0.821358, -0.060446, -0.029532, 0.444998, -0.242038, 0.244308, -0.55926, 0.187972, -0.165048, -0.231311, 0.146357, -0.61339, -1.269103, 0.512045, 0.75661, 0.713853, -0.023848, -0.094558, -0.909006, -341e-5, -0.088287, -0.200117], [0.305957, -0.070439, -0.075582, 0.315488, 0.669571, 2748e-6, -1.22617, -0.239414, -0.703007, 0.048566, 1.449834, 1.626365, -9265e-6, 0.723133, 0.612093, 1.276618, 0.240121, 0.269467, 0.031561, -1.765282, -0.283096, -0.418238], [0.037712, -0.932565, -1.190711, -1.064338, -0.202046, -0.251443, 0.503302, 0.128579, -0.570561, -2.334504, 1.899127, 1.881502, -1.915247, -1.249084, 0.60819, -0.212408, -0.121383, -0.101643, -1.690726, -1.405858, 0.182281, 0.203193], [0.984571, 0.488852, 1.953086, -0.173564, -0.504505, -0.033846, -0.791197, -0.135213, -0.228519, 0.228577, 0.471504, 1.249372, -0.871826, 0.023295, 1.001601, -2.58299, 0.028647, 0.163935, -0.430679, 0.161611, 7747e-6, -0.356917], [0.811296, -1.644956, -1.42113, -0.139806, 0.759114, -0.052153, -0.346856, 0.076103, -0.140826, 0.132114, 0.080249, -1.696932, 0.220214, -0.306026, -1.911261, -0.99515, 0.099313, -0.126477, 0.446731, -0.504347, -0.104764, 0.026677], [0.576207, 0.261943, 0.721216, -0.37194, -0.04345, -0.015863, -1.248329, 0.033979, -0.174751, -0.213277, 0.334439, -0.076526, -1.300924, -161e-5, 0.473725, 0.41436, 5808e-6, -0.319726, 0.287432, 0.459085, -0.120183, 0.213578], [0.578403, -0.328192, 0.970854, 0.011247, -0.13492, -0.074346, -1.214363, 0.068257, 0.663508, -0.65303, -0.268228, -0.881291, 0.058043, 0.298825, -0.202134, 0.028346, -0.089787, 0.518357, -0.169985, 0.158276, 0.05438, 0.191462], [-0.061711, -0.030183, -0.123842, -0.024215, -0.236252, -0.060206, 0.019942, -0.043304, -0.237, 0.102897, -0.198373, -0.118899, -0.175034, 0.017884, 0.067894, -0.08699, -0.241354, -0.193627, -7234e-6, -0.178299, -0.113646, -0.226242], [0.312682, -2.544063, -1.83246, -0.083096, -0.600399, -0.041478, 0.050091, -0.035295, -0.300404, -0.059536, 0.428468, -1.61522, -1.833435, -3.045186, 2.731436, 0.936031, 0.074036, 0.130812, 0.288773, -1.636914, 0.08057, -0.230285], [-0.030741, -0.081233, -0.013343, -6719e-6, 0.02754, -0.05316, -0.057752, -0.146679, -0.175729, 0.040842, -0.151761, -0.131369, -0.282248, -0.181352, -0.317416, -0.049829, 0.051272, -0.19567, -0.15403, -0.294719, -0.012831, -0.32384], [0.029289, 0.015778, -1863e-6, 0.120681, -0.036801, -0.208642, -0.502757, -0.856574, -3.562839, -0.950949, 1.376252, 0.084257, 0.470474, -0.411644, -0.198704, 0.242173, 0.07749, 0.51597, -0.013454, -0.261655, 0.03235, 0.454975], [0.957467, 1.156578, 0.056389, 0.174161, 0.439814, -0.034368, -0.304103, -0.212307, -0.520096, -1.085751, 0.189584, 0.278941, 0.098334, 0.298833, -0.27246, -0.147638, 9239e-6, 0.463907, 0.083892, 1.080429, -1199e-6, -1.142635], [0.125397, -2.018694, -5.827425, -0.986064, 0.201413, 0.05139, 0.600389, 0.167497, 0.269097, 0.09621, 0.331288, -0.070573, -0.519834, -2.715575, 0.856802, 0.338832, -0.165708, 0.073762, 0.16223, -0.425814, -5321e-6, -0.357526], [0.024593, -0.061816, -0.338273, 0.036814, -0.177865, -0.174787, -0.274206, -0.170662, -0.205809, -0.13845, -0.18691, -0.144734, -0.323421, -0.141963, -0.196138, -0.033562, -0.137144, 0.013238, -0.179145, 0.043136, -0.311802, 757e-6], [-0.106965, -0.179713, -0.016302, -0.246811, -0.02944, -0.204234, 0.017619, -389e-6, -0.097056, -0.064092, -0.223934, -0.201124, -0.342679, -0.290966, -0.159488, -0.206084, -0.07441, 0.037218, -0.08644, -0.110119, -0.062239, 0.058602], [0.434494, -0.721873, -0.298729, 0.140536, -0.367237, -0.01186, 0.428493, -0.015777, -0.040328, 0.017504, 2.715161, 1.166789, -0.200378, -0.419268, -5.775405, -1.374255, 0.127376, -0.044857, 0.141864, -0.713065, 0.113666, 0.294717], [0.387903, -0.469658, 0.873032, -1.853352, -0.812844, 0.03165, 0.103814, -0.245132, -0.138353, -0.265168, 1.066472, 1.595185, 0.636123, -0.041997, 0.981014, -0.338733, 0.093199, 0.076443, -1.067005, 1.123466, 0.097182, -0.778769], [0.65446, 2.080182, -0.559513, 0.105317, 0.162351, -0.051947, -2.953246, 0.027215, -0.02916, -0.062675, 0.066988, 0.139567, -0.078049, 0.037394, 0.03947, 0.194184, 0.021724, 0.031139, 0.040014, 3501e-6, -0.047308, 0.575392]], [0.763101, -0.11641, 0.859091, 2006e-6, 0.082152, 0.542259, 0.94392, 1.002344, 0.816536, -0.186308, 0.31256, -0.059014, 0.645312, 0.36938, 0.322228, -0.034536, -0.266694, 0.074339, 0.10306, 1.054065], [[-0.483684, -8287e-6, 0.028516, 0.105985, 0.016239, -0.124006, 0.425078, 0.225097, -307e-6, -0.081616, 0.602127, -0.055428, -0.208803, 0.249555, 0.772359, -0.07054, 0.168348, 0.760504, 0.564049, 0.080669], [0.167313, -0.217952, -0.708543, 1.832604, -1.162763, 0.760515, 0.707864, 0.289301, -0.66667, 8471e-6, -0.636744, -0.165101, 0.848504, -0.226988, -2.546693, 0.067274, -0.16328, 0.895811, 0.274487, 0.368414], [-0.191109, 0.170515, 0.52162, 0.205017, 0.708435, -0.119898, 0.983022, 0.399764, -0.222463, 2558e-6, 1.267402, 0.231587, 0.663975, 0.231182, 1.435339, 0.25099, 0.20431, 1.343355, 0.865598, -0.104481], [-0.061312, -0.212245, -0.168083, -0.313523, -0.319159, -0.247226, -0.093349, -0.122629, -0.357812, 0.145445, -0.222545, -0.214695, 0.069506, -0.45495, -0.177923, -0.213492, 3757e-6, -0.035671, 0.03293, -0.113982], [-0.130313, 0.118867, 0.033369, -0.137343, 0.208076, 0.049378, 0.126464, 0.25373, 0.094545, -0.20122, 0.48983, 0.351126, 0.051915, -0.179066, -1.509541, 0.066569, 0.085887, -0.311853, 0.21606, 3.851818], [0.624258, 0.032098, 0.42637, 0.506295, 0.021768, 0.437268, 0.451375, 0.064862, 0.494637, -0.066744, 0.373413, -2986e-6, -0.455879, 0.585772, 0.403663, -0.057718, -0.049933, 0.164075, 0.173711, 1.502172], [-0.980172, -0.145512, -0.222098, -0.565911, 0.062219, -0.063609, -0.025576, -0.274858, -0.039627, 0.07916, -0.160879, 0.139964, -0.120376, 0.072922, 0.109029, 0.045382, 0.089528, -0.135557, 0.017456, 0.027973], [-0.787638, -0.276434, -0.010985, -0.488147, 0.288423, 1.03271, 0.236652, -0.467713, 0.100853, -0.226847, 7779e-6, 0.065797, -0.2871, -0.731922, 0.154287, -0.257017, -0.03806, -0.882784, -0.558871, 1.047976], [-0.29558, 0.142024, -0.268751, -0.078361, 0.030134, -0.160137, -0.167897, -0.087495, 0.034196, -8193e-6, 0.06316, -6673e-6, -0.180977, -0.193045, 0.013893, 0.222863, -0.121763, 0.075, -0.230791, -0.053502], [1.066546, 0.038973, 6112e-6, 0.33076, -0.420046, 0.682475, 0.323322, 0.456194, 0.975102, 0.311355, 0.119636, 0.162816, -0.485275, 0.569872, -0.024545, 0.089067, -0.019222, -0.595129, 0.240215, 1.665266], [-0.21508, 0.084947, -0.075666, -0.147703, 0.02757, -0.075051, -0.104135, -0.279895, -0.134339, 0.1102, -0.032888, 0.100554, -0.074232, -0.108397, -0.081054, 0.022331, -0.048193, -0.033526, 549e-5, -0.04532], [-1.405324, -0.077912, -0.458249, -0.848408, -0.341953, -0.051172, 0.125479, -0.12124, -0.641762, -0.022881, -0.66987, 0.097083, 3786e-6, -0.530941, -0.098035, -0.090904, -0.193802, -0.14441, 0.121795, -0.050886]], [0.197152, -0.993601, 0.278236, -0.132643, -0.242536, 0.166911, -0.133215, 0.190355, -0.169013, 0.375834, -0.132385, -0.245388], [[-0.761288, -0.447483, -1.287411, -0.034785, 0.181088, -0.497016, -0.045469, -0.212601, -0.109269, 0.016316, -0.305357, 0.054616], [-0.062695, -0.358784, -0.039641, -0.010565, -2.478334, -0.365316, 0.138505, -0.260821, 0.143245, -0.606679, 0.205573, -0.143012]], [-0.31524, -0.216275]];

// tools/sparrow/risk.mjs
function predict(x) {
  for (let k = 0; k < risk_default.length; k += 2) {
    const w = risk_default[k], y = risk_default[k + 1].slice();
    for (let i = 0; i < y.length; i++) {
      const row = w[i];
      for (let j = 0; j < row.length; j++) y[i] += row[j] * x[j];
      y[i] = k === 4 ? 1 / (1 + Math.exp(-y[i])) : Math.max(0, y[i]);
    }
    x = y;
  }
  return x;
}
function danger2(v, i) {
  let loss = 0, feed = 0;
  for (const p of v.rivals) {
    const [ron, pair] = predict(features(v, p, i));
    if (!p.passed.has(import_tiles8.default.TILE_IDS[i])) loss += ron * (p.ready ? 20 : 11);
    if (v.live[i] >= 2 && !p.ready && v.left >= 5) feed += pair * (p.n === 3 ? 2.5 : 0.8);
  }
  return { loss, feed };
}

// tools/sparrow/player.mjs
var displayName = "\u5929\u964D";
var { countsFromTiles: countsFromTiles4, tileIndex: tileIndex4, TILE_IDS: TILE_IDS3, isTerminalOrHonorIndex: outside2 } = import_tiles9.default;
function potential(h) {
  const colors = [0, 0, 0, 0];
  let pairs = 0, ends2 = 0, distinct = 0, links = 0, triples = 0;
  for (let i = 0; i < 34; i++)
    if (h[i]) {
      colors[Math.floor(i / 9)] += h[i];
      pairs += h[i] >> 1;
      triples += +(h[i] >= 3);
      if (outside2(i)) {
        ends2 += h[i];
        distinct++;
      }
      if (i < 27) {
        if (i % 9 < 8 && h[i + 1]) links += 1;
        if (i % 9 < 7 && h[i + 2]) links += 0.65;
      }
    }
  const mono = colors[3] + Math.max(...colors.slice(0, 3));
  return 6.5 * pairs + 1.8 * triples + links + 0.53 * Math.max(0, mono - 4) ** 2 + 0.38 * Math.max(0, ends2 - 5) ** 2 + 0.8 * Math.max(0, distinct - 5) ** 2;
}
function exchange(hand) {
  const h = countsFromTiles4(hand);
  const view = { live: h.map((n) => 4 - n), dora: Array(34).fill(0) };
  const tested = /* @__PURE__ */ new Set();
  let best = -Infinity, picks;
  for (const group of [0, 1, 2, 3]) {
    const pool = hand.map(tileIndex4).filter((i) => group === 3 ? outside2(i) : Math.floor(i / 9) === group);
    for (let a = 0; a < pool.length; a++)
      for (let b = a + 1; b < pool.length; b++)
        for (let c = b + 1; c < pool.length; c++) {
          const send = [pool[a], pool[b], pool[c]];
          const id = send.join();
          if (tested.has(id)) continue;
          tested.add(id);
          for (const i of send) h[i]--;
          const mass = attack(view, import_tiles9.default.tilesFromCounts(h), [], false)[34];
          const near = mass[3] * 225 + mass[4] * 15 + mass[5];
          const score = potential(h) + 2.5 * Math.log1p(near / 1500) - 1.2 * (+(send[0] === send[1]) + +(send[1] === send[2]));
          for (const i of send) h[i]++;
          if (score > best) {
            best = score;
            picks = send.map((i) => TILE_IDS3[i]);
          }
        }
  }
  return picks;
}
function choose(g, seat, options, responding) {
  if (options.some((o) => o.kind === "win")) return { kind: "win" };
  return decide(observe(g, seat), options, responding);
}
function decide(v, options, responding) {
  const { hand, melds, left } = v;
  if (v.locked)
    return responding ? { kind: "pass" } : options.find((o) => o.kind === "concealedKan") || { kind: "discard", tile: v.drawn };
  const risks = [];
  const risk3 = (i) => risks[i] ??= danger2(v, i);
  const q = 0.023 + 0.031 * Math.min(1, left / 42);
  const pressure = v.rivals.reduce((z, p) => z + p.ready + 0.12 * p.n, 0);
  function value(row) {
    let mass = 0;
    for (let n = 5; n > 0; n--) mass = q * (mass + row[n]);
    return 5 * Math.log1p(mass * 3);
  }
  let best = -Infinity, action;
  function offer(a, score) {
    if (score > best) {
      best = score;
      action = a;
    }
  }
  function discard(cards, groups, pon) {
    const rows = attack(v, cards, groups, true);
    const h = countsFromTiles4(cards);
    for (const tile of new Set(cards)) {
      const i = tileIndex4(tile), row = rows[i], { loss, feed } = risk3(i);
      h[i]--;
      let copies = 0, points = 0;
      if (import_shanten5.default.calculateShanten(h, groups.length) === 0) {
        const kept = import_tiles9.default.tilesFromCounts(h);
        for (let j = 0; j < 34; j++)
          if (v.live[j]) {
            const t = TILE_IDS3[j];
            const r = import_scoring3.default.scoreWinningHand({
              concealedTiles: kept.concat(t),
              melds: groups,
              winTile: t,
              doraIndicators: v.indicators,
              context: { winMethod: "tsumo" }
            });
            if (r.legal) {
              copies += v.live[j];
              points += v.live[j] * r.totalFan;
            }
          }
      }
      const declare = copies > 0 && !pon && options.some((o) => o.kind === "riichi" && o.tile === tile) && (copies >= 2 || left < 20 && pressure < 1);
      row[1] = points + copies * (declare ? 3.5 : 1);
      const score = value(row) + 0.017 * potential(h) - (copies ? 1.3 : row[2] ? 1.55 : 2.25) * loss - 0.55 * feed + (copies ? 1.8 + Math.min(3, copies * 0.45) : 0);
      h[i]++;
      offer(pon ? { kind: "pon" } : { kind: declare ? "riichi" : "discard", tile }, score);
    }
  }
  if (responding)
    offer(
      { kind: "pass" },
      value(attack(v, hand, melds, false)[34]) + 0.017 * potential(countsFromTiles4(hand))
    );
  else discard(hand, melds, false);
  for (const { kind, tile = v.claim } of options) {
    const n = { pon: 2, openKan: 3, addedKan: 1, concealedKan: 4 }[kind];
    if (!n) continue;
    const cards = hand.slice();
    for (let j = 0; j < n; j++) cards.splice(cards.indexOf(tile), 1);
    const groups = kind === "addedKan" ? melds.map((m) => m.tile === tile ? { kind, tile } : m) : [...melds, { kind, tile }];
    if (kind === "pon") discard(cards, groups, true);
    else {
      const gain = kind === "concealedKan" ? 6 : 3.5;
      const rob = kind === "addedKan" ? risk3(tileIndex4(tile)).loss * 6 : 0;
      offer({ kind, tile }, value(attack(v, cards, groups, false)[34]) + gain - rob);
    }
  }
  return action;
}

// server/peak-bots.mjs
var originalEasy = "easy-v1";
var easy = "easy-v2";
var classic = "classic-v1";
var terminator = "terminator-v14";
var original = "tianjiang-v1";
var upgraded = "tianjiang-v2";
var currentTianjiang = upgraded;
function versionFor(tier) {
  if (tier === "\u6700\u5F3A\u738B\u8005" || tier === "\u738B\u8005") return currentTianjiang;
  if (tier === "\u94C2\u91D1" || tier === "\u94BB\u77F3") return terminator;
  return classic;
}
function botName(version = classic) {
  if (version === original || version === upgraded) return displayName;
  if (version === terminator) return "\u7EC8\u7ED3\u8005";
  if (version === easy || version === originalEasy) return "\u964D\u7EA7";
  if (version === classic) return "\u521D\u4EE3";
  throw Error("\u672A\u77E5\u5DC5\u5CF0\u673A\u5668\u4EBA\u7248\u672C");
}
function publicView(g, seat, options, responding) {
  return {
    players: g.players.map((p, i) => ({
      ...i === seat ? { hand: p.hand.slice() } : {},
      river: p.river.slice(),
      ...p.openHand ? { openHand: p.openHand.slice() } : {},
      melds: p.melds.map(({ kind, tile }) => ({ kind, tile })),
      riichi: p.riichi,
      passedDiscards: p.passedDiscards?.slice()
    })),
    discards: g.discards,
    wall: { length: g.wall.length },
    indicators: g.indicators.slice(),
    drawn: responding ? null : g.drawn,
    pending: responding ? { tile: g.pending.tile, kind: g.pending.kind } : null,
    options
  };
}
function chooseBot(version, g, seat, options, responding) {
  if (version === classic) return import_bot3.default.chooseAction(g, seat, options, responding);
  const view = publicView(g, seat, options, responding);
  if (version === originalEasy) return easyAction(view, seat, options, responding);
  if (version === easy) return easyActionV2(view, seat, options, responding);
  if (version === terminator) {
    const base2 = import_bot3.default.chooseAction(view, seat, options, responding);
    return base2.kind === "riichi" ? sevenWaitChoice(view, seat, base2, true).selected : twelfthChoice(view, seat, responding ? g.pending.source : null, base2).selected;
  }
  if (version !== original && version !== upgraded) throw Error("\u672A\u77E5\u5929\u964D\u7248\u672C");
  const base = choose({ ...view, phase: g.phase }, seat, options, responding);
  return version === upgraded && base.kind === "riichi" ? sevenWaitChoice(view, seat, base, true).selected : base;
}
function practiceDiscard(g, seat, options) {
  const view = publicView(g, seat, options, false);
  const action = import_table2.default.avoidOpenWait(view, seat, chooseBot(classic, view, seat, options, false));
  if (action.kind === "discard" || action.kind === "riichi") return action.tile;
}
function exchangeBot(version, hand) {
  if (version === originalEasy) return easyExchange(hand);
  return version === original || version === upgraded ? exchange(hand) : import_table2.default.suggestExchange(hand);
}
function playBot(engine3, g, seat, version) {
  if (!version || version === classic || seat === null || g.phase === "kokushiRoll") return engine3.autoStep(g, seat);
  const responding = g.phase !== "turn";
  const options = responding ? engine3.responseOptions(g, seat).map((kind) => ({ kind })) : engine3.turnOptions(g);
  const action = chooseBot(version, g, seat, options, responding);
  return responding ? engine3.respond(g, action.kind, seat) : engine3.takeTurn(g, import_table2.default.avoidOpenWait(g, seat, action));
}

// server/peak-daily.mjs
var import_table3 = __toESM(require_table(), 1);
var import_match = __toESM(require_match2(), 1);
var import_protocol = __toESM(require_protocol(), 1);
var launch = Date.UTC(2026, 11, 21, 16);
var dayMs = 864e5;
var v3Season = launch + 14 * dayMs;
var isV3 = (day3) => day3 >= v3Season && day3 < v3Season + 14 * dayMs;
var weightsStart = Date.UTC(2026, 11, 22, 16);
var dayAt = (now) => launch + Math.floor((now - launch) / dayMs) * dayMs;
var policies = [easy, classic, terminator, currentTianjiang];
var awards = [-2, 3, 6, 10, 15];
function referencesFor(total2, scores) {
  if (!Number.isSafeInteger(total2) || scores.length !== 4 || !scores.every(Number.isSafeInteger)) throw Error("\u540C\u724C\u7ED3\u7B97\u6570\u636E\u4E0D\u5B8C\u6574");
  return scores.map((score, i) => ({ name: botName(policies[i]), score }));
}
function compareGroup(total2, scores) {
  const references = referencesFor(total2, scores);
  const wins = scores.reduce((n, v) => n + (total2 > v ? 1 : total2 === v ? 0.5 : 0), 0);
  const delta = Math.round((awards[Math.floor(wins)] + awards[Math.ceil(wins)]) / 2);
  return { total: total2, wins, delta, references };
}
function v3Group(offset, total2, scores) {
  const references = referencesFor(total2, scores);
  const average = scores.reduce((sum2, n) => sum2 + n, 0) / 4;
  const difference = total2 - average;
  const points = Math.min(12, Math.round(Math.abs(difference) / 20));
  const baseDelta = points && difference < 0 ? -points : points;
  const firstBonus = offset < 4 ? 6 : 0;
  const delta = firstBonus ? Math.max(0, baseDelta + firstBonus) : baseDelta;
  return { total: total2, references, average, baseDelta, firstBonus, delta };
}
function referenceTotals(group, opponent = classic) {
  const totals = [0, 0, 0, 0];
  for (const { ticket, secret } of group) {
    const key = import_protocol.default.derive(ticket, secret, [null, null, null, null]);
    for (const [i, policy] of policies.entries()) {
      const g = import_table3.default.newRound(null, import_match.default.defaultMinDealerMa, { key });
      import_table3.default.exchangeAll(g, g.players.map((p, s) => exchangeBot(s === 0 ? policy : opponent, p.hand)));
      for (let moves = 0; g.phase !== "ended"; moves++) {
        if (moves >= 600) throw Error("\u540C\u724C\u53C2\u8003\u672A\u5B8C\u6210");
        const seat = import_table3.default.actor(g);
        playBot(import_table3.default, g, seat, seat === 0 ? policy : opponent);
      }
      totals[i] += g.players[0].score;
    }
  }
  return totals;
}
function shuffle(items) {
  for (let i = items.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}
var bands = [
  { start: 0, end: 16, opponent: classic, percent: 100 },
  { start: 16, end: 32, opponent: terminator, percent: 50 },
  { start: 32, end: 64, opponent: currentTianjiang, percent: 25 }
];
function bandAt(offset) {
  const band = bands.find((b) => offset >= b.start && offset < b.end);
  if (!band) throw Error("\u4ECA\u65E5\u5C40\u6570\u8D85\u51FA\u8303\u56F4");
  return band;
}
var v3Opponents = [classic, classic, terminator, currentTianjiang];
var groupCount = (day3) => isV3(day3) ? v3Opponents.length : 16;
var v3Opponent = (offset) => Number.isInteger(offset) ? v3Opponents[Math.floor(offset / 4)] : void 0;
function dailyOpponent(offset, day3) {
  if (!isV3(day3)) return bandAt(offset).opponent;
  const opponent = v3Opponent(offset);
  if (!opponent) throw Error("\u4ECA\u65E5\u5C40\u6570\u8D85\u51FA\u8303\u56F4");
  return opponent;
}
var dailyWeight = (day3, offset) => day3 < weightsStart ? 100 : bandAt(offset).percent;
function weightedGroup(day3, offset, total2, scores) {
  const result = compareGroup(total2, scores);
  if (day3 < weightsStart) return result;
  const weightPercent = dailyWeight(day3, offset);
  return { ...result, rawDelta: result.delta, weightPercent, delta: result.delta * weightPercent / 100 };
}
function dailySequence(day3) {
  const groups = Array.from({ length: groupCount(day3) }, (_, i) => shuffle([0, 1, 2, 3].map((k) => 4 * i + k)));
  if (isV3(day3)) return groups.flat();
  return bands.flatMap(({ start, end }) => shuffle(groups.slice(start / 4, end / 4)).flat());
}
function dailyPeak({ db, one, run, fail, computeGroup: computeGroup2 }) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_peak_groups(
    day INTEGER,idx INTEGER,deals TEXT NOT NULL,totals TEXT,PRIMARY KEY(day,idx));
    CREATE TABLE IF NOT EXISTS mahjong_peak_references(
    day INTEGER,idx INTEGER,opponent TEXT NOT NULL,totals TEXT NOT NULL,PRIMARY KEY(day,idx,opponent));
    CREATE TABLE IF NOT EXISTS mahjong_peak_days(
    day INTEGER,person TEXT,sequence TEXT NOT NULL,played INTEGER DEFAULT 0 NOT NULL CHECK(played BETWEEN 0 AND 64),
    PRIMARY KEY(day,person))`);
  function progress(day3, person) {
    return one("SELECT played FROM mahjong_peak_days WHERE day=? AND person=?", day3, person)?.played ?? 0;
  }
  function checkOpponent(day3, offset, opponent) {
    if (!isV3(day3)) return;
    const expected = v3Opponent(offset);
    if (!expected) fail("\u4ECA\u65E5\u5E38\u89C4\u8D5B\u9650 16 \u5C40\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    if (opponent !== expected) fail("\u4ECA\u65E5\u5BF9\u624B\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
  }
  function group(day3, person, offset, opponent) {
    const row = one("SELECT * FROM mahjong_peak_days WHERE day=? AND person=?", day3, person);
    if (!row || row.played !== offset || offset >= 64) fail("\u4ECA\u65E5\u5355\u6392\u8FDB\u5EA6\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const sequence2 = JSON.parse(row.sequence);
    if (isV3(day3) && (!Array.isArray(sequence2) || sequence2.length !== 4 * groupCount(day3) || new Set(sequence2).size !== sequence2.length || sequence2.some((slot2, i) => !Number.isInteger(slot2) || Math.floor(slot2 / 4) !== Math.floor(i / 4))))
      fail("\u4ECA\u65E5\u540C\u724C\u987A\u5E8F\u4E0D\u4E00\u81F4\uFF0C\u65E0\u6CD5\u7EE7\u7EED", 409);
    const slot = sequence2[offset];
    const index = Math.floor(slot / 4);
    const pack = one("SELECT * FROM mahjong_peak_groups WHERE day=? AND idx=?", day3, index);
    if (!pack) fail("\u4ECA\u65E5\u540C\u724C\u6570\u636E\u7F3A\u5931\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458", 503);
    if (opponent !== classic) pack.totals = one(
      "SELECT totals FROM mahjong_peak_references WHERE day=? AND idx=? AND opponent=?",
      day3,
      index,
      opponent
    )?.totals;
    return { pack, slot };
  }
  const pending = /* @__PURE__ */ new Set();
  function schedule(pack, deals, opponent) {
    const key = deals[0].ticket + ":" + opponent;
    if (pending.has(key)) return;
    pending.add(key);
    computeGroup2(deals, opponent).then(({ ticket, totals }) => {
      if (!db.isOpen || ticket !== deals[0].ticket) return;
      referencesFor(0, totals);
      if (opponent !== classic) {
        run(
          `INSERT OR IGNORE INTO mahjong_peak_references(day,idx,opponent,totals)
          SELECT day,idx,?,? FROM mahjong_peak_groups WHERE day=? AND idx=? AND deals=?`,
          opponent,
          JSON.stringify(totals),
          pack.day,
          pack.idx,
          pack.deals
        );
        return;
      }
      run(
        "UPDATE mahjong_peak_groups SET totals=? WHERE day=? AND idx=? AND deals=? AND totals IS NULL",
        JSON.stringify(totals),
        pack.day,
        pack.idx,
        pack.deals
      );
    }).catch(() => console.error("\u5DC5\u5CF0\u540C\u724C\u53C2\u8003\u672A\u5B8C\u6210", pack.day, pack.idx)).finally(() => pending.delete(key));
  }
  function prepare(day3, person, offset, opponent, resuming = false) {
    if (opponent === void 0) opponent = isV3(day3) ? v3Opponent(offset) : dailyOpponent(offset);
    checkOpponent(day3, offset, opponent);
    if (offset === 0) {
      if (!one("SELECT 1 FROM mahjong_peak_groups WHERE day=?", day3)) {
        for (let i = 0; i < groupCount(day3); i++) {
          const deals2 = Array.from({ length: 4 }, () => ({ ticket: randomUUID(), secret: randomBytes(32).toString("hex") }));
          run("INSERT INTO mahjong_peak_groups(day,idx,deals) VALUES(?,?,?)", day3, i, JSON.stringify(deals2));
        }
      }
      if (!one("SELECT 1 FROM mahjong_peak_days WHERE day=? AND person=?", day3, person))
        run("INSERT INTO mahjong_peak_days(day,person,sequence) VALUES(?,?,?)", day3, person, JSON.stringify(dailySequence(day3)));
    }
    const { pack, slot } = group(day3, person, offset, opponent);
    const deals = JSON.parse(pack.deals);
    if (!pack.totals) {
      schedule(pack, deals, opponent);
      if (!resuming && offset % 4 === 3) fail("\u540C\u724C\u5206\u8BA1\u7B97\u4E2D\uFF0C\u8BF7\u7A0D\u540E\u518D\u70B9\u4E0B\u4E00\u5C40", 409);
    }
    return { ...deals[slot % 4], botVersion: opponent };
  }
  function finish(person, r, now) {
    const { day: day3, today } = r.peak;
    if (day3 !== dayAt(now) || today % 4 !== r.game.round - 1 || r.roundLimit !== 4) fail("\u4ECA\u65E5\u724C\u5C40\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    checkOpponent(day3, today, r.peak.botVersion);
    const { pack, slot } = group(day3, person, today, r.peak.botVersion);
    if (JSON.parse(pack.deals)[slot % 4].ticket !== r.game.wallAudit.header.ticket || r.game.round === 4 && !pack.totals)
      fail("\u540C\u724C\u8BB0\u5F55\u4E0D\u4E00\u81F4\uFF0C\u65E0\u6CD5\u7ED3\u7B97", 409);
    let comparison = null;
    if (r.game.round === 4) {
      const total2 = r.game.players[0].score, scores = JSON.parse(pack.totals);
      comparison = isV3(day3) ? v3Group(today, total2, scores) : weightedGroup(day3, today, total2, scores);
    }
    run("UPDATE mahjong_peak_days SET played=played+1 WHERE day=? AND person=? AND played=?", day3, person, today);
    r.peak.today++;
    return comparison;
  }
  return { progress, prepare, finish };
}

// server/peak-duel-rules.mjs
var qualified = (p) => p.completed >= 5 && Number.isFinite(p.rating);
function reserveLeaders(players) {
  const ranked = players.filter((p) => (p.played ?? p.completed * 4) >= 4).sort((a, b) => b.rating - a.rating);
  const cutoff = ranked[1]?.rating ?? -Infinity;
  return ranked.filter((p) => p.rating >= cutoff).map((p) => p.person);
}
function duelRound({ round, players, history = [], reserved = [], draw = [], viewer }) {
  const candidates = /* @__PURE__ */ new Map(), counts = /* @__PURE__ */ new Map(), opponents = /* @__PURE__ */ new Map();
  for (const { person } of players) {
    candidates.set(person, []);
    counts.set(person, { sent: 0, received: 0 });
    opponents.set(person, /* @__PURE__ */ new Set());
  }
  const pairs = [], busy = /* @__PURE__ */ new Set();
  const blocked = new Set(round === 11 || round === 12 ? reserved : []);
  const windowStart = round <= 10 ? 8 : 11;
  for (const { round: day3, attacker, defender } of history) {
    if (counts.has(attacker)) counts.get(attacker).sent++;
    if (counts.has(defender)) counts.get(defender).received++;
    opponents.get(attacker)?.add(defender);
    opponents.get(defender)?.add(attacker);
    if (day3 >= windowStart || day3 === round - 1) blocked.add(defender);
    if (day3 === round) {
      busy.add(attacker);
      busy.add(defender);
    }
  }
  if (!Number.isInteger(round) || round < 8 || round > 13) return { candidates, counts, pairs };
  const order2 = new Map(draw.map((person, i) => [person, i]));
  for (const { person } of players) if (!order2.has(person)) order2.set(person, order2.size);
  const byDraw = (a, b) => order2.get(a.person) - order2.get(b.person);
  const byPriority = (a, b) => counts.get(a.person).sent - counts.get(b.person).sent || byDraw(a, b);
  const ranked = players.filter((p) => qualified(p) && !busy.has(p.person)).sort((a, b) => a.rating - b.rating || byDraw(a, b));
  const defenders = ranked.filter((p) => !blocked.has(p.person));
  const names = defenders.map((p) => p.person);
  const applications = new Map(names.map((person) => [person, []]));
  let start = 0;
  for (const attacker of ranked) {
    const { person, rating, picks } = attacker;
    if (viewer != null && person !== viewer || counts.get(person).sent >= 3) continue;
    while (start < defenders.length && defenders[start].rating <= rating) start++;
    const past = opponents.get(person);
    const higher = names.slice(start);
    const eligible = past.size ? higher.filter((id) => !past.has(id)) : higher;
    candidates.set(person, eligible);
    if (!Array.isArray(picks) || picks.length > 2) continue;
    for (const id of new Set(picks)) {
      if (id !== person && eligible.includes(id)) applications.get(id).push(attacker);
    }
  }
  for (const { person: target, rating } of defenders) {
    if (busy.has(target)) continue;
    let winner;
    for (const attacker of applications.get(target)) {
      if (busy.has(attacker.person)) continue;
      if (!winner || byPriority(attacker, winner) < 0) winner = attacker;
    }
    if (winner) {
      pairs.push({ attacker: winner.person, defender: target, stake: Math.min(20, rating - winner.rating) });
      busy.add(winner.person);
      busy.add(target);
    }
  }
  return { candidates, counts, pairs };
}
function duelAward({ stake, reply, attackNet, defenseNet }) {
  if (attackNet == null) return { attackDelta: -stake, defenseDelta: 0, outcome: "forfeit" };
  if (reply === "pending" || reply === "refuse") {
    const cost2 = Math.ceil(stake / 2);
    return { attackDelta: cost2, defenseDelta: -cost2, outcome: reply === "pending" ? "timeout" : "refused" };
  }
  if (reply !== "accept") throw Error("\u672A\u77E5\u6218\u4E66\u56DE\u590D");
  if (defenseNet == null) return { attackDelta: stake, defenseDelta: -stake, outcome: "unfinished" };
  if (attackNet > defenseNet) return { attackDelta: stake, defenseDelta: -stake, outcome: "won" };
  if (attackNet < defenseNet) return { attackDelta: -stake, defenseDelta: 0, outcome: "lost" };
  return { attackDelta: 0, defenseDelta: 0, outcome: "tie" };
}

// server/peak-duels.mjs
import { randomBytes as randomBytes2, randomUUID as randomUUID2 } from "node:crypto";
var day = 864e5;
var issuedAt = (round) => v3Season + round * day;
var duelSchema = `CREATE TABLE IF NOT EXISTS mahjong_peak_v3_duels(
  id TEXT PRIMARY KEY, round INTEGER NOT NULL CHECK(round BETWEEN 8 AND 13),
  attacker TEXT NOT NULL, defender TEXT NOT NULL, attackName TEXT NOT NULL, defenseName TEXT NOT NULL,
  stake INTEGER NOT NULL CHECK(stake BETWEEN 1 AND 20), deals TEXT NOT NULL,
  reply TEXT NOT NULL DEFAULT 'pending' CHECK(reply IN ('pending','accept','refuse')),
  attackRoom TEXT UNIQUE, defenseRoom TEXT UNIQUE,
  attackPlayed INTEGER NOT NULL DEFAULT 0, defensePlayed INTEGER NOT NULL DEFAULT 0,
  attackNet INTEGER, defenseNet INTEGER, attackDelta INTEGER, defenseDelta INTEGER, outcome TEXT,
  CHECK(attacker<>defender), UNIQUE(round,attacker), UNIQUE(round,defender),
  UNIQUE(attacker,defender));`;
function roleOf(row, person) {
  return row.attacker === person ? "attack" : "defense";
}
function describe(row, person) {
  const role = roleOf(row, person), opposing = role === "attack" ? "defense" : "attack";
  const issued = issuedAt(row.round);
  const duel = {
    id: row.id,
    round: row.round,
    role,
    opponent: row[opposing + "Name"],
    stake: row.stake,
    issuedAt: issued,
    deadline: issued + day,
    reply: row.reply,
    played: row[role + "Played"],
    active: !row.outcome && !!row[role + "Room"] && row[role + "Played"] < 4,
    net: row[role + "Net"]
  };
  if (row.outcome) Object.assign(duel, { outcome: row.outcome, delta: row[role + "Delta"], otherNet: row[opposing + "Net"] });
  return duel;
}
function peakDuels({ one, all, run, fail, adjust }) {
  function issue(round, pairs, people) {
    for (const { attacker, defender, stake } of pairs) {
      const deals = Array.from({ length: 4 }, () => ({ ticket: randomUUID2(), secret: randomBytes2(32).toString("hex") }));
      run(
        `INSERT INTO mahjong_peak_v3_duels(id,round,attacker,defender,attackName,defenseName,stake,deals)
        VALUES(?,?,?,?,?,?,?,?)`,
        randomUUID2(),
        round,
        attacker,
        defender,
        people.get(attacker).name,
        people.get(defender).name,
        stake,
        JSON.stringify(deals)
      );
    }
  }
  function resolve(round) {
    for (const row of all("SELECT * FROM mahjong_peak_v3_duels WHERE round=? AND outcome IS NULL", round)) {
      const { attackDelta, defenseDelta, outcome } = duelAward(row);
      adjust(row.attacker, attackDelta);
      adjust(row.defender, defenseDelta);
      run(
        "UPDATE mahjong_peak_v3_duels SET attackDelta=?,defenseDelta=?,outcome=? WHERE id=?",
        attackDelta,
        defenseDelta,
        outcome,
        row.id
      );
      run("DELETE FROM mahjong_rooms WHERE id IN (?,?)", row.attackRoom, row.defenseRoom);
    }
  }
  function personal(person) {
    const rows = all(
      `SELECT * FROM mahjong_peak_v3_duels WHERE attacker=? OR defender=? ORDER BY round DESC`,
      person,
      person
    ).map((row) => describe(row, person));
    return { duel: rows.find((r) => !r.outcome) ?? null, history: rows.filter((r) => r.outcome) };
  }
  function current(person, body, now) {
    if (!isV3(now)) fail("\u8BE5\u8D5B\u5B63\u6311\u6218\u672A\u5F00\u653E", 409);
    if (body.season !== v3Season || body.day !== dayAt(now) || typeof body.duelId !== "string")
      fail("\u6218\u4E66\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const row = one(`SELECT * FROM mahjong_peak_v3_duels WHERE id=? AND (attacker=? OR defender=?)
      AND outcome IS NULL`, body.duelId, person, person);
    if (!row || issuedAt(row.round) !== dayAt(now)) fail("\u6CA1\u6709\u53EF\u7528\u6218\u4E66\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    return row;
  }
  function reply(person, body, now) {
    const row = current(person, body, now);
    if (row.defender !== person) fail("\u53EA\u6709\u6536\u5230\u6218\u4E66\u7684\u73A9\u5BB6\u53EF\u4EE5\u56DE\u5E94", 403);
    if (!["accept", "refuse"].includes(body.reply)) fail("\u8BF7\u9009\u62E9\u63A5\u53D7\u6216\u62D2\u7EDD");
    if (row.reply === body.reply) return;
    if (row.reply !== "pending") fail("\u5DF2\u7ECF\u56DE\u5E94\u8FC7\u8FD9\u5C01\u6218\u4E66\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    run("UPDATE mahjong_peak_v3_duels SET reply=? WHERE id=? AND reply='pending'", body.reply, row.id);
  }
  function checkReply(row, role) {
    if (role === "defense" && row.reply !== "accept") fail("\u8BF7\u5148\u63A5\u53D7\u6311\u6218\u518D\u5F00\u5C40", 409);
  }
  function deal(row, index) {
    if (!Number.isInteger(index) || index < 0 || index >= 4) fail("\u6311\u6218\u5DF2\u7ED3\u675F\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    return { ...JSON.parse(row.deals)[index], botVersion: classic };
  }
  function enter(me, body, now, _prepared, create) {
    const row = current(me.id, body, now), role = roleOf(row, me.id);
    if (body.roundLimit !== 4) fail("\u6BCF\u573A\u6311\u6218\u9700\u6253\u56DB\u628A", 409);
    checkReply(row, role);
    if (row[role + "Room"]) return row[role + "Room"];
    const room = randomUUID2(), { id, opponent, stake, deadline } = describe(row, me.id);
    run("UPDATE mahjong_peak_v3_duels SET " + role + "Room=? WHERE id=?", room, id);
    create(room, {
      season: v3Season,
      day: dayAt(now),
      endsAt: deadline,
      number: 1,
      today: 0,
      limit: 4,
      rulesVersion: 3,
      botVersion: classic,
      duel: { id, role, opponent, stake, deadline }
    }, deal(row, 0));
    return room;
  }
  function owns(id, person, now) {
    return isV3(now) && !!one(`SELECT 1 FROM mahjong_peak_v3_duels WHERE outcome IS NULL
      AND ((attackRoom=? AND attacker=?) OR (defenseRoom=? AND defender=?))`, id, person, id, person);
  }
  function next(id, r, now) {
    const event = r.peak, person = r.people[0].id;
    const row = current(person, { season: event.season, day: event.day, duelId: event.duel.id }, now);
    const role = roleOf(row, person);
    checkReply(row, role);
    if (row[role + "Room"] !== id || row[role + "Played"] !== event.today || event.duel.role !== role || event.botVersion !== classic || event.number !== r.game.round || r.roundLimit !== 4)
      fail("\u6311\u6218\u8FDB\u5EA6\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    return deal(row, event.today);
  }
  function settle(id, r, now) {
    const expected = next(id, r, now);
    const { duel, today } = r.peak;
    if (r.game.round !== today + 1 || r.game.wallAudit.header.ticket !== expected.ticket)
      fail("\u6311\u6218\u724C\u5C40\u4E0D\u4E00\u81F4\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const role = duel.role;
    const net = today === 3 ? r.game.players[0].score : null;
    run("UPDATE mahjong_peak_v3_duels SET " + role + "Played=?," + role + "Net=? WHERE id=?", today + 1, net, duel.id);
    r.peak.today++;
    if (net != null) r.peak.summary = { total: net };
  }
  return { issue, resolve, personal, reply, enter, owns, next, settle };
}

// server/peak-challenge.mjs
var dayMs2 = 864e5;
var finalDay = 14;
var stamp = (n) => v3Season + (n - 1) * dayMs2;
var dayNumber = (now) => 1 + (dayAt(now) - v3Season) / dayMs2;
var publicKey = (person) => createHash("sha256").update(v3Season + "|" + person).digest("base64url").slice(0, 22);
function drawOrder(players) {
  const ids = players.map((p) => p.person);
  for (let i = ids.length - 1; i > 0; i--) {
    const j = randomInt2(i + 1);
    [ids[i], ids[j]] = [ids[j], ids[i]];
  }
  return ids;
}
var schema = `CREATE TABLE IF NOT EXISTS mahjong_peak_v3_matches(
  day INTEGER NOT NULL, person TEXT NOT NULL, slot INTEGER NOT NULL CHECK(slot BETWEEN 0 AND 3),
  room TEXT NOT NULL UNIQUE, net INTEGER, delta INTEGER, incomplete INTEGER,
  PRIMARY KEY(day,person,slot));
  CREATE INDEX IF NOT EXISTS mahjong_peak_v3_completed ON mahjong_peak_v3_matches(person,net);
  CREATE TABLE IF NOT EXISTS mahjong_peak_v3_signups(
    day INTEGER NOT NULL, person TEXT NOT NULL, revision INTEGER NOT NULL, intent TEXT, picks TEXT NOT NULL,
    PRIMARY KEY(day,person));
  CREATE TABLE IF NOT EXISTS mahjong_peak_v3_closings(
    round INTEGER PRIMARY KEY CHECK(round BETWEEN 1 AND 14), draw TEXT NOT NULL, reserved TEXT NOT NULL);
  ${duelSchema}`;
function peakChallenge({ db, one, all, run, fail, adjust }) {
  const duels = peakDuels({ one, all, run, fail, adjust });
  const completed = (person) => one("SELECT COUNT(net) n FROM mahjong_peak_v3_matches WHERE person=?", person).n;
  function open(day3, person, offset, id) {
    run("INSERT INTO mahjong_peak_v3_matches(day,person,slot,room) VALUES(?,?,?,?)", day3, person, offset / 4, id);
    return { rulesVersion: 3, limit: 16, completed: completed(person) };
  }
  function finish(id, r, comparison) {
    const { changes } = run(`UPDATE mahjong_peak_v3_matches SET net=?,delta=? WHERE day=?
      AND room=? AND slot=? AND delta IS NULL`, comparison.total, comparison.delta, r.peak.day, id, r.peak.today / 4 - 1);
    if (changes !== 1) fail("\u5E38\u89C4\u8D5B\u573A\u6B21\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    r.peak.completed++;
  }
  function roster(day3) {
    return all(`SELECT e.person,e.name,e.rating,e.played,
      (SELECT COUNT(net) FROM mahjong_peak_v3_matches m WHERE m.person=e.person) completed,
      s.intent,s.picks,s.revision FROM mahjong_peak_entries e
      LEFT JOIN mahjong_peak_v3_signups s ON s.day=? AND s.person=e.person
      WHERE e.season=? ORDER BY e.name,e.person`, day3, v3Season).map((row) => ({ ...row, key: publicKey(row.person), picks: JSON.parse(row.picks || "[]") }));
  }
  const reservations = () => JSON.parse(one("SELECT reserved FROM mahjong_peak_v3_closings WHERE round=10")?.reserved || "[]");
  const history = () => all("SELECT round,attacker,defender FROM mahjong_peak_v3_duels");
  function close(round) {
    const day3 = stamp(round);
    const unfinished = all(`SELECT m.person,m.slot,m.room,COALESCE(d.played,0)-m.slot*4 AS played
      FROM mahjong_peak_v3_matches m LEFT JOIN mahjong_peak_days d USING(day,person)
      WHERE m.day=? AND m.delta IS NULL`, day3);
    for (const { person, slot, room, played } of unfinished) {
      const delta = slot === 0 ? 0 : -12;
      adjust(person, delta);
      run("UPDATE mahjong_peak_v3_matches SET delta=?,incomplete=? WHERE room=?", delta, played, room);
    }
    if (round >= 9) duels.resolve(round - 1);
    const active = round >= 8 && round <= 13;
    const players = active ? roster(day3) : [];
    const reserved = round === 10 ? reserveLeaders(players) : [];
    const draw = active ? drawOrder(players) : [];
    if (active) {
      const { pairs } = duelRound({ players, round, draw, history: history(), reserved: reservations() });
      duels.issue(round, pairs, new Map(players.map((p) => [p.person, p])));
    }
    run("INSERT INTO mahjong_peak_v3_closings VALUES(?,?,?)", round, JSON.stringify(draw), JSON.stringify(reserved));
  }
  let ready = false, through = 0;
  function advance(now) {
    if (now < v3Season) return false;
    const due = Math.min(finalDay, dayNumber(now) - 1);
    if (ready && through >= due) return false;
    const own = !db.isTransaction;
    if (own) db.exec("BEGIN IMMEDIATE");
    try {
      if (!ready && !one("SELECT 1 FROM sqlite_master WHERE name='mahjong_peak_v3_closings'")) db.exec(schema);
      const done = one("SELECT COALESCE(MAX(round),0) AS n FROM mahjong_peak_v3_closings").n;
      for (let round = done + 1; round <= due; round++) close(round);
      if (own) {
        db.exec("COMMIT");
        ready = true;
        through = Math.max(due, done);
      }
      return done < due;
    } catch (error) {
      if (own) db.exec("ROLLBACK");
      throw error;
    }
  }
  function record(person, { history: history2 } = duels.personal(person)) {
    const lastPenalty = one(`SELECT day,delta,incomplete AS played FROM mahjong_peak_v3_matches
      WHERE person=? AND incomplete IS NOT NULL ORDER BY day DESC LIMIT 1`, person) ?? null;
    return { history: history2, lastPenalty };
  }
  function standings(person, now) {
    const day3 = dayAt(now), round = dayNumber(now);
    const players = roster(day3), people = new Map(players.map((p) => [p.person, p]));
    const me = people.get(person), reserved = reservations();
    const { counts, candidates } = duelRound({ round, players, reserved, history: history(), viewer: person });
    for (const p of players) {
      const target = people.get(p.intent);
      if (target) target.intents = (target.intents ?? 0) + 1;
    }
    let registration = null;
    if (round >= 8 && round <= 13) {
      const closesAt = day3 + dayMs2, opensAt = closesAt - 9e5;
      const started = one("SELECT 1 FROM mahjong_peak_v3_matches WHERE day=? AND person=?", day3, person);
      const phase = now >= opensAt ? "open" : started ? "waiting" : "intent";
      const targets = [.../* @__PURE__ */ new Set([me?.intent, ...me?.picks ?? []])].map((id) => people.get(id)).filter(Boolean);
      registration = {
        phase,
        opensAt,
        closesAt,
        revision: me?.revision ?? 0,
        intentKey: people.get(me?.intent)?.key ?? "",
        picks: (me?.picks ?? []).map(publicKey),
        targets: targets.map(({ key, name }) => ({ key, name })),
        candidates: (candidates.get(person) ?? []).map((id) => {
          const { key, name, rating, intents = 0 } = people.get(id);
          return { key, name, rating, stake: Math.min(20, rating - me.rating), intents };
        })
      };
    }
    const leaders = all(`SELECT e.name,m.net FROM mahjong_peak_v3_matches m JOIN mahjong_peak_entries e USING(person)
      WHERE e.season=? AND m.day=? AND m.slot=0 AND m.net=(
        SELECT MAX(net) FROM mahjong_peak_v3_matches WHERE day=? AND slot=0) ORDER BY e.name,e.person`, v3Season, day3, day3);
    const king2 = leaders.length ? { names: leaders.map((x) => x.name), net: leaders[0].net } : null;
    const { sent = 0, received = 0 } = counts.get(person) ?? {};
    const personal = duels.personal(person);
    const v3 = {
      now,
      dayNumber: round,
      completed: me?.completed ?? 0,
      king: king2,
      reserved: reserved.map((id) => people.get(id)?.name),
      protected: (round === 11 || round === 12) && reserved.includes(person),
      sent,
      received,
      eligible: me?.completed >= 5,
      registration,
      duel: personal.duel,
      ...record(person, personal)
    };
    return { people, v3 };
  }
  function register(person, body, now) {
    if (!isV3(now)) fail("\u8BE5\u8D5B\u5B63\u6311\u6218\u672A\u5F00\u653E", 409);
    const day3 = dayAt(now);
    if (body.season !== v3Season || body.day !== day3) fail("\u62A5\u540D\u65E5\u671F\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const { people, v3 } = standings(person, now), reg = v3.registration;
    if (!reg) fail("\u672C\u65E5\u6311\u6218\u62A5\u540D\u672A\u5F00\u653E", 409);
    if (!v3.eligible) fail("\u5B8C\u6210 5 \u573A\u5E38\u89C4\u8D5B\u540E\u624D\u53EF\u62A5\u540D", 403);
    const { kind, revision, keys } = body;
    if (kind === "intent") {
      if (reg.phase !== "intent") fail("\u8BF7\u5728\u4ECA\u5929\u5E38\u89C4\u8D5B\u5F00\u59CB\u524D\u767B\u8BB0\u610F\u5411", 409);
    } else if (kind === "apply") {
      if (reg.phase !== "open") fail("\u8BF7\u5728 23:45 \u540E\u6B63\u5F0F\u62A5\u540D", 409);
    } else fail("\u8BF7\u9009\u62E9\u62A5\u540D\u65B9\u5F0F");
    if (revision !== reg.revision) fail("\u62A5\u540D\u8BB0\u5F55\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    if (!Array.isArray(keys) || keys.length > (kind === "intent" ? 1 : 2) || new Set(keys).size !== keys.length || keys.some((k) => !reg.candidates.some((c) => c.key === k))) fail("\u6311\u6218\u5BF9\u8C61\u5DF2\u53D8\u5316\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const me = people.get(person), ids = new Map([...people.values()].map((p) => [p.key, p.person]));
    const intent = kind === "intent" ? ids.get(keys[0]) ?? null : me.intent;
    const picks = kind === "apply" ? keys.map((k) => ids.get(k)) : me.picks;
    run(
      `INSERT INTO mahjong_peak_v3_signups(day,person,revision,intent,picks) VALUES(?,?,?,?,?)
      ON CONFLICT(day,person) DO UPDATE SET revision=excluded.revision,intent=excluded.intent,picks=excluded.picks`,
      day3,
      person,
      revision + 1,
      intent,
      JSON.stringify(picks)
    );
  }
  return { advance, open, finish, record, standings, completed, register, duels };
}

// server/peak-activity.mjs
var day2 = 864e5;
var cost = 10;
function peakActivity({ db, one, all, run }, { official, seasonAt: seasonAt2, seasonLength: seasonLength2, cutoff = Infinity, afterLoss }) {
  const columns = all("PRAGMA table_info(mahjong_peak_entries)").map((c) => c.name);
  for (const name of ["idleDue", "idleLevel"]) {
    if (!columns.includes(name)) db.exec("ALTER TABLE mahjong_peak_entries ADD COLUMN " + name + " INTEGER");
  }
  db.exec(`CREATE INDEX IF NOT EXISTS mahjong_peak_due ON mahjong_peak_entries(idleDue) WHERE idleDue IS NOT NULL;
    CREATE TABLE IF NOT EXISTS mahjong_peak_deductions(
      season INTEGER, person TEXT, at INTEGER, previous INTEGER NOT NULL, rating INTEGER NOT NULL,
      room TEXT, PRIMARY KEY(season,person,at));
    CREATE INDEX IF NOT EXISTS mahjong_peak_deduction_room ON mahjong_peak_deductions(room);`);
  const next = db.prepare("SELECT idleDue FROM mahjong_peak_entries WHERE idleDue IS NOT NULL ORDER BY idleDue LIMIT 1");
  const leaders = db.prepare(`SELECT person,idleDue FROM (
    SELECT person,idleDue,rank() OVER (ORDER BY rating DESC) AS place FROM mahjong_peak_entries
    WHERE season=? AND played>=?) WHERE place<=3`);
  function align(season, now, finished) {
    const top = leaders.all(season, official);
    const keep = new Set(top.map((p) => p.person));
    for (const { person } of all("SELECT person FROM mahjong_peak_entries WHERE season=? AND idleDue IS NOT NULL", season)) {
      if (!keep.has(person)) run("UPDATE mahjong_peak_entries SET idleDue=NULL WHERE season=? AND person=?", season, person);
    }
    for (const { person, idleDue } of top) {
      if (idleDue === null || person === finished || idleDue <= now)
        run("UPDATE mahjong_peak_entries SET idleDue=? WHERE season=? AND person=?", now + day2, season, person);
    }
  }
  function deduct(row, at, settlingRoom) {
    const rating = row.rating - cost, rank = afterLoss(row, rating);
    run("INSERT INTO mahjong_peak_deductions VALUES(?,?,?,?,?,?)", row.season, row.person, at, row.rating, rating, row.room);
    run(
      "UPDATE mahjong_peak_entries SET rating=?,stars=?,idleLevel=? WHERE season=? AND person=?",
      rating,
      rank.stars,
      rank.level,
      row.season,
      row.person
    );
    if (!row.room || row.room === settlingRoom) return;
    const snapshot = one("SELECT data FROM mahjong_rooms WHERE id=?", row.room);
    if (!snapshot) return;
    const r = JSON.parse(snapshot.data);
    if (r.peak?.season !== row.season || r.roundLimit !== 4 || !r.game || r.game.phase === "ended" && r.game.round >= 4) return;
    r.peak.tier = rank.tier;
    r.peak.stars = rank.nextTier ? rank.stars : null;
    run("UPDATE mahjong_rooms SET data=?,version=version+1 WHERE id=?", JSON.stringify(r), row.room);
  }
  function sweep(now, initialize = false, settlingRoom) {
    if (!initialize && !(next.get()?.idleDue <= now)) return false;
    const own = !db.isTransaction;
    if (own) db.exec("BEGIN IMMEDIATE");
    try {
      for (; ; ) {
        const at = next.get()?.idleDue;
        if (!(at <= now)) break;
        const batch = all("SELECT * FROM mahjong_peak_entries WHERE idleDue=?", at);
        for (const row of batch) {
          if (at < row.season + seasonLength2) deduct(row, at, settlingRoom);
          else run("UPDATE mahjong_peak_entries SET idleDue=NULL WHERE season=? AND person=?", row.season, row.person);
        }
        for (const season2 of new Set(batch.map((r) => r.season))) {
          if (at < season2 + seasonLength2) align(season2, at);
        }
      }
      const season = seasonAt2(now);
      if (initialize) align(season, now);
      run("UPDATE mahjong_peak_entries SET idleDue=NULL WHERE idleDue IS NOT NULL AND season<?", season);
      if (own) db.exec("COMMIT");
      return true;
    } catch (e) {
      if (own) db.exec("ROLLBACK");
      throw e;
    }
  }
  function personal(season, person, entry, now) {
    const dueAt = entry?.idleDue;
    const history = all("SELECT at,previous,rating FROM mahjong_peak_deductions WHERE season=? AND person=? ORDER BY at DESC", season, person);
    return { now, dueAt: dueAt < cutoff && dueAt < season + seasonLength2 ? dueAt : null, completed: entry?.completed || 0, history };
  }
  function matchCost(room) {
    return one("SELECT coalesce(sum(previous-rating),0) cost FROM mahjong_peak_deductions WHERE room=?", room).cost;
  }
  return { align, sweep, personal, matchCost };
}

// server/peak-history.mjs
function peakHistory({ db, all, one, run }, entryRank2) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_peak_totals(
    season INTEGER, person TEXT, through INTEGER NOT NULL, recorded INTEGER NOT NULL,
    net INTEGER NOT NULL, highest INTEGER NOT NULL, PRIMARY KEY(season,person));
    CREATE INDEX IF NOT EXISTS mahjong_peak_high ON mahjong_peak_totals(person,highest);`);
  const save = (season, person, through, recorded, net, highest) => run(
    `INSERT INTO mahjong_peak_totals VALUES(?,?,?,?,?,?)
     ON CONFLICT(season,person) DO UPDATE SET through=excluded.through,recorded=excluded.recorded,
       net=excluded.net,highest=excluded.highest`,
    season,
    person,
    through,
    recorded,
    net,
    highest
  );
  const missing = all(`SELECT e.*,r.data AS snapshot FROM mahjong_peak_entries e
    LEFT JOIN mahjong_rooms r ON r.id=e.room
    LEFT JOIN mahjong_peak_totals t USING(season,person)
    WHERE e.played>coalesce(t.through,0)`);
  if (missing.length) {
    const hasFrames = one("SELECT 1 FROM sqlite_master WHERE type='table' AND name='mahjong_peak_frames'");
    const pending = new Map(missing.map((e) => [JSON.stringify([e.season, e.person]), /* @__PURE__ */ new Map()]));
    if (hasFrames) for (const f of db.prepare(`SELECT person,json_extract(frame,'$.peak.season') season,
        json_extract(frame,'$.peak.result') result FROM mahjong_peak_frames WHERE finished IS NOT NULL
        ORDER BY finished`).iterate()) {
      const result = JSON.parse(f.result);
      if (result) pending.get(JSON.stringify([f.season, f.person]))?.set(result.number, result);
    }
    for (const e of missing) {
      const prior = one("SELECT * FROM mahjong_peak_totals WHERE season=? AND person=?", e.season, e.person);
      const hands = pending.get(JSON.stringify([e.season, e.person]));
      const last = e.last && JSON.parse(e.last);
      if (last?.number === e.played) hands.set(last.number, last);
      const low = prior?.through ?? 0;
      let recorded = prior?.recorded ?? 0, net = prior?.net ?? 0, highest = Math.max(prior?.highest ?? -1, entryRank2(e).level);
      const room = e.snapshot && JSON.parse(e.snapshot), g = room?.game;
      const ended = g?.phase === "ended", rounds = ended ? g?.round : g?.round - 1;
      const total2 = ended ? g?.players?.[0]?.score : g?.openingScores?.[0];
      const useRoom = room?.peak?.season === e.season && room.peak.number === e.played + (ended ? 0 : 1) && rounds > 0 && rounds <= e.played - low && Number.isSafeInteger(total2);
      if (useRoom) {
        recorded += rounds;
        net += total2;
      }
      for (const [n, result] of hands) {
        if (!Number.isInteger(n) || n <= low || n > e.played) continue;
        if (n >= 10 && Number.isInteger(result.level)) highest = Math.max(highest, result.level);
        if (useRoom && n > e.played - rounds) continue;
        if (Number.isSafeInteger(result.score)) {
          recorded++;
          net += result.score;
        }
      }
      save(e.season, e.person, e.played, recorded, net, highest);
    }
  }
  return (row, score, level) => {
    run(`INSERT INTO mahjong_peak_totals VALUES(?,?,?,1,?,?)
      ON CONFLICT(season,person) DO UPDATE SET through=excluded.through,
        recorded=recorded+1,net=net+excluded.net,highest=MAX(highest,excluded.highest)
      WHERE excluded.through>through`, row.season, row.person, row.played + 1, score, level);
  };
}

// server/mahjong-peak.mjs
var import_peak_rank = __toESM(require_peak_rank(), 1);
var seasonLength = 28 * 864e5;
var dailySeason = 14 * 864e5;
var firstSeason = Date.UTC(2026, 11, 11, 16);
var qualify = 10;
var legacyOfficial = 20;
var listedMinimum = 4;
var prizeMinimum = 20;
var { names: tierNames, borders, protection } = import_peak_rank.default;
function seasonAt(now) {
  if (now >= launch) return launch + Math.floor((now - launch) / dailySeason) * dailySeason;
  return firstSeason + Math.floor((now - firstSeason) / seasonLength) * seasonLength;
}
function levelAt(rating) {
  return Math.max(0, borders.findLastIndex((floor) => rating >= floor));
}
function peakRank(rating, played, level = levelAt(rating)) {
  if (played < qualify) return { tier: "\u5B9A\u4F4D\u4E2D", level: -1, stars: 0, nextTier: "", remaining: 0 };
  const floor = borders[level], next = borders[level + 1];
  const stars = next ? Math.max(0, Math.min(4, Math.floor(5 * (rating - floor) / (next - floor)))) : 0;
  const demotion = level > 0 ? floor - protection : null;
  return {
    tier: tierNames[level],
    level,
    stars,
    nextTier: tierNames[level + 1] || "",
    remaining: next ? Math.max(0, next - rating) : 0,
    demotion,
    protected: level > 0 && rating < floor && rating >= demotion,
    pending: rating >= next || level > 0 && rating < demotion
  };
}
function settledLevel(rating, held) {
  return Math.max(levelAt(rating), Math.min(held, levelAt(rating + protection)));
}
var rankVersion = 3;
var king = tierNames.indexOf("\u738B\u8005");
function entryRank(row) {
  const last = row.last && JSON.parse(row.last);
  const held = row.idleLevel ?? last?.level ?? -1;
  const level = last?.rankVersion === rankVersion && last.number === row.played ? held : settledLevel(row.rating, held);
  return peakRank(row.rating, row.played, level);
}
function starChange(before, after) {
  return before.level < 0 ? 0 : (after.level - before.level) * 5 + after.stars - before.stars;
}
function rankedResult(hand, before, level) {
  const after = peakRank(hand.rating, hand.number, level);
  const result = { ...hand, ...after, rankVersion, starsEarned: starChange(before, after) };
  if (before.level !== after.level) {
    result.change = { kind: before.level < 0 ? "place" : after.level > before.level ? "up" : "down", from: before.tier };
  }
  return result;
}
function legacyLevel(rating) {
  return settledLevel(rating, [980, 1050, 1120, 1200, 1300].filter((floor) => rating >= floor).length);
}
function legacyResult(hand) {
  const { number, score, reference, delta, previous, rating } = hand;
  const before = peakRank(previous, number - 1, legacyLevel(previous));
  return rankedResult({ number, score, reference, delta, previous, rating, ...hand.bonus ? { bonus: hand.bonus } : {}, ...hand.scoringVersion ? { baseDelta: hand.baseDelta, scoringVersion: hand.scoringVersion } : {} }, before, settledLevel(rating, hand.level ?? -1));
}
function matchSummary(start, round, result) {
  const before = peakRank(start.rating, result.number - round, start.level ?? legacyLevel(start.rating));
  return {
    previous: start.rating,
    delta: result.rating - start.rating,
    previousTier: before.tier,
    starsEarned: starChange(before, result)
  };
}
function peakBaseDelta(gap, rating, played = 0, cap = 1040) {
  const factor = played < qualify ? 24 : 10;
  const performance = Math.tanh(gap / 80);
  const effective = played < qualify ? rating : Math.min(rating, cap);
  const expectation = Math.tanh((effective - 1e3) / 400);
  return Math.max(-factor, Math.min(factor, Math.round(factor * (performance - expectation))));
}
function protectPeakDelta(score, delta) {
  return score > 0 ? Math.max(1, delta) : score === 0 ? Math.max(0, delta) : delta;
}
function capFor(level) {
  return level < king ? 1e3 : 1040;
}
function prepareDeal(botVersion) {
  const ticket = randomUUID3(), secret = randomBytes3(32).toString("hex");
  const key = import_protocol2.default.derive(ticket, secret, [null, null, null, null]);
  const g = import_table4.default.newRound(null, import_match2.default.defaultMinDealerMa, { key });
  import_table4.default.exchangeAll(g, g.players.map((p, i) => exchangeBot(i === 0 ? classic : botVersion, p.hand)));
  for (let moves = 0; g.phase !== "ended"; moves++) {
    if (moves >= 600) throw Error("\u540C\u724C\u53C2\u8003\u672A\u5B8C\u6210");
    const seat = import_table4.default.actor(g);
    playBot(import_table4.default, g, seat, seat === 0 ? classic : botVersion);
  }
  return { ticket, secret, botVersion, reference: g.players[0].score };
}
if (workerData?.job === "985-peak-group") {
  parentPort.postMessage({ ticket: workerData.group[0].ticket, totals: referenceTotals(workerData.group, workerData.opponent) });
}
if (workerData?.job === "985-peak-deals") {
  parentPort.postMessage(Array.from({ length: 4 }, () => prepareDeal(workerData.version)));
}
var queues = /* @__PURE__ */ new Map();
function refill(queue, version) {
  if (!queue.pending) queue.pending = new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { job: "985-peak-deals", version }, execArgv: [] });
    worker.once("message", (deals) => {
      queue.stock.push(...deals);
      resolve();
    });
    worker.once("error", reject);
    worker.once("exit", (code) => reject(Error("\u53C2\u8003\u724C\u5C40\u51C6\u5907\u5931\u8D25 " + code)));
  }).finally(() => {
    queue.pending = null;
  });
  return queue.pending;
}
var queueTail = Promise.resolve();
function computeGroup(group, opponent) {
  const result = queueTail.then(() => new Promise((resolve, reject) => {
    const worker = new Worker(new URL(import.meta.url), { workerData: { job: "985-peak-group", group, opponent }, execArgv: [] });
    worker.once("message", resolve);
    worker.once("error", reject);
    worker.once("exit", (code) => reject(Error("\u540C\u724C\u53C2\u8003\u51C6\u5907\u5931\u8D25 " + code)));
  }));
  queueTail = result.catch(() => {
  });
  return result;
}
async function takePeakDeal(version = classic) {
  botName(version);
  if (!queues.has(version)) queues.set(version, { stock: [], pending: null });
  const queue = queues.get(version);
  while (!queue.stock.length) await refill(queue, version);
  const deal = queue.stock.pop();
  if (!queue.stock.length) refill(queue, version).catch(() => {
  });
  return deal;
}
function peakContest({ db, one, all, run, fail }) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_peak_entries(
    season INTEGER, person TEXT, name TEXT NOT NULL, played INTEGER NOT NULL DEFAULT 0,
    stars INTEGER NOT NULL DEFAULT 0, rating INTEGER NOT NULL DEFAULT 1000, best INTEGER NOT NULL DEFAULT 1000,
    room TEXT UNIQUE, last TEXT, PRIMARY KEY(season,person));
    CREATE INDEX IF NOT EXISTS mahjong_peak_ranking ON mahjong_peak_entries(season,rating DESC) WHERE played>=10;`);
  const activity = peakActivity({ db, one, all, run }, {
    official: legacyOfficial,
    seasonAt,
    seasonLength,
    cutoff: launch,
    afterLoss(row, rating) {
      const held = entryRank(row).level;
      return peakRank(rating, row.played, Math.min(held, levelAt(rating + protection)));
    }
  });
  const daily = dailyPeak({ db, one, run, fail, computeGroup });
  const challenge = peakChallenge({ db, one, all, run, fail, adjust(person, delta) {
    if (!delta) return;
    const row = one("SELECT * FROM mahjong_peak_entries WHERE season=? AND person=?", v3Season, person);
    const rating = row.rating + delta;
    const level = settledLevel(rating, entryRank(row).level);
    const rank = peakRank(rating, row.played, level);
    run(`UPDATE mahjong_peak_entries SET rating=?,best=MAX(best,?),idleLevel=?,stars=?
      WHERE season=? AND person=?`, rating, rating, rank.level, rank.stars, v3Season, person);
    run("UPDATE mahjong_peak_totals SET highest=MAX(highest,?) WHERE season=? AND person=?", rank.level, v3Season, person);
  } });
  const sweep = (now, ...args) => now < launch ? activity.sweep(now, ...args) : challenge.advance(now);
  const record = peakHistory({ db, one, all, run }, entryRank);
  function currentEntry(season, person) {
    return one(`SELECT e.*,json_extract(r.data,'$.peak.botVersion') AS opponentVersion,
      CASE WHEN json_extract(r.data,'$.roundLimit')=4
      THEN (json_extract(r.data,'$.game.round')-(json_extract(r.data,'$.game.phase')!='ended'))%4 ELSE 0 END AS completed,
      COALESCE(json_extract(r.data,'$.game.phase')!='ended'
      OR json_extract(r.data,'$.game.round')<json_extract(r.data,'$.roundLimit'),0) AS active
      FROM mahjong_peak_entries e LEFT JOIN mahjong_rooms r ON r.id=e.room
      WHERE e.season=? AND e.person=?`, season, person);
  }
  function board2(me, now, version) {
    if (isV3(now) && version !== 3) fail("\u65B0\u8D5B\u5B63\u5DF2\u5F00\u59CB\uFF0C\u8BF7\u66F4\u65B0\u5C0F\u7A0B\u5E8F\u540E\u67E5\u770B\u699C\u5355", 409);
    sweep(now, true);
    const season = seasonAt(now);
    const entry = currentEntry(season, me.id);
    const next = isV3(season) ? challenge.standings(me.id, now) : null;
    const limit = next ? 16 : 64;
    const official = now >= launch ? listedMinimum : legacyOfficial;
    const listed = all(`WITH history AS (
      SELECT person,MAX(highest) highest,MAX(through>recorded) partial
      FROM mahjong_peak_totals GROUP BY person
    ) SELECT e.person,e.name,e.rating,e.played,e.last,e.idleLevel,e.person=? AS mine,t.recorded,t.net,h.highest,h.partial,
        rank() OVER (ORDER BY e.rating DESC) AS rank
      FROM mahjong_peak_entries e
      LEFT JOIN mahjong_peak_totals t ON t.season=e.season AND t.person=e.person
      LEFT JOIN history h ON h.person=e.person
      WHERE e.season=? AND e.played>=? ORDER BY e.rating DESC,e.name,e.person`, me.id, season, official);
    const rank = listed.find((row) => row.mine)?.rank || null;
    const mine = entry || { played: 0, rating: 1e3, best: 1e3, stars: 0 };
    const above = listed.filter((row) => row.rating > mine.rating);
    const provisionalRank = now < launch && !rank && mine.played >= qualify ? above.length + 1 : null;
    const last = entry?.last && JSON.parse(entry.last);
    const personal = one(`SELECT MAX(highest) highest,MAX(through>recorded) partial,
      MAX(CASE WHEN season=? THEN net END) net,MAX(CASE WHEN season=? THEN recorded END) recorded
      FROM mahjong_peak_totals WHERE person=?`, season, season, me.id);
    function stats(row, history) {
      const current = entryRank(row);
      const recorded = history.recorded ?? 0;
      const high = Math.max(history.highest ?? -1, current.level);
      const player = next?.people.get(row.person ?? me.id);
      const eligibility = next ? { completed: player?.completed ?? 0, prizeEligible: player?.completed >= 5, intents: player?.intents ?? 0 } : now >= launch ? { prizeEligible: row.played >= prizeMinimum } : {};
      return {
        ...current,
        ...eligibility,
        highestTier: tierNames[high] || "",
        partialHistory: !!history.partial || recorded < row.played,
        recorded,
        net: recorded || !row.played ? history.net ?? 0 : null
      };
    }
    const day3 = dayAt(now);
    const today = now >= launch ? daily.progress(day3, me.id) : 0;
    const previousDaily = season > launch;
    const previousV3 = season === v3Season + dailySeason;
    const previousPrize = previousDaily && !previousV3;
    const previous = now < launch ? [] : all(
      `SELECT person,name,rating,played,person=? AS mine,
      rank() OVER (ORDER BY rating DESC) AS rank
      FROM mahjong_peak_entries WHERE season=? AND played>=? ORDER BY rating DESC,name,person`,
      me.id,
      previousDaily ? season - dailySeason : firstSeason,
      previousDaily ? listedMinimum : legacyOfficial
    );
    let winningScore = null;
    const past = previous.map(({ person, ...row }) => {
      if (!previousV3) return { ...row, prizeEligible: previousPrize && row.played >= prizeMinimum };
      const completed = challenge.completed(person), prizeEligible = completed >= 5;
      if (prizeEligible) winningScore ??= row.rating;
      return { ...row, completed, prizeEligible, champion: prizeEligible && row.rating === winningScore };
    });
    const details = now >= launch ? {
      day: day3,
      today,
      limit,
      ...next ? {} : { prize: 288, prizeMinimum },
      transitionDay: day3 === launch,
      weightPercent: next || today >= limit ? null : dailyWeight(day3, today),
      opponent: today >= limit ? null : botName(entry?.active ? entry.opponentVersion ?? classic : dailyOpponent(today, day3)),
      previous: past,
      previousPrize,
      ...next ? { v3: next.v3 } : {},
      ...previousV3 ? { previousV3, previousChallenge: challenge.record(me.id) } : {}
    } : {};
    return {
      ...details,
      season,
      endsAt: now >= launch ? season + dailySeason : Math.min(launch, season + seasonLength),
      qualify,
      official,
      protection,
      rows: listed.map((row) => ({
        name: row.name,
        rating: row.rating,
        played: row.played,
        mine: row.mine,
        rank: row.rank,
        ...stats(row, row)
      })),
      active: !!entry?.active,
      activity: now >= launch ? { now, dueAt: null, history: [] } : activity.personal(season, me.id, entry, now),
      mine: {
        ...stats(mine, personal),
        played: mine.played,
        rating: mine.rating,
        best: mine.best,
        rank,
        provisionalRank,
        gap: (rank || provisionalRank) && above.length ? above.at(-1).rating - mine.rating : 0
      },
      thresholds: tierNames.slice(1).map((tier, i) => ({ tier, rating: borders[i + 1] })),
      last: last ? last.rankVersion >= 2 ? last : legacyResult(last) : null
    };
  }
  function enter(me, body, now, deal, create) {
    sweep(now);
    const season = seasonAt(now);
    if (body.season !== season) fail("\u8D5B\u5B63\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const entry = currentEntry(season, me.id);
    if (body.played !== (entry?.played || 0)) fail("\u5355\u6392\u8FDB\u5EA6\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    if (now >= launch) {
      if (isV3(season) && body.rulesVersion !== 3) fail("\u8D5B\u5236\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u66F4\u65B0\u5C0F\u7A0B\u5E8F\u540E\u518D\u5F00\u5C40", 409);
      if (body.roundLimit !== 4) fail("\u5DC5\u5CF0\u5355\u6392\u6BCF\u573A\u56DB\u5C40\uFF0C\u8BF7\u66F4\u65B0\u5C0F\u7A0B\u5E8F", 409);
      if (body.day == null) fail("\u5DF2\u6539\u4E3A\u540C\u724C\u8D5B\uFF0C\u8BF7\u66F4\u65B0\u5C0F\u7A0B\u5E8F\u540E\u518D\u5F00\u5C40", 409);
      if (body.day !== dayAt(now)) fail("\u4ECA\u65E5\u724C\u7EC4\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    }
    if (entry?.active) {
      if (now >= launch) daily.prepare(dayAt(now), me.id, daily.progress(dayAt(now), me.id), entry.opponentVersion ?? classic, true);
      return entry.room;
    }
    const { tier, level, stars, nextTier } = entryRank(entry || { rating: 1e3, played: 0 });
    let botVersion = versionFor(tier);
    let dailyInfo = {};
    if (now >= launch) {
      const day3 = dayAt(now), today = daily.progress(day3, me.id);
      const limit = isV3(season) ? 16 : 64;
      if (today >= limit) fail("\u4ECA\u65E5\u5DF2\u6253\u6EE1 " + limit + " \u5C40\uFF0C\u660E\u5929\u518D\u6765", 409);
      if (today % 4 !== 0) fail("\u672A\u5B8C\u573A\u8BB0\u5F55\u7F3A\u5931\uFF0C\u8BF7\u8054\u7CFB\u7BA1\u7406\u5458", 409);
      botVersion = dailyOpponent(today, day3);
      deal = daily.prepare(day3, me.id, today, botVersion);
      dailyInfo = { day: day3, today, endsAt: day3 + 864e5 };
    }
    if (!deal) return { preparePeak: botVersion };
    if (deal.botVersion !== botVersion) fail("\u6BB5\u4F4D\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const id = randomUUID3();
    if (isV3(season)) Object.assign(dailyInfo, challenge.open(dailyInfo.day, me.id, dailyInfo.today, id));
    if (entry?.room) run("DELETE FROM mahjong_rooms WHERE id=?", entry.room);
    run(`INSERT INTO mahjong_peak_entries(season,person,name,room) VALUES(?,?,?,?)
      ON CONFLICT(season,person) DO UPDATE SET name=excluded.name,room=excluded.room`, season, me.id, me.name, id);
    create(
      id,
      { season, endsAt: season + seasonLength, ...dailyInfo, number: body.played + 1, tier, botVersion, stars: nextTier ? stars : null, rankVersion },
      deal,
      { rating: entry?.rating ?? 1e3, level }
    );
    return id;
  }
  function settle(id, r, now) {
    if (now != null) sweep(now, false, id);
    if (r.peak.duel) return challenge.duels.settle(id, r, now);
    const row = one("SELECT * FROM mahjong_peak_entries WHERE room=?", id);
    if (!row || row.played !== r.peak.number - 1) fail("\u5355\u6392\u7ED3\u7B97\u8FDB\u5EA6\u5DF2\u66F4\u65B0", 409);
    const score = r.game.players[0].score - r.game.openingScores[0], reference = r.peakReference;
    const before = entryRank(row);
    const modern = row.season >= launch;
    const comparison = modern ? daily.finish(row.person, r, now) : null;
    const baseDelta = modern ? 0 : peakBaseDelta(score - reference, row.rating, row.played, capFor(before.level));
    const delta = modern ? comparison?.delta ?? 0 : protectPeakDelta(score, baseDelta);
    const complete = r.peakStart && r.roundLimit === 4 && r.game.round === 4;
    const cost2 = !modern && complete ? activity.matchCost(id) : 0;
    let bonus = 0;
    if (!modern && complete && row.played >= qualify && before.level < king && r.game.players[0].score > 0) {
      const subtotal = row.rating + delta - r.peakStart.rating + cost2;
      bonus = 4 + Math.max(0, -subtotal);
    }
    const rating = row.rating + delta + bonus;
    const level = before.level < 0 || r.game.round === r.roundLimit ? settledLevel(rating, before.level) : before.level;
    if (isV3(row.season) && comparison) challenge.finish(id, r, comparison);
    const detail = isV3(row.season) ? { scoringVersion: 6, complete } : modern ? {
      scoringVersion: r.peak.day >= weightsStart ? 5 : 4,
      complete,
      ...comparison ? { wins: comparison.wins } : {},
      ...comparison?.weightPercent ? { weightPercent: comparison.weightPercent, rawDelta: comparison.rawDelta } : {}
    } : { reference, baseDelta, scoringVersion: 3, ...bonus ? { bonus } : {} };
    const result = rankedResult({ number: r.peak.number, score, delta, previous: row.rating, rating, ...detail }, before, level);
    run(
      `UPDATE mahjong_peak_entries SET idleLevel=NULL,played=played+1,stars=?,rating=?,best=MAX(best,?),last=? WHERE room=?`,
      result.stars,
      rating,
      rating,
      JSON.stringify(result),
      id
    );
    record(row, score, result.level);
    if (!modern && now != null && result.number >= legacyOfficial)
      activity.align(row.season, now, r.roundLimit === 4 && r.game.round === 4 ? row.person : null);
    r.peak.rankVersion = rankVersion;
    r.peak.result = result;
    r.peak.tier = result.tier;
    r.peak.stars = result.nextTier ? result.stars : null;
    if (r.peakStart && r.game.round === r.roundLimit) {
      r.peak.summary = matchSummary(r.peakStart, r.game.round, result);
      if (comparison) Object.assign(r.peak.summary, comparison);
      if (bonus) r.peak.summary.bonus = bonus;
      if (cost2) r.peak.summary.idlePenalty = cost2;
    }
  }
  function roomRank(id) {
    return entryRank(one("SELECT rating,played,last,idleLevel FROM mahjong_peak_entries WHERE room=?", id));
  }
  function nextVersion(id, event) {
    return versionFor(event.rankVersion === rankVersion ? event.tier : roomRank(id).tier);
  }
  function view(id, room) {
    const event = room.peak;
    if (!event || event.duel || event.rankVersion === rankVersion && event.stars !== void 0) return event;
    if (event.rankVersion >= 2 && event.result) {
      return event.stars !== void 0 ? event : { ...event, stars: event.result.nextTier ? event.result.stars : null };
    }
    if (event.result) {
      const result = legacyResult(event.result);
      return { ...event, tier: result.tier, stars: result.nextTier ? result.stars : null, result, summary: event.summary && { ...event.summary, ...matchSummary(room.peakStart, room.game.round, result) } };
    }
    const { tier, stars, nextTier } = roomRank(id);
    return { ...event, tier, stars: nextTier ? stars : null };
  }
  function expire(now) {
    challenge.advance(now);
    const season = seasonAt(now);
    if (now >= launch) {
      const day3 = dayAt(now);
      const expired = all(`SELECT e.room FROM mahjong_peak_entries e JOIN mahjong_rooms r ON e.room=r.id
        WHERE e.season=? AND r.updated<=? AND COALESCE(json_extract(r.data,'$.peak.day'),0)<?`, season, day3, day3);
      for (const { room } of expired) {
        run("UPDATE mahjong_peak_entries SET room=NULL WHERE room=?", room);
        run("DELETE FROM mahjong_rooms WHERE id=?", room);
      }
    }
    if (!one("SELECT 1 FROM mahjong_peak_entries WHERE season<? AND room IS NOT NULL LIMIT 1", season)) return;
    run("DELETE FROM mahjong_rooms WHERE id IN (SELECT room FROM mahjong_peak_entries WHERE season<?)", season);
    run("UPDATE mahjong_peak_entries SET room=NULL WHERE season<? AND room IS NOT NULL", season);
  }
  return { board: board2, enter, settle, expire, view, nextVersion, sweep, daily, challenge };
}

// server/mahjong-king.mjs
import { randomBytes as randomBytes5, randomUUID as randomUUID5 } from "node:crypto";
import { gzipSync as gzipSync2, gunzipSync as gunzipSync2 } from "node:zlib";

// server/mahjong-weekend.mjs
import { randomBytes as randomBytes4, randomInt as randomInt3, randomUUID as randomUUID4 } from "node:crypto";
var hour = 36e5;
var week = 168 * hour;
var endsAtFor = (event) => event === Date.UTC(2026, 11, 25, 10) ? Date.UTC(2026, 11, 27, 10) : event + 54 * hour;
var firstFriday = Date.UTC(1970, 0, 2, 10);
var selectedWeekends = /* @__PURE__ */ new Map([
  [Date.UTC(2026, 11, 18, 10), 64],
  [Date.UTC(2026, 11, 25, 10), 72]
]);
var roundsFor = (startsAt) => selectedWeekends.get(startsAt) ?? 48;
var timedFrom = Date.UTC(2026, 11, 18, 10);
var privateRecordsFrom = Date.UTC(2026, 11, 18, 10);
var deductions = [0, 0, 1, 2, 4];
var finishBonuses = [20, 16, 12];
function privateWeekendRecords(event) {
  return !!event?.king || event?.startsAt >= privateRecordsFrom;
}
function finishBonus(startsAt, place) {
  if (startsAt < timedFrom || !place) return 0;
  return finishBonuses[place - 1] ?? 0;
}
function resetWeekendTimer(event) {
  if (!event || event.king || event.startsAt < timedFrom) return;
  event.timeouts = 0;
  event.penalty = 0;
  delete event.net;
}
function recordWeekendTimeout(event) {
  event.penalty += deductions[event.timeouts] ?? 6;
  event.timeouts++;
}
function period(now) {
  const startsAt = now - (now - firstFriday) % week;
  const endsAt = endsAtFor(startsAt);
  return { startsAt, endsAt, open: now < endsAt };
}
function closedThrough(now) {
  const { startsAt, open } = period(now);
  return open ? startsAt - week : startsAt;
}
function sequence(total2) {
  const order2 = Array.from({ length: total2 }, (_, i) => i);
  for (let i = order2.length - 1; i > 0; i--) {
    const j = randomInt3(i + 1);
    const tmp = order2[j];
    order2[j] = order2[i];
    order2[i] = tmp;
  }
  return JSON.stringify(order2);
}
function weekendContest({ db, one, all, run, fail }) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_weekend_deals(
    event INTEGER PRIMARY KEY, deals TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS mahjong_weekend_entries(
    event INTEGER NOT NULL, person TEXT NOT NULL, name TEXT NOT NULL, sequence TEXT NOT NULL,
    room TEXT UNIQUE, target INTEGER NOT NULL DEFAULT 0, played INTEGER NOT NULL DEFAULT 0,
    score INTEGER NOT NULL DEFAULT 0, finish_order INTEGER, PRIMARY KEY(event,person));
    CREATE INDEX IF NOT EXISTS mahjong_weekend_active ON mahjong_weekend_entries(event) WHERE room IS NOT NULL;
    CREATE TABLE IF NOT EXISTS mahjong_weekend_records(
    event INTEGER NOT NULL, person TEXT NOT NULL, played INTEGER NOT NULL,
    finished INTEGER NOT NULL, timeouts INTEGER NOT NULL, penalty INTEGER NOT NULL,
    bonus INTEGER NOT NULL, net INTEGER NOT NULL, game TEXT NOT NULL,
    PRIMARY KEY(event,person,played)) WITHOUT ROWID`);
  if (!all("PRAGMA table_info(mahjong_weekend_entries)").some((column) => column.name === "penalty")) {
    db.exec("ALTER TABLE mahjong_weekend_entries ADD COLUMN penalty INTEGER NOT NULL DEFAULT 0");
  }
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_weekend_stars(
    event INTEGER PRIMARY KEY, person TEXT, played INTEGER, score INTEGER, presented INTEGER);
    CREATE INDEX IF NOT EXISTS mahjong_stars_person ON mahjong_weekend_stars(person,presented)`);
  function startStars(room, now) {
    delete room.ceremony;
    const full = room.people.every(Boolean);
    if (full) {
      const closed = all(`SELECT DISTINCT event FROM mahjong_weekend_entries
        WHERE event<=? AND event NOT IN (SELECT event FROM mahjong_weekend_stars)`, closedThrough(now));
      for (const { event } of closed) {
        const winner = one(`SELECT person,played,score FROM mahjong_weekend_entries
          WHERE event=? AND played=? ORDER BY score DESC,finish_order IS NULL,finish_order,rowid LIMIT 1`, event, roundsFor(event));
        run(
          "INSERT INTO mahjong_weekend_stars(event,person,played,score) VALUES(?,?,?,?)",
          event,
          winner?.person ?? null,
          winner?.played ?? null,
          winner?.score ?? null
        );
      }
    }
    const awards2 = [];
    room.people.forEach((person, seat) => {
      if (!person) return;
      const wins = all(`SELECT played,score,presented FROM mahjong_weekend_stars
        WHERE person=? ORDER BY event DESC`, person.id);
      const pending = wins.filter((w) => w.presented === null);
      person.stars = wins.length - pending.length;
      if (!full || !pending.length) return;
      const { played, score } = pending[0];
      person.stars = wins.length;
      awards2.push({ seat, played, score, stars: wins.length, added: pending.length });
      run("UPDATE mahjong_weekend_stars SET presented=? WHERE person=? AND presented IS NULL", now, person.id);
    });
    if (awards2.length) room.ceremony = { at: now, awards: awards2 };
  }
  function standings(me, now) {
    const { startsAt, endsAt, open } = period(now);
    const total2 = roundsFor(startsAt);
    const entries = all(`SELECT name,score,penalty,finish_order,played,target,person=? AS mine FROM mahjong_weekend_entries
      WHERE event=? ORDER BY (played=? OR ?) DESC,score DESC,finish_order IS NULL,finish_order,rowid`, me.id, startsAt, total2, Number(open));
    const self = entries.find((e) => e.mine);
    const rows = entries.map(({ name, score, penalty, finish_order, played, mine }, i) => {
      const technical = finishBonus(startsAt, finish_order) - penalty;
      const ranked = open || played === total2;
      return { position: i, name, score, penalty, technical, played, mine: !!mine, rank: ranked ? i + 1 : null, champion: !open && ranked && i === 0 };
    });
    return {
      startsAt,
      endsAt,
      open,
      total: total2,
      preselected: selectedWeekends.has(startsAt),
      timed: startsAt >= timedFrom,
      rows,
      played: self?.played || 0,
      target: self?.target || 0
    };
  }
  function enter(me, body, now, create) {
    const { startsAt, endsAt, open } = period(now);
    if (!open || body.startsAt !== startsAt) fail("\u672C\u671F\u5468\u672B\u8D5B\u672A\u5F00\u653E\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const total2 = roundsFor(startsAt);
    const entry = one("SELECT * FROM mahjong_weekend_entries WHERE event=? AND person=?", startsAt, me.id);
    const played = entry?.played || 0;
    if (entry && played < entry.target) return entry.room;
    if (played === total2) fail("\u672C\u671F\u5DF2\u5B8C\u8D5B", 409);
    if (played !== body.played) fail("\u6BD4\u8D5B\u8FDB\u5EA6\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u5237\u65B0\u699C\u5355", 409);
    const size = body.roundLimit;
    if (![8, 16].includes(size) || played + size > total2) fail("\u8BF7\u9009\u62E9\u6709\u6548\u7684\u6BD4\u8D5B\u5C40\u6570");
    const pack = one("SELECT json_array_length(deals) AS count FROM mahjong_weekend_deals WHERE event=?", startsAt);
    if (!pack && !selectedWeekends.has(startsAt)) {
      const deals = Array.from({ length: total2 }, () => ({ ticket: randomUUID4(), secret: randomBytes4(32).toString("hex") }));
      run("INSERT INTO mahjong_weekend_deals VALUES(?,?)", startsAt, JSON.stringify(deals));
    } else if (pack?.count !== total2) fail("\u672C\u671F\u6BD4\u8D5B\u7528\u724C\u5C1A\u672A\u5C31\u7EEA", 503);
    const id = randomUUID4();
    if (entry) {
      run("DELETE FROM mahjong_rooms WHERE id=?", entry.room);
      run(
        "UPDATE mahjong_weekend_entries SET room=?,target=? WHERE event=? AND person=?",
        id,
        played + size,
        startsAt,
        me.id
      );
    } else {
      run(`INSERT INTO mahjong_weekend_entries(event,person,name,sequence,room,target)
        VALUES(?,?,?,?,?,?)`, startsAt, me.id, me.name, sequence(total2), id, size);
    }
    create(id, { startsAt, endsAt, total: total2, offset: played }, size);
    return id;
  }
  function deal(id, index) {
    const row = one(`SELECT sequence,deals FROM mahjong_weekend_entries
      JOIN mahjong_weekend_deals USING(event) WHERE room=? AND played=? AND played<target`, id, index);
    if (!row) fail("\u6BD4\u8D5B\u8FDB\u5EA6\u5DF2\u66F4\u65B0", 409);
    return JSON.parse(row.deals)[JSON.parse(row.sequence)[index]];
  }
  function settle(id, room, now) {
    const g = room.game;
    const played = room.weekend.offset + g.round;
    if (now >= room.weekend.endsAt) fail("\u672C\u671F\u5468\u672B\u8D5B\u5DF2\u7ED3\u675F", 409);
    const total2 = roundsFor(room.weekend.startsAt);
    const finishOrder = played === total2 ? one(`SELECT COUNT(*)+1 AS place FROM mahjong_weekend_entries
      WHERE event=? AND played=?`, room.weekend.startsAt, total2).place : null;
    const bonus = finishBonus(room.weekend.startsAt, finishOrder);
    const penalty = room.weekend.penalty ?? 0;
    const delta = g.players[0].score - g.openingScores[0] - penalty + bonus;
    if (room.weekend.timeouts != null) {
      room.weekend.net = delta;
      if (finishOrder) {
        room.weekend.finishOrder = finishOrder;
        room.weekend.bonus = bonus;
      }
    }
    const result = run(`UPDATE mahjong_weekend_entries SET played=?,score=score+?,penalty=penalty+?,finish_order=?
      WHERE room=? AND played=? AND played<target`, played, delta, penalty, finishOrder, id, played - 1);
    if (!result.changes) fail("\u672C\u5C40\u5DF2\u7ED3\u7B97", 409);
    if (privateWeekendRecords(room.weekend)) {
      run(
        `INSERT INTO mahjong_weekend_records
        (event,person,played,finished,timeouts,penalty,bonus,net,game)
        VALUES(?,?,?,?,?,?,?,?,?)`,
        room.weekend.startsAt,
        room.people[0].id,
        played,
        now,
        room.weekend.timeouts,
        penalty,
        bonus,
        delta,
        JSON.stringify(g)
      );
    }
  }
  function history(me, now) {
    const rows = all(`SELECT r.event,r.played AS round,e.score FROM mahjong_weekend_records r
      JOIN mahjong_weekend_entries e USING(event,person)
      WHERE r.person=? AND r.event<=? ORDER BY r.event DESC,r.played`, me.id, closedThrough(now));
    const items = [];
    for (const { event, round, score } of rows) {
      if (items.at(-1)?.event !== event) items.push({ event, score, rounds: [] });
      items.at(-1).rounds.push(round);
    }
    return { items };
  }
  function recording(me, { event, round }, now) {
    if (!Number.isSafeInteger(event) || !Number.isInteger(round) || round < 1 || round > roundsFor(event)) fail("\u8BF7\u9009\u62E9\u8D5B\u4E8B\u548C\u5C40\u6570");
    if (now < endsAtFor(event)) fail("\u672C\u671F\u6311\u6218\u8D5B\u7ED3\u675F\u540E\u624D\u80FD\u56DE\u653E", 403);
    const row = one(`SELECT r.game,e.name FROM mahjong_weekend_records r
      JOIN mahjong_weekend_entries e USING(event,person)
      WHERE r.person=? AND r.event=? AND r.played=?`, me.id, event, round);
    if (!row) fail("\u56DE\u653E\u4E0D\u5B58\u5728", 404);
    return row;
  }
  function expire(now) {
    const cutoff = closedThrough(now);
    if (!one("SELECT 1 FROM mahjong_weekend_entries WHERE event<=? AND room IS NOT NULL LIMIT 1", cutoff)) return;
    run(`DELETE FROM mahjong_rooms WHERE number IS NULL AND id IN
      (SELECT room FROM mahjong_weekend_entries WHERE event<=? AND room IS NOT NULL)`, cutoff);
    run("UPDATE mahjong_weekend_entries SET room=NULL WHERE event<=? AND room IS NOT NULL", cutoff);
  }
  return { standings, enter, deal, settle, expire, startStars, history, recording };
}

// server/mahjong-king.mjs
var total = 64;
var freeze = 48;
var capacity = 8;
var duration = 48 * 36e5;
var prizes = [200, 125, 75];
var order = "score DESC,wins DESC,fires,finish,slot";
function kingContest({ db, one, all, run, fail }) {
  db.exec(`CREATE TABLE IF NOT EXISTS king_cups(
    event INTEGER PRIMARY KEY, starts INTEGER, ends INTEGER, closed INTEGER, cleaned INTEGER, deals TEXT);
    CREATE UNIQUE INDEX IF NOT EXISTS king_waiting ON king_cups((1)) WHERE starts IS NULL;
    CREATE INDEX IF NOT EXISTS king_deadlines ON king_cups(ends) WHERE cleaned IS NULL;
    INSERT OR IGNORE INTO king_cups(event) VALUES(1);
    CREATE TABLE IF NOT EXISTS king_entries(
      event INTEGER NOT NULL,person TEXT NOT NULL,slot INTEGER NOT NULL CHECK(slot BETWEEN 1 AND 8),
      name TEXT NOT NULL,sequence TEXT NOT NULL,room TEXT UNIQUE,target INTEGER NOT NULL DEFAULT 0,
      played INTEGER NOT NULL DEFAULT 0,score INTEGER NOT NULL DEFAULT 0,wins INTEGER NOT NULL DEFAULT 0,
      fires INTEGER NOT NULL DEFAULT 0,shown INTEGER DEFAULT 0,shownWins INTEGER DEFAULT 0,shownFires INTEGER DEFAULT 0,
      finish INTEGER,place INTEGER,presented INTEGER,PRIMARY KEY(event,person),UNIQUE(event,slot));
    CREATE INDEX IF NOT EXISTS king_person ON king_entries(person,event);
    CREATE TABLE IF NOT EXISTS king_moves(room TEXT,version INTEGER,frame TEXT,PRIMARY KEY(room,version)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS king_hands(event INTEGER,slot INTEGER,round INTEGER,frames BLOB,
      PRIMARY KEY(event,slot,round)) WITHOUT ROWID;`);
  function get(event) {
    if (!Number.isSafeInteger(event)) fail("\u8BF7\u9009\u62E9\u5C4A\u6B21");
    const cup = one("SELECT event,starts,ends,closed FROM king_cups WHERE event=?", event);
    if (!cup) fail("\u6CA1\u6709\u627E\u5230\u8FD9\u4E00\u5C4A", 404);
    return cup;
  }
  function close(event, now) {
    if (!run("UPDATE king_cups SET closed=min(ends,?),deals=NULL WHERE event=? AND closed IS NULL AND starts IS NOT NULL", now, event).changes) return;
    const finishers = all("SELECT slot FROM king_entries WHERE event=? AND played=64 ORDER BY " + order, event);
    finishers.forEach(({ slot }, i) => run("UPDATE king_entries SET place=? WHERE event=? AND slot=?", i + 1, event, slot));
  }
  const due = db.prepare("SELECT event,closed FROM king_cups WHERE cleaned IS NULL AND ends<=?");
  function expire(now) {
    for (const { event, closed } of due.all(now)) {
      if (closed == null) close(event, now);
      run("DELETE FROM king_moves WHERE room IN (SELECT room FROM king_entries WHERE event=?)", event);
      run("DELETE FROM mahjong_rooms WHERE number IS NULL AND id IN (SELECT room FROM king_entries WHERE event=?)", event);
      run("UPDATE king_entries SET room=NULL WHERE event=?", event);
      run("UPDATE king_cups SET cleaned=? WHERE event=?", now, event);
    }
  }
  function signup(me, event, now, join) {
    const cup = get(event);
    if (cup.starts != null) fail("\u672C\u5C4A\u5DF2\u5F00\u8D5B\uFF0C\u8BF7\u67E5\u770B\u6700\u65B0\u62A5\u540D", 409);
    if (!join) run("DELETE FROM king_entries WHERE event=? AND person=?", event, me.id);
    else if (!one("SELECT 1 FROM king_entries WHERE event=? AND person=?", event, me.id)) {
      const taken = all("SELECT slot FROM king_entries WHERE event=?", event).map((x) => x.slot);
      const slot = Array.from({ length: capacity }, (_, i) => i + 1).find((i) => !taken.includes(i));
      if (!slot) fail("\u672C\u5C4A\u5DF2\u6EE1", 409);
      run("INSERT INTO king_entries(event,person,slot,name,sequence) VALUES(?,?,?,?,?)", event, me.id, slot, me.name, sequence(total));
      if (taken.length === capacity - 1) {
        const existing = one("SELECT deals FROM king_cups WHERE event=?", event).deals;
        if (existing == null) {
          const deals = Array.from({ length: total }, () => ({ ticket: randomUUID5(), secret: randomBytes5(32).toString("hex") }));
          run("UPDATE king_cups SET deals=? WHERE event=? AND deals IS NULL", JSON.stringify(deals), event);
        } else {
          let pack;
          try {
            pack = JSON.parse(existing);
          } catch {
            fail("\u672C\u5C4A\u724C\u7EC4\u683C\u5F0F\u5F02\u5E38", 503);
          }
          if (!Array.isArray(pack) || pack.length !== total || !pack.every((d) => typeof d?.ticket === "string" && d.ticket && typeof d.secret === "string" && /^[0-9a-f]{64}$/.test(d.secret)) || new Set(pack.map((d) => d.ticket)).size !== total || new Set(pack.map((d) => d.secret)).size !== total)
            fail("\u672C\u5C4A\u724C\u7EC4\u4E0D\u5B8C\u6574\uFF0C\u8BF7\u7A0D\u540E\u91CD\u8BD5", 503);
        }
        run("UPDATE king_cups SET starts=?,ends=? WHERE event=? AND starts IS NULL", now, now + duration, event);
        run("INSERT INTO king_cups(event) VALUES(?)", event + 1);
      }
    }
    return board2(me, event, now);
  }
  function board2(me, event, now) {
    const waiting = one("SELECT event FROM king_cups WHERE starts IS NULL").event;
    const active = all(`SELECT e.event,played FROM king_entries e JOIN king_cups USING(event)
      WHERE e.person=? AND closed IS NULL AND starts IS NOT NULL ORDER BY e.event`, me.id);
    const cup = get(event ?? active.find((x) => x.played < total)?.event ?? active[0]?.event ?? waiting);
    event = cup.event;
    if (cup.starts != null && cup.closed == null && !one("SELECT 1 FROM king_entries WHERE event=? AND played<64", event)) {
      close(event, now);
      cup.closed = now;
    }
    const state = cup.closed != null ? "closed" : cup.starts != null ? "playing" : "waiting";
    const closed = state === "closed";
    const data = all(`SELECT slot,name,avatar,played,score,wins,fires,shown,shownWins,shownFires,place,target,e.person=? AS mine
      FROM king_entries e LEFT JOIN player_profiles p USING(person) WHERE event=? ORDER BY slot`, me.id, event);
    const self = data.find((x) => x.mine);
    const mine = self ? { played: self.played, score: self.score, target: self.target, rank: self.place } : null;
    const rows = data.map((r) => ({
      slot: r.slot,
      name: r.name,
      avatar: r.avatar || "",
      mine: !!r.mine,
      played: closed ? r.played : Math.min(freeze, r.played),
      score: closed ? r.score : r.shown,
      wins: closed ? r.wins : r.shownWins,
      fires: closed ? r.fires : r.shownFires,
      rank: closed ? r.place : null,
      prize: closed ? prizes[r.place - 1] || 0 : 0
    }));
    if (closed) rows.sort((a, b) => (a.rank ?? 99) - (b.rank ?? 99) || b.played - a.played);
    if (state === "playing") {
      rows.sort((a, b) => b.score - a.score || b.wins - a.wins || a.fires - b.fires || a.slot - b.slot);
      rows.forEach((r, i) => r.rank = i + 1);
    }
    const stats = statistics(me);
    return {
      event,
      state,
      waiting,
      active,
      rows,
      mine,
      now,
      startsAt: cup.starts,
      endsAt: cup.ends,
      closedAt: cup.closed,
      stats,
      prizes,
      fee: 50,
      total,
      freeze,
      capacity
    };
  }
  function statistics(me) {
    return one(`SELECT count(*) AS games,count(*) FILTER(WHERE place=1) AS crowns,
      count(*) FILTER(WHERE place=2) AS silver,count(*) FILTER(WHERE place=3) AS bronze,min(place) AS best
      FROM king_entries JOIN king_cups USING(event) WHERE person=? AND closed IS NOT NULL`, me.id);
  }
  function enter(me, body, now, create) {
    const { event, starts, ends: ends2, closed } = get(body.event);
    if (starts == null) fail("\u672C\u5C4A\u672A\u5F00\u8D5B", 409);
    if (closed != null || now >= ends2) fail("\u672C\u5C4A\u5DF2\u7ED3\u675F", 409);
    const e = one("SELECT played,target,room,slot FROM king_entries WHERE event=? AND person=?", event, me.id);
    if (!e) fail("\u4F60\u672A\u62A5\u540D\u672C\u5C4A", 403);
    if (e.played < e.target) return e.room;
    if (e.played === total) fail("\u4F60\u5DF2\u5B8C\u8D5B", 409);
    if (body.played !== e.played) fail("\u6BD4\u8D5B\u8FDB\u5EA6\u5DF2\u66F4\u65B0", 409);
    const size = body.roundLimit;
    if (![8, 16].includes(size) || size + e.played > total) fail("\u8BF7\u9009\u62E9\u6709\u6548\u7684\u6BD4\u8D5B\u5C40\u6570");
    const id = randomUUID5();
    if (e.room) run("DELETE FROM mahjong_rooms WHERE id=? AND number IS NULL", e.room);
    run("UPDATE king_entries SET room=?,target=? WHERE event=? AND person=?", id, e.played + size, event, me.id);
    create(id, { king: event, slot: e.slot, startsAt: starts, endsAt: ends2, total, offset: e.played }, size);
    return id;
  }
  function deal(id, index) {
    const row = one(`SELECT sequence,deals FROM king_entries JOIN king_cups USING(event)
      WHERE room=? AND played=? AND played<target AND closed IS NULL`, id, index);
    if (!row) fail("\u6BD4\u8D5B\u8FDB\u5EA6\u5DF2\u66F4\u65B0", 409);
    return JSON.parse(row.deals)[JSON.parse(row.sequence)[index]];
  }
  function record(room, id, version, frame, now) {
    const { king: event, offset, slot, endsAt } = room.weekend;
    if (now >= endsAt) fail("\u672C\u5C4A\u5DF2\u7ED3\u675F", 409);
    delete frame.wallProof;
    run("INSERT INTO king_moves VALUES(?,?,?)", id, version, JSON.stringify(frame));
    if (frame.phase !== "ended") return;
    const played = offset + frame.round;
    const delta = frame.players[0].score - frame.openingScores[0];
    const fires = Number(frame.results.some((r) => r.source === 0));
    const finish = played === total ? one("SELECT count(*)+1 AS n FROM king_entries WHERE event=? AND played=64", event).n : null;
    const result = run(`UPDATE king_entries SET played=?,score=score+?,wins=wins+?,fires=fires+?,finish=?
      WHERE room=? AND played=? AND played<target`, played, delta, Number(delta > 0), fires, finish, id, played - 1);
    if (!result.changes) fail("\u672C\u5C40\u5DF2\u7ED3\u7B97", 409);
    if (played <= freeze) run("UPDATE king_entries SET shown=score,shownWins=wins,shownFires=fires WHERE room=?", id);
    const frames = all("SELECT frame FROM king_moves WHERE room=? ORDER BY version", id);
    run("INSERT INTO king_hands VALUES(?,?,?,?)", event, slot, played, gzipSync2("[" + frames.map((r) => r.frame).join(",") + "]", { level: 1 }));
    run("DELETE FROM king_moves WHERE room=?", id);
    if (finish === capacity) close(event, now);
  }
  function history(me) {
    const rows = all(`SELECT e.event,e.slot,e.score,h.round FROM king_entries e JOIN king_cups c USING(event)
      JOIN king_hands h USING(event,slot) WHERE e.person=? AND c.closed IS NOT NULL
      ORDER BY e.event DESC,h.round`, me.id);
    const items = [];
    for (const { event, slot, round, score } of rows) {
      if (items.at(-1)?.event !== event) items.push({ event, slot, score, rounds: [] });
      items.at(-1).rounds.push(round);
    }
    return { items };
  }
  function replay(me, { event, slot, round }) {
    if (get(event).closed == null) fail("\u63ED\u699C\u540E\u5F00\u653E\u724C\u8C31", 403);
    if (!Number.isInteger(slot) || !Number.isInteger(round)) fail("\u8BF7\u9009\u62E9\u724C\u8C31");
    if (!one("SELECT 1 FROM king_entries WHERE event=? AND person=? AND slot=?", event, me.id, slot))
      fail("\u53EA\u80FD\u56DE\u770B\u81EA\u5DF1\u7684\u6BD4\u8D5B", 403);
    const row = one("SELECT frames FROM king_hands WHERE event=? AND slot=? AND round=?", event, slot, round);
    if (!row) fail("\u56DE\u653E\u4E0D\u5B58\u5728", 404);
    return { frames: JSON.parse(gunzipSync2(row.frames).toString()) };
  }
  function crowns(room, now) {
    if (!room.people.every(Boolean)) return;
    room.people.forEach((p, seat) => {
      const wins = all("SELECT score,presented FROM king_entries WHERE person=? AND place=1 ORDER BY event DESC", p.id);
      const pending = wins.filter((r) => r.presented == null);
      if (!pending.length) return;
      room.ceremony ??= { at: now, awards: [] };
      room.ceremony.awards.push({ seat, crown: true, played: total, score: pending[0].score, stars: wins.length, added: pending.length });
      run("UPDATE king_entries SET presented=? WHERE person=? AND place=1 AND presented IS NULL", now, p.id);
    });
  }
  return { statistics, board: board2, signup, enter, deal, record, expire, replay, crowns, history };
}

// server/mahjong-watch.mjs
import { randomUUID as randomUUID6 } from "node:crypto";
function mahjongWatch({ db, one, all, run, fail, board: board2, matchFinished: matchFinished2, publicSpeaker }) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_watch (
    room TEXT NOT NULL REFERENCES mahjong_rooms(id) ON DELETE CASCADE,
    viewer TEXT NOT NULL, target TEXT NOT NULL, request TEXT NOT NULL, status TEXT NOT NULL,
    seen INTEGER, locked INTEGER NOT NULL DEFAULT 0, since INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY(room,viewer));
    CREATE INDEX IF NOT EXISTS mahjong_watch_target ON mahjong_watch(room,target,status);
    CREATE TABLE IF NOT EXISTS mahjong_watch_frames (
    room TEXT NOT NULL REFERENCES mahjong_rooms(id) ON DELETE CASCADE,
    target TEXT NOT NULL, version INTEGER NOT NULL, frame TEXT NOT NULL,
    PRIMARY KEY(room,target,version))`);
  function info(id, r, self, now) {
    const rows = all(`SELECT w.target,w.status,w.request,w.seen,p.name FROM mahjong_watch w JOIN people p ON p.id=w.viewer
      WHERE w.room=? AND w.status IN ('pending','active') ORDER BY w.rowid`, id);
    const own = rows.filter((w) => w.target === r.people[self]?.id);
    const items = (status) => own.filter((w) => w.status === status).map(({ name, request }) => ({ name, request }));
    return {
      target: r.people[self]?.id,
      pending: items("pending"),
      viewers: items("active"),
      counts: r.people.map((p) => p ? rows.filter((w) => w.target === p.id && w.status === "active" && w.seen != null && now - w.seen < 12e3).length : 0)
    };
  }
  function snapshot(row, r, seat, now) {
    const game6 = r.game ? board2(r, seat, true) : null;
    if (game6) delete game6.wallProof;
    if (game6 && game6.phase !== "ended") {
      for (const player of game6.players.slice(1)) player.melds = player.melds.map((m) => m.kind === "concealedKan" ? { kind: m.kind } : m);
    }
    return {
      ...r.variant ? { variant: r.variant, cap: r.cap } : {},
      version: row.version,
      number: row.number,
      roundLimit: r.roundLimit,
      minDealerMa: r.minDealerMa,
      seats: r.people.map((p, i) => ({ avatar: p?.avatar || "", self: i === seat, name: p?.name || "", ...publicSpeaker(p, i), ready: !!p?.ready, host: i === r.host })),
      game: game6,
      exchangeAge: r.exchangedAt == null ? null : now - r.exchangedAt
    };
  }
  function save(row, r, seat, now, operation) {
    const frame = snapshot(row, r, seat, now);
    if (operation) frame.operation = operation;
    run("INSERT OR IGNORE INTO mahjong_watch_frames VALUES(?,?,?,?)", row.id, r.people[seat].id, row.version, JSON.stringify(frame));
  }
  function record(row, r, now, actor, operation) {
    if (matchFinished2(r)) {
      run("UPDATE mahjong_watch SET status=CASE status WHEN 'active' THEN 'finished' ELSE 'closed' END WHERE room=? AND status IN ('active','pending')", row.id);
      run("DELETE FROM mahjong_watch_frames WHERE room=?", row.id);
      return;
    }
    for (const { target } of all("SELECT DISTINCT target FROM mahjong_watch WHERE room=? AND status='active'", row.id)) {
      const seat = r.people.findIndex((p) => p?.id === target);
      if (seat >= 0) save(row, r, seat, now, seat === actor ? operation : null);
    }
  }
  function handle(action, me, body, now) {
    if (!one("SELECT 1 FROM wechat_accounts WHERE person=?", me.id)) fail("\u8BF7\u4F7F\u7528\u5FAE\u4FE1\u5C0F\u7A0B\u5E8F\u89C2\u6218", 403);
    const byNumber = action === "mjwatchfind" && !body.id;
    const row = byNumber ? one("SELECT * FROM mahjong_rooms WHERE number=?", String(body.number || "")) : one("SELECT * FROM mahjong_rooms WHERE id=?", String(body.id || ""));
    if (!row) fail("\u623F\u95F4\u5DF2\u7ED3\u675F\u6216\u4E0D\u5B58\u5728", 404);
    const { id } = row, r = JSON.parse(row.data);
    if (r.peak) fail("\u5DC5\u5CF0\u5355\u6392\u4E0D\u5F00\u653E\u89C2\u6218", 403);
    if (r.weekend) fail(r.weekend.king ? "\u738B\u8005\u9526\u6807\u8D5B\u4E0D\u5F00\u653E\u89C2\u6218" : "\u5468\u672B\u8D5B\u4E0D\u5F00\u653E\u89C2\u6218", 403);
    const self = r.people.findIndex((p) => p?.id === me.id);
    if (action === "mjwatchlist" || action === "mjwatchdecide") {
      if (self < 0) fail("\u4EC5\u672C\u4EBA\u53EF\u7BA1\u7406\u81EA\u5DF1\u7684\u89C2\u6218\u6388\u6743", 403);
      if (action === "mjwatchdecide") {
        const change = { allow: ["pending", "active"], deny: ["pending", "denied"], remove: ["active", "revoked"] }[body.decision];
        if (!Array.isArray(change)) fail("\u8BF7\u9009\u62E9\u6709\u6548\u64CD\u4F5C");
        const [from, to] = change;
        const res = run(
          "UPDATE mahjong_watch SET status=?,seen=NULL,since=? WHERE room=? AND target=? AND request=? AND status=?",
          to,
          row.version,
          id,
          me.id,
          String(body.request),
          from
        );
        if (!res.changes) fail("\u7533\u8BF7\u72B6\u6001\u5DF2\u53D8\uFF0C\u8BF7\u5237\u65B0", 409);
        if (to === "active") save(row, r, self, now);
      }
      return info(id, r, self, now);
    }
    if (self >= 0 || r.formerPlayers?.includes(me.id)) fail("\u672C\u573A\u724C\u624B\u4E0D\u80FD\u89C2\u6218\u672C\u684C", 403);
    const link = one("SELECT * FROM mahjong_watch WHERE room=? AND viewer=?", id, me.id);
    if (matchFinished2(r)) {
      const result = link?.status === "finished" && r.game.results.map((w) => r.finalNames?.[w.seat] || r.people[w.seat]?.name || "\u673A\u5668\u4EBA").join("\u3001");
      return { status: "closed", targets: [], outcome: link?.status === "finished" ? result ? result + "\u80E1\u724C" : "\u6D41\u5C40" : void 0 };
    }
    if (action === "mjwatchfind") {
      return {
        id,
        number: row.number,
        status: link?.status || "none",
        target: link?.target,
        request: link?.request,
        targets: r.people.flatMap((p, seat2) => p && (!link?.locked || p.id === link.target) ? [{ id: p.id, name: p.name, seat: seat2 }] : [])
      };
    }
    if (action === "mjwatchask") {
      if (!r.people.some((p) => p && p.id === body.target)) fail("\u8FD9\u4F4D\u724C\u53CB\u5DF2\u79BB\u684C", 404);
      if ((link?.locked || link?.status === "active") && link.target !== body.target) fail("\u672C\u573A\u53EA\u80FD\u770B\u5DF2\u9009\u724C\u53CB", 403);
      if (link?.target === body.target && ["pending", "active"].includes(link.status)) return { status: link.status, request: link.request };
      const request = randomUUID6();
      run(
        `INSERT INTO mahjong_watch(room,viewer,target,request,status) VALUES(?,?,?,?,'pending')
        ON CONFLICT(room,viewer) DO UPDATE SET target=excluded.target,request=excluded.request,status='pending'`,
        id,
        me.id,
        body.target,
        request
      );
      return { status: "pending", request };
    }
    if (action === "mjwatchstop") {
      if (link && (!body.request || body.request === link.request))
        run("UPDATE mahjong_watch SET status='left' WHERE room=? AND viewer=? AND status IN ('active','pending')", id, me.id);
      return { status: "left" };
    }
    if (action !== "mjwatchlive") fail("\u6CA1\u6709\u8FD9\u4E2A\u89C2\u6218\u64CD\u4F5C", 404);
    if (!link || link.status !== "active") return { status: link?.status || "none" };
    const seat = r.people.findIndex((p) => p?.id === link.target);
    if (seat < 0) return { status: "closed" };
    if (link.seen == null || now - link.seen >= 4e3 || !link.locked && r.game)
      run("UPDATE mahjong_watch SET seen=?,locked=MAX(locked,?) WHERE room=? AND viewer=?", now, Number(!!r.game), id, me.id);
    const header = { status: "active", request: link.request, name: r.people[seat].name, counts: info(id, r, seat, now).counts };
    if (!Number.isSafeInteger(body.after) || body.after < link.since || body.after > row.version) {
      const first = one("SELECT frame FROM mahjong_watch_frames WHERE room=? AND target=? AND version=?", id, link.target, link.since);
      const room = first ? JSON.parse(first.frame) : snapshot(row, r, seat, now);
      delete room.operation;
      return { ...header, room };
    }
    const frames = all(
      "SELECT frame FROM mahjong_watch_frames WHERE room=? AND target=? AND version>? ORDER BY version LIMIT 8",
      id,
      link.target,
      body.after
    ).map((x) => JSON.parse(x.frame));
    return { ...header, frames };
  }
  function joining(id, person) {
    if (one("SELECT 1 FROM mahjong_watch WHERE room=? AND viewer=? AND (locked=1 OR status='active')", id, person)) fail("\u672C\u573A\u5DF2\u89C2\u6218\uFF0C\u4E0D\u80FD\u518D\u5165\u5EA7", 403);
    run("UPDATE mahjong_watch SET status='left' WHERE room=? AND viewer=?", id, person);
  }
  function leaving(id, person) {
    run("UPDATE mahjong_watch SET status='closed' WHERE room=? AND target=?", id, person);
    run("DELETE FROM mahjong_watch_frames WHERE room=? AND target=?", id, person);
  }
  function clearForRematch(id) {
    run("DELETE FROM mahjong_watch_frames WHERE room=?", id);
    run("DELETE FROM mahjong_watch WHERE room=?", id);
  }
  return { handle, info, record, joining, leaving, clearForRematch };
}

// server/mahjong.mjs
var import_history_window = __toESM(require_history_window(), 1);
var import_emotes = __toESM(require_emotes(), 1);
var import_exchange_clock = __toESM(require_exchange_clock(), 1);
var import_table7 = __toESM(require_table(), 1);
import { createHash as createHash3, randomBytes as randomBytes7, randomUUID as randomUUID8 } from "node:crypto";

// server/wall-proof.mjs
var import_protocol3 = __toESM(require_protocol(), 1);
var import_table5 = __toESM(require_table(), 1);
var import_sichuan = __toESM(require_sichuan(), 1);
var import_engine = __toESM(require_engine(), 1);
var import_wall_tree = __toESM(require_wall_tree(), 1);
import { randomBytes as randomBytes6, randomUUID as randomUUID7, createHash as createHash2 } from "node:crypto";
var sichuan = import_sichuan.default.install(import_engine.default);
var treeCache = /* @__PURE__ */ new Map();
function treeFor(key, variant) {
  const id = (variant || "985") + key;
  if (!treeCache.has(id)) {
    if (treeCache.size >= 64) treeCache.delete(treeCache.keys().next().value);
    treeCache.set(id, import_wall_tree.default.build(key, (a) => createHash2("sha256").update(JSON.stringify(a)).digest("hex"), variant));
  }
  return treeCache.get(id);
}
function wallWitness(g, view) {
  if (!g.wallAudit) return;
  const pos = import_wall_tree.default.position(view);
  if (pos) return import_wall_tree.default.open(treeFor(g.wallKey, g.variant), pos.start, pos.tiles.length);
}
function wallOffers({ db, one, run, fail }) {
  db.exec("CREATE TABLE IF NOT EXISTS mahjong_wall_offers(scope TEXT PRIMARY KEY, data TEXT NOT NULL, created INTEGER NOT NULL)");
  function get(scope, now) {
    const row = one("SELECT data FROM mahjong_wall_offers WHERE scope=?", scope);
    if (row) return JSON.parse(row.data);
    const offer = { ticket: randomUUID7(), secret: randomBytes6(32).toString("hex"), byPlayer: {} };
    run("INSERT INTO mahjong_wall_offers VALUES(?,?,?)", scope, JSON.stringify(offer), now);
    return offer;
  }
  return {
    prepare(scope, now) {
      const { ticket, secret } = get(scope, now);
      return { ticket, commit: import_protocol3.default.commitment(ticket, secret) };
    },
    contribute(scope, person, input, now) {
      if (!input) return;
      const offer = get(scope, now);
      if (offer.ticket !== input.ticket || typeof input.share !== "string" || !/^[0-9a-f]{64}$/.test(input.share))
        fail("\u672C\u5C40\u6D17\u724C\u51ED\u8BC1\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u91CD\u65B0\u51C6\u5907", 409);
      if (offer.byPlayer[person] && offer.byPlayer[person] !== input.share) fail("\u672C\u5C40\u968F\u673A\u6570\u5DF2\u7ECF\u63D0\u4EA4", 409);
      offer.byPlayer[person] = input.share;
      run("UPDATE mahjong_wall_offers SET data=? WHERE scope=?", JSON.stringify(offer), scope);
    },
    start(room, id, scope, now, deal) {
      const { ticket, secret, byPlayer = {} } = deal || get(scope, now);
      const shares = room.people.map((p) => p && byPlayer[p.id] || null);
      const key = import_protocol3.default.derive(ticket, secret, shares);
      const g = room.variant === "sichuan" ? sichuan.newRound(room.game, room.cap, { key, bloodVersion: room.bloodVersion || 1 }) : import_table5.default.newRound(deal ? null : room.game, room.minDealerMa, { key });
      if (deal && room.game) {
        g.round = room.game.round + 1;
        g.openingScores = room.game.players.map((p) => p.score);
        g.players.forEach((p, i) => {
          p.score = g.openingScores[i];
        });
      }
      const header = {
        format: import_protocol3.default.format,
        id,
        round: g.round,
        ticket,
        commit: import_protocol3.default.commitment(ticket, secret),
        shares,
        dealer: g.dealer,
        minimum: g.minDealerMa,
        ma: g.dealerMaCount,
        scores: g.openingScores,
        ...g.variant ? { variant: g.variant, cap: g.cap } : {},
        ...g.bloodVersion === 2 ? { bloodVersion: g.bloodVersion } : {},
        wallHash: treeFor(key, g.variant).nodes[1]
      };
      g.wallAudit = { header, secret, moves: [] };
      if (!deal) run("DELETE FROM mahjong_wall_offers WHERE scope=?", scope);
      return g;
    },
    expire(before) {
      run("DELETE FROM mahjong_wall_offers WHERE created<?", before);
    }
  };
}
function auditEngine(base) {
  const api = { ...base };
  for (const method of ["exchangeAll", "chooseSuit", "takeTurn", "respond", "rollKokushi", "endDraw", "autoStep"]) {
    api[method] = (g, ...args) => {
      if (!g.wallAudit) return base[method](g, ...args);
      let move = [method, ...args];
      if (method === "autoStep") {
        const seat = args[0] ?? base.actor(g);
        if (g.phase === "kokushiRoll") move = [seat === null ? "advanceKokushi" : "rollKokushi"];
        const value2 = base.autoStep(g, seat, (choice) => {
          move = choice;
        });
        g.wallAudit.moves.push(move);
        return value2;
      }
      const value = base[method](g, ...args);
      g.wallAudit.moves.push(move);
      return value;
    };
  }
  return api;
}
function wallPublic(g, allowReveal) {
  if (!g.wallAudit) return void 0;
  const { header, secret, moves } = g.wallAudit;
  return { header, index: moves.length, ...allowReveal && g.phase === "ended" ? { secret, moves } : {} };
}

// server/mahjong.mjs
var import_verify = __toESM(require_verify(), 1);
var import_scoring4 = __toESM(require_scoring(), 1);
var import_match3 = __toESM(require_match2(), 1);

// server/mahjong-responses.mjs
var import_table6 = __toESM(require_table(), 1);
function optionsBySeat(entries, includePass) {
  return [0, 1, 2, 3].map((seat) => {
    const entry = entries.find((item) => item.seat === seat);
    if (!entry) return [];
    return includePass ? [...entry.options, ...entry.meldsAfterWin || [], "pass"] : entry.options;
  });
}
function resolution(g, pending, agreedDraw) {
  if (agreedDraw) return { kind: "agreedDraw", seats: [] };
  const winners = g.variant === "sichuan" ? pending?.answers.filter((a) => a.choice === "win").map((a) => a.seat) || [] : g.kokushi?.winners || g.results.map((result) => result.seat);
  if (winners.length) return { kind: "win", seats: winners };
  const claim = pending?.answers.find((a) => a.choice === "pon" || a.choice === "openKan");
  if (claim) return { kind: claim.choice, seats: [claim.seat] };
  if (pending && pending.kind !== "discard") return { kind: pending.kind, seats: [pending.source] };
  return { kind: g.phase === "ended" ? "wallDraw" : "nextTurn", seats: [] };
}
function responseHistory(db, sichuan2) {
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_responses(
    room TEXT NOT NULL, number TEXT NOT NULL, round INTEGER NOT NULL, discard INTEGER NOT NULL,
    version INTEGER NOT NULL, offer_version INTEGER NOT NULL, at INTEGER NOT NULL, detail TEXT NOT NULL,
    PRIMARY KEY(room,round,version));
    CREATE INDEX IF NOT EXISTS mahjong_response_number ON mahjong_responses(number,round,discard);
    CREATE INDEX IF NOT EXISTS mahjong_response_time ON mahjong_responses(at)`);
  const insert = db.prepare("INSERT INTO mahjong_responses(room,number,round,discard,version,offer_version,at,detail) VALUES(?,?,?,?,?,?,?,?)");
  const prune = db.prepare("DELETE FROM mahjong_responses WHERE at < ?");
  let nextPrune = 0;
  return {
    expire(now) {
      if (now < nextPrune) return;
      prune.run(now - 30 * 864e5);
      nextPrune = now + 36e5;
    },
    record(row, room, now, before, respondingSeat, action) {
      const g = room.game;
      if (!g || g.round !== before.round) return;
      const prior = before.pending;
      const opened = g.pending && g.pending !== prior;
      const closed = prior && g.pending !== prior;
      const discarded = g.discards > before.discards;
      if (!opened && !closed && !discarded && respondingSeat == null) return;
      const pending = prior || g.pending;
      const source = pending?.source ?? before.turn;
      const detail = {
        source,
        kind: pending?.kind || "discard",
        tile: pending?.tile || g.players[source].river.at(-1),
        offers: optionsBySeat((g.variant === "sichuan" ? sichuan2 : import_table6.default).activeResponses(g), true)
      };
      if (opened || discarded) detail.candidates = optionsBySeat(g.pending?.seats || [], false);
      if (respondingSeat != null) {
        const answer = prior.answers.find((a) => a.seat === respondingSeat);
        detail.decision = {
          seat: respondingSeat,
          kind: answer?.choice || "pass",
          by: action === "mjrespond" ? "human" : room.people[respondingSeat] ? "automaticPass" : "robot"
        };
      }
      if (!g.pending) detail.outcome = resolution(g, prior, g.event.drawReason === "consent");
      insert.run(row.id, row.number, g.round, g.discards, row.version, pending?.sinceVersion ?? row.version, now, JSON.stringify(detail));
    }
  };
}

// server/mahjong.mjs
var standard = auditEngine(import_table7.default);
var blood = auditEngine(sichuan);
var rulesFor = (g) => g?.variant === "sichuan" ? blood : standard;
var variantOf = (r) => r.variant === "sichuan" ? { variant: r.variant, cap: r.cap, bloodVersion: r.bloodVersion === 2 ? 2 : 1 } : {};
var seats = [0, 1, 2, 3];
var voiceCatchUpMs = 4e3;
var botDelay = 600;
var botPassMs = 150;
var quickDiscardMs = 370;
var declaresRiichi = (event) => event.text === "\u7ACB\u76F4" || event.text === "\u660E\u724C\u7ACB\u76F4";
var kokushiRevealMs = 5e3;
var allReady = (people) => people.every((person) => !person || person.ready === true);
function receivedIndices(hand, incoming) {
  const wanted = incoming.slice(), indices2 = [];
  for (let i = hand.length - 1; i >= 0; i--) {
    const hit = wanted.indexOf(hand[i]);
    if (hit >= 0) {
      indices2.push(i);
      wanted.splice(hit, 1);
    }
  }
  return indices2;
}
function moveMarks(oldHand, marks, hand, freshDraw, tapped) {
  if (hand === oldHand) return marks;
  const copies = /* @__PURE__ */ new Map(), result = [];
  oldHand.forEach((tile, i) => {
    if (i === tapped) return;
    if (!copies.has(tile)) copies.set(tile, []);
    copies.get(tile).push(marks.includes(i));
  });
  for (let i = hand.length - 1 - Number(freshDraw); i >= 0; i--)
    if (copies.get(hand[i])?.pop()) result.push(i);
  return result;
}
var mixedLevels = /* @__PURE__ */ new Map([["easy", easy], ["classic", classic], ["terminator", terminator], ["tianjiang", currentTianjiang]]);
var opponentVersion = (room) => room.peak?.botVersion ?? room.mixedBotVersion ?? classic;
function moveDelay(room) {
  const g = room.game;
  const game6 = rulesFor(g);
  const passed = room.botReply?.kind === "pass";
  delete room.botReply;
  if (game6 === blood) return g.phase === "turn" ? 450 : botDelay;
  if (g.phase === "kokushiRoll" && game6.actor(g) === null) return kokushiRevealMs;
  if (g.phase === "turn" && !room.people[g.turn] && !game6.turnOptions(g).length) {
    if (room.quickBotTurns && g.event.tile && g.event.voice === g.event.tile && !declaresRiichi(g.event))
      return quickDiscardMs - (passed ? botPassMs : 0);
    return room.practice ? 400 : 450;
  }
  const offer = game6.activeResponses(g)[0];
  if (offer && !room.people[offer.seat] && !offer.options.includes("win")) {
    const options = offer.options.map((kind2) => ({ kind: kind2 }));
    const { kind } = chooseBot(opponentVersion(room), g, offer.seat, options, true);
    room.botReply = { seat: offer.seat, kind };
    if (kind === "pass") return botPassMs;
  }
  return botDelay;
}
function turnDeadline(room) {
  return room.due + 1e4 - (room.eventNumber === 1 ? 0 : botDelay);
}
function step(room, now, apply, seat, index) {
  const g = room.game, hands = g.players.map((p) => p.hand), event = g.event;
  apply();
  if (event !== g.event) {
    room.eventNumber++;
    if (g.event.voice && g.event.voice !== "win") {
      const recent = (room.voiceEvents || []).filter((e) => now - e.at < voiceCatchUpMs);
      recent.push({
        number: room.eventNumber,
        at: now,
        seat: g.event.seat,
        voice: g.event.voice,
        riichi: declaresRiichi(g.event)
      });
      room.voiceEvents = recent;
    }
  }
  room.marks = g.players.map((p, i) => moveMarks(
    hands[i],
    room.marks[i],
    p.hand,
    g.phase === "turn" && g.turn === i && !!g.drawn,
    i === seat ? index : void 0
  ));
  room.due = now + moveDelay(room);
}
function missedVoices(room, body, self, now) {
  if (!Number.isSafeInteger(body.voiceAfter) || body.round !== room.game?.round || room.game?.phase === "ended" || body.voiceAfter + 1 >= room.eventNumber) return;
  return (room.voiceEvents || []).filter((e) => e.number > body.voiceAfter && e.number < room.eventNumber && now - e.at < voiceCatchUpMs).map((e) => ({ number: e.number, seat: (e.seat + 4 - self) % 4, voice: e.voice, riichi: e.riichi }));
}
function finishExchange(room, now) {
  const g = room.game;
  if (room.people.some((person, i) => person && !room.picks[i])) return;
  const game6 = rulesFor(g);
  game6.exchangeAll(g, g.players.map((p, i) => room.picks[i] || (game6 === blood ? game6.suggestExchange(p.hand) : exchangeBot(opponentVersion(room), p.hand))));
  if (game6 === blood) g.players.forEach((p, i) => {
    if (!room.people[i]) game6.chooseSuit(g, i, game6.suggestSuit(p.hand));
  });
  room.marks = g.players.map((p, i) => receivedIndices(p.hand, g.receivedBySeat[i]));
  room.exchangedAt = now;
  room.due = now + (room.quickExchange ? import_exchange_clock.default.landed : 4900);
  room.eventNumber++;
}
function matchFinished(room) {
  return room.game?.phase === "ended" && room.game.round >= room.roundLimit;
}
function nextReadySeats(room) {
  return room.people.map((person) => !person || person.nextReadyRound === room.game.round);
}
function nextReadyCount(room) {
  return nextReadySeats(room).filter(Boolean).length;
}
function ceremonyView(room, self, now) {
  if (!room.ceremony || room.game?.phase !== "exchange") return;
  const { at, awards: awards2 } = room.ceremony;
  const age = Math.max(0, now - at);
  const duration2 = 3600;
  if (age >= duration2 * awards2.length) return;
  return { age, duration: duration2, awards: awards2.map((a) => ({ ...a, seat: (a.seat + 4 - self) % 4 })) };
}
var seatName = (room, i) => room.people[i]?.name || (room.peak ? botName(room.peak.botVersion) : "\u673A\u5668\u4EBA") + (i + 1);
function canRequestDraw(g) {
  return !!g && g.variant !== "sichuan" && ["exchange", "turn", "response", "rob"].includes(g.phase) && !g.pending?.answers.some((answer) => answer.choice === "win");
}
var emoteCooldownMs = 4e3;
function remainingEmoteCooldown(room, seat, now) {
  const last = (room.emotes || []).findLast((event) => event.from === seat);
  return last ? Math.max(0, last.at + emoteCooldownMs - now) : 0;
}
function privateDrawFor(room, seat) {
  return room.privateDraw?.[seat] || { enabled: false, revision: 0 };
}
function finishAgreedDraw(room, seat, now) {
  step(room, now, () => standard.endDraw(room.game, seat));
  room.game.event.drawReason = "consent";
  delete room.drawVote;
  delete room.privateDraw;
}
function drawConsent(room, self) {
  if (room.weekend || room.peak || !canRequestDraw(room.game)) return null;
  const vote = room.drawVote;
  const state = { privateDraw: privateDrawFor(room, self), round: room.game.round, revision: vote?.revision || 0 };
  if (!vote?.id && !vote?.rejected) return state;
  if (vote.rejected) return { ...state, rejected: true };
  return {
    ...state,
    proposal: vote.id,
    requester: seatName(room, vote.seat),
    agreed: vote.yes.filter(Boolean).length,
    mine: vote.yes[self]
  };
}
function seatOptions(g, self, response) {
  if (response) return [...response.options, "pass"].map((kind) => ({ kind }));
  return g.phase === "turn" && g.turn === self ? rulesFor(g).turnOptions(g) : [];
}
function board(room, self, recording = false, deferKongs = recording) {
  const g = room.game, game6 = rulesFor(g), acting = game6.actor(g);
  const rel = (i) => i === null ? null : (i + 4 - self) % 4;
  const order2 = seats.map((i) => (self + i) % 4);
  let progress;
  if (g.phase === "exchange") {
    progress = room.people.map((person, i) => !person ? "auto" : room.picks[i] ? "chosen" : "choosing");
  } else if (g.phase === "ended" && !matchFinished(room)) {
    progress = nextReadySeats(room).map((ready) => ready ? "ready" : "unready");
  }
  const roll = g.kokushi?.rolls[g.kokushi.index];
  const response = game6.activeResponses(g).find((entry) => entry.seat === self);
  const legacy = !deferKongs && g.deferKongs && g.phase !== "ended" && g.kongPayments.length ? import_table7.default.legacyScores(g) : null;
  const view = {
    ...variantOf(g),
    ...deferKongs && g.deferKongs ? { deferKongs: true } : {},
    ...g.adjustments ? { adjustments: g.adjustments.map((b) => ({ ...b, to: rel(b.to), payers: b.payers.map(rel) })) } : {},
    wallProof: wallPublic(g, (!room.peak?.day || recording) && !privateWeekendRecords(room.weekend)),
    roundLimit: room.roundLimit,
    minDealerMa: room.minDealerMa,
    matchFinished: matchFinished(room),
    dealerMaCount: g.dealerMaCount,
    kongPayments: (g.kongPayments || []).map(({ kind, to, payers, amount }) => ({ kind, to: rel(to), payers: payers.map(rel), amount })),
    dealerMa: g.dealerMa ? {
      fresh: g.dealerMa.fresh,
      cards: g.dealerMa.cards.map(({ tile, seat }) => ({ tile, seat: rel(seat) })),
      delta: order2.map((i) => g.dealerMa.delta[i]),
      kongDelta: g.dealerMa.kongDelta && order2.map((i) => g.dealerMa.kongDelta[i])
    } : null,
    round: g.round,
    phase: g.phase,
    dealer: rel(g.dealer),
    turn: rel(g.turn),
    actor: response ? 0 : g.phase === "turn" || roll ? rel(acting) : null,
    ...roll ? { kokushiRoll: { seat: rel(roll.seat), dice: roll.dice } } : {},
    wallCount: g.wall.length,
    viewSeat: self,
    dice: g.dice,
    indicators: g.indicators,
    event: { ...g.event, seat: rel(g.event.seat), ...g.event.winners ? { winners: g.event.winners.map(rel) } : {} },
    eventNumber: room.eventNumber,
    names: order2.map((i) => room.finalNames?.[i] || seatName(room, i)),
    players: order2.map((i) => {
      const p = g.players[i];
      return {
        ...room.mixedBotSeats?.includes(i) ? { botLabel: botName(room.mixedBotVersion) + (i + 1) } : {},
        avatar: room.people[i]?.avatar || "",
        ...room.people[i]?.stars ? { stars: room.people[i].stars } : {},
        ...progress ? { progress: progress[i] } : {},
        handCount: p.hand.length,
        ...i === self ? { hand: p.hand } : {},
        ...game6 === blood ? { won: p.won, missing: g.phase === "dingque" && i !== self ? null : p.missing } : {},
        ...i === self && g.bloodVersion === 2 ? { draws: p.draws } : {},
        ...p.openHand ? { openHand: p.openHand } : {},
        ...g.phase === "ended" ? { revealedHand: p.hand } : {},
        ...g.phase === "ended" && Array.isArray(p.fourthSetWaits) && Number.isInteger(p.fourthSetSource ?? p.fourthSetPayer) ? { fourthSetReview: { source: rel(p.fourthSetSource ?? p.fourthSetPayer), waits: p.fourthSetWaits } } : {},
        ...Array.isArray(p.fourthSetWaits) ? { fourthSetByWait: true } : {},
        ...game6 === standard && p.melds.length === 4 ? { fourthSetPayer: Number.isInteger(p.fourthSetPayer) ? rel(p.fourthSetPayer) : null } : {},
        ...p.honorLiability ? { honorLiability: { ...p.honorLiability, payer: rel(p.honorLiability.payer) } } : {},
        score: legacy ? legacy[i] : p.score,
        river: p.river,
        riichi: p.riichi,
        riichiRiverIndex: p.riichiRiverIndex ?? null,
        melds: p.melds.map((m) => m.kind === "openKan" && Number.isInteger(m.from) ? { ...m, from: rel(m.from) } : m)
      };
    }),
    openingScores: order2.map((i) => g.openingScores[i]),
    drawn: acting === self && g.phase === "turn" ? g.drawn : null,
    pending: response ? { source: rel(g.pending.source), tile: g.pending.tile, sinceVersion: g.pending.sinceVersion } : null,
    ...!recording && response?.meldsAfterWin ? { meldsAfterWin: response.meldsAfterWin } : {},
    options: recording ? [] : seatOptions(g, self, response),
    submitted: g.phase === "exchange" && !!room.picks[self],
    exchangeSelection: !recording && room.pickIndices?.[self] && (g.phase === "exchange" || room.eventNumber === 1) ? { indices: room.pickIndices[self], tiles: room.picks[self] } : null,
    received: g.receivedBySeat?.[self] || [],
    marks: room.marks[self],
    results: g.results.map((r) => ({
      ...r,
      seat: rel(r.seat),
      source: rel(r.source),
      ...game6 === blood && g.phase !== "ended" ? { concealed: void 0, result: { ...r.result, decomposition: void 0 } } : {},
      ...r.liability ? { liability: { ...r.liability, payer: rel(r.liability.payer) } } : {},
      ...r.riichiPayment ? { riichiPayment: { ...r.riichiPayment, payers: r.riichiPayment.payers.map(rel) } } : {},
      ...r.payers ? { payers: r.payers.map(rel) } : {}
    }))
  };
  if (!recording && game6 === blood && g.phase !== "ended" && !g.players[self].won) {
    const passed = g.players[self].passed;
    if (passed >= 0) view.passedFan = passed;
    if (view.options.some((o) => o.kind === "win")) {
      const q = g.pending;
      const result = game6.winScore(g, self, q ? q.source : null, q ? q.tile : g.drawn, g.phase === "rob");
      if (result) {
        const tags = result.qualifications.concat(result.bonuses).filter((b) => ["heavenly", "earthly", "kong", "robbing-kan", "last"].includes(b.code)).map((b) => b.label);
        view.winOffer = { fan: result.totalFan, tags };
      }
    }
  }
  if (!recording && room.practice && !room.peak && !room.weekend && game6 === standard && g.phase === "turn" && acting === self && !g.players[self].riichi && room.people.filter(Boolean).length === 1) {
    const tile = practiceDiscard(g, self, view.options);
    if (tile) view.botDiscard = tile;
  }
  if (!recording && view.wallProof) view.wallWitness = wallWitness(g, view);
  return view;
}
function restoreFourthSetPayers(frames, versions, readHand) {
  if (frames[0]?.variant === "sichuan") return;
  const pending = /* @__PURE__ */ new Map(), assigned = /* @__PURE__ */ new Map();
  for (let index = 1; index < frames.length; index++) {
    const frame = frames[index], before = frames[index - 1];
    const event = frame.event, seat = event.seat;
    const caller = frame.players[seat], previous = before.players[seat];
    const settled = frames.at(-1)?.players[seat];
    if (caller?.fourthSetByWait && settled && !settled.fourthSetReview && previous?.melds.length === 3 && caller.melds.length === 4) {
      const meld = caller.melds[3], discard = before.event;
      if (["pon", "openKan"].includes(meld.kind) && discard.tile === meld.tile && discard.voice === meld.tile && discard.seat !== seat && event.tile === meld.tile && event.voice === (meld.kind === "pon" ? "pon" : "kong")) {
        settled.fourthSetReview = { source: discard.seat, waits: import_scoring4.default.qualifiedFourthSetWaits(caller.melds, before.indicators) };
      }
    }
    if (caller?.melds.length === 4 && caller.fourthSetPayer === void 0) {
      const meld = caller.melds[3];
      const discard = before.event;
      if (previous?.melds.length === 3 && ["pon", "openKan"].includes(meld.kind) && discard.voice === meld.tile && discard.tile === meld.tile && discard.seat !== seat && event.tile === meld.tile && event.voice === (meld.kind === "pon" ? "pon" : "kong")) {
        if (meld.kind === "pon") pending.set(seat, discard.seat);
        else {
          const hand = readHand(before, versions[index - 1], seat);
          if (hand?.length === 4 && hand.filter((t) => t === meld.tile).length === 3 && standard.qualifiesFourthSet(hand.filter((t) => t !== meld.tile), caller.melds, before.indicators))
            assigned.set(seat, discard.seat);
        }
      }
      if (pending.has(seat) && event.tile && event.voice === event.tile) {
        const hand = readHand(frame, versions[index], seat);
        if (hand && standard.qualifiesFourthSet(hand, caller.melds, frame.indicators))
          assigned.set(seat, pending.get(seat));
        pending.delete(seat);
      }
    }
    for (const [callerSeat, payer] of assigned) {
      const player = frame.players[callerSeat];
      if (player.fourthSetPayer === void 0) player.fourthSetPayer = payer;
    }
  }
}
function weekendFrames({ game: game6, name }) {
  const saved = JSON.parse(game6);
  const room = {
    game: saved,
    people: [{ name }, null, null, null],
    marks: [[], [], [], []],
    picks: [],
    minDealerMa: saved.minDealerMa,
    roundLimit: saved.round,
    eventNumber: 0
  };
  const final = board(room, 0, true);
  const discards = new Map((saved.ownDiscards || []).map((d) => [d.moveIndex + 1, { tile: d.tile, source: d.source }]));
  const frames = [];
  let event;
  import_verify.default.replayDeal(final, 0, (g, index) => {
    if (index && g.event !== event) room.eventNumber++;
    event = g.event;
    room.game = g;
    const frame = structuredClone(board(room, 0, true));
    if (discards.has(index)) frame.ownDiscard = discards.get(index);
    frames.push(frame);
  });
  return { frames };
}
function readReplay(db, room, round, person, shared = false) {
  const rows = replayRows(db, room, round, person);
  const frames = rows.map((row) => JSON.parse(row.frame));
  const finalPlayers = frames.at(-1)?.players;
  const declared = seats.map(() => null);
  for (const frame of frames) {
    for (const [i, player] of frame.players.entries()) {
      player.melds.forEach((meld, index) => {
        if (meld.kind !== "concealedKan" || meld.tile) return;
        const known = finalPlayers?.[i]?.melds[index];
        if (known?.kind === "concealedKan" && known.tile) meld.tile = known.tile;
      });
      if (Number.isInteger(player.riichiRiverIndex)) declared[i] = player.riichiRiverIndex;
      else if (player.riichi && declared[i] === null && frame.event.seat === i && frame.event.text === "\u7ACB\u76F4" && frame.event.tile && player.river.at(-1) === frame.event.tile)
        declared[i] = player.river.length - 1;
      if (player.riichi) player.riichiRiverIndex = declared[i];
    }
  }
  const peerViews = /* @__PURE__ */ new Map();
  restoreFourthSetPayers(frames, rows.map((row) => row.version), (frame, version, seat) => {
    if (seat === 0) return frame.players[0].hand;
    const owner = (frame.viewSeat + seat) % 4;
    if (!peerViews.has(owner)) {
      const peer = db.prepare(`SELECT person FROM mahjong_frames WHERE room=? AND round=?
        AND finished IS NOT NULL AND json_extract(frame,'$.viewSeat')=?`).get(room, round, owner);
      const view = peer ? replayRows(db, room, round, peer.person) : [];
      peerViews.set(owner, new Map(view.map((row2) => [row2.version, row2.frame])));
    }
    const raw = peerViews.get(owner).get(version);
    if (raw) return JSON.parse(raw).players[0].hand;
    const row = db.prepare(`SELECT json_extract(frame,'$.players[0].hand') AS hand FROM mahjong_frames
      WHERE room=? AND round=? AND version=? AND json_extract(frame,'$.viewSeat')=?`).get(room, round, version, owner);
    return row?.hand && JSON.parse(row.hand);
  });
  if (shared) {
    if (frames.at(-1)?.phase !== "ended") throw Error("\u724C\u5C40\u672A\u7ED3\u7B97");
    for (const frame of frames) {
      delete frame.ownDiscard;
      delete frame.wallProof;
      delete frame.seatSpeakers;
      delete frame.seatVoicePacks;
      frame.names = ["\u724C\u624B\u4E00", "\u724C\u624B\u4E8C", "\u724C\u624B\u4E09", "\u724C\u624B\u56DB"];
      for (const player of frame.players) {
        delete player.avatar;
        delete player.stars;
      }
    }
  }
  return { frames };
}
function initializeSpeakerPreferences(db) {
  db.exec("BEGIN IMMEDIATE");
  try {
    const schema2 = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='mahjong_speaker_preferences'").get();
    const migrate = schema2 && !schema2.sql.includes("'ye'");
    if (migrate) db.exec("ALTER TABLE mahjong_speaker_preferences RENAME TO mahjong_speaker_preferences_legacy");
    db.exec(`CREATE TABLE IF NOT EXISTS mahjong_speaker_preferences(
      person TEXT PRIMARY KEY, speaker TEXT NOT NULL CHECK(speaker IN ('serena','dylan','ye')), chosen_at INTEGER NOT NULL)`);
    if (migrate) db.exec(`INSERT INTO mahjong_speaker_preferences(person,speaker,chosen_at)
      SELECT person,speaker,chosen_at FROM mahjong_speaker_preferences_legacy;
      DROP TABLE mahjong_speaker_preferences_legacy`);
    db.exec(`INSERT OR IGNORE INTO mahjong_speaker_preferences(person,speaker,chosen_at)
      SELECT m.person,json_extract(p.value,'$.speaker'),0 FROM mahjong_members m
      JOIN mahjong_rooms r ON r.id=m.room JOIN json_each(r.data,'$.people') p
      WHERE json_extract(p.value,'$.id')=m.person AND json_extract(p.value,'$.speaker') IN ('serena','dylan','ye')`);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
function mahjongRooms({ db, one, all, run, fail, availableNumber, replay }) {
  initializeArchives(db);
  db.exec(`CREATE TABLE IF NOT EXISTS mahjong_rooms(id TEXT PRIMARY KEY,number TEXT UNIQUE,updated INTEGER,version INTEGER,data TEXT);
    CREATE TABLE IF NOT EXISTS mahjong_members(person TEXT PRIMARY KEY,room TEXT NOT NULL);
    CREATE INDEX IF NOT EXISTS mahjong_members_room ON mahjong_members(room);
    CREATE TABLE IF NOT EXISTS mahjong_emote_usage (
      day TEXT NOT NULL, room TEXT NOT NULL, round INTEGER NOT NULL, seat INTEGER NOT NULL,
      kind TEXT NOT NULL, person TEXT NOT NULL, humans INTEGER NOT NULL, sends INTEGER NOT NULL,
      PRIMARY KEY(day,room,round,seat,kind)) WITHOUT ROWID;
    CREATE TABLE IF NOT EXISTS mahjong_frames (
      room TEXT, round INTEGER, person TEXT, version INTEGER, frame TEXT NOT NULL,
      finished INTEGER, outcome TEXT, PRIMARY KEY(room,round,person,version));
    CREATE INDEX IF NOT EXISTS mahjong_settled_seats ON mahjong_frames(room,round,version) WHERE finished IS NOT NULL;
    CREATE TABLE IF NOT EXISTS mahjong_replay_codes(
      room TEXT NOT NULL, round INTEGER NOT NULL, person TEXT NOT NULL,
      code TEXT UNIQUE NOT NULL, expires INTEGER NOT NULL, PRIMARY KEY(room,round,person));
    CREATE INDEX IF NOT EXISTS mahjong_code_expiry ON mahjong_replay_codes(expires);
    CREATE INDEX IF NOT EXISTS mahjong_match_finished ON mahjong_frames(person,room,finished) WHERE finished IS NOT NULL;
    CREATE INDEX IF NOT EXISTS mahjong_finished ON mahjong_frames(person,finished DESC) WHERE finished IS NOT NULL;`);
  initializeSpeakerPreferences(db);
  const offers = wallOffers({ db, one, run, fail });
  const responses = responseHistory(db, sichuan);
  const peak = peakContest({ db, one, all, run, fail });
  const king2 = kingContest({ db, one, all, run, fail });
  const weekend = weekendContest({ db, one, all, run, fail });
  const watch = mahjongWatch({ db, one, all, run, fail, board, matchFinished, publicSpeaker });
  const recentRooms = "SELECT DISTINCT room FROM mahjong_frames WHERE person=? AND finished>=?";
  function requireRecentMatch(person, id, now) {
    if (typeof id !== "string" || !one(
      "SELECT 1 FROM mahjong_frames WHERE person=? AND room=? AND finished>=? LIMIT 1",
      person,
      id,
      import_history_window.default.historyStart(now)
    )) fail("\u56DE\u653E\u4E0D\u5B58\u5728", 404);
  }
  function startRound(room, offers2, id, scope, now, deal) {
    if (room.mixedBotVersion && !room.game) room.mixedBotSeats = seats.filter((i) => !room.people[i]);
    delete room.privateDraw;
    delete room.drawVote;
    room.game = offers2.start(room, id, scope, now, deal);
    weekend.startStars(room, now);
    king2.crowns(room, now);
    room.emotes = [];
    resetWeekendTimer(room.weekend);
    room.recordReplay = !room.weekend && !room.peak;
    room.pickIndices = seats.map(() => null);
    room.picks = seats.map(() => null);
    room.quickExchange = true;
    room.quickBotTurns = rulesFor(room.game) === standard && room.people.some((p) => !p);
    delete room.botReply;
    room.marks = seats.map(() => []);
    room.voiceEvents = [];
    room.eventNumber = 0;
    room.exchangedAt = null;
  }
  function memberWithSpeaker(me) {
    const preference = one("SELECT speaker FROM mahjong_speaker_preferences WHERE person=?", me.id);
    const avatar = one("SELECT avatar FROM player_profiles WHERE person=?", me.id)?.avatar || "";
    return { ...me, avatar, ...preference ? { speaker: preference.speaker } : {} };
  }
  function transferSpeaker(from, to) {
    run(`INSERT INTO mahjong_speaker_preferences(person,speaker,chosen_at)
      SELECT ?,speaker,chosen_at FROM mahjong_speaker_preferences WHERE person=?
      ON CONFLICT(person) DO UPDATE SET speaker=excluded.speaker,chosen_at=excluded.chosen_at
      WHERE excluded.chosen_at > mahjong_speaker_preferences.chosen_at`, to, from);
  }
  const expireFrames = db.prepare(`DELETE FROM mahjong_frames AS f WHERE room IN (SELECT id FROM mahjong_rooms WHERE updated<=?)
      AND NOT EXISTS (SELECT 1 FROM mahjong_frames end WHERE end.person=f.person AND end.room=f.room
        AND end.round=f.round AND end.finished IS NOT NULL)`);
  const expireMembers = db.prepare("DELETE FROM mahjong_members WHERE room IN (SELECT id FROM mahjong_rooms WHERE updated<=?)");
  const expireRooms = db.prepare("DELETE FROM mahjong_rooms WHERE number IS NOT NULL AND updated<=?");
  function expire(before, now) {
    weekend.expire(now);
    king2.expire(now);
    peak.expire(now);
    offers.expire(before - 864e5);
    expireFrames.run(before);
    expireMembers.run(before);
    expireRooms.run(before);
  }
  function seatSpeaker(p, i) {
    return p?.speaker || (i % 2 ? "dylan" : "serena");
  }
  function publicSpeaker(person, seat) {
    const speaker = seatSpeaker(person, seat);
    return speaker === "ye" ? { speaker: "dylan", voicePack: "ye" } : { speaker };
  }
  const savePeakFrame = db.prepare("INSERT INTO mahjong_peak_frames VALUES(?,?,?,?,?,?)");
  function record(room, id, version, now, discard) {
    const ended = room.game.phase === "ended";
    for (const seat of seats) {
      const person = room.people[seat]?.id;
      if (!person) continue;
      const frame = board(room, seat, true);
      if (discard?.seat === seat) frame.ownDiscard = { source: discard.source, tile: discard.tile };
      frame.seatSpeakers = room.people.map((p, i) => publicSpeaker(p, i).speaker);
      if (room.people.some((p) => p?.speaker === "ye")) frame.seatVoicePacks = room.people.map(seatSpeaker);
      if (room.weekend?.king) {
        king2.record(room, id, version, frame, now);
        continue;
      }
      if (room.peak) {
        frame.peak = room.peak;
        savePeakFrame.run(id, frame.round, person, version, JSON.stringify(frame), ended ? now : null);
        continue;
      }
      const outcome = (room.variant === "sichuan" ? "\u8840\u6218 \xB7 " : "") + (ended && frame.results.length ? frame.results.map((r) => frame.names[r.seat] + (r.source === null ? "\u81EA\u6478" : "\u80E1\u724C")).join("\u3001") : "\u6D41\u5C40");
      run(
        "INSERT INTO mahjong_frames VALUES(?,?,?,?,?,?,?)",
        id,
        frame.round,
        person,
        version,
        JSON.stringify(frame),
        ended ? now : null,
        ended ? outcome : null
      );
    }
  }
  function mixedSelection(room, bots, level) {
    if (room.practice || room.peak || room.weekend || room.variant === "sichuan" || bots < 1 || bots > 2) {
      if (level !== void 0) fail("\u4EC5 985 \u6DF7\u5408\u684C\u53EF\u9009\u673A\u5668\u4EBA");
      return;
    }
    if (level === void 0) return easy;
    if (!mixedLevels.has(level)) fail("\u8BF7\u9009\u62E9\u6709\u6548\u7684\u673A\u5668\u4EBA\u6863\u4F4D");
    return mixedLevels.get(level);
  }
  function automaticMove(r) {
    const g = r.game;
    if (!g || g.phase === "ended") return null;
    const game6 = rulesFor(g), actor = game6.actor(g);
    const response = game6.activeResponses(g).find((entry) => !r.people[entry.seat] || !entry.options.length);
    if (response && r.botReply?.seat === response.seat && !r.people[response.seat]) {
      const { kind, seat } = r.botReply;
      return { respondingSeat: seat, apply: (now) => step(r, now, () => game6.respond(g, kind, seat)) };
    }
    const roll = g.phase === "kokushiRoll" && (actor === null || g.autoRollSeats?.includes(actor));
    const resolved = g.pending && actor === null && (g.phase === "response" || g.phase === "rob");
    if (response || roll || resolved || actor !== null && !r.people[actor]) {
      return { respondingSeat: response?.seat, apply: (now) => step(r, now, () => playBot(game6, g, response?.seat ?? actor, opponentVersion(r))) };
    }
    if (g.phase === "turn" && g.drawn && g.players[g.turn].riichi && !game6.turnOptions(g).length) {
      return {
        discard: { seat: g.turn, tile: g.drawn, source: "riichiAuto" },
        apply: (now) => step(r, now, () => game6.takeTurn(g, { kind: "discard", tile: g.drawn }), g.turn, g.players[g.turn].hand.length - 1)
      };
    }
    return null;
  }
  function nextDue(r) {
    const move = automaticMove(r) ? r.due : null;
    const deadline = r.dissolveVote?.deadline;
    return deadline == null ? move : move == null ? deadline : Math.min(move, deadline);
  }
  function dissolve(id, r) {
    const g = r.game;
    if (g && g.phase !== "ended") run("DELETE FROM mahjong_frames WHERE room=? AND round=?", id, g.round);
    run("DELETE FROM mahjong_members WHERE room=?", id);
    run("DELETE FROM mahjong_rooms WHERE id=?", id);
    return { room: null, dissolved: true };
  }
  function endBallot(r, reason) {
    if (r.dissolveVote?.proposal)
      r.dissolveVote = { revision: r.dissolveVote.revision + 1, [reason]: true };
  }
  function dissolveConsent(r, self, now) {
    if (r.practice || r.weekend || r.peak || !multiplayerMatch(r)) return null;
    const vote = r.dissolveVote;
    if (!vote?.proposal) return vote || { revision: 0 };
    return {
      revision: vote.revision,
      proposal: vote.proposal,
      requester: seatName(r, vote.seat),
      mine: vote.yes[self],
      owner: self === vote.seat,
      agreed: vote.yes.filter(Boolean).length,
      remainingMs: Math.max(0, vote.deadline - now)
    };
  }
  function ballot(r, self, action, body, now) {
    const consent = dissolveConsent(r, self, now);
    if (!consent) fail("\u4EC5\u591A\u4EBA\u597D\u53CB\u684C\u53EF\u7533\u8BF7\u89E3\u6563", 409);
    if (action === "mjdissolverequest") {
      if (consent.proposal || body.revision !== consent.revision) fail("\u89E3\u6563\u7533\u8BF7\u5DF2\u66F4\u65B0", 409);
      if (r.drawVote?.id && !r.drawVote.rejected) r.drawVote = { revision: r.drawVote.revision + 1 };
      r.dissolveVote = {
        proposal: randomUUID8(),
        seat: self,
        revision: consent.revision + 1,
        deadline: now + 18e4,
        yes: r.people.map((p, i) => !p || i === self)
      };
    } else {
      if (!consent.proposal || body.proposal !== consent.proposal) fail("\u89E3\u6563\u7533\u8BF7\u5DF2\u7ED3\u675F", 409);
      if (typeof body.agree !== "boolean") fail("\u8BF7\u9009\u62E9\u540C\u610F\u6216\u62D2\u7EDD");
      if (!body.agree) endBallot(r, "rejected");
      else if (!consent.mine) {
        r.dissolveVote.yes[self] = true;
        r.dissolveVote.revision++;
      }
    }
  }
  function tick(row, now) {
    const r = JSON.parse(row.data), g = r.game;
    if (r.peak && now >= r.peak.endsAt) {
      peak.expire(now);
      return;
    }
    if (r.weekend && now >= r.weekend.endsAt) {
      if (r.weekend.king) king2.expire(now);
      else weekend.expire(now);
      return;
    }
    if (r.dissolveVote?.deadline <= now) return dissolve(row.id, r);
    if (!g || now < r.due) return;
    const move = automaticMove(r);
    if (!move) return;
    const before = { phase: g.phase, pending: g.pending, round: g.round, turn: g.turn, discards: g.discards };
    if (g.pending) g.pending.sinceVersion ??= row.version;
    move.apply(now);
    saveChange(row, r, now, before, { action: "mjstate", self: null, respondingSeat: move.respondingSeat, discard: move.discard });
  }
  function saveChange(row, r, now, before, { respondingSeat, action, self, kind, discard }) {
    const g = r.game;
    if (matchFinished(r)) delete r.dissolveVote;
    row.version++;
    if (g?.pending) g.pending.sinceVersion ??= row.version;
    if (r.peak) {
      if (g.phase === "ended" && before.phase !== "ended") peak.settle(row.id, r, now);
    } else if (r.weekend?.king) {
      if (!["mjvoice", "mjemote"].includes(action)) record(r, row.id, row.version, now, discard);
    } else if (r.weekend) {
      if (discard && privateWeekendRecords(r.weekend) && g.wallAudit) {
        g.ownDiscards ??= [];
        g.ownDiscards.push({ moveIndex: g.wallAudit.moves.length - 1, source: discard.source, tile: discard.tile });
      }
      if (g.phase === "ended" && before.phase !== "ended") weekend.settle(row.id, r, now);
    } else {
      responses.record(row, r, now, before, respondingSeat, action);
      watch.record(row, r, now, self, action === "mjrespond" || action === "mjturn" ? kind : action === "mjexchange" ? "exchange" : null);
    }
    if (r.peak && !["mjvoice", "mjemote"].includes(action)) record(r, row.id, row.version, now, discard);
    else if (r.recordReplay && r.game && action !== "mjvoice" && !(["mjleave", "mjnext"].includes(action) && r.game.phase === "ended"))
      record(r, row.id, row.version, now, discard);
    run("UPDATE mahjong_rooms SET data=?,updated=?,version=? WHERE id=?", JSON.stringify(r), now, row.version, row.id);
  }
  function multiplayerMatch(room) {
    return room.people.filter(Boolean).length >= 2 && !matchFinished(room);
  }
  const tableKey = (id) => createHash3("sha256").update(id).digest("hex").slice(0, 16);
  function lobbyTables() {
    const rows = all(`SELECT id,number,CASE
      WHEN json_extract(data,'$.game.phase')='ended'
        AND json_extract(data,'$.game.round')>=json_extract(data,'$.roundLimit') THEN 'ended'
      WHEN json_type(data,'$.game')='object' THEN 'playing'
      WHEN (SELECT COUNT(*) FROM mahjong_members WHERE room=mahjong_rooms.id)>=4 THEN 'full'
      ELSE 'open' END AS state FROM mahjong_rooms WHERE number GLOB '[1-9]'`);
    return Object.fromEntries(rows.map(({ id, number, state }) => [number, { state, key: tableKey(id) }]));
  }
  function handle(action, me, body, now, preparedDeal) {
    responses.expire(now);
    if (["mjpeak", "mjpeakstart", "mjpeakregister", "mjpeakreply", "mjpeakduel"].includes(action)) {
      if (!one("SELECT 1 FROM wechat_accounts WHERE person=?", me.id)) fail("\u8BF7\u4F7F\u7528\u5FAE\u4FE1\u5C0F\u7A0B\u5E8F\u53C2\u52A0\u5DC5\u5CF0\u5355\u6392", 403);
      if (action === "mjpeakregister") peak.challenge.register(me.id, body, now);
      if (action === "mjpeakreply") peak.challenge.duels.reply(me.id, body, now);
      if (action === "mjpeak") return peak.board(me, now, body.rulesVersion);
      if (action === "mjpeakregister" || action === "mjpeakreply") return peak.board(me, now, 3);
      const enter = action === "mjpeakduel" ? peak.challenge.duels.enter : peak.enter;
      const id2 = enter(me, body, now, preparedDeal, (id3, event, deal, start) => {
        const roundLimit = body.roundLimit === 4 ? 4 : 1;
        const room = {
          host: 0,
          peak: event,
          peakReference: deal.reference,
          peakStart: roundLimit === 4 ? start : void 0,
          roundLimit,
          minDealerMa: import_match3.default.defaultMinDealerMa,
          people: [{ ...memberWithSpeaker(me), ready: true }, null, null, null],
          game: null
        };
        startRound(room, offers, id3, null, now, deal);
        run("INSERT INTO mahjong_rooms VALUES(?,NULL,?,?,?)", id3, now, 1, JSON.stringify(room));
        record(room, id3, 1, now);
      });
      return typeof id2 === "string" ? handle("mjstate", me, { id: id2 }, now) : id2;
    }
    if (action === "mjcupreplays" || action === "mjweekendreplay") {
      if (!one("SELECT 1 FROM wechat_accounts WHERE person=?", me.id)) fail("\u8BF7\u4F7F\u7528\u5FAE\u4FE1\u5C0F\u7A0B\u5E8F\u67E5\u770B\u81EA\u5DF1\u7684\u6BD4\u8D5B", 403);
      if (action === "mjweekendreplay") {
        const record2 = weekend.recording(me, body, now);
        return replay ? replay.weekend(record2) : weekendFrames(record2);
      }
      if (body.mode === "king") return king2.history(me);
      if (body.mode === "weekend") return weekend.history(me, now);
      fail("\u8BF7\u9009\u62E9\u8D5B\u4E8B");
    }
    if (["mjking", "mjkingjoin", "mjkingcancel", "mjkingstart", "mjkingreplay", "mjweekend", "mjweekendstart"].includes(action)) {
      const tournament = action.startsWith("mjking");
      if (tournament && !one("SELECT 1 FROM wechat_accounts WHERE person=?", me.id)) fail("\u8BF7\u4F7F\u7528\u5FAE\u4FE1\u5C0F\u7A0B\u5E8F\u53C2\u52A0\u738B\u8005\u9526\u6807\u8D5B", 403);
      if (action === "mjking") return king2.board(me, body.event, now);
      if (action === "mjkingreplay") return king2.replay(me, body);
      if (action === "mjkingjoin" || action === "mjkingcancel") return king2.signup(me, body.event, now, action === "mjkingjoin");
      if (!tournament && !one("SELECT 1 FROM wechat_accounts WHERE person=?", me.id)) fail("\u8BF7\u4F7F\u7528\u5FAE\u4FE1\u5C0F\u7A0B\u5E8F\u53C2\u52A0\u5468\u672B\u8D5B", 403);
      if (action === "mjweekend") return weekend.standings(me, now);
      const contest = tournament ? king2 : weekend;
      const id2 = contest.enter(me, body, now, (id3, event, roundLimit) => {
        const room = {
          host: 0,
          weekend: event,
          roundLimit,
          minDealerMa: import_match3.default.defaultMinDealerMa,
          people: [{ ...memberWithSpeaker(me), ready: true }, null, null, null],
          game: null
        };
        startRound(room, offers, id3, null, now, contest.deal(id3, event.offset));
        if (tournament) record(room, id3, 1, now);
        run("INSERT INTO mahjong_rooms VALUES(?,NULL,?,?,?)", id3, now, 1, JSON.stringify(room));
      });
      return handle("mjstate", me, { id: id2 }, now);
    }
    if (body.tableKey !== void 0 && (action === "mjjoin" || action === "mjwatchfind" && !body.id)) {
      const table = one("SELECT id FROM mahjong_rooms WHERE number=?", String(body.number || ""));
      if (!table || tableKey(table.id) !== body.tableKey) fail("\u623F\u95F4\u5DF2\u53D8\u66F4\uFF0C\u8BF7\u91CD\u65B0\u9009\u62E9", 409);
    }
    if (action.startsWith("mjwatch")) return watch.handle(action, me, body, now);
    if (action === "mjmatches") {
      const byRound = body.byRound === true;
      const rows = all(`SELECT f.room AS id,f.round,f.finished,last.roundCount,
        json_extract(f.frame,'$.names') AS names,json_extract(f.frame,'$.variant') AS variant,
        json_extract(f.frame,'$.bloodVersion') AS bloodVersion,json_extract(f.frame,'$.cap') AS cap,
        json_extract(first.frame,'$.openingScores') AS opening, f.outcome,
        (SELECT json_group_array(json_extract(p.value,'$.score')) FROM json_each(f.frame,'$.players') p) AS scores,
        (SELECT json_group_object((json_extract(f.frame,'$.dealer')-json_extract(peer.frame,'$.dealer')+4)%4,peer.person)
          FROM mahjong_frames peer WHERE peer.room=f.room AND peer.round=f.round AND peer.version=f.version
          AND peer.finished IS NOT NULL) AS people
        FROM mahjong_frames f JOIN (
          SELECT room,MIN(round) AS firstRound,MIN(version) AS firstVersion,MAX(round) AS lastRound,
            MAX(version) AS version,COUNT(DISTINCT round) AS roundCount FROM mahjong_frames
          WHERE person=? AND finished IS NOT NULL AND room IN (${recentRooms}) GROUP BY room${byRound ? ",round" : ""}
        ) last ON f.room=last.room AND f.round=last.lastRound AND f.version=last.version
        JOIN mahjong_frames first ON first.room=f.room AND first.round=last.firstRound AND first.person=f.person AND first.version=last.firstVersion
        WHERE f.person=? AND f.finished IS NOT NULL ORDER BY f.finished DESC,f.room,f.round DESC`, me.id, me.id, import_history_window.default.historyStart(now), me.id);
      return { historyNow: now, ...byRound ? { byRound: true } : {}, items: rows.map((row2) => {
        const names = JSON.parse(row2.names), scores = JSON.parse(row2.scores), people = JSON.parse(row2.people);
        const opening = JSON.parse(row2.opening);
        if (byRound && !Array.isArray(opening)) throw Error("\u8BE5\u5C40\u7F3A\u5C11\u8D77\u59CB\u5206\u6570");
        const points = scores.map((score, i) => score - (opening?.[i] || 0));
        const participants = names.map((name, i) => ({
          key: people[i] || (/^机器人[1-4]$/.test(name) ? "bot:" + name : "seat:" + row2.id + ":" + i),
          name,
          score: points[i]
        }));
        return {
          ...variantOf(row2),
          id: row2.id,
          round: byRound ? row2.round : row2.roundCount,
          finished: row2.finished,
          names,
          total: points[0],
          participants,
          ...byRound ? { humansOnly: Object.keys(people).length === 4, outcome: row2.outcome } : {}
        };
      }) };
    }
    if (action === "mjmatchrounds") {
      requireRecentMatch(me.id, body.id, now);
      const items = all(`SELECT f.round,f.finished,f.outcome,
        (SELECT json_group_array(json_extract(p.value,'$.avatar')) FROM json_each(f.frame,'$.players') p) AS avatars,
        (SELECT json_group_array(json_extract(p.value,'$.score')-json_extract(f.frame,'$.openingScores['||p.key||']'))
          FROM json_each(f.frame,'$.players') p) AS points,
        json_extract(f.frame,'$.players[0].score') AS total,
        json_extract(f.frame,'$.players[0].score')-json_extract(f.frame,'$.openingScores[0]') AS delta
        FROM mahjong_frames f JOIN (
          SELECT round,MAX(version) AS version FROM mahjong_frames
          WHERE person=? AND room=? AND finished IS NOT NULL GROUP BY round
        ) last ON f.round=last.round AND f.version=last.version
        WHERE f.person=? AND f.room=? ORDER BY f.round`, me.id, body.id, me.id, body.id);
      if (!items.length) fail("\u56DE\u653E\u4E0D\u5B58\u5728", 404);
      const opening = items[0].total - items[0].delta;
      return {
        historyNow: now,
        avatars: JSON.parse(items.at(-1).avatars),
        items: items.map(({ points, avatars, ...row2 }) => ({ ...row2, points: JSON.parse(points), total: row2.total - opening }))
      };
    }
    if (action === "mjreplays") return { items: all(`SELECT room AS id,round,finished,outcome FROM mahjong_frames
      WHERE person=? AND finished IS NOT NULL AND room IN (${recentRooms})
      ORDER BY finished DESC,rowid DESC LIMIT 5`, me.id, me.id, import_history_window.default.historyStart(now)) };
    if (action === "mjreplay" && body.code !== void 0) {
      const invalid = () => fail("\u56DE\u653E\u7801\u65E0\u6548\u6216\u5DF2\u8FC7\u671F", 404);
      if (typeof body.code !== "string" || !/^[0-9A-F]{16}$/.test(body.code) || body.id !== void 0 || body.round !== void 0) invalid();
      const ref = one("SELECT room,round,person FROM mahjong_replay_codes WHERE code=? AND expires>?", body.code, now);
      if (!ref) invalid();
      const { room, round, person } = ref;
      requireRecentMatch(person, room, now);
      if (!one("SELECT 1 FROM mahjong_frames WHERE room=? AND round=? AND person=? AND finished IS NOT NULL", room, round, person)) invalid();
      return replay ? replay.read(room, round, person, true) : readReplay(db, room, round, person, true);
    }
    if (action === "mjreplay" || action === "mjreplaycode") {
      requireRecentMatch(me.id, body.id, now);
      if (!Number.isSafeInteger(body.round)) fail("\u56DE\u653E\u4E0D\u5B58\u5728", 404);
      if (!one("SELECT 1 FROM mahjong_frames WHERE person=? AND room=? AND round=? AND finished IS NOT NULL", me.id, body.id, body.round))
        fail("\u56DE\u653E\u4E0D\u5B58\u5728", 404);
      if (action === "mjreplaycode") {
        const key = [body.id, body.round, me.id];
        run("DELETE FROM mahjong_replay_codes WHERE expires<=?", now);
        if (body.revoke === true) {
          run("DELETE FROM mahjong_replay_codes WHERE room=? AND round=? AND person=?", ...key);
          return { revoked: true };
        }
        const previous = one("SELECT code,expires FROM mahjong_replay_codes WHERE room=? AND round=? AND person=?", ...key);
        const deadline = import_history_window.default.historyExpiry(
          one("SELECT MAX(finished) AS last FROM mahjong_frames WHERE room=? AND person=?", body.id, me.id).last
        );
        if (previous) return { code: previous.code, expires: Math.min(previous.expires, deadline) };
        const code = randomBytes7(8).toString("hex").toUpperCase();
        const expires = Math.min(now + import_history_window.default.dayMs, deadline);
        run("INSERT INTO mahjong_replay_codes(room,round,person,code,expires) VALUES(?,?,?,?,?)", ...key, code, expires);
        return { code, expires };
      }
      if (replay) return replay.read(body.id, body.round, me.id);
      return readReplay(db, body.id, body.round, me.id);
    }
    const mine = one("SELECT room FROM mahjong_members WHERE person=?", me.id)?.room;
    const soloScope = "solo/" + me.id;
    if (action === "mjwalloffer" && body.for === "mjsolo") {
      return mine ? { existing: true } : offers.prepare(soloScope, now);
    }
    if (mine && body.id && body.id !== mine && (action === "mjstate" || action === "mjrematch") && one("SELECT id FROM mahjong_rooms WHERE id=? AND json_extract(data,'$.previousMatch')=?", mine, body.id)) {
      return handle("mjcurrent", me, {}, now);
    }
    let id = body.id, changed = false;
    const solo = action === "mjsolo";
    const creating = action === "mjcreate" || solo;
    if (action === "mjcurrent" || creating) id = mine;
    if (action === "mjcurrent" && !id) return body.includeTables === true ? { room: null, tables: lobbyTables() } : { room: null };
    if (creating && !id) {
      id = randomUUID8();
      const { roundLimit = solo ? 1 : import_match3.default.defaultRoundLimit } = body;
      const limits = solo ? import_match3.default.practiceRoundLimits : import_match3.default.roundLimits;
      if (body.roundLimit !== void 0 && !limits.includes(roundLimit)) fail("\u8BF7\u9009\u62E9\u6709\u6548\u5C40\u6570");
      const { variant = "985", cap = import_match3.default.bloodCaps[0] } = body;
      if (!["985", "sichuan"].includes(variant)) fail("\u8BF7\u9009\u62E9\u6709\u6548\u7684\u9EBB\u5C06\u73A9\u6CD5");
      if (variant === "sichuan" && !import_match3.default.bloodCaps.includes(cap)) fail("\u8BF7\u4F7F\u7528\u65B0\u7248\u9009\u62E9 5\u30016 \u6216 7 \u756A\u5C01\u9876");
      const minDealerMa = variant === "sichuan" ? 0 : body.minDealerMa === void 0 ? import_match3.default.defaultMinDealerMa : body.minDealerMa;
      if (variant === "985" && !import_match3.default.validMinDealerMa(minDealerMa)) fail("\u8BF7\u9009\u62E9\u6709\u6548\u7684\u521D\u59CB\u6700\u4F4E\u7801\u91CF");
      const room = { ...variantOf({ variant, cap, bloodVersion: cap > 5 ? 2 : body.bloodVersion }), host: 0, roundLimit, minDealerMa, people: [memberWithSpeaker(me), null, null, null], game: null };
      if (!solo && body.confirmBotFill === true) room.confirmBotFill = true;
      if (solo) {
        room.practice = true;
        room.people[0].ready = true;
        offers.contribute(soloScope, me.id, body.wallShare, now);
        startRound(room, offers, id, soloScope, now);
      }
      run("INSERT INTO mahjong_rooms VALUES(?,?,?,?,?)", id, availableNumber({ friends: !solo }), now, 1, JSON.stringify(room));
      run("INSERT INTO mahjong_members VALUES(?,?)", me.id, id);
      if (solo) record(room, id, 1, now);
    } else if (action === "mjjoin") {
      if (typeof body.number !== "string" || !/^[1-9]\d?$/.test(body.number)) fail("\u8BF7\u9009\u62E9\u6709\u6548\u623F\u95F4\u53F7");
      id = one("SELECT id FROM mahjong_rooms WHERE number=?", body.number)?.id;
      if (body.id !== void 0) fail("\u8BF7\u5728\u9EBB\u5C06\u5927\u5385\u9009\u62E9\u623F\u95F4\u53F7\u52A0\u5165", 410);
      if (!id) fail("\u6CA1\u6709\u627E\u5230\u8FD9\u4E2A\u9EBB\u5C06\u623F\u95F4", 404);
      if (mine && mine !== id) fail("\u8BF7\u5148\u9000\u51FA\u5F53\u524D\u9EBB\u5C06\u623F\u95F4", 409);
    } else if (action !== "mjcurrent" && !creating && (!mine || id !== mine)) {
      if (typeof id !== "string" || !(one("SELECT 1 FROM king_entries WHERE room=? AND person=?", id, me.id) || one("SELECT 1 FROM mahjong_weekend_entries WHERE room=? AND person=?", id, me.id) || one("SELECT 1 FROM mahjong_peak_entries WHERE room=? AND person=?", id, me.id) || peak.challenge.duels.owns(id, me.id, now)))
        fail("\u4F60\u5DF2\u4E0D\u5728\u8FD9\u4E2A\u9EBB\u5C06\u623F\u95F4", 403);
    }
    if (action === "mjnext") peak.sweep(now);
    const row = one("SELECT * FROM mahjong_rooms WHERE id=?", id);
    if (!row) fail("\u623F\u95F4\u5DF2\u7ED3\u675F", 404);
    const r = JSON.parse(row.data);
    if (r.weekend || r.peak) {
      if (action === "mjleave") return { room: null };
      if (!["mjstate", "mjexchange", "mjturn", "mjrespond", "mjkokushiroll", "mjnext", "mjvoice", "mjemote"].includes(action))
        fail((r.peak ? "\u5DC5\u5CF0\u5355\u6392" : r.weekend.king ? "\u738B\u8005\u9526\u6807\u8D5B" : "\u5468\u672B\u8D5B") + "\u4E0D\u652F\u6301\u6B64\u64CD\u4F5C", 403);
    }
    r.roundLimit ??= Math.max(import_match3.default.defaultRoundLimit, r.game?.round || 0);
    if (r.previousMatch && r.roundLimit === 1 && !r.weekend && !r.peak) r.practice = true;
    r.minDealerMa ??= import_match3.default.legacyMinDealerMa;
    if (r.dissolveVote?.deadline <= now) return dissolve(id, r);
    let self = r.people.findIndex((p) => p?.id === me.id);
    if (action === "mjjoin" && self === -1) {
      if (r.variant === "sichuan" && (body.supportsSichuan !== true || r.bloodVersion === 2 && body.bloodVersion !== 2 || r.cap > 5 && body.supportsHighCaps !== true))
        fail("\u8BF7\u66F4\u65B0\u5C0F\u7A0B\u5E8F\u540E\u52A0\u5165\u5DDD\u9EBB\u623F\u95F4", 409);
      if (r.game) fail("\u8FD9\u684C\u5DF2\u7ECF\u5F00\u5C40", 409);
      watch.joining(id, me.id);
      self = r.people.indexOf(null);
      if (self < 0) fail("\u623F\u95F4\u5DF2\u6EE1", 409);
      endBallot(r, "rosterChanged");
      r.people[self] = memberWithSpeaker(me);
      run("INSERT INTO mahjong_members VALUES(?,?)", me.id, id);
      changed = true;
    }
    if (self < 0) fail("\u8BF7\u5148\u52A0\u5165\u623F\u95F4", 403);
    const g = r.game, game6 = rulesFor(g);
    const nextScope = id + "/" + (g ? g.round + 1 : 1), rematchScope = id + "/rematch";
    if (action === "mjwalloffer") {
      if (body.for === "mjnext" && body.round !== void 0 && body.round !== g?.round) fail("\u724C\u684C\u5DF2\u66F4\u65B0", 409);
      if (body.for === "mjready" && !g || body.for === "mjnext" && g?.phase === "ended" && !matchFinished(r))
        return offers.prepare(nextScope, now);
      if (body.for === "mjrematch" && matchFinished(r)) return offers.prepare(rematchScope, now);
      fail("\u51C6\u5907\u9636\u6BB5\u5DF2\u7ED3\u675F\uFF0C\u8BF7\u5237\u65B0\u724C\u684C", 409);
    }
    if (g?.pending) g.pending.sinceVersion ??= row.version;
    if (action === "mjemote") {
      if (!g || g.round !== body.round || g.phase === "ended") fail("\u8FD9\u4E00\u5C40\u5DF2\u7ED3\u675F", 409);
      const { target, kind } = body;
      const menu = target === 0 ? [...import_emotes.default.expressions, ...import_emotes.default.quickPhrases] : import_emotes.default.interactions;
      if (!seats.includes(target) || !menu.some((item) => item.kind === kind)) fail("\u8BF7\u9009\u62E9\u6709\u6548\u7684\u8868\u60C5");
      const response = game6.activeResponses(g).find((entry) => entry.seat === self);
      if (seatOptions(g, self, response).some((option) => option.kind === "win"))
        fail("\u8BF7\u5148\u5904\u7406\u80E1\u724C\uFF0C\u518D\u53D1\u4E92\u52A8", 409);
      const recent = (r.emotes || []).filter((event) => now - event.at < emoteCooldownMs);
      const remaining = remainingEmoteCooldown(r, self, now);
      if (remaining) fail("\u8BF7\u7B49" + Math.ceil(remaining / 1e3) + "\u79D2\u518D\u53D1", 429);
      r.emoteSequence = (r.emoteSequence || 0) + 1;
      r.emotes = [...recent, { id: r.emoteSequence, kind, from: self, to: (self + target) % 4, at: now }];
      run("UPDATE mahjong_rooms SET data=? WHERE id=?", JSON.stringify(r), id);
      run(
        `INSERT INTO mahjong_emote_usage(day,room,round,seat,kind,person,humans,sends)
        VALUES(date(? / 1000, 'unixepoch', '+8 hours'),?,?,?,?,?,?,1)
        ON CONFLICT(day,room,round,seat,kind) DO UPDATE SET sends=sends+1`,
        now,
        id,
        g.round,
        self,
        kind,
        me.id,
        r.people.filter(Boolean).length
      );
      return { sent: true, cooldownMs: emoteCooldownMs };
    }
    if (["mjexchange", "mjprivatedraw", "mjdrawrequest", "mjdrawvote"].includes(action) && ceremonyView(r, self, now))
      fail("\u6B63\u5728\u9881\u5956\uFF0C\u8BF7\u7A0D\u540E\u6362\u724C", 409);
    const before = { phase: g?.phase, pending: g?.pending, round: g?.round, turn: g?.turn, discards: g?.discards };
    let respondingSeat, discard;
    if (action === "mjdissolverequest" || action === "mjdissolvevote") {
      ballot(r, self, action, body, now);
      if (r.dissolveVote.yes?.every(Boolean)) return dissolve(id, r);
      run("UPDATE mahjong_rooms SET data=?,updated=? WHERE id=?", JSON.stringify(r), now, id);
    } else if (action === "mjprivatedraw") {
      if (!canRequestDraw(g) || body.round !== g.round) fail("\u8FD9\u4E00\u5C40\u5DF2\u7ED3\u675F\u6216\u5DF2\u6709\u73A9\u5BB6\u786E\u8BA4\u80E1\u724C", 409);
      if (typeof body.enabled !== "boolean") fail("\u8BF7\u9009\u62E9\u5F00\u542F\u6216\u5173\u95ED");
      const prior = privateDrawFor(r, self);
      if (body.revision !== prior.revision && !(body.revision === prior.revision - 1 && body.enabled === prior.enabled))
        fail("\u4F60\u7684\u5F03\u80E1\u53EF\u6D41\u5C40\u72B6\u6001\u5DF2\u66F4\u65B0", 409);
      if (prior.enabled !== body.enabled) {
        r.privateDraw ??= {};
        r.privateDraw[self] = { enabled: body.enabled, revision: prior.revision + 1 };
        if (r.people.every((person, i) => !person || privateDrawFor(r, i).enabled)) {
          finishAgreedDraw(r, g.turn, now);
          changed = true;
        } else {
          run("UPDATE mahjong_rooms SET data=? WHERE id=?", JSON.stringify(r), id);
        }
      }
    } else if (action === "mjdrawrequest" || action === "mjdrawvote") {
      if (!canRequestDraw(g) || body.round !== g.round) fail("\u672C\u5C40\u5DF2\u7ED3\u675F\u6216\u5DF2\u6709\u73A9\u5BB6\u786E\u8BA4\u80E1\u724C", 409);
      if (r.dissolveVote?.proposal) fail("\u6B63\u5728\u8868\u51B3\u662F\u5426\u89E3\u6563\u623F\u95F4", 409);
      let vote = r.drawVote;
      if (action === "mjdrawrequest") {
        if (body.revision !== (vote?.revision || 0) || vote?.id && !vote.rejected) fail("\u6D41\u5C40\u7533\u8BF7\u5DF2\u66F4\u65B0", 409);
        vote = r.drawVote = {
          id: randomUUID8(),
          seat: self,
          revision: (vote?.revision || 0) + 1,
          yes: r.people.map((person, i) => !person || i === self)
        };
      } else {
        if (!vote?.id || vote.rejected || body.proposal !== vote.id) fail("\u8FD9\u6B21\u6D41\u5C40\u7533\u8BF7\u5DF2\u7ED3\u675F", 409);
        if (typeof body.agree !== "boolean") fail("\u8BF7\u9009\u62E9\u540C\u610F\u6216\u62D2\u7EDD");
        if (!vote.yes[self]) {
          if (body.agree) vote.yes[self] = true;
          else vote.rejected = true;
          vote.revision++;
        }
      }
      if (vote.yes.every(Boolean)) {
        finishAgreedDraw(r, vote.seat, now);
        changed = true;
      } else {
        run("UPDATE mahjong_rooms SET data=? WHERE id=?", JSON.stringify(r), id);
      }
    } else if (action === "mjleave") {
      if (g && multiplayerMatch(r)) fail("\u591A\u4EBA\u5BF9\u5C40\u5DF2\u5F00\u5C40\uFF0C\u8BF7\u5728\u6574\u573A\u7ED3\u675F\u540E\u9000\u51FA", 409);
      if (r.drawVote && !r.drawVote.rejected) {
        r.drawVote.rejected = true;
        r.drawVote.revision++;
      }
      endBallot(r, "rosterChanged");
      watch.leaving(id, me.id);
      if (g) r.formerPlayers = [.../* @__PURE__ */ new Set([...r.formerPlayers || [], me.id])];
      run("DELETE FROM mahjong_members WHERE person=?", me.id);
      if (g && g.phase !== "ended") run("DELETE FROM mahjong_frames WHERE room=? AND round=? AND person=?", id, g.round, me.id);
      if (matchFinished(r) && !r.finalNames) r.finalNames = seats.map((i) => seatName(r, i));
      for (const player of g?.players || []) {
        const liability = player.honorLiability;
        if (liability?.payer === self) liability.payerName = seatName(r, self);
      }
      r.people[self] = null;
      if (!r.people.some(Boolean)) {
        run("DELETE FROM mahjong_rooms WHERE id=?", id);
        return { room: null };
      }
      if (self === r.host) r.host = r.people.findIndex(Boolean);
      changed = true;
    } else if (action === "mjvoice") {
      if (!["serena", "dylan", "ye"].includes(body.speaker)) fail("\u8BF7\u9009\u62E9\u5217\u8868\u4E2D\u7684\u62A5\u724C\u58F0");
      run(
        `INSERT INTO mahjong_speaker_preferences(person,speaker,chosen_at) VALUES(?,?,?)
        ON CONFLICT(person) DO UPDATE SET speaker=excluded.speaker,chosen_at=excluded.chosen_at`,
        me.id,
        body.speaker,
        now
      );
      if (r.people[self].speaker !== body.speaker) {
        r.people[self].speaker = body.speaker;
        changed = true;
      }
    } else if (action === "mjready") {
      if (g) fail("\u8FD9\u684C\u5DF2\u7ECF\u5F00\u5C40", 409);
      offers.contribute(nextScope, me.id, body.wallShare, now);
      if (!r.people[self].ready) {
        r.people[self].ready = true;
        changed = true;
      }
    } else if (action === "mjstart") {
      if (self !== r.host) fail("\u7531\u623F\u4E3B\u5F00\u5C40", 403);
      if (body.version !== row.version || g) fail("\u724C\u684C\u5DF2\u66F4\u65B0", 409);
      if (!allReady(r.people)) fail("\u7B49\u6240\u6709\u771F\u4EBA\u70B9\u51C6\u5907\u540E\u518D\u5F00\u59CB", 409);
      const bots = r.people.filter((p) => !p).length;
      if ((r.confirmBotFill && bots || body.confirmedBots !== void 0) && body.confirmedBots !== bots) fail("\u5165\u5EA7\u4EBA\u6570\u5DF2\u53D8\uFF0C\u8BF7\u91CD\u65B0\u786E\u8BA4", 409);
      r.mixedBotVersion = mixedSelection(r, bots, body.botLevel);
      startRound(r, offers, id, nextScope, now);
      changed = true;
    } else if (action === "mjrematch") {
      if (!matchFinished(r) || r.formerPlayers?.length) fail("\u539F\u73ED\u7EED\u684C\u9700\u8981\u539F\u573A\u7ED3\u675F\u4E14\u6240\u6709\u724C\u53CB\u4ECD\u5728\u684C\u4E0A", 409);
      const bots = r.people.filter((p) => !p).length;
      if (self === r.host && !r.practice && bots && body.confirmedBots !== bots) fail("\u8BF7\u786E\u8BA4\u8865\u4F4D\u673A\u5668\u4EBA\u7684\u4EBA\u6570", 409);
      if (self !== r.host && body.botLevel !== void 0) fail("\u7531\u623F\u4E3B\u9009\u62E9\u673A\u5668\u4EBA", 403);
      if (self === r.host && !r.people[self].rematchReady)
        r.rematchBotVersion = mixedSelection(r, bots, body.botLevel);
      offers.contribute(rematchScope, me.id, body.wallShare, now);
      r.people[self].rematchReady = true;
      if (r.people.every((p) => !p || p.rematchReady)) {
        const nextId = randomUUID8();
        const next = {
          ...variantOf(r),
          host: r.host,
          roundLimit: r.roundLimit,
          minDealerMa: r.minDealerMa,
          previousMatch: id,
          mixedBotVersion: r.rematchBotVersion ?? mixedSelection(r, bots),
          ...r.practice ? { practice: true } : {},
          people: r.people.map((p) => p && memberWithSpeaker({ id: p.id, name: p.name, ready: true }))
        };
        startRound(next, offers, nextId, rematchScope, now);
        watch.clearForRematch(id);
        run("UPDATE mahjong_rooms SET id=?,data=?,updated=?,version=1 WHERE id=?", nextId, JSON.stringify(next), now, id);
        run("UPDATE mahjong_members SET room=? WHERE room=?", nextId, id);
        record(next, nextId, 1, now);
        return handle("mjcurrent", me, {}, now);
      }
      const saved = JSON.stringify(r);
      if (saved !== row.data) {
        row.version++;
        run("UPDATE mahjong_rooms SET data=?,updated=?,version=? WHERE id=?", saved, now, row.version, id);
      }
    } else if (action === "mjnext") {
      if (g?.phase !== "ended") fail("\u724C\u684C\u5DF2\u66F4\u65B0", 409);
      if (matchFinished(r)) fail("\u672C\u573A\u5DF2\u7ED3\u675F", 409);
      if (body.round === void 0 ? body.version !== row.version : body.round !== g.round) fail("\u724C\u684C\u5DF2\u66F4\u65B0", 409);
      const person = r.people[self];
      if (r.peak?.duel) {
        preparedDeal = peak.challenge.duels.next(id, r, now);
      } else if (r.peak?.day) {
        preparedDeal = peak.daily.prepare(r.peak.day, me.id, r.peak.today, r.peak.botVersion);
      } else if (r.peak) {
        const version = peak.nextVersion(id, r.peak);
        if (!preparedDeal) return { preparePeak: version };
        if (preparedDeal.botVersion !== version) fail("\u6BB5\u4F4D\u5DF2\u66F4\u65B0\uFF0C\u8BF7\u91CD\u65B0\u5F00\u59CB\u4E0B\u4E00\u5C40", 409);
      }
      if (!r.weekend && !r.peak) offers.contribute(nextScope, me.id, body.wallShare, now);
      if (person.nextReadyRound !== g.round) {
        person.nextReadyRound = g.round;
        if (nextReadyCount(r) === 4) {
          const deal = r.peak ? preparedDeal : r.weekend && (r.weekend.king ? king2 : weekend).deal(id, r.weekend.offset + g.round);
          if (r.peak) {
            r.peak.number++;
            r.peak.botVersion = deal.botVersion;
            r.peakReference = deal.reference;
            delete r.peak.result;
          }
          startRound(r, offers, id, nextScope, now, deal);
        }
        changed = true;
      }
    } else if (action === "mjexchange") {
      if (g?.round !== body.round || g.phase !== "exchange") fail("\u6362\u724C\u5DF2\u7ED3\u675F", 409);
      const indices2 = body.indices, hand = g.players[self].hand;
      if (!Array.isArray(indices2) || indices2.length !== 3 || new Set(indices2).size !== 3 || !indices2.every((i) => Number.isInteger(i) && i >= 0 && i < hand.length) || !game6.validExchange(indices2.map((i) => hand[i]))) fail(game6 === blood ? "\u8BF7\u9009\u62E9\u540C\u95E8\u4E09\u5F20" : "\u8BF7\u9009\u62E9\u540C\u95E8\u4E09\u5F20\u6216\u4E09\u5F20\u5E7A\u4E5D\u5B57\u724C");
      if (!r.picks[self]) {
        if (!r.pickIndices) r.pickIndices = seats.map(() => null);
        r.pickIndices[self] = indices2.slice();
        if (body.quickExchange !== true) r.quickExchange = false;
        if (body.quickBotTurns !== true) r.quickBotTurns = false;
        r.picks[self] = indices2.map((i) => hand[i]);
        finishExchange(r, now);
        changed = true;
      }
    } else if (action === "mjdingque") {
      if (game6 !== blood || g.phase !== "dingque" || g.round !== body.round || g.players[self].missing)
        fail("\u5B9A\u7F3A\u5DF2\u7ED3\u675F", 409);
      if (!["m", "p", "s"].includes(body.suit)) fail("\u8BF7\u9009\u62E9\u4E07\u3001\u7B52\u6216\u7D22");
      step(r, now, () => game6.chooseSuit(g, self, body.suit));
      changed = true;
    } else if (action === "mjkokushiroll") {
      if (g?.phase !== "kokushiRoll" || body.round !== g.round || body.version !== row.version) fail("\u724C\u684C\u5DF2\u66F4\u65B0", 409);
      if (game6.actor(g) !== self) fail("\u53EA\u80FD\u7531\u672C\u6B21\u80E1\u724C\u7684\u4EBA\u6447\u9AB0\u5B50", 403);
      step(r, now, () => game6.rollKokushi(g));
      changed = true;
    } else if (action === "mjturn" || action === "mjrespond") {
      const responding = action === "mjrespond";
      const response = responding && g && game6.activeResponses(g).find((entry) => entry.seat === self);
      const sameWinOffer = response && response.options.includes("win") && Number.isSafeInteger(body.version) && body.version >= g.pending.sinceVersion && body.version < row.version;
      if (!g || body.version !== row.version && !sameWinOffer) fail("\u724C\u684C\u5DF2\u66F4\u65B0", 409);
      if (responding ? !response : game6.actor(g) !== self) fail("\u8FD8\u6CA1\u8F6E\u5230\u4F60", 403);
      if (action === "mjturn" && g.phase !== "turn" || action === "mjrespond" && !["response", "rob"].includes(g.phase)) fail("\u724C\u684C\u5DF2\u66F4\u65B0", 409);
      const kind = body.kind, index = body.index;
      let tile = body.tile;
      if (kind === "openRiichi" && (responding || game6 !== standard || body.confirmOpenRiichi !== true))
        fail("\u8BF7\u786E\u8BA4\u660E\u724C\u7ACB\u76F4\u540E\u518D\u51FA\u724C");
      if (kind === "discard" || kind === "riichi" || kind === "openRiichi") {
        const p = g.players[self];
        if (!Number.isInteger(index) || index < 0 || index >= p.hand.length || p.riichi && index !== p.hand.length - 1) fail("\u8BF7\u9009\u62E9\u53EF\u6253\u51FA\u7684\u624B\u724C");
        tile = p.hand[index];
        const source = body.discardSource;
        const autoDraw = source === "autoDraw" && g.drawn === tile && index === p.hand.length - 1;
        const automatic = kind === "discard" && !p.riichi && (source === "fold" || autoDraw);
        if (!responding && (source === "manual" || automatic)) discard = { seat: self, tile, source };
      }
      const lateTurn = !responding && r.weekend?.timeouts != null && now > turnDeadline(r);
      try {
        if (game6 === standard && kind === "win" && body.manualKokushiRoll !== true) {
          g.autoRollSeats = [...g.autoRollSeats || [], self];
        }
        if (responding) respondingSeat = self;
        step(r, now, () => action === "mjrespond" ? game6.respond(g, kind, self, body.passWin === true) : game6.takeTurn(g, { kind, tile }), self, index);
      } catch (error) {
        fail(error.message);
      }
      if (lateTurn) recordWeekendTimeout(r.weekend);
      changed = true;
    } else if (!creating && !["mjjoin", "mjstate", "mjcurrent"].includes(action)) fail("\u6CA1\u6709\u8FD9\u4E2A\u64CD\u4F5C", 404);
    if (action === "mjstate" && g && now >= r.due) {
      const move = automaticMove(r);
      if (move) {
        respondingSeat = move.respondingSeat;
        discard = move.discard;
        move.apply(now);
        changed = true;
      }
    }
    if (changed) {
      saveChange(row, r, now, before, { respondingSeat, action, self, kind: body.kind, discard });
    } else if (action === "mjstate" || action === "mjcurrent") {
      const lastSeenMinute = Math.ceil(now / 6e4) * 6e4;
      if (row.updated < lastSeenMinute)
        run("UPDATE mahjong_rooms SET updated=? WHERE id=?", lastSeenMinute, id);
    }
    if (action === "mjleave") return { room: null };
    const watchInfo = body.watchInfo && !r.weekend && !r.peak ? watch.info(id, r, self, now) : void 0;
    const emotes = action === "mjstate" && Number.isSafeInteger(body.emoteAfter) ? (r.emotes || []).filter((e) => e.id > body.emoteAfter && now - e.at < 4e3 && r.game?.phase !== "ended").map((e) => ({ id: e.id, round: r.game.round, kind: e.kind, from: (e.from - self + 4) % 4, to: (e.to - self + 4) % 4 })) : void 0;
    const cooldown = emotes && remainingEmoteCooldown(r, self, now);
    if (action === "mjstate" && body.version === row.version) return {
      unchanged: true,
      watchInfo,
      emotes,
      emoteCooldownMs: cooldown,
      dissolveConsent: body.dissolveConsent ? dissolveConsent(r, self, now) : void 0,
      drawConsent: body.drawConsent ? drawConsent(r, self) : void 0
    };
    return { emotes, emoteCooldownMs: cooldown, room: {
      ...variantOf(r),
      weekend: r.weekend,
      peak: peak.view(id, r),
      practice: !!r.practice,
      missedVoices: missedVoices(r, body, self, now),
      watchInfo,
      drawConsent: drawConsent(r, self),
      id,
      number: row.number,
      roundLimit: r.roundLimit,
      minDealerMa: r.minDealerMa,
      version: row.version,
      host: self === r.host,
      started: !!r.game,
      leaveLocked: !!r.game && multiplayerMatch(r),
      dissolveConsent: dissolveConsent(r, self, now),
      replayAvailable: !!r.recordReplay && r.game?.phase === "ended",
      ...!r.weekend && !r.peak && matchFinished(r) && !r.formerPlayers?.length ? { rematch: {
        mine: !!r.people[self].rematchReady,
        count: r.people.filter((p) => p?.rematchReady).length,
        total: r.people.filter(Boolean).length
      } } : {},
      ...r.game?.phase === "ended" && !matchFinished(r) ? {
        selfNextReady: r.people[self].nextReadyRound === r.game.round,
        nextReadyCount: nextReadyCount(r),
        nextReadySeats: nextReadySeats(r)
      } : {},
      selfReady: r.people[self].ready === true,
      allReady: allReady(r.people),
      seats: r.people.map((p, i) => ({ avatar: p?.avatar || "", playerId: p?.id || "", ...publicSpeaker(p, i), ready: p?.ready === true, name: p?.name || "", self: i === self, host: i === r.host })),
      ...r.quickBotTurns && r.exchangedAt != null ? { quickBotTurns: true } : {},
      turnRemainingMs: r.game?.phase === "turn" && Number.isFinite(r.due) ? Math.max(0, turnDeadline(r) - now) : null,
      ceremony: ceremonyView(r, self, now),
      game: r.game ? board(r, self, false, body.deferKongs === true) : null,
      exchangeAge: r.exchangedAt === null || !r.game ? null : now - r.exchangedAt
    } };
  }
  return { expire, handle, transferSpeaker, nextDue, tick, peakActivity: peak.sweep, kingStats: king2.statistics };
}
var export_historyWindow = import_history_window.default;
export {
  export_historyWindow as historyWindow,
  mahjongRooms,
  moveMarks,
  readReplay,
  receivedIndices,
  takePeakDeal,
  weekendFrames
};
/*! noble-hashes - MIT License (c) 2022 Paul Miller (paulmillr.com) */
