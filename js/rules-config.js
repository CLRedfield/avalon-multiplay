// Public, versioned recipes. This module never contains assigned identities or a shuffled deck.
const ROUND_EVENTS = {
    regroup: { name: '重整编队', pool: 'strategy', description: '队伍至少包含一名上一场队员、一名上一场未上车的玩家。' },
    rotation: { name: '圆桌轮值', pool: 'strategy', description: '本场首位队长额外顺延一位，之后正常轮换。' },
    truce: { name: '暂缓放逐', pool: 'strategy', description: '本场任务完成前不能发起放逐。' },
    scrutiny: { name: '审慎表决', pool: 'strategy', description: '本场前两次任务组队提案需至少三分之二（且高于过半一票）有效投票者同意，之后恢复过半表决；放逐仍需过半。' },
    reinforcement: { name: '临时增援', pool: 'chaos', description: '本场任务队伍增加一人，上限为尚未出局的人数。' },
    barrier: { name: '守护屏障', pool: 'chaos', description: '本场任务失败门槛增加一张，上限为任务人数。' },
    crisis: { name: '单点危机', pool: 'chaos', description: '本场任务只需一张失败牌就会失败。' },
    double: { name: '双倍战果', pool: 'chaos', description: '第 3 场起可触发：本场成败计为两点进度，累计三点触发阵营结算或刺杀。实际场次仍只增加一场。' }
};

