const ROLES = {
    MERLIN: {
        id: 'merlin',
        name: '梅林',
        icon: '🧙',
        team: 'good',
        description: '你知道谁是坏人（奥伯伦、隐士除外），呆呆鸟也会出现在你的视野。开启刺杀时，好人达成阵营胜利条件后，刺客仍可尝试刺杀你。'
    },
    PERCIVAL: {
        id: 'percival',
        name: '派西维尔',
        icon: '🛡️',
        team: 'good',
        description: '你看到梅林与一名伪装者（莫甘娜优先；无莫甘娜时由幻术师顶替），需辨明谁是真梅林。抽牌规则保证你不会单认梅林。'
    },
    KNIGHT: {
        id: 'knight',
        name: '皇家骑士',
        icon: '⚜️',
        team: 'good',
        description: '开局随机获知一名除梅林以外的在场好人同伴。你无需畏惧终局刺杀，可暗中保他上车或高调带队替梅林挡刀。'
    },
    ASTROLOGER: {
        id: 'astrologer',
        name: '占星师',
        icon: '🧭',
        team: 'good',
        description: '开局自动占卜座次星象，私下获知：① 你的左右紧邻座位是否有邪恶气息（隐士除外，含奥伯伦与呆呆鸟）；② 全场坏人之间是否存在相邻连坐。'
    },
    INQUISITOR: {
        id: 'inquisitor',
        name: '审判官',
        icon: '🔍',
        team: 'good',
        description: '每局一次，白天随时点击底部按钮查看上一轮一名其他任务队员打出的牌（诡术师的首张无痕破坏牌会伪装为成功）。'
    },
    WITNESS: {
        id: 'witness',
        name: '见证者',
        icon: '🕯️',
        team: 'good',
        description: '每局一次，自第 2 轮起的技能窗口可任选两名其他在场玩家（不限同车），私下得知两人本局至今是否有人打过失败牌（诡术师首张破坏除外）。'
    },
    SPY: {
        id: 'spy',
        name: '密探',
        icon: '🔎',
        team: 'good',
        description: '每局一次，在技能窗口选择两名其他在场玩家，私下得知他们是否属于同一阵营（中立单独算一阵营；幻术师会被查验为好人阵营）。'
    },
    MARSHAL: {
        id: 'marshal',
        name: '统帅',
        icon: '👑',
        team: 'good',
        description: '每局一次，在队伍或放逐投票前可点亮「双倍票」，使你本轮投出的赞成或反对计为 2 票（开票仅提示出现加权票，不公开你的座号）。'
    },
    OATHKEEPER: {
        id: 'oathkeeper',
        name: '守誓者',
        icon: '🛡️',
        team: 'good',
        description: '每局一次，在技能窗口保护一名其他玩家，抵消本场任务完成前对他的第一次成功放逐。保护来源不公开，同一目标保护不叠加。'
    },
    LOYAL: {
        id: 'loyal',
        name: '忠臣',
        icon: '🗡️',
        team: 'good',
        description: '你是亚瑟阵营的忠诚骑士，通过发言、车次与票型找出坏人。'
    },

    ASSASSIN: {
        id: 'assassin',
        name: '刺客',
        icon: '🗡️',
        team: 'evil',
        description: '你知道其他坏人（奥伯伦除外）。开启刺杀时，即使你已被放逐，好人达成阵营胜利条件后你仍可刺杀一名玩家；刺中梅林则坏人翻盘。'
    },
    MORGANA: {
        id: 'morgana',
        name: '莫甘娜',
        icon: '🔮',
        team: 'evil',
        description: '你知道其他坏人。派西维尔在场时你伪装成梅林进入其视野；派西维尔未出场时，你私下获知此事并获得一个未出场的好人神职名供安全假跳。'
    },
    ILLUSIONIST: {
        id: 'illusionist',
        name: '幻术师',
        icon: '🪞',
        team: 'evil',
        description: '被密探查验阵营时你伪装显示为好人。无莫甘娜时你顶替进入派西维尔视野；其余情况下你私下获得一个不重复的未出场好人神职名供安全假跳。'
    },
    HERMIT: {
        id: 'hermit',
        name: '隐士',
        icon: '🌘',
        team: 'evil',
        description: '梅林与占星师邻座感应均看不到你。你与其他坏人正常互认（奥伯伦除外），适合潜伏伪装成铁好人上车。'
    },
    WITCHHUNTER: {
        id: 'witchhunter',
        name: '猎巫者',
        icon: '🦇',
        team: 'evil',
        description: '你与其他坏人正常互认。开局额外获得一条猎巫名单（锁定 2 名好人玩家，其中必有在场好人神职），助你与刺客精准缩小梅林范围。'
    },
    TRICKSTER: {
        id: 'trickster',
        name: '诡术师',
        icon: '🎭',
        team: 'evil',
        description: '你本局投出的第 1 张失败牌附带无痕伪装：正常破坏任务，但被审判官或见证者查验时均显示为成功牌；若本局无查牌神职，则开局获知一个未出场好人神职名。'
    },
    AGITATOR: {
        id: 'agitator',
        name: '煽动者',
        icon: '⚖️',
        team: 'evil',
        description: '每局一次，在投票前可暗中点亮「双倍票」使你本轮票重变为 2 票。开票提示与好人统帅完全相同，可强行控票并假跳统帅。'
    },
    OBERON: {
        id: 'oberon',
        name: '奥伯伦',
        icon: '🌑',
        team: 'evil',
        description: '混沌孤狼：梅林看不到你，其他坏人看不到你，你也看不到其他坏人，凭敏锐嗅觉制造混乱破坏任务。'
    },
    BLACKGUARD: {
        id: 'blackguard',
        name: '黑卫',
        icon: '⚔️',
        team: 'evil',
        description: '每局一次，在技能窗口保护一名其他玩家，抵消本场任务完成前对他的第一次成功放逐。与守誓者保护效果相同且来源不公开。'
    },
    MINION: {
        id: 'minion',
        name: '爪牙',
        icon: '👁',
        team: 'evil',
        description: '你知道其他坏人（奥伯伦除外），配合同伴掩护与破坏任务。'
    },

    SCAPEGOAT: {
        id: 'scapegoat',
        name: '呆呆鸟',
        icon: '🐑',
        team: 'neutral',
        description: '在梅林视角中你会被当成坏人。你的胜利条件是被放逐；被放逐时立即获胜。你整局最多提交 1 次失败牌。多个中立同时达标则共同获胜。'
    },
    GAMBLER: {
        id: 'gambler',
        name: '赌徒',
        icon: '🎲',
        team: 'neutral',
        description: '秘密预测前三场实际任务的成败（须至少包含一场成功和一场失败），全部命中且仍在场时立即获胜。开局随机生成默认预测，可在首次技能窗口修改。你只能提交成功牌。'
    },
    BOUNTY_HUNTER: {
        id: 'bountyhunter',
        name: '赏金客',
        icon: '🎯',
        team: 'neutral',
        description: '开局随机获得两名悬赏目标（优先一好一坏）。当两名目标均出局，或其中一人被放逐且另一人曾参与过失败任务时，仍在场的你立即获胜。你整局最多提交 1 次失败牌。'
    },
    ARMS_DEALER: {
        id: 'armsdealer',
        name: '军火商',
        icon: '💣',
        team: 'neutral',
        description: '梅林无法看出你。第 5 场实际任务结算完成时，只要你仍在场存活就立即获胜。你整局最多提交 2 次失败牌。多个中立同时达标则共同获胜。'
    },
    CULTIST: {
        id: 'cultist',
        name: '狂热者',
        icon: '🔥',
        team: 'neutral',
        description: '梅林无法看出你。当累计至少 2 名玩家被放逐、已完成至少 2 场实际任务且你仍在场存活时，立即获胜。你整局最多提交 2 次失败牌。多个中立同时达标则共同获胜。'
    }
};

