"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.analyzeDefenseRisk = analyzeDefenseRisk;
const tiles_js_1 = require("./tiles.js");
function potentialCount(knownCounts, index) {
    var _a;
    return Math.max(0, 4 - ((_a = knownCounts[index]) !== null && _a !== void 0 ? _a : 0));
}
function analyzeDefenseRisk({ discard, knownCounts, opponent, }) {
    var _a;
    if (!opponent) {
        return {
            level: "unknown",
            score: null,
            paths: [],
            reasons: ["没有指定需要防守的对手，无法比较放铳结构。"],
        };
    }
    const index = (0, tiles_js_1.tileIndex)(discard);
    const sameAvailable = potentialCount(knownCounts, index);
    const paths = [];
    let score = opponent.riichi ? 2 : 0;
    if (sameAvailable >= 1) {
        paths.push("单骑");
        score += 2;
    }
    if (sameAvailable >= 2) {
        paths.push("双碰");
        score += 2;
    }
    if (!(0, tiles_js_1.isHonorIndex)(index)) {
        const suit = (0, tiles_js_1.suitOfIndex)(index);
        const rank = (_a = (0, tiles_js_1.rankOfIndex)(index)) !== null && _a !== void 0 ? _a : 0;
        const suitStart = (suit !== null && suit !== void 0 ? suit : 0) * 9;
        const neededPairs = [
            [rank + 1, rank + 2, "顺子低端"],
            [rank - 1, rank + 1, "嵌张"],
            [rank - 2, rank - 1, "顺子高端"],
        ];
        for (const [firstRank, secondRank, label] of neededPairs) {
            if (firstRank < 1 || secondRank > 9)
                continue;
            const firstIndex = suitStart + firstRank - 1;
            const secondIndex = suitStart + secondRank - 1;
            if (potentialCount(knownCounts, firstIndex) > 0 &&
                potentialCount(knownCounts, secondIndex) > 0) {
                paths.push(label);
                score += 2;
            }
        }
    }
    if (opponent.melds.length >= 2)
        score += 1;
    const opponentDiscardedSame = opponent.discards.includes(discard);
    const level = score <= 3 ? "low" : score <= 7 ? "medium" : "high";
    const reasons = [];
    if (paths.length === 0) {
        reasons.push("公开牌已阻断本牌的常见局部等待入口。");
    }
    else {
        reasons.push(`仍可能进入${paths.slice(0, 3).join("、")}。`);
    }
    if (opponent.riichi)
        reasons.push("目标对手已立直，基础风险上调。");
    if (opponentDiscardedSame) {
        reasons.push(`对手虽打过${(0, tiles_js_1.tileLabel)(discard)}，但本规则没有振听，不能视为绝对安全。`);
    }
    if ((0, tiles_js_1.isHonorIndex)(index) && sameAvailable === 0) {
        reasons.push("同种字牌已全部可见，单骑与双碰入口都被阻断。");
    }
    return {
        level,
        score,
        paths,
        reasons: reasons.slice(0, 3),
    };
}
