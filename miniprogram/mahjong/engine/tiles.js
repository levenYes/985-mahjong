"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.TERMINAL_HONOR_INDICES = exports.TILE_IDS = void 0;
exports.isTileId = isTileId;
exports.tileIndex = tileIndex;
exports.tileFromIndex = tileFromIndex;
exports.tileLabel = tileLabel;
exports.tileShortLabel = tileShortLabel;
exports.isHonorIndex = isHonorIndex;
exports.isSuitedIndex = isSuitedIndex;
exports.suitOfIndex = suitOfIndex;
exports.rankOfIndex = rankOfIndex;
exports.isTerminalIndex = isTerminalIndex;
exports.isTerminalOrHonorIndex = isTerminalOrHonorIndex;
exports.nextDora = nextDora;
exports.emptyCounts = emptyCounts;
exports.countsFromTiles = countsFromTiles;
exports.tilesFromCounts = tilesFromCounts;
exports.physicalTilesForMeld = physicalTilesForMeld;
exports.isClosedHand = isClosedHand;
exports.knownPhysicalCounts = knownPhysicalCounts;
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
    "white",
];
const TILE_INDEX = new Map(exports.TILE_IDS.map((tile, index) => [tile, index]));
const HONOR_LABELS = {
    east: "东",
    south: "南",
    west: "西",
    north: "北",
    red: "中",
    green: "发",
    white: "白",
};
const SUIT_LABELS = {
    m: "万",
    p: "筒",
    s: "索",
};
const HONOR_DORA = [
    "east",
    "south",
    "west",
    "north",
    "red",
    "green",
    "white",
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
    33,
];
function isTileId(value) {
    return typeof value === "string" && TILE_INDEX.has(value);
}
function tileIndex(tile) {
    var _a;
    return (_a = TILE_INDEX.get(tile)) !== null && _a !== void 0 ? _a : -1;
}
function tileFromIndex(index) {
    const tile = exports.TILE_IDS[index];
    if (!tile) {
        throw new RangeError(`未知牌索引：${index}`);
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
    return (index % 9) + 1;
}
function isTerminalIndex(index) {
    const rank = rankOfIndex(index);
    return rank === 1 || rank === 9;
}
function isTerminalOrHonorIndex(index) {
    return isHonorIndex(index) || isTerminalIndex(index);
}
function nextDora(indicator) {
    const index = tileIndex(indicator);
    if (index < 27) {
        const suitStart = Math.floor(index / 9) * 9;
        const next = suitStart + ((index - suitStart + 1) % 9);
        return tileFromIndex(next);
    }
    const honorPosition = HONOR_DORA.indexOf(indicator);
    return HONOR_DORA[(honorPosition + 1) % HONOR_DORA.length];
}
function emptyCounts() {
    return Array.from({ length: exports.TILE_IDS.length }, () => 0);
}
function countsFromTiles(tiles) {
    const counts = emptyCounts();
    for (const tile of tiles)
        counts[tileIndex(tile)] += 1;
    return counts;
}
function tilesFromCounts(counts) {
    const tiles = [];
    counts.forEach((count, index) => {
        for (let copy = 0; copy < count; copy += 1)
            tiles.push(tileFromIndex(index));
    });
    return tiles;
}
function physicalTilesForMeld(meld) {
    const count = meld.kind === "pon" ? 3 : 4;
    return Array.from({ length: count }, () => meld.tile);
}
function isClosedHand(melds) {
    return melds.every((meld) => meld.kind === "concealedKan");
}
function knownPhysicalCounts({ concealedTiles, melds, doraIndicators = [], publicTiles = [], opponentDiscards = [], opponentMelds = [], }) {
    return countsFromTiles([
        ...concealedTiles,
        ...melds.flatMap(physicalTilesForMeld),
        ...doraIndicators,
        ...publicTiles,
        ...opponentDiscards,
        ...opponentMelds.flatMap(physicalTilesForMeld),
    ]);
}
function validatePhysicalCounts(counts) {
    const issues = [];
    counts.forEach((count, index) => {
        if (count > 4) {
            issues.push({
                code: "TOO_MANY_COPIES",
                message: `${tileLabel(tileFromIndex(index))}出现了${count}张，同一种牌最多4张。`,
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
        东: "east",
        南: "south",
        西: "west",
        北: "north",
        中: "red",
        发: "green",
        白: "white",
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
                throw new Error(`无法识别牌组：${chunk}`);
            result.push(honor);
        }
    }
    return result;
}