const ALL_GOOD_GOD_IDS = ['percival', 'knight', 'astrologer', 'inquisitor', 'witness', 'spy', 'marshal', 'oathkeeper'];

const MISSION_SIZES = {
    5: [2, 3, 2, 3, 3],
    6: [2, 3, 4, 3, 4],
    7: [2, 3, 3, 4, 4],
    8: [3, 4, 4, 5, 5],
    9: [3, 4, 4, 5, 5],
    10: [3, 4, 4, 5, 5]
};

const ROLE_DISTRIBUTION = {
    5: {
        good: [ROLES.MERLIN, ROLES.PERCIVAL, ROLES.LOYAL],
        evil: [ROLES.MORGANA, ROLES.ASSASSIN],
        neutralCount: 0
    },
    6: {
        good: [ROLES.MERLIN, ROLES.PERCIVAL, ROLES.LOYAL, ROLES.LOYAL],
        evil: [ROLES.MORGANA, ROLES.ASSASSIN],
        neutralCount: 0
    },
    7: {
        good: [ROLES.MERLIN, ROLES.PERCIVAL, ROLES.LOYAL, ROLES.LOYAL],
        evil: [ROLES.MORGANA, ROLES.ASSASSIN],
        neutralCount: 1,
        neutralFallback: ROLES.LOYAL
    },
    8: {
        good: [ROLES.MERLIN, ROLES.PERCIVAL, ROLES.LOYAL, ROLES.LOYAL, ROLES.LOYAL],
        evil: [ROLES.MORGANA, ROLES.ASSASSIN],
        neutralCount: 1,
        neutralFallback: ROLES.LOYAL
    },
    9: {
        good: [ROLES.MERLIN, ROLES.PERCIVAL, ROLES.INQUISITOR, ROLES.LOYAL, ROLES.LOYAL, ROLES.LOYAL],
        evil: [ROLES.MORGANA, ROLES.ASSASSIN],
        neutralCount: 1,
        neutralFallback: ROLES.LOYAL
    },
    10: {
        good: [ROLES.MERLIN, ROLES.PERCIVAL, ROLES.INQUISITOR, ROLES.LOYAL, ROLES.LOYAL, ROLES.LOYAL],
        evil: [ROLES.MORGANA, ROLES.ASSASSIN, ROLES.MINION],
        neutralCount: 0,
        flexRoleMode: 'neutralWithOberonFallback'
    }
};

