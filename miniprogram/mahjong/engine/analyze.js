"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.analyzeScenario = analyzeScenario;
exports.candidateSummary = candidateSummary;
const defense_js_1 = require("./defense.js");
const shanten_js_1 = require("./shanten.js");
const scoring_js_1 = require("./scoring.js");
const tiles_js_1 = require("./tiles.js");
const types_js_1 = require("./types.js");
function validateScenario(scenario) {
    var _a, _b, _c, _d, _e, _f, _g, _h;
    if (!scenario) {
        return [{ code: "INVALID_SCENARIO", message: "没有可分析的局面。" }];
    }
    const issues = [];
    const expectedConcealed = 14 - scenario.melds.length * 3;
    if (scenario.concealedTiles.length !== expectedConcealed) {
        issues.push({
            code: "WRONG_TILE_COUNT",
            message: `当前有${scenario.melds.length}组副露，轮到打牌时暗牌应为${expectedConcealed}张，实际为${scenario.concealedTiles.length}张。`,
        });
    }
    if (scenario.melds.length > 4) {
        issues.push({ code: "INVALID_MELD", message: "副露组数不能超过4组。" });
    }
    if (((_b = (_a = scenario.opponent) === null || _a === void 0 ? void 0 : _a.melds.length) !== null && _b !== void 0 ? _b : 0) > 4) {
        issues.push({ code: "INVALID_MELD", message: "目标对手的副露组数不能超过4组。" });
    }
    const melds = [...scenario.melds, ...((_d = (_c = scenario.opponent) === null || _c === void 0 ? void 0 : _c.melds) !== null && _d !== void 0 ? _d : [])];
    for (const meld of melds) {
        if (!types_js_1.MELD_KINDS.includes(meld.kind)) {
            issues.push({ code: "INVALID_MELD", message: `无法识别副露类型：${String(meld.kind)}。` });
        }
    }
    const tiles = [
        ...scenario.concealedTiles,
        ...scenario.doraIndicators,
        ...scenario.publicTiles,
        ...((_f = (_e = scenario.opponent) === null || _e === void 0 ? void 0 : _e.discards) !== null && _f !== void 0 ? _f : []),
        ...melds.map((meld) => meld.tile),
    ];
    const unknownTiles = [...new Set(tiles.filter((tile) => !(0, tiles_js_1.isTileId)(tile)))];
    for (const tile of unknownTiles) {
        issues.push({ code: "UNKNOWN_TILE", message: `无法识别牌码：${String(tile)}。` });
    }
    issues.push(...(0, scoring_js_1.validateWinContext)(scenario.context, (0, tiles_js_1.isClosedHand)(scenario.melds), scenario.melds.length).map((message) => ({ code: "INVALID_CONTEXT", message })));
    if (unknownTiles.length === 0) {
        const knownCounts = (0, tiles_js_1.knownPhysicalCounts)({
            concealedTiles: scenario.concealedTiles,
            melds: scenario.melds,
            doraIndicators: scenario.doraIndicators,
            publicTiles: scenario.publicTiles,
            opponentDiscards: (_g = scenario.opponent) === null || _g === void 0 ? void 0 : _g.discards,
            opponentMelds: (_h = scenario.opponent) === null || _h === void 0 ? void 0 : _h.melds,
        });
        issues.push(...(0, tiles_js_1.validatePhysicalCounts)(knownCounts));
    }
    return issues;
}
function riskRank(level) {
    return { low: 0, medium: 1, high: 2, unknown: 3 }[level];
}
function legalWaitCopies(candidate) {
    return candidate.legalWaits.reduce((total, wait) => total + wait.remaining, 0);
}
function compareCandidates(left, right) {
    if (left.shanten !== right.shanten)
        return left.shanten - right.shanten;
    const leftWaits = legalWaitCopies(left);
    const rightWaits = legalWaitCopies(right);
    if (leftWaits !== rightWaits)
        return rightWaits - leftWaits;
    if (left.improvementCopies !== right.improvementCopies) {
        return right.improvementCopies - left.improvementCopies;
    }
    if (left.maxFan !== right.maxFan)
        return right.maxFan - left.maxFan;
    if (riskRank(left.risk.level) !== riskRank(right.risk.level)) {
        return riskRank(left.risk.level) - riskRank(right.risk.level);
    }
    return (0, tiles_js_1.tileIndex)(left.discard) - (0, tiles_js_1.tileIndex)(right.discard);
}
function analyzeScenario(scenario) {
    var _a, _b, _c;
    const started = Date.now();
    const issues = validateScenario(scenario);
    if (!scenario || issues.length > 0) {
        return {
            ok: false,
            issues,
            candidates: [],
            recommended: null,
            elapsedMs: Date.now() - started,
        };
    }
    const fixedMelds = scenario.melds.length;
    const concealedCounts = (0, tiles_js_1.countsFromTiles)(scenario.concealedTiles);
    const knownCounts = (0, tiles_js_1.knownPhysicalCounts)({
        concealedTiles: scenario.concealedTiles,
        melds: scenario.melds,
        doraIndicators: scenario.doraIndicators,
        publicTiles: scenario.publicTiles,
        opponentDiscards: (_a = scenario.opponent) === null || _a === void 0 ? void 0 : _a.discards,
        opponentMelds: (_b = scenario.opponent) === null || _b === void 0 ? void 0 : _b.melds,
    });
    const candidates = [];
    for (const discard of tiles_js_1.TILE_IDS) {
        const discardIndex = (0, tiles_js_1.tileIndex)(discard);
        if (concealedCounts[discardIndex] === 0)
            continue;
        const afterDiscard = [...concealedCounts];
        afterDiscard[discardIndex] -= 1;
        const shanten = (0, shanten_js_1.calculateShanten)(afterDiscard, fixedMelds);
        const improvements = [];
        const structuralWaits = [];
        for (let drawIndex = 0; drawIndex < tiles_js_1.TILE_IDS.length; drawIndex += 1) {
            const remaining = Math.max(0, 4 - knownCounts[drawIndex]);
            if (remaining === 0)
                continue;
            const afterDraw = [...afterDiscard];
            afterDraw[drawIndex] += 1;
            const nextShanten = (0, shanten_js_1.calculateShanten)(afterDraw, fixedMelds);
            const drawTile = (0, tiles_js_1.tileFromIndex)(drawIndex);
            if (nextShanten < shanten) {
                improvements.push({ tile: drawTile, remaining, nextShanten });
            }
            if (shanten === 0 && nextShanten === -1) {
                structuralWaits.push({
                    tile: drawTile,
                    remaining,
                    score: (0, scoring_js_1.scoreWinningHand)({
                        concealedTiles: (0, tiles_js_1.tilesFromCounts)(afterDraw),
                        melds: scenario.melds,
                        winTile: drawTile,
                        doraIndicators: scenario.doraIndicators,
                        context: scenario.context,
                    }),
                });
            }
        }
        const legalWaits = structuralWaits.filter((wait) => wait.score.legal);
        const improvementCopies = improvements.reduce((total, improvement) => total + improvement.remaining, 0);
        const risk = (0, defense_js_1.analyzeDefenseRisk)({
            discard,
            knownCounts,
            opponent: scenario.opponent,
        });
        candidates.push({
            discard,
            shanten,
            improvements,
            structuralWaits,
            legalWaits,
            improvementKinds: improvements.length,
            improvementCopies,
            maxFan: legalWaits.reduce((maximum, wait) => Math.max(maximum, wait.score.totalFan), 0),
            risk,
        });
    }
    candidates.sort(compareCandidates);
    return {
        ok: true,
        issues: [],
        candidates,
        recommended: (_c = candidates[0]) !== null && _c !== void 0 ? _c : null,
        elapsedMs: Date.now() - started,
    };
}
function candidateSummary(candidate) {
    if (candidate.shanten === 0) {
        if (candidate.legalWaits.length > 0) {
            return `听${candidate.legalWaits.map((wait) => (0, tiles_js_1.tileLabel)(wait.tile)).join("、")}`;
        }
        if (candidate.structuralWaits.length > 0)
            return "结构听牌，但当前没有可胡听口";
    }
    return `${candidate.shanten}向听 · ${candidate.improvementKinds}种进张`;
}
