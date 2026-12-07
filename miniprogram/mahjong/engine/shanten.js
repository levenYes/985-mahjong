"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.standardShanten = standardShanten;
exports.sevenPairsShanten = sevenPairsShanten;
exports.kokushiShanten = kokushiShanten;
exports.calculateShanten = calculateShanten;
exports.isCompleteShape = isCompleteShape;
exports.clearShantenCache = clearShantenCache;
exports.countHonorTiles = countHonorTiles;
const tiles_js_1 = require("./tiles.js");
const standardCache = new Map();
function standardKey(counts, fixedMelds) {
    return `${fixedMelds}:${counts.join("")}`;
}
function standardShanten(counts, fixedMelds = 0) {
    const cacheKey = standardKey(counts, fixedMelds);
    const cached = standardCache.get(cacheKey);
    if (cached !== undefined)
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
        if (index < 27 &&
            index % 9 <= 6 &&
            work[index + 1] > 0 &&
            work[index + 2] > 0) {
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
    const pairUnits = counts.reduce((total, count) => total + Math.floor(count / 2), 0);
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
    return counts.reduce((total, count, index) => total + ((0, tiles_js_1.isHonorIndex)(index) ? count : 0), 0);
}