function assignRoles(playerIds, neutralPool) {
    const playerCount = playerIds.length;
    const distribution = ROLE_DISTRIBUTION[playerCount];

    if (!distribution) {
        throw new Error('Unsupported player count: ' + playerCount);
    }

    const allRoles = [...distribution.good, ...distribution.evil];
    const availableNeutralPool = Array.isArray(neutralPool) ? [...neutralPool] : [];

    for (let i = 0; i < (distribution.neutralCount || 0); i++) {
        const neutralRole = pickRandomRole(availableNeutralPool, distribution.neutralFallback || null);
        if (neutralRole) {
            allRoles.push(neutralRole);
        }
    }

    if (distribution.flexRoleMode === 'neutralWithOberonFallback') {
        allRoles.push(pickRandomRole(availableNeutralPool, ROLES.OBERON));
    }

    if (allRoles.length !== playerCount) {
        throw new Error('Role pool size mismatch for player count ' + playerCount);
    }

    const shuffledPlayers = shuffleList(playerIds);
    const shuffledRoles = shuffleList(allRoles);
    const assignments = {};

    for (let i = 0; i < shuffledPlayers.length; i++) {
        assignments[shuffledPlayers[i]] = shuffledRoles[i];
    }

    return assignments;
}

function normalizeRoleObj(roleOrId) {
    if (!roleOrId) return null;
    if (typeof roleOrId === 'object' && roleOrId.id) return roleOrId;
    return Object.values(ROLES).find((r) => r.id === roleOrId) || null;
}