const GameConfig = {
    version: 1,
    storageKey: 'avalon_workshop_templates_v1',
    role(id) { return Object.values(ROLES).find((role) => role.id === id); },
    clone(value) { return JSON.parse(JSON.stringify(value)); },
    eventIds(pool) { return Object.keys(ROUND_EVENTS).filter((id) => !pool || ROUND_EVENTS[id].pool === pool); },
    base(playerCount) {
        return {
            playerCount, roleCounts: {},
            goodSlots: 0, goodPool: [],
            evilSlots: 0, evilPool: [],
            neutralSlots: 0, neutralPool: [],
            missionSizes: [...MISSION_SIZES[playerCount]],
            missionFails: [1, 1, 1, playerCount >= 7 ? 2 : 1, 1],
            exileEnabled: true, maxExiles: null, rejectionLimit: 5, assassinationEnabled: true,
            eventPool: [], eventRounds: [true, true, true, true, true]
        };
    },
    possibleRoleIds(config) {
        if (!config || typeof config !== 'object') return [];
        return [...new Set([
            ...Object.keys(config.roleCounts || {}).filter((id) => (config.roleCounts[id] || 0) > 0),
            ...((config.goodSlots > 0 && Array.isArray(config.goodPool)) ? config.goodPool : []),
            ...((config.evilSlots > 0 && Array.isArray(config.evilPool)) ? config.evilPool : []),
            ...((config.neutralSlots > 0 && Array.isArray(config.neutralPool)) ? config.neutralPool : [])
        ])];
    },
    factionTargets(n, withNeutral = false) {
        const table = withNeutral
            ? [[2, 2], [3, 2], [4, 2], [5, 2], [5, 3], [6, 3]]
            : [[3, 2], [4, 2], [4, 3], [5, 3], [6, 3], [6, 4]];
        const [good, evil] = table[n - 5] || [3, 2];
        return { good, evil, neutral: withNeutral ? 1 : 0 };
    },
    preset(id = 'randomGods') {
        const names = {
            randomGods: '随机神职',
            classic: '经典纯享',
            party: '娱乐混战',
            light: '轻量推理',
            mist: '迷雾身份',
            council: '圆桌议会',
            legacy: '进阶混战',
            neutral: '中立博弈',
            chaos: '混沌盛宴'
        };
        if (!Object.hasOwn(names, id)) throw new Error('未知预设');
        const template = { version: this.version, id, name: names[id], variants: {} };
        const fill = (config, ids, count, filler) => {
            for (let i = 0; i < count; i++) {
                const role = ids[i] || filler;
                config.roleCounts[role] = (config.roleCounts[role] || 0) + 1;
            }
        };
        for (let n = 5; n <= 10; n++) {
            const config = this.base(n);
            config.exileEnabled = true;
            config.eventRounds = [true, true, true, true, true];
            if (id === 'randomGods') {
                const { good, evil } = this.factionTargets(n, false);
                const goodRandomSlots = n === 5 ? 1 : n <= 8 ? 2 : 3;
                const evilRandomSlots = n <= 6 ? 1 : 2;
                config.roleCounts.merlin = 1;
                config.roleCounts.assassin = 1;
                config.goodPool = ['percival', 'knight', 'astrologer', 'inquisitor', 'witness', 'spy', 'marshal'];
                config.goodSlots = goodRandomSlots;
                if (good - 1 - goodRandomSlots > 0) {
                    config.roleCounts.loyal = good - 1 - goodRandomSlots;
                }
                config.evilPool = n <= 6
                    ? ['morgana', 'illusionist', 'hermit', 'witchhunter', 'trickster', 'agitator']
                    : ['morgana', 'illusionist', 'hermit', 'oberon', 'witchhunter', 'trickster', 'agitator'];
                config.evilSlots = evilRandomSlots;
                if (evil - 1 - evilRandomSlots > 0) {
                    config.roleCounts.minion = evil - 1 - evilRandomSlots;
                }
                config.neutralSlots = 0;
                config.neutralPool = [];
                config.exileEnabled = false;
                config.maxExiles = null;
                config.assassinationEnabled = true;
                config.missionFails[3] = evil >= 3 ? 2 : 1;
                config.eventPool = [];
                config.eventRounds = [false, false, false, false, false];
            } else if (id === 'party') {
                const { good, evil } = this.factionTargets(n, true);
                const goodRandomSlots = n === 5 ? 1 : n <= 8 ? 2 : 3;
                const evilRandomSlots = n <= 7 ? 1 : 2;
                config.roleCounts.merlin = 1;
                config.roleCounts.assassin = 1;
                config.goodPool = ['percival', 'knight', 'astrologer', 'inquisitor', 'witness', 'spy', 'marshal', 'oathkeeper'];
                config.goodSlots = Math.min(goodRandomSlots, good - 1);
                if (good - 1 - config.goodSlots > 0) {
                    config.roleCounts.loyal = good - 1 - config.goodSlots;
                }
                config.evilPool = n <= 6
                    ? ['morgana', 'illusionist', 'hermit', 'witchhunter', 'trickster', 'agitator', 'blackguard']
                    : ['morgana', 'illusionist', 'hermit', 'oberon', 'witchhunter', 'trickster', 'agitator', 'blackguard'];
                config.evilSlots = Math.min(evilRandomSlots, evil - 1);
                if (evil - 1 - config.evilSlots > 0) {
                    config.roleCounts.minion = evil - 1 - config.evilSlots;
                }
                config.neutralSlots = 1;
                config.neutralPool = n === 5
                    ? ['scapegoat', 'gambler', 'bountyhunter']
                    : ['scapegoat', 'gambler', 'bountyhunter', 'armsdealer', 'cultist'];
                config.exileEnabled = true;
                config.maxExiles = n === 5 ? 1 : 2;
                config.assassinationEnabled = true;
                config.missionFails[3] = evil >= 3 ? 2 : 1;
                config.eventPool = this.eventIds('strategy');
                config.eventRounds = [false, true, true, true, false];
            } else if (id === 'classic') {
                const classicRecipes = {
                    5: [['merlin', 'percival', 'loyal'], ['morgana', 'assassin']],
                    6: [['merlin', 'percival', 'loyal', 'loyal'], ['morgana', 'assassin']],
                    7: [['merlin', 'percival', 'loyal', 'loyal'], ['morgana', 'assassin', 'oberon']],
                    8: [['merlin', 'percival', 'loyal', 'loyal', 'loyal'], ['morgana', 'assassin', 'minion']],
                    9: [['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'loyal'], ['morgana', 'assassin', 'hermit']],
                    10: [['merlin', 'percival', 'loyal', 'loyal', 'loyal', 'loyal'], ['morgana', 'assassin', 'hermit', 'oberon']]
                };
                const [goodIds, evilIds] = classicRecipes[n];
                for (const roleId of [...goodIds, ...evilIds]) {
                    config.roleCounts[roleId] = (config.roleCounts[roleId] || 0) + 1;
                }
                config.neutralSlots = 0;
                config.neutralPool = [];
                config.exileEnabled = false;
                config.maxExiles = null;
                config.assassinationEnabled = true;
                config.missionFails[3] = n >= 7 ? 2 : 1;
                config.eventPool = [];
                config.eventRounds = [false, false, false, false, false];
            } else if (id === 'legacy') {
                const legacyRecipes = {
                    5: [['merlin', 'percival', 'loyal'], ['morgana', 'assassin'], 0, false, null, 1],
                    6: [['merlin', 'percival', 'loyal', 'loyal'], ['morgana', 'assassin'], 0, true, 1, 1],
                    7: [['merlin', 'percival', 'loyal', 'loyal'], ['morgana', 'assassin'], 1, true, 2, 1],
                    8: [['merlin', 'percival', 'inquisitor', 'loyal', 'loyal'], ['morgana', 'assassin'], 1, true, 2, 1],
                    9: [['merlin', 'percival', 'inquisitor', 'loyal', 'loyal'], ['morgana', 'assassin', 'oberon'], 1, true, 2, 2],
                    10: [['merlin', 'percival', 'inquisitor', 'loyal', 'loyal', 'loyal'], ['morgana', 'assassin', 'oberon'], 1, true, 2, 2]
                };
                const [goodIds, evilIds, neutralSlots, exileEnabled, maxExiles, m4Fails] = legacyRecipes[n];
                for (const roleId of [...goodIds, ...evilIds]) {
                    config.roleCounts[roleId] = (config.roleCounts[roleId] || 0) + 1;
                }
                config.neutralSlots = neutralSlots;
                config.neutralPool = neutralSlots ? ['scapegoat', 'armsdealer', 'cultist'] : [];
                config.exileEnabled = exileEnabled;
                config.maxExiles = maxExiles;
                config.missionFails[3] = m4Fails;
            } else {
                const neutral = ['neutral', 'chaos'].includes(id);
                const [good, evil] = (neutral
                    ? [[2, 2], [3, 2], [4, 2], [5, 2], [5, 3], [6, 3]]
                    : [[3, 2], [4, 2], [4, 3], [5, 3], [6, 3], [6, 4]])[n - 5];
                let goodRoles, evilRoles;
                if (id === 'light') {
                    goodRoles = n <= 6 ? ['merlin'] : n <= 8 ? ['merlin', 'percival'] : ['merlin', 'percival', 'witness'];
                    evilRoles = n <= 6 ? ['assassin'] : n <= 8 ? ['assassin', 'morgana'] : ['assassin', 'morgana', 'hermit'];
                } else if (id === 'mist') {
                    goodRoles = n <= 6 ? ['merlin', 'percival', 'witness']
                        : n <= 9 ? ['merlin', 'percival', 'witness', 'spy']
                        : ['merlin', 'percival', 'witness', 'spy', 'inquisitor'];
                    evilRoles = n <= 6 ? ['assassin', 'morgana']
                        : n <= 9 ? ['assassin', 'morgana', 'hermit']
                        : ['assassin', 'morgana', 'hermit', 'illusionist'];
                } else if (id === 'council') {
                    goodRoles = n === 5 ? ['merlin', 'oathkeeper']
                        : n === 6 ? ['merlin', 'oathkeeper', 'witness']
                        : n <= 8 ? ['merlin', 'oathkeeper', 'witness', 'spy']
                        : ['merlin', 'percival', 'oathkeeper', 'witness', 'spy'];
                    evilRoles = n <= 6 ? ['assassin', 'blackguard']
                        : n <= 8 ? ['assassin', 'blackguard', 'hermit']
                        : n === 9 ? ['assassin', 'blackguard', 'morgana']
                        : ['assassin', 'blackguard', 'morgana', 'hermit'];
                } else {
                    goodRoles = n === 5 ? ['merlin', 'percival']
                        : n <= 7 ? ['merlin', 'oathkeeper', 'witness']
                        : n === 8 ? ['merlin', 'percival', 'oathkeeper', 'witness']
                        : ['merlin', 'percival', 'oathkeeper', 'witness', 'spy'];
                    evilRoles = n === 5 ? ['assassin', 'morgana']
                        : n <= 7 ? ['assassin', 'blackguard']
                        : n === 8 ? ['assassin', 'morgana']
                        : n === 9 ? ['assassin', 'morgana', 'blackguard']
                        : ['assassin', 'morgana', 'hermit'];
                }
                fill(config, goodRoles, good, 'loyal');
                fill(config, evilRoles, evil, 'minion');
                config.exileEnabled = !['light', 'mist'].includes(id);
                config.maxExiles = !config.exileEnabled ? null : (id === 'council' && n <= 6) || (neutral && n === 5) ? 1 : 2;
                config.neutralSlots = neutral ? 1 : 0;
                config.neutralPool = !neutral ? [] : n === 5 ? ['scapegoat', 'gambler']
                    : n === 6 ? ['scapegoat', 'gambler', 'bountyhunter']
                    : ['scapegoat', 'armsdealer', 'cultist', 'gambler', 'bountyhunter'];
                config.missionFails[3] = evil >= 3 ? 2 : 1;
                config.eventPool = id === 'council' ? this.eventIds('strategy') : id === 'chaos' ? this.eventIds() : [];
            }
            template.variants[n] = config;
        }
        return template;
    },
    presets() { return ['randomGods', 'classic', 'party'].map((id) => this.preset(id)); },
    validate(config, n = config?.playerCount) {
        const errors = [];
        if (!config || typeof config !== 'object' || !Number.isInteger(n) || n < 5 || n > 10) return ['人数必须为 5—10 人'];
        if (config.playerCount !== n) errors.push('配方人数不匹配');
        const counts = config.roleCounts;
        if (!counts || typeof counts !== 'object' || Array.isArray(counts)) return ['角色名额无效'];
        let total = 0, good = 0, evil = 0;
        for (const [id, count] of Object.entries(counts)) {
            const role = this.role(id);
            if (!role || !Number.isInteger(count) || count < 0 || count > 10) { errors.push('角色或名额无效：' + id); continue; }
            if (!['loyal', 'minion'].includes(id) && count > 1) errors.push(role.name + '最多一名');
            total += count;
            if (role.team === 'good') good += count;
            if (role.team === 'evil') evil += count;
        }
        const goodSlots = config.goodSlots ?? 0;
        const goodPool = config.goodPool ?? [];
        if (!Number.isInteger(goodSlots) || goodSlots < 0 || goodSlots > 10) errors.push('好人随机神职席位无效');
        else { total += goodSlots; good += goodSlots; }
        if (!Array.isArray(goodPool) || goodPool.length > 10 || new Set(goodPool).size !== goodPool.length
            || goodPool.some((id) => id === 'loyal' || this.role(id)?.team !== 'good')) {
            errors.push('好人随机神职池无效');
        } else {
            if (goodPool.some((id) => counts[id] > 0)) errors.push('必出好人角色不能同时出现在随机池中');
            if (goodSlots > goodPool.length) errors.push('好人候选神职少于随机席位');
        }

        const evilSlots = config.evilSlots ?? 0;
        const evilPool = config.evilPool ?? [];
        if (!Number.isInteger(evilSlots) || evilSlots < 0 || evilSlots > 10) errors.push('坏人随机神职席位无效');
        else { total += evilSlots; evil += evilSlots; }
        if (!Array.isArray(evilPool) || evilPool.length > 10 || new Set(evilPool).size !== evilPool.length
            || evilPool.some((id) => id === 'minion' || this.role(id)?.team !== 'evil')) {
            errors.push('坏人随机神职池无效');
        } else {
            if (evilPool.some((id) => counts[id] > 0)) errors.push('必出坏人角色不能同时出现在随机池中');
            if (evilSlots > evilPool.length) errors.push('坏人候选神职少于随机席位');
        }

        if (!Number.isInteger(config.neutralSlots) || config.neutralSlots < 0 || config.neutralSlots > 5) errors.push('中立随机席位无效');
        else total += config.neutralSlots;
        if (total !== n) errors.push(`角色总数为 ${total}，需要 ${n} 人`);
        if (!good || !evil) errors.push('至少需要一名好人和一名坏人');
        const pool = config.neutralPool;
        if (!Array.isArray(pool) || pool.length > 5 || new Set(pool).size !== pool.length || pool.some((id) => this.role(id)?.team !== 'neutral')) {
            errors.push('中立候选池无效');
        } else {
            if (pool.some((id) => counts[id] > 0)) errors.push('固定中立角色不能同时出现在随机池中');
            if (config.neutralSlots > pool.length) errors.push('中立候选数量少于随机席位');
        }
        for (const key of ['exileEnabled', 'assassinationEnabled']) if (typeof config[key] !== 'boolean') errors.push('规则开关无效');
        if (config.assassinationEnabled && (counts.merlin !== 1 || counts.assassin !== 1)) errors.push('开启刺杀必须将梅林和刺客设为必出');
        if (config.maxExiles !== null && (!Number.isInteger(config.maxExiles) || config.maxExiles < 0 || config.maxExiles > 10)) errors.push('放逐上限应为 0—10 或不限');
        if (!Number.isInteger(config.rejectionLimit) || config.rejectionLimit < 1 || config.rejectionLimit > 10) errors.push('连续否决上限应为 1—10');
        const possible = this.possibleRoleIds(config);
        for (const id of ['scapegoat', 'cultist', 'bountyhunter']) {
            if (!possible.includes(id)) continue;
            const needed = id === 'cultist' ? 2 : 1;
            if (!config.exileEnabled || (config.maxExiles !== null && config.maxExiles < needed)) errors.push(`${this.role(id).name}需要至少 ${needed} 次放逐机会`);
        }
        if (!Array.isArray(config.missionSizes) || config.missionSizes.length !== 5 || config.missionSizes.some((size) => !Number.isInteger(size) || size < 1 || size > n)) errors.push('五场任务人数必须在 1 至本局人数之间');
        if (!Array.isArray(config.missionFails) || config.missionFails.length !== 5 || config.missionFails.some((fails, i) => !Number.isInteger(fails) || fails < 1 || fails > config.missionSizes?.[i])) errors.push('失败门槛必须在 1 至对应任务人数之间');
        if (!Array.isArray(config.eventPool) || config.eventPool.length > 8 || new Set(config.eventPool).size !== config.eventPool.length || config.eventPool.some((id) => !Object.hasOwn(ROUND_EVENTS, id))) errors.push('事件池无效');
        if (!Array.isArray(config.eventRounds) || config.eventRounds.length !== 5 || config.eventRounds.some((value) => typeof value !== 'boolean')) errors.push('需要设置五场任务的事件开关');
        return errors;
    },
    normalizeTemplate(value) {
        if (!value || value.version !== this.version) throw new Error('模板版本不受支持');
        if (typeof value.name !== 'string' || !value.name.trim() || value.name.length > 40) throw new Error('模板名称需要 1—40 个字符');
        const template = { version: this.version, id: typeof value.id === 'string' ? value.id.slice(0, 80) : 'custom', name: value.name.trim(), variants: {} };
        for (let n = 5; n <= 10; n++) {
            const raw = value.variants?.[n];
            const config = raw && typeof raw === 'object' ? {
                goodSlots: 0, goodPool: [],
                evilSlots: 0, evilPool: [],
                ...raw
            } : raw;
            const errors = this.validate(config, n);
            if (errors.length) throw new Error(`${n} 人配置：${errors.join('；')}`);
            // Pick supported fields explicitly; imported metadata never becomes authority state.
            const clean = {};
            for (const key of Object.keys(this.base(n))) clean[key] = this.clone(config[key]);
            template.variants[n] = clean;
        }
        return template;
    },
    parse(text) {
        if (typeof text !== 'string' || text.length > 100000) throw new Error('模板文件过大');
        return this.normalizeTemplate(JSON.parse(text));
    },
    stringify(template) { return JSON.stringify(this.normalizeTemplate(template), null, 2); },
    resolve(settings, n) {
        const fallbackPreset = Array.isArray(settings?.neutralPool) ? 'legacy' : 'randomGods';
        const template = settings?.template ? this.normalizeTemplate(settings.template) : this.preset(fallbackPreset);
        const config = this.clone(template.variants[n]);
        // Compatibility for pre-workshop fixtures and settings, never for a frozen running game.
        if (!settings?.template && Array.isArray(settings?.neutralPool) && n >= 7) {
            config.neutralPool = [...settings.neutralPool];
            if (!config.neutralPool.length) {
                config.neutralSlots = 0;
                const fallback = n === 10 ? (config.roleCounts.oberon ? 'minion' : 'oberon') : 'loyal';
                config.roleCounts[fallback] = (config.roleCounts[fallback] || 0) + 1;
            }
        }
        const errors = this.validate(config, n);
        if (errors.length) throw new Error(errors.join('；'));
        return { ...config, version: this.version, templateId: template.id, templateName: template.name };
    },
    _combinations(items, k) {
        if (k <= 0) return [[]];
        if (!Array.isArray(items) || k > items.length) return [];
        const out = [];
        const walk = (start, acc) => {
            if (acc.length === k) { out.push(acc); return; }
            for (let i = start; i <= items.length - (k - acc.length); i++) {
                walk(i + 1, [...acc, items[i]]);
            }
        };
        walk(0, []);
        return out;
    },
    assign(playerIds, config) {
        const errors = this.validate(config, playerIds.length);
        if (errors.length) throw new Error(errors.join('；'));
        const fixedRoles = Object.entries(config.roleCounts).flatMap(([id, count]) => Array(count).fill(id));
        const goodCombos = this._combinations(config.goodPool || [], config.goodSlots || 0);
        const evilCombos = this._combinations(config.evilPool || [], config.evilSlots || 0);

        const allPairs = [];
        for (const g of goodCombos) {
            for (const e of evilCombos) {
                allPairs.push([g, e]);
            }
        }

        // Constraint 1 (Hard): Percival must NEVER appear without at least one disguiser (Morgana or Illusionist) when Merlin is on the board.
        const satisfiesPercivalRule = ([g, e]) => {
            const hasMerlin = fixedRoles.includes('merlin') || g.includes('merlin');
            const hasPercival = fixedRoles.includes('percival') || g.includes('percival');
            const hasDisguiser = fixedRoles.includes('morgana') || fixedRoles.includes('illusionist')
                || e.includes('morgana') || e.includes('illusionist');
            return !(hasMerlin && hasPercival && !hasDisguiser);
        };

        // Constraint 2 (Anti-Overlap): Prevent canceling/duplicate role pairs in random draws (double card-checkers, double shields, double 2x-voters).
        const satisfiesAntiOverlap = ([g, e]) => {
            const set = new Set([...fixedRoles, ...g, ...e]);
            if (set.has('inquisitor') && set.has('witness')) return false;
            if (set.has('oathkeeper') && set.has('blackguard')) return false;
            if (set.has('marshal') && set.has('agitator')) return false;
            return true;
        };

        const tier1 = allPairs.filter((pair) => satisfiesPercivalRule(pair) && satisfiesAntiOverlap(pair));
        const tier2 = tier1.length ? tier1 : allPairs.filter(satisfiesPercivalRule);
        const pool = tier2.length ? tier2 : allPairs;

        // Two-stage marginal-preserving sampling: pick Good draw uniformly among feasible Good draws first,
        // then pick Evil draw uniformly among compatible Evil draws so expanding Evil gods never starves Percival's spawn rate.
        const byGoodKey = new Map();
        for (const [g, e] of pool) {
            const key = g.join(',');
            if (!byGoodKey.has(key)) byGoodKey.set(key, { g, evilOptions: [] });
            byGoodKey.get(key).evilOptions.push(e);
        }
        const goodBuckets = [...byGoodKey.values()];
        const chosenBucket = goodBuckets[Math.floor(Math.random() * goodBuckets.length)];
        const pickedGood = chosenBucket ? chosenBucket.g : [];
        const pickedEvil = chosenBucket
            ? chosenBucket.evilOptions[Math.floor(Math.random() * chosenBucket.evilOptions.length)]
            : [];

        const roles = [
            ...fixedRoles,
            ...pickedGood,
            ...pickedEvil,
            ...shuffleList(config.neutralPool || []).slice(0, config.neutralSlots || 0)
        ];
        const shuffled = shuffleList(roles);
        return Object.fromEntries(playerIds.map((id, index) => [id, this.role(shuffled[index])]));
    },
    loadSaved() {
        const saved = JSON.parse(localStorage.getItem(this.storageKey) || '[]');
        if (!Array.isArray(saved) || saved.length > 50) throw new Error('保存的模板格式无效');
        return saved.map((template) => this.normalizeTemplate(template));
    },
    save(template) {
        const clean = this.normalizeTemplate(template);
        const saved = this.loadSaved().filter((item) => item.id !== clean.id);
        if (saved.length >= 50) throw new Error('最多保存 50 个模板');
        saved.push(clean);
        localStorage.setItem(this.storageKey, JSON.stringify(saved));
        return clean;
    }
};

window.ROUND_EVENTS = ROUND_EVENTS;
window.GameConfig = GameConfig;
