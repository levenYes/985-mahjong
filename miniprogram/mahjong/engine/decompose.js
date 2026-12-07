"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.decomposeStandard = decomposeStandard;
exports.isSevenPairs = isSevenPairs;
exports.dragonPairCount = dragonPairCount;
exports.isKokushi = isKokushi;
exports.isPureNineGates = isPureNineGates;
const tiles_js_1 = require("./tiles.js");
function componentFromMeld(meld) {
    return {
        type: meld.kind === "pon" ? "triplet" : "kong",
        tile: (0, tiles_js_1.tileIndex)(meld.tile),
        concealed: meld.kind === "concealedKan",
        source: meld.kind,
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
                    pair,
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
                source: "hand",
            });
            visit(index, pair);
            components.pop();
            work[index] += 3;
        }
        if (components.length < neededMelds &&
            index < 27 &&
            index % 9 <= 6 &&
            work[index + 1] > 0 &&
            work[index + 2] > 0) {
            work[index] -= 1;
            work[index + 1] -= 1;
            work[index + 2] -= 1;
            components.push({
                type: "sequence",
                start: index,
                concealed: true,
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
    const melds = decomposition.melds
        .map((meld) => meld.type === "sequence"
        ? `s${meld.start}`
        : `${meld.type === "kong" ? "k" : "t"}${meld.tile}${meld.concealed ? "c" : "o"}`)
        .sort()
        .join(",");
    return `${melds}|p${decomposition.pair}`;
}
function deduplicateDecompositions(decompositions) {
    const seen = new Set();
    return decompositions.filter((decomposition) => {
        const key = decompositionKey(decomposition);
        if (seen.has(key))
            return false;
        seen.add(key);
        return true;
    });
}
function isSevenPairs(counts) {
    if (counts.reduce((total, count) => total + count, 0) !== 14)
        return false;
    return counts.reduce((pairs, count) => pairs + Math.floor(count / 2), 0) === 7;
}
function dragonPairCount(counts) {
    return counts.filter((count) => count === 4).length;
}
function isKokushi(counts) {
    const required = [0, 8, 9, 17, 18, 26, 27, 28, 29, 30, 31, 32, 33];
    if (counts.reduce((total, count) => total + count, 0) !== 14)
        return false;
    if (required.some((index) => counts[index] === 0))
        return false;
    if (counts.some((count, index) => count > 0 && !required.includes(index)))
        return false;
    return required.some((index) => counts[index] >= 2);
}
function isPureNineGates(counts, winTile) {
    if (counts.reduce((total, count) => total + count, 0) !== 14)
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