function buildNightContext(allAssignments, playerOrder = null, rules = null, randomize = true) {
    const order = Array.isArray(playerOrder) && playerOrder.length
        ? [...playerOrder]
        : Object.keys(allAssignments || {});
    const roleMap = {};
    const dealtIds = new Set();
    for (const pid of order) {
        const r = normalizeRoleObj(allAssignments?.[pid]);
        if (r) {
            roleMap[pid] = r;
            dealtIds.add(r.id);
        }
    }

    const hasPercival = dealtIds.has('percival');
    const hasMorgana = dealtIds.has('morgana');
    const hasIllusionist = dealtIds.has('illusionist');
    const hasCardChecker = dealtIds.has('inquisitor') || dealtIds.has('witness');
    const maybeShuffle = (items) => randomize ? shuffleList(items) : [...items];

    // Candidate unpicked Good special roles: prioritize roles from this match's public random goodPool so fake-claims match the public card pool
    const poolGood = (rules?.goodSlots > 0 && Array.isArray(rules?.goodPool))
        ? rules.goodPool.filter((id) => !dealtIds.has(id) && id !== 'loyal')
        : [];
    const fallbackGood = ALL_GOOD_GOD_IDS.filter((id) => !dealtIds.has(id) && !poolGood.includes(id)
        && (id !== 'oathkeeper' || rules?.exileEnabled !== false));
    const unpickedQueue = [...maybeShuffle(poolGood), ...maybeShuffle(fallbackGood)];

    const alibis = {};
    const alibiRecipients = [];
    for (const pid of order) {
        const rid = roleMap[pid]?.id;
        if (rid === 'morgana' && !hasPercival) alibiRecipients.push(pid);
        else if (rid === 'illusionist' && (!hasPercival || hasMorgana)) alibiRecipients.push(pid);
        else if (rid === 'trickster' && !hasCardChecker) alibiRecipients.push(pid);
    }
    alibiRecipients.forEach((pid, idx) => {
        if (unpickedQueue[idx]) alibis[pid] = unpickedQueue[idx];
    });

    const knightTargets = {};
    for (const pid of order) {
        if (roleMap[pid]?.id !== 'knight') continue;
        const nonMerlinGood = maybeShuffle(order.filter((other) => other !== pid && roleMap[other]?.team === 'good' && roleMap[other]?.id !== 'merlin'));
        const anyGood = nonMerlinGood.length
            ? nonMerlinGood
            : maybeShuffle(order.filter((other) => other !== pid && roleMap[other]?.team === 'good'));
        if (anyGood[0]) knightTargets[pid] = anyGood[0];
    }

    const witchTargets = {};
    for (const pid of order) {
        if (roleMap[pid]?.id !== 'witchhunter') continue;
        const goodGods = maybeShuffle(order.filter((other) => other !== pid && roleMap[other]?.team === 'good' && roleMap[other]?.id !== 'loyal'));
        const loyals = maybeShuffle(order.filter((other) => other !== pid && roleMap[other]?.id === 'loyal'));
        const pair = [];
        if (goodGods[0]) pair.push(goodGods[0]);
        if (loyals[0]) pair.push(loyals[0]);
        else if (goodGods[1]) pair.push(goodGods[1]);
        if (pair.length) witchTargets[pid] = maybeShuffle(pair);
    }

    const astrologerInfo = {};
    if (order.length >= 3) {
        let adjacentEvilPair = false;
        for (let i = 0; i < order.length; i++) {
            const cur = roleMap[order[i]];
            const nxt = roleMap[order[(i + 1) % order.length]];
            if (cur?.team === 'evil' && nxt?.team === 'evil') {
                adjacentEvilPair = true;
                break;
            }
        }
        for (let i = 0; i < order.length; i++) {
            const pid = order[i];
            if (roleMap[pid]?.id !== 'astrologer') continue;
            const leftRole = roleMap[order[(i - 1 + order.length) % order.length]];
            const rightRole = roleMap[order[(i + 1) % order.length]];
            const hasAura = (r) => !!r && ((r.team === 'evil' && r.id !== 'hermit') || r.id === 'scapegoat');
            astrologerInfo[pid] = {
                neighborAlert: hasAura(leftRole) || hasAura(rightRole),
                adjacentEvilPair
            };
        }
    }

    return {
        order,
        hasPercival,
        hasMorgana,
        hasIllusionist,
        hasCardChecker,
        alibis,
        knightTargets,
        witchTargets,
        astrologerInfo
    };
}

