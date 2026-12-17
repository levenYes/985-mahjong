"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateWinContext = validateWinContext;
exports.scoreWinningHand = scoreWinningHand;
exports.qualifiedFourthSetWaits = qualifiedFourthSetWaits;
exports.describeFullHand = describeFullHand;
const decompose_js_1 = require("./decompose.js");
const tiles_js_1 = require("./tiles.js");
const types_js_1 = require("./types.js");
const qualification = (code, label, fan) => ({
    code,
    label,
    fan,
    category: "qualification",
});
const bonus = (code, label, fan) => ({
    code,
    label,
    fan,
    category: "bonus",
});
function sumFan(entries) {
    return entries.reduce((total, entry) => total + entry.fan, 0);
}
function allPhysicalTiles(concealedTiles, melds) {
    return [...concealedTiles, ...melds.flatMap(tiles_js_1.physicalTilesForMeld)];
}
function doraCount(tiles, indicators) {
    const doraTargets = indicators.map(tiles_js_1.nextDora);
    return tiles.reduce((total, tile) => total + doraTargets.filter((target) => target === tile).length, 0);
}
function qualifiedFourthSetWaits(melds, indicators) {
    const fixedTiles = melds.flatMap(tiles_js_1.physicalTilesForMeld);
    const fixedDora = doraCount(fixedTiles, indicators);
    return tiles_js_1.TILE_IDS.filter(wait => {
        // Each fixed set already uses at least three copies of its tile.
        if (fixedTiles.includes(wait)) return false;
        const score = scoreWinningHand({
            concealedTiles: [wait, wait], melds, winTile: wait, context: { winMethod: "tsumo" }
        });
        return score.legal && score.totalFan + fixedDora >= 6;
    });
}
function suitFacts(counts) {
    const suits = new Set();
    let hasHonors = false;
    let hasSuited = false;
    counts.forEach((count, index) => {
        if (count === 0)
            return;
        if ((0, tiles_js_1.isHonorIndex)(index)) {
            hasHonors = true;
        }
        else {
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
        entries.push(facts.hasHonors
            ? qualification("half-flush", "混一色", 3)
            : qualification("full-flush", "清一色", 6));
    }
    const used = counts
        .map((count, index) => ({ count, index }))
        .filter(({ count }) => count > 0);
    const allHonors = used.length > 0 && used.every(({ index }) => (0, tiles_js_1.isHonorIndex)(index));
    const allTerminalOrHonor = used.length > 0 && used.every(({ index }) => (0, tiles_js_1.isTerminalOrHonorIndex)(index));
    const hasTerminal = used.some(({ index }) => (0, tiles_js_1.isTerminalIndex)(index));
    if (allHonors) {
        entries.push(qualification("all-honors", "字一色", 20));
    }
    else if (allTerminalOrHonor && facts.hasHonors && hasTerminal) {
        entries.push(qualification("mixed-terminals", "混老头", 9));
    }
    else if (allTerminalOrHonor && !facts.hasHonors && hasTerminal) {
        entries.push(qualification("pure-terminals", "清老头", 15));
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
    return new Set(decomposition.melds
        .filter((component) => component.type === "sequence")
        .map((component) => `${(0, tiles_js_1.suitOfIndex)(component.start)}:${(0, tiles_js_1.rankOfIndex)(component.start)}`));
}
function evaluateStandard(counts, decomposition, concealedCounts, winTile, melds) {
    const qualifications = compositionQualifications(counts);
    const absorbed = [];
    let absorbsMenzen = false;
    const allTriplets = decomposition.melds.every(isTripletLike);
    const tripletTiles = new Set(decomposition.melds.filter(isTripletLike).map((component) => component.tile));
    if (allTriplets)
        qualifications.push(qualification("all-triplets", "对对胡", 3));
    const dragonTriplets = [31, 32, 33].filter((index) => tripletTiles.has(index));
    if (dragonTriplets.length === 3) {
        qualifications.push(qualification("big-three-dragons", "大三元", 15));
    }
    else if (dragonTriplets.length === 2 && [31, 32, 33].includes(decomposition.pair)) {
        qualifications.push(qualification("small-three-dragons", "小三元", 10));
    }
    const windTriplets = [27, 28, 29, 30].filter((index) => tripletTiles.has(index));
    const bigFour = windTriplets.length === 4;
    if (bigFour) {
        qualifications.push(qualification("big-four-winds", "大四喜", 20));
    }
    else if (windTriplets.length === 3 && [27, 28, 29, 30].includes(decomposition.pair)) {
        qualifications.push(qualification("small-four-winds", "小四喜", 15));
        // 三副风牌加风将，只剩一副牌，混一色不再另计。
        removeQualification(qualifications, "half-flush", absorbed);
    }
    const sequences = sequenceKeys(decomposition);
    for (let suit = 0; suit < 3; suit += 1) {
        if (sequences.has(`${suit}:1`) &&
            sequences.has(`${suit}:4`) &&
            sequences.has(`${suit}:7`)) {
            qualifications.push(qualification("straight", "一条龙", 3));
            break;
        }
    }
    for (let start = 1; start <= 7; start += 1) {
        if (sequences.has(`0:${start}`) &&
            sequences.has(`1:${start}`) &&
            sequences.has(`2:${start}`)) {
            qualifications.push(qualification("three-color-straight", "三色同顺", 3));
            break;
        }
    }
    const allOutside = decomposition.melds.every(componentContainsTerminalOrHonor) &&
        (0, tiles_js_1.isTerminalOrHonorIndex)(decomposition.pair);
    if (allOutside) {
        const facts = suitFacts(counts);
        if (facts.hasHonors && facts.hasSuited) {
            qualifications.push(qualification("mixed-outside", "混全带幺九", 3));
        }
        else if (!facts.hasHonors && facts.hasSuited) {
            qualifications.push(qualification("pure-outside", "纯全带幺九", 9));
        }
    }
    const allConcealedTriplets = decomposition.melds.every((component) => isTripletLike(component) && component.concealed);
    if (allConcealedTriplets) {
        qualifications.push(qualification("tycoon", "四暗刻（大富豪）", 10));
        absorbsMenzen = true;
        removeQualification(qualifications, "all-triplets", absorbed);
    }
    if ((0, decompose_js_1.isPureNineGates)(concealedCounts, winTile) && melds.length === 0) {
        qualifications.push(qualification("pure-nine-gates", "纯正九莲宝灯", 20));
        removeQualification(qualifications, "full-flush", absorbed);
        removeQualification(qualifications, "half-flush", absorbed);
        removeQualification(qualifications, "straight", absorbed);
        absorbsMenzen = true;
    }
    const allKans = decomposition.melds.length === 4 && decomposition.melds.every((component) => component.type === "kong");
    if (allKans) {
        qualifications.push(qualification("eighteen-arhats", "十八罗汉", 18));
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
        absorbsMenzen,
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
        qualification("seven-pairs", "七对", 5),
        qualification("dragon-seven-pairs", "龙七对", 9),
        qualification("double-dragon-seven-pairs", "双龙七", 17),
        qualification("triple-dragon-seven-pairs", "三龙七", 33),
    ];
    return {
        shape: "seven-pairs",
        qualifications: [levels[Math.min(dragons, 3)], ...compositionQualifications(counts)],
        absorbed: ["门清"],
        absorbsMenzen: true,
    };
}
function contextQualifications(context) {
    const entries = [];
    if (context.heavenly)
        entries.push(qualification("heavenly", "天胡", 44));
    if (context.earthly)
        entries.push(qualification("earthly", "地胡", 22));
    return {
        entries,
        absorbsMenzen: context.heavenly || context.earthly,
    };
}
function contextBonuses(context, closed) {
    const bonuses = [];
    if (context.riichi)
        bonuses.push(context.openRiichi ? bonus("open-riichi", "明牌立直", 4) : bonus("riichi", "立直", 2));
    if (context.riichiDiscarder && context.winMethod === "ron")
        bonuses.push(bonus("riichi-discarder", "立直放炮", 2));
    if (context.kanDiscard && context.winMethod === "ron")
        bonuses.push(bonus("kan-discard", "杠炮", 2));
    if (context.firstRon && context.winMethod === "ron")
        bonuses.push(bonus("first-ron", "初炮", 2));
    if (context.firstTsumo && context.winMethod === "tsumo") {
        bonuses.push(bonus("first-tsumo", "初摸", 2));
    }
    if (context.rinshan)
        bonuses.push(bonus("rinshan", "杠上开花", 2));
    if (context.robbingKan)
        bonuses.push(bonus("robbing-kan", "抢杠胡", 2));
    if (context.haitei)
        bonuses.push(bonus("haitei", "海底捞月", 2));
    if (!closed && context.riichi) {
        return bonuses.filter((entry) => entry.code !== "riichi" && entry.code !== "open-riichi");
    }
    return bonuses;
}
function finishCandidate({ candidate, context, closed, dora, }) {
    const contextYaku = contextQualifications(context);
    const qualifications = [...candidate.qualifications, ...contextYaku.entries];
    const absorbed = [...candidate.absorbed];
    const absorbsMenzen = candidate.absorbsMenzen || contextYaku.absorbsMenzen;
    if (dora >= 3) {
        qualifications.push(qualification("three-dora", `三宝牌（${dora}张）`, dora));
    }
    const bonuses = contextBonuses(context, closed);
    if (closed && !absorbsMenzen)
        bonuses.unshift(bonus("closed-hand", "门清", 2));
    if (closed && absorbsMenzen && !absorbed.includes("门清"))
        absorbed.push("门清");
    if (dora > 0 && dora < 3)
        bonuses.push(bonus("dora", `宝牌×${dora}`, dora));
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
        reason: legal
            ? `${qualifications.map((entry) => entry.label).join("＋")}取得胡牌资格。`
            : "完成了牌形，但没有资格名目；门清、立直和少于三张宝牌都不能单独胡牌。",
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
        reason,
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
        issues.push("骰子点数必须是1至6的整数。");
    }
    if (context.riichi && !closed)
        issues.push("已经失去门清时不能立直。");
    if (context.firstRon && (!context.riichi || context.winMethod !== "ron")) {
        issues.push("初炮只在已立直且吃胡时成立。");
    }
    if (context.firstTsumo && (!context.riichi || context.winMethod !== "tsumo")) {
        issues.push("初摸只在已立直且自摸时成立。");
    }
    if (context.firstRon && context.firstTsumo) {
        issues.push("同一次和牌不能同时是初炮和初摸。");
    }
    if (context.rinshan && context.winMethod !== "tsumo") {
        issues.push("杠上开花必须是自摸。");
    }
    if (context.robbingKan && context.winMethod !== "ron") {
        issues.push("抢杠胡必须是吃胡。");
    }
    if (context.haitei && context.winMethod !== "tsumo") {
        issues.push("本规则只承认自摸的海底捞月，不承认河底捞鱼。");
    }
    if (context.heavenly && context.earthly) {
        issues.push("天胡与地胡不能同时成立。");
    }
    if ((context.heavenly || context.earthly) && meldCount > 0) {
        issues.push("天胡或地胡发生在任何碰杠之前，不能带有副露。");
    }
    if (context.earthly && context.winMethod !== "ron") {
        issues.push("地胡只承认非庄家吃胡庄家第一张弃牌。");
    }
    if ((context.heavenly || context.earthly) && context.riichi) {
        issues.push("天胡或地胡发生在立直之前，不能同时计算立直。");
    }
    return issues;
}
function scoreWinningHand(input) {
    var _a, _b, _c;
    const melds = [...((_a = input.melds) !== null && _a !== void 0 ? _a : [])];
    const doraIndicators = [...((_b = input.doraIndicators) !== null && _b !== void 0 ? _b : [])];
    const context = { ...types_js_1.DEFAULT_CONTEXT, ...((_c = input.context) !== null && _c !== void 0 ? _c : {}) };
    const expectedConcealed = 14 - melds.length * 3;
    if (input.concealedTiles.length !== expectedConcealed) {
        return invalidBreakdown(`当前副露数要求和牌时有${expectedConcealed}张暗牌，实际为${input.concealedTiles.length}张。`);
    }
    if (!input.concealedTiles.includes(input.winTile)) {
        return invalidBreakdown("和牌张不在最终暗牌中。");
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
                qualification("kokushi", "国士无双", 13 + Math.max(context.redDie, context.whiteDie)),
            ],
            absorbed: ["门清"],
            absorbsMenzen: true,
        });
    }
    if (melds.length === 0 && (0, decompose_js_1.isSevenPairs)(concealedCounts)) {
        candidates.push(sevenPairsCandidate(concealedCounts));
    }
    for (const decomposition of (0, decompose_js_1.decomposeStandard)(concealedCounts, melds)) {
        candidates.push(evaluateStandard(fullCounts, decomposition, concealedCounts, input.winTile, melds));
    }
    if (candidates.length === 0)
        return invalidBreakdown("当前牌张不能组成承认的完成形。");
    const completed = candidates.map((candidate) => finishCandidate({ candidate, context, closed, dora }));
    completed.sort(compareScores);
    return completed[0];
}
function describeFullHand(concealedTiles, melds) {
    const counts = (0, tiles_js_1.countsFromTiles)(allPhysicalTiles(concealedTiles, melds));
    return (0, tiles_js_1.tilesFromCounts)(counts);
}