function getNightInfo(myRole, allAssignments, myPlayerId, context = null) {
    const info = [];
    const role = normalizeRoleObj(myRole);
    if (!role) return info;

    const ctx = context || buildNightContext(allAssignments, Object.keys(allAssignments || {}), null, false);
    const alibiId = ctx.alibis?.[myPlayerId];
    const alibiRole = alibiId ? normalizeRoleObj(alibiId) : null;

    if (role.id === 'merlin') {
        const evilPlayers = [];
        for (const [playerId, rRaw] of Object.entries(allAssignments)) {
            const r = normalizeRoleObj(rRaw);
            if (playerId === myPlayerId || !r) continue;
            if (r.team === 'evil' && !['oberon', 'hermit'].includes(r.id)) {
                evilPlayers.push(playerId);
            }
            if (r.id === 'scapegoat') {
                evilPlayers.push(playerId);
            }
        }
        if (evilPlayers.length > 0) {
            info.push({ type: 'evil', label: '你看到以下是邪恶阵营', players: evilPlayers });
        }
    }

    if (role.id === 'percival') {
        const activeDisguiser = ctx.hasMorgana ? 'morgana' : (ctx.hasIllusionist ? 'illusionist' : null);
        const candidates = [];
        for (const [playerId, rRaw] of Object.entries(allAssignments)) {
            const r = normalizeRoleObj(rRaw);
            if (playerId === myPlayerId || !r) continue;
            if (r.id === 'merlin' || (activeDisguiser && r.id === activeDisguiser)) {
                candidates.push(playerId);
            }
        }
        if (candidates.length > 0) {
            info.push({ type: 'mystery', label: '这些人里有真梅林与伪装者', players: candidates });
        }
    }

    if (role.id === 'knight' && ctx.knightTargets?.[myPlayerId]) {
        info.push({
            type: 'ally_good',
            label: '你确认以下玩家是好人同伴（非梅林）',
            players: [ctx.knightTargets[myPlayerId]]
        });
    }

    if (role.id === 'astrologer' && ctx.astrologerInfo?.[myPlayerId]) {
        const astro = ctx.astrologerInfo[myPlayerId];
        info.push({
            type: 'astrology',
            label: '座次星象占卜',
            text: `${astro.neighborAlert ? '你的左右邻座中存在邪恶气息' : '你的左右邻座均无邪恶气息'}；${astro.adjacentEvilPair ? '全场存在坏人相邻连坐' : '全场坏人全部隔开入座（无连坐）'}`
        });
    }

    if (role.team === 'evil' && role.id !== 'oberon') {
        const fellowEvil = [];
        for (const [playerId, rRaw] of Object.entries(allAssignments)) {
            const r = normalizeRoleObj(rRaw);
            if (playerId === myPlayerId || !r) continue;
            if (r.team === 'evil' && r.id !== 'oberon') {
                fellowEvil.push(playerId);
            }
        }
        if (fellowEvil.length > 0) {
            info.push({ type: 'ally', label: '你的坏人同伴', players: fellowEvil });
        }
    }

    if (role.id === 'morgana' && !ctx.hasPercival) {
        info.push({
            type: 'alibi',
            label: '伪装假跳情报',
            text: alibiRole
                ? `派西维尔本局未出场；且好人【${alibiRole.name}】未出场，可安全穿衣假跳`
                : '派西维尔本局未出场，可大胆编造神职身份引导发言'
        });
    }

    if (role.id === 'illusionist') {
        if (ctx.hasPercival && !ctx.hasMorgana) {
            info.push({
                type: 'disguise',
                label: '幻象替补生效',
                text: '本局无莫甘娜，你已伪装成梅林进入派西维尔视野（且密探查验你时显示为好人）'
            });
        } else if (ctx.hasPercival && ctx.hasMorgana) {
            info.push({
                type: 'alibi',
                label: '幻术假跳情报',
                text: alibiRole
                    ? `莫甘娜已负责混淆派西；本局【${alibiRole.name}】未出场，供你安全假跳`
                    : '莫甘娜已负责混淆派西；密探查验你时显示为好人阵营'
            });
        } else {
            info.push({
                type: 'alibi',
                label: '幻术假跳情报',
                text: alibiRole
                    ? `派西维尔本局未出场；本局【${alibiRole.name}】未出场，供你安全假跳`
                    : '派西维尔本局未出场；密探查验你时显示为好人阵营'
            });
        }
    }

    if (role.id === 'trickster' && !ctx.hasCardChecker && alibiRole) {
        info.push({
            type: 'alibi',
            label: '诡术假跳情报',
            text: `本局无审判官与见证者；好人【${alibiRole.name}】未出场，供你安全假跳`
        });
    }

    if (role.id === 'witchhunter' && ctx.witchTargets?.[myPlayerId]?.length) {
        info.push({
            type: 'witch',
            label: '猎巫名单（其中必有好人神职）',
            players: ctx.witchTargets[myPlayerId]
        });
    }

    return info;
}

function pickRandomRole(pool, fallbackRole = null) {
    if (pool && pool.length > 0) {
        const randomIndex = Math.floor(Math.random() * pool.length);
        return pool.splice(randomIndex, 1)[0];
    }
    return fallbackRole;
}

function shuffleList(items) {
    const list = [...items];
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

function getNeutralRole(id) {
    switch (id) {
        case 'scapegoat':
            return ROLES.SCAPEGOAT;
        case 'armsdealer':
            return ROLES.ARMS_DEALER;
        case 'cultist':
            return ROLES.CULTIST;
        case 'gambler':
            return ROLES.GAMBLER;
        case 'bountyhunter':
            return ROLES.BOUNTY_HUNTER;
        default:
            return null;
    }
}

window.ROLES = ROLES;
window.ALL_GOOD_GOD_IDS = ALL_GOOD_GOD_IDS;
window.MISSION_SIZES = MISSION_SIZES;
window.ROLE_DISTRIBUTION = ROLE_DISTRIBUTION;
window.assignRoles = assignRoles;
window.buildNightContext = buildNightContext;
window.getNightInfo = getNightInfo;
window.getNeutralRole = getNeutralRole;
