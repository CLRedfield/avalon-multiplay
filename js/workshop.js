const Workshop = {
    draft: null,
    count: 5,
    reference: 'roles',
    focusEntryId: null,
    spotlightRoleId: 'merlin',
    quickEditPending: false,
    skillKey: null,
    skillTargets: [],
    skillPredictions: [true, false, true],
    skillPending: false,
    clock: null,
    _lastEventRevealKey: null,

    GOOD_SPECIAL_IDS: ['merlin', 'percival', 'knight', 'astrologer', 'inquisitor', 'witness', 'spy', 'marshal', 'oathkeeper'],
    EVIL_SPECIAL_IDS: ['assassin', 'morgana', 'illusionist', 'hermit', 'witchhunter', 'trickster', 'agitator', 'oberon', 'blackguard'],
    NEUTRAL_IDS: ['scapegoat', 'gambler', 'bountyhunter', 'armsdealer', 'cultist'],

    e(value) { return UI.escapeHTML(value); },
    name(id) { return UI.seatLabel ? UI.seatLabel(id) : (GameManager.players[id]?.name || id); },
    names(ids) { return (ids || []).map((id) => this.name(id)).join('、'); },
    countPlayers() { return Object.values(RoomManager.latestPlayers || {}).filter((p) => p && !p.left && p.connected !== false).length; },
    template() { return RoomManager.latestSettings?.template || GameConfig.preset('randomGods'); },
    currentConfig() {
        if (GameManager.gameData?.rules) return GameManager.gameData.rules;
        if (RoomManager.currentRoom) {
            const n = Math.max(5, Math.min(10, this.countPlayers()));
            return this.template().variants[n];
        }
        return null;
    },

    init() {
        document.querySelectorAll('[data-close]').forEach((button) => button.addEventListener('click', () => document.getElementById(button.dataset.close)?.close()));
        document.querySelectorAll('[data-reference]').forEach((button) => button.addEventListener('click', () => this.openReference(button.dataset.reference)));
        document.querySelectorAll('dialog').forEach((dialog) => {
            dialog.addEventListener('click', (event) => {
                if (event.target === dialog) dialog.close();
            });
        });
        document.getElementById('template-name').addEventListener('input', () => { this.draft.name = document.getElementById('template-name').value; this.showErrors(); });
        document.getElementById('template-copy').addEventListener('click', () => {
            this.collect();
            this.draft.id = this.newId();
            this.draft.name = this.draft.name.slice(0, 35) + ' 副本';
            document.getElementById('template-name').value = this.draft.name;
            this.showErrors('已复制，可修改后保存');
        });
        document.getElementById('template-save').addEventListener('click', () => this.save());
        document.getElementById('template-apply').addEventListener('click', () => this.apply());
        document.getElementById('template-export').addEventListener('click', () => this.export());
        document.getElementById('template-import-btn')?.addEventListener('click', () => document.getElementById('template-import')?.click());
        document.getElementById('template-import').addEventListener('change', async (event) => {
            const file = event.target.files[0];
            event.target.value = '';
            if (!file) return;
            try {
                if (file.size > 100000) throw new Error('模板文件不能超过 100 KB');
                this.openEditor(GameConfig.parse(await file.text()), true);
            } catch (error) { UI.showToast('导入失败：' + error.message, 6000); }
        });
    },

    newId() { return 'custom_' + Date.now() + '_' + Math.random().toString(36).slice(2, 8); },

    bindRecipeChips(container) {
        if (!container) return;
        container.querySelectorAll('[data-focus-entry]').forEach((chip) => {
            chip.onclick = () => this.openReference('roles', chip.dataset.focusEntry);
        });
    },

    roleStateInConfig(config, roleId) {
        const role = GameConfig.role(roleId);
        if (!role) return 'off';
        if ((config.roleCounts?.[roleId] || 0) > 0) return 'fixed';
        if (role.team === 'good' && (config.goodSlots || 0) > 0 && (config.goodPool || []).includes(roleId)) return 'pool';
        if (role.team === 'evil' && (config.evilSlots || 0) > 0 && (config.evilPool || []).includes(roleId)) return 'pool';
        if (role.team === 'neutral' && (config.neutralSlots || 0) > 0 && (config.neutralPool || []).includes(roleId)) return 'pool';
        return 'off';
    },

    hasNeutralInConfig(config) {
        if (!config) return false;
        return (config.neutralSlots || 0) > 0
            || Object.entries(config.roleCounts || {}).some(([id, count]) => count > 0 && GameConfig.role(id)?.team === 'neutral');
    },

    rebalanceVariant(v, n, options = {}) {
        const withNeutral = options.withNeutral !== undefined ? options.withNeutral : this.hasNeutralInConfig(v);
        for (const id of this.NEUTRAL_IDS) delete v.roleCounts[id];

        if (withNeutral) {
            if (!Array.isArray(v.neutralPool) || v.neutralPool.length === 0) {
                v.neutralPool = n === 5
                    ? ['scapegoat', 'gambler', 'bountyhunter']
                    : [...this.NEUTRAL_IDS];
            }
            if (!v.exileEnabled) {
                const nonExile = v.neutralPool.filter((id) => !['scapegoat', 'cultist', 'bountyhunter'].includes(id));
                if (nonExile.length > 0) {
                    v.neutralPool = nonExile;
                } else {
                    v.exileEnabled = true;
                    v.maxExiles = Math.max(v.maxExiles || 2, 2);
                }
            }
            if (v.exileEnabled) {
                const needed = v.neutralPool.includes('cultist') ? 2 : (v.neutralPool.some((id) => ['scapegoat', 'bountyhunter'].includes(id)) ? 1 : 0);
                if (needed > 0 && v.maxExiles !== null && v.maxExiles < needed) {
                    v.maxExiles = needed;
                }
            }
            v.neutralSlots = 1;
        } else {
            v.neutralSlots = 0;
            v.neutralPool = [];
        }

        const { good: goodTarget, evil: evilTarget } = GameConfig.factionTargets(n, withNeutral);

        delete v.roleCounts.loyal;
        const fixedGood = this.GOOD_SPECIAL_IDS.filter((id) => (v.roleCounts[id] || 0) > 0);
        while (fixedGood.length > goodTarget) {
            const idx = fixedGood.findLastIndex((id) => id !== 'merlin' && id !== options.preferKeepId);
            const demoted = fixedGood.splice(idx >= 0 ? idx : fixedGood.length - 1, 1)[0];
            delete v.roleCounts[demoted];
            v.goodPool = v.goodPool || [];
            if (!v.goodPool.includes(demoted)) v.goodPool.push(demoted);
        }
        v.goodPool = (v.goodPool || []).filter((id) => this.GOOD_SPECIAL_IDS.includes(id) && !fixedGood.includes(id));
        const maxGoodRandom = Math.min(v.goodPool.length, goodTarget - fixedGood.length);
        if (maxGoodRandom <= 0) {
            v.goodSlots = 0;
        } else {
            const targetSlots = Number.isInteger(options.goodSlots) ? options.goodSlots : (v.goodSlots || 1);
            v.goodSlots = Math.max(1, Math.min(targetSlots, maxGoodRandom));
        }
        const loyalCount = goodTarget - fixedGood.length - v.goodSlots;
        if (loyalCount > 0) v.roleCounts.loyal = loyalCount;

        delete v.roleCounts.minion;
        const fixedEvil = this.EVIL_SPECIAL_IDS.filter((id) => (v.roleCounts[id] || 0) > 0);
        // Ensure fixed Percival + Merlin always has at least one possible disguiser so Percival never auto-solves Merlin
        const percivalFixed = (v.roleCounts.percival || 0) > 0 && (v.roleCounts.merlin || 0) > 0;
        const hasAnyDisguiser = fixedEvil.includes('morgana') || fixedEvil.includes('illusionist')
            || (v.evilPool || []).includes('morgana') || (v.evilPool || []).includes('illusionist');
        if (percivalFixed && !hasAnyDisguiser) {
            if (fixedEvil.length < evilTarget && (!v.evilPool || v.evilPool.length === 0)) {
                v.roleCounts.morgana = 1;
                fixedEvil.push('morgana');
            } else {
                v.evilPool = [...(v.evilPool || []), 'morgana'];
            }
        }
        while (fixedEvil.length > evilTarget) {
            const idx = fixedEvil.findLastIndex((id) => id !== 'assassin' && id !== options.preferKeepId);
            const demoted = fixedEvil.splice(idx >= 0 ? idx : fixedEvil.length - 1, 1)[0];
            delete v.roleCounts[demoted];
            v.evilPool = v.evilPool || [];
            if (!v.evilPool.includes(demoted)) v.evilPool.push(demoted);
        }
        v.evilPool = (v.evilPool || []).filter((id) => this.EVIL_SPECIAL_IDS.includes(id) && !fixedEvil.includes(id));
        const maxEvilRandom = Math.min(v.evilPool.length, evilTarget - fixedEvil.length);
        if (maxEvilRandom <= 0) {
            v.evilSlots = 0;
        } else {
            const targetSlots = Number.isInteger(options.evilSlots) ? options.evilSlots : (v.evilSlots || 1);
            v.evilSlots = Math.max(1, Math.min(targetSlots, maxEvilRandom));
        }
        const minionCount = evilTarget - fixedEvil.length - v.evilSlots;
        if (minionCount > 0) v.roleCounts.minion = minionCount;

        v.assassinationEnabled = (v.roleCounts.merlin === 1 && v.roleCounts.assassin === 1);
        v.missionFails = [1, 1, 1, evilTarget >= 3 ? 2 : 1, 1];
    },

    async applyQuickMutation(mutator) {
        if (this.quickEditPending || !RoomManager.isHost || RoomManager.roomState !== 'waiting') return;
        this.quickEditPending = true;
        try {
            const next = GameConfig.clone(this.template());
            next.id = 'custom_quick';
            next.name = '自选角色卡池';
            const activeN = Math.max(5, Math.min(10, this.countPlayers()));
            mutator(next, activeN);
            await RoomManager.updateTemplate(next);
        } catch (error) {
            UI.showToast(error.message || '更新角色配置失败');
        } finally {
            this.quickEditPending = false;
            this.renderLobby();
        }
    },

    cycleRoleCard(roleId) {
        const role = GameConfig.role(roleId);
        if (!role) return;
        this.spotlightRoleId = roleId;

        if (!RoomManager.isHost || RoomManager.roomState !== 'waiting') {
            this.renderLobby();
            return;
        }

        const activeN = Math.max(5, Math.min(10, this.countPlayers()));
        const curConfig = this.template().variants[activeN];
        const curState = this.roleStateInConfig(curConfig, roleId);

        if (role.team === 'neutral') {
            const nextOn = curState === 'off';
            this.applyQuickMutation((tpl) => {
                for (let n = 5; n <= 10; n++) {
                    const v = tpl.variants[n];
                    const pool = new Set(v.neutralPool || []);
                    if (nextOn) pool.add(roleId);
                    else pool.delete(roleId);
                    v.neutralPool = [...pool];
                    if (nextOn && ['scapegoat', 'bountyhunter', 'cultist'].includes(roleId)) {
                        v.exileEnabled = true;
                        v.maxExiles = Math.max(v.maxExiles || 2, 2);
                    }
                    this.rebalanceVariant(v, n, { withNeutral: v.neutralPool.length > 0 });
                }
            });
            return;
        }

        const nextState = curState === 'off' ? 'pool' : curState === 'pool' ? 'fixed' : 'off';
        this.applyQuickMutation((tpl) => {
            for (let n = 5; n <= 10; n++) {
                const v = tpl.variants[n];
                delete v.roleCounts[roleId];
                v.goodPool = (v.goodPool || []).filter((id) => id !== roleId);
                v.evilPool = (v.evilPool || []).filter((id) => id !== roleId);

                if (nextState === 'fixed') {
                    v.roleCounts[roleId] = 1;
                } else if (nextState === 'pool') {
                    if (role.team === 'good') v.goodPool.push(roleId);
                    else if (role.team === 'evil') v.evilPool.push(roleId);
                }
                if (nextState !== 'off' && ['oathkeeper', 'blackguard'].includes(roleId) && !v.exileEnabled) {
                    v.exileEnabled = true;
                    v.maxExiles = Math.max(v.maxExiles || 2, 2);
                }
                this.rebalanceVariant(v, n, { preferKeepId: nextState === 'fixed' ? roleId : null });
            }
        });
    },

    adjustRandomSlots(team, delta) {
        if (!RoomManager.isHost || RoomManager.roomState !== 'waiting') return;
        const activeN = Math.max(5, Math.min(10, this.countPlayers()));
        const cur = this.template().variants[activeN];
        const nextVal = (team === 'good' ? (cur.goodSlots || 0) : (cur.evilSlots || 0)) + delta;
        if (nextVal < 1) return;
        this.applyQuickMutation((tpl) => {
            for (let n = 5; n <= 10; n++) {
                const v = tpl.variants[n];
                this.rebalanceVariant(v, n, team === 'good' ? { goodSlots: nextVal } : { evilSlots: nextVal });
            }
        });
    },

    toggleQuickRule(kind) {
        if (!RoomManager.isHost || RoomManager.roomState !== 'waiting') return;
        const activeN = Math.max(5, Math.min(10, this.countPlayers()));
        const cur = this.template().variants[activeN];

        if (kind === 'neutral') {
            const turnOn = !this.hasNeutralInConfig(cur);
            this.applyQuickMutation((tpl) => {
                for (let n = 5; n <= 10; n++) {
                    const v = tpl.variants[n];
                    if (turnOn) {
                        v.neutralPool = n === 5 ? ['scapegoat', 'gambler', 'bountyhunter'] : [...this.NEUTRAL_IDS];
                        v.exileEnabled = true;
                        v.maxExiles = Math.max(v.maxExiles || 2, 2);
                    }
                    this.rebalanceVariant(v, n, { withNeutral: turnOn });
                }
            });
            return;
        }

        if (kind === 'exile') {
            const nextExile = !cur.exileEnabled;
            this.applyQuickMutation((tpl) => {
                for (let n = 5; n <= 10; n++) {
                    const v = tpl.variants[n];
                    v.exileEnabled = nextExile;
                    v.maxExiles = nextExile ? (n === 5 ? 1 : 2) : null;
                    if (!nextExile) {
                        for (const id of ['oathkeeper', 'blackguard']) {
                            delete v.roleCounts[id];
                            v.goodPool = (v.goodPool || []).filter((r) => r !== id);
                            v.evilPool = (v.evilPool || []).filter((r) => r !== id);
                        }
                        v.neutralPool = (v.neutralPool || []).filter((r) => !['scapegoat', 'bountyhunter', 'cultist'].includes(r));
                    }
                    this.rebalanceVariant(v, n, { withNeutral: this.hasNeutralInConfig(v) && (!nextExile ? v.neutralPool.length > 0 : true) });
                }
            });
            return;
        }

        if (kind === 'events') {
            const curPool = cur.eventPool || [];
            const nextMode = curPool.length === 0 ? 'strategy' : curPool.length <= 4 ? 'all' : 'off';
            this.applyQuickMutation((tpl) => {
                for (let n = 5; n <= 10; n++) {
                    const v = tpl.variants[n];
                    v.eventPool = nextMode === 'off' ? [] : nextMode === 'strategy' ? GameConfig.eventIds('strategy') : GameConfig.eventIds();
                    v.eventRounds = nextMode === 'off' ? [false, false, false, false, false] : [false, true, true, true, false];
                }
            });
        }
    },

    summary(config) {
        const fixedChips = Object.entries(config.roleCounts || {}).filter(([, count]) => count > 0)
            .map(([id, count]) => {
                const role = GameConfig.role(id);
                return `<button type="button" class="recipe-chip team-${role.team}" data-focus-entry="role-${role.id}">${role.icon} ${this.e(role.name)}${count > 1 ? ` ×${count}` : ''}</button>`;
            }).join('');
        const poolBlock = (slots, pool, label, teamClass) => slots > 0 && pool?.length
            ? `<div class="recipe-pool-block"><span class="recipe-subcaption">${label}（随机盲抽 ${slots} 种）：</span><div class="recipe-chip-list">${pool.map((id) => {
                const role = GameConfig.role(id);
                return `<button type="button" class="recipe-chip ${teamClass}" data-focus-entry="role-${role.id}">🎲 ${role.icon} ${this.e(role.name)}</button>`;
            }).join('')}</div></div>`
            : '';
        const eventText = config.eventPool?.length ? `${config.eventPool.length} 张事件卡` : '关闭';
        return `<div class="recipe-summary">
            <p class="recipe-subcaption">📌 必出角色（点击查看说明）：</p>
            <div class="recipe-chip-list">${fixedChips}</div>
            ${poolBlock(config.goodSlots, config.goodPool, '🔵 好人随机神职池', 'team-good')}
            ${poolBlock(config.evilSlots, config.evilPool, '🔴 坏人随机神职池', 'team-evil')}
            ${poolBlock(config.neutralSlots, config.neutralPool, '🟣 中立随机候选池', 'team-neutral')}
            <dl class="recipe-facts">
                <div><dt>五轮任务人数</dt><dd>${config.missionSizes.join(' / ')} 人</dd></div>
                <div><dt>第 4 轮门槛</dt><dd>${config.missionFails[3]} 张失败判败</dd></div>
                <div><dt>放逐投票</dt><dd>${!config.exileEnabled ? '关闭' : config.maxExiles === null ? '开启' : `最多 ${config.maxExiles} 次`}</dd></div>
                <div><dt>事件 / 刺杀</dt><dd>${eventText} · ${config.assassinationEnabled ? '有刺杀' : '无刺杀'}</dd></div>
            </dl></div>`;
    },

    renderLobby() {
        const mount = document.getElementById('workshop-lobby');
        if (!mount) return;
        const connected = this.countPlayers();
        const n = Math.max(5, Math.min(10, connected));
        const template = this.template();
        const config = template.variants[n];
        const host = RoomManager.isHost && RoomManager.roomState === 'waiting';
        const presets = GameConfig.presets();
        const matchedPreset = presets.find((p) => JSON.stringify(p.variants) === JSON.stringify(template.variants));
        const activePresetId = matchedPreset?.id || null;

        const hasNeutral = this.hasNeutralInConfig(config);
        const { good: goodTotal, evil: evilTotal } = GameConfig.factionTargets(n, hasNeutral);
        const loyalCount = config.roleCounts?.loyal || 0;
        const minionCount = config.roleCounts?.minion || 0;
        const fixedGoodCount = this.GOOD_SPECIAL_IDS.filter((id) => (config.roleCounts?.[id] || 0) > 0).length;
        const fixedEvilCount = this.EVIL_SPECIAL_IDS.filter((id) => (config.roleCounts?.[id] || 0) > 0).length;
        const maxGoodRandom = Math.min((config.goodPool || []).length, goodTotal - fixedGoodCount);
        const maxEvilRandom = Math.min((config.evilPool || []).length, evilTotal - fixedEvilCount);

        const renderRoleTile = (roleId) => {
            const role = GameConfig.role(roleId);
            const state = this.roleStateInConfig(config, roleId);
            const stateBadge = state === 'fixed' ? '必出' : state === 'pool' ? '🎲随机' : '';
            const isSpotlight = this.spotlightRoleId === roleId;
            return `<button type="button" class="ggd-role-tile team-${role.team} state-${state} ${isSpotlight ? 'is-spotlight' : ''}" data-role-tile="${role.id}">
                <span class="ggd-tile-icon">${role.icon}</span>
                <span class="ggd-tile-name">${this.e(role.name)}</span>
                ${stateBadge ? `<span class="ggd-tile-badge badge-${state}">${stateBadge}</span>` : ''}
            </button>`;
        };

        const renderSlotStepper = (team, slots, maxSlots) => {
            if (slots <= 0 || maxSlots <= 0) return '';
            if (!host) return `<span class="ggd-slot-pill">🎲 盲抽 ${slots} 种</span>`;
            return `<span class="ggd-slot-stepper">
                <span>🎲 抽</span>
                <button type="button" data-slot-team="${team}" data-slot-delta="-1" ${slots <= 1 ? 'disabled' : ''} aria-label="减少随机神职">−</button>
                <strong>${slots}</strong>
                <button type="button" data-slot-team="${team}" data-slot-delta="1" ${slots >= maxSlots ? 'disabled' : ''} aria-label="增加随机神职">+</button>
                <span>种</span>
            </span>`;
        };

        const presetIcons = { randomGods: '🎲', classic: '⚔️', party: '🎭' };
        const modeHeaderHTML = host
            ? `<div class="preset-segmented" role="tablist" aria-label="预设模式">
                ${presets.map((p) => `<button type="button" class="seg-btn ${activePresetId === p.id ? 'active' : ''}" data-preset-pick="${p.id}">${presetIcons[p.id] || '✨'} ${this.e(p.name)}</button>`).join('')}
               </div>`
            : `<div class="guest-mode-banner">
                <span>当前模式：<strong>${activePresetId ? `${presetIcons[activePresetId]} ${this.e(matchedPreset.name)}` : `✨ ${this.e(template.name)}`}</strong></span>
                <span class="hint" style="margin:0;">${connected < 5 ? '预览 5 人局' : `${n} 人局`}</span>
               </div>`;

        const eventCount = (config.eventPool || []).length;
        const eventSwitchLabel = eventCount === 0 ? '关' : eventCount <= 4 ? '策略' : '混搭';

        const spotRole = GameConfig.role(this.spotlightRoleId) || ROLES.MERLIN;
        const spotState = this.roleStateInConfig(config, spotRole.id);
        const spotTag = spotState === 'fixed' ? '必出' : spotState === 'pool' ? '🎲 随机候选' : '未启用';

        mount.innerHTML = `
            ${modeHeaderHTML}
            <div class="faction-quota-bar">
                <span class="quota-pill good">🔵 好人 ${goodTotal}</span>
                <span class="quota-pill evil">🔴 坏人 ${evilTotal}</span>
                ${hasNeutral ? '<span class="quota-pill neutral">🟣 中立 1</span>' : ''}
                <span class="quota-tip">${host ? '点卡片切换 必出 / 🎲随机 / 关闭' : '点角色卡可查看技能'}</span>
            </div>

            <div class="ggd-group">
                <div class="ggd-group-head">
                    <span class="ggd-group-title good">好人神职 <small>${loyalCount > 0 ? `空余补忠臣 ×${loyalCount}` : '全神阵容'}</small></span>
                    ${renderSlotStepper('good', config.goodSlots || 0, maxGoodRandom)}
                </div>
                <div class="ggd-role-grid">
                    ${this.GOOD_SPECIAL_IDS.map(renderRoleTile).join('')}
                </div>
            </div>

            <div class="ggd-group">
                <div class="ggd-group-head">
                    <span class="ggd-group-title evil">坏人神职 <small>${minionCount > 0 ? `空余补爪牙 ×${minionCount}` : '全神阵容'}</small></span>
                    ${renderSlotStepper('evil', config.evilSlots || 0, maxEvilRandom)}
                </div>
                <div class="ggd-role-grid">
                    ${this.EVIL_SPECIAL_IDS.map(renderRoleTile).join('')}
                </div>
            </div>

            <div class="ggd-switches-row">
                <button type="button" class="ggd-switch-pill ${hasNeutral ? 'is-on neutral' : ''}" data-quick-toggle="neutral" ${host ? '' : 'disabled'}>
                    🟣 中立：${hasNeutral ? '1席' : '关'}
                </button>
                <button type="button" class="ggd-switch-pill ${config.exileEnabled ? 'is-on' : ''}" data-quick-toggle="exile" ${host ? '' : 'disabled'}>
                    ⚖️ 放逐：${config.exileEnabled ? '开' : '关'}
                </button>
                <button type="button" class="ggd-switch-pill ${eventCount > 0 ? 'is-on amber' : ''}" data-quick-toggle="events" ${host ? '' : 'disabled'}>
                    ⚡ 事件：${eventSwitchLabel}
                </button>
            </div>

            ${hasNeutral ? `<div class="ggd-group neutral-group">
                <div class="ggd-group-head">
                    <span class="ggd-group-title neutral">中立候选池 <small>开局随机盲抽 1 人</small></span>
                </div>
                <div class="ggd-role-grid">
                    ${this.NEUTRAL_IDS.map(renderRoleTile).join('')}
                </div>
            </div>` : ''}

            <div class="ggd-spotlight">
                <div class="ggd-spotlight-head">
                    <strong>${spotRole.icon} ${this.e(spotRole.name)}</strong>
                    <span class="spot-state state-${spotState}">${spotTag}</span>
                </div>
                <p>${this.e(spotRole.description)}</p>
            </div>

            <div class="ggd-footer-links">
                <button type="button" id="lobby-guide" class="text-button">📖 30 秒新手规则</button>
                ${host ? '<button type="button" id="edit-template" class="text-button subtle-btn">高级参数 ▸</button>' : ''}
            </div>
        `;

        document.getElementById('lobby-guide').onclick = () => this.openReference('guide');
        mount.querySelectorAll('[data-role-tile]').forEach((btn) => {
            btn.onclick = () => this.cycleRoleCard(btn.dataset.roleTile);
        });

        if (host) {
            mount.querySelectorAll('[data-preset-pick]').forEach((btn) => {
                btn.onclick = async () => {
                    if (this.quickEditPending) return;
                    this.quickEditPending = true;
                    try {
                        await RoomManager.updateTemplate(GameConfig.preset(btn.dataset.presetPick));
                    } catch (error) {
                        UI.showToast(error.message);
                    } finally {
                        this.quickEditPending = false;
                        this.renderLobby();
                    }
                };
            });
            mount.querySelectorAll('[data-slot-team]').forEach((btn) => {
                btn.onclick = () => this.adjustRandomSlots(btn.dataset.slotTeam, Number(btn.dataset.slotDelta));
            });
            mount.querySelectorAll('[data-quick-toggle]').forEach((btn) => {
                btn.onclick = () => this.toggleQuickRule(btn.dataset.quickToggle);
            });
            const advBtn = document.getElementById('edit-template');
            if (advBtn) advBtn.onclick = () => this.openEditor(template);
        }
    },

    openEditor(template, copy = false) {
        this.draft = GameConfig.clone(template);
        if (copy || ['randomGods', 'classic', 'party', 'legacy', 'light', 'mist', 'council', 'neutral', 'chaos'].includes(template.id)) {
            this.draft.id = this.newId();
            this.draft.name = template.name.slice(0, 34) + ' 自定义';
        }
        this.count = Math.max(5, Math.min(10, this.countPlayers()));
        document.getElementById('template-name').value = this.draft.name;
        this.renderEditor();
        const dialog = document.getElementById('workshop-dialog');
        if (!dialog.open) dialog.showModal();
    },

    renderEditor() {
        const config = this.draft.variants[this.count];
        const tabs = document.getElementById('workshop-counts');
        tabs.innerHTML = Array.from({ length: 6 }, (_, i) => `<button type="button" data-count="${i + 5}" aria-pressed="${i + 5 === this.count}">${i + 5} 人</button>`).join('');
        tabs.querySelectorAll('button').forEach((button) => button.onclick = () => { this.collect(); this.count = Number(button.dataset.count); this.renderEditor(); });
        const checked = (on) => on ? 'checked' : '';
        const roles = ['good', 'evil', 'neutral'].map((team) => `<section class="editor-role-group"><h4>${({ good: '必出好人', evil: '必出坏人', neutral: '固定中立' })[team]}</h4>
            ${Object.values(ROLES).filter((role) => role.team === team).map((role) => `<label class="role-count-row"><span title="${this.e(role.description)}">${role.icon} ${role.name}</span><input type="number" data-role="${role.id}" min="0" max="${['loyal', 'minion'].includes(role.id) ? 10 : 1}" value="${config.roleCounts[role.id] || 0}" aria-label="${role.name}人数"></label>`).join('')}</section>`).join('');
        const same = (ids) => ids.length === config.eventPool.length && ids.every((id) => config.eventPool.includes(id));
        const mode = config.eventPool.length === 0 ? 'off' : same(GameConfig.eventIds('strategy')) ? 'strategy' : same(GameConfig.eventIds('chaos')) ? 'chaos' : same(GameConfig.eventIds()) ? 'all' : 'custom';
        document.getElementById('workshop-fields').innerHTML = `<section class="editor-section"><div class="section-heading"><h3>角色与随机池</h3><span id="role-total"></span></div><div class="role-editor-grid">${roles}</div>
            <div class="neutral-editor"><label>随机好人神职席位 <input id="good-slots" type="number" min="0" max="6" value="${config.goodSlots || 0}"></label>
            <div class="check-list">${this.GOOD_SPECIAL_IDS.map((id) => `<label><input type="checkbox" data-good-pool="${id}" ${checked((config.goodPool || []).includes(id))}>${GameConfig.role(id).name}</label>`).join('')}</div></div>
            <div class="neutral-editor"><label>随机坏人神职席位 <input id="evil-slots" type="number" min="0" max="6" value="${config.evilSlots || 0}"></label>
            <div class="check-list">${this.EVIL_SPECIAL_IDS.map((id) => `<label><input type="checkbox" data-evil-pool="${id}" ${checked((config.evilPool || []).includes(id))}>${GameConfig.role(id).name}</label>`).join('')}</div></div>
            <div class="neutral-editor"><label>随机中立席位 <input id="neutral-slots" type="number" min="0" max="5" value="${config.neutralSlots || 0}"></label>
            <div class="check-list">${this.NEUTRAL_IDS.map((id) => `<label><input type="checkbox" data-neutral="${id}" ${checked((config.neutralPool || []).includes(id))}>${GameConfig.role(id).name}</label>`).join('')}</div></div></section>
            <section class="editor-section"><h3>任务与胜负</h3><div class="check-list"><label><input id="exile-enabled" type="checkbox" ${checked(config.exileEnabled)}>允许放逐</label><label><input id="assassination-enabled" type="checkbox" ${checked(config.assassinationEnabled)}>开启刺杀</label></div>
            <div class="rule-inputs"><label>放逐上限<select id="exile-limit"><option value="unlimited" ${config.maxExiles === null ? 'selected' : ''}>不限</option>${Array.from({ length: 11 }, (_, i) => `<option value="${i}" ${config.maxExiles === i ? 'selected' : ''}>${i} 次</option>`).join('')}</select></label>
            <label>连续否决上限<input id="rejection-limit" type="number" min="1" max="10" value="${config.rejectionLimit}"></label></div>
            <div class="table-scroll"><table class="mission-editor"><caption>五轮任务人数与门槛</caption><thead><tr><th>规则</th>${[1, 2, 3, 4, 5].map((i) => `<th>第 ${i} 轮</th>`).join('')}</tr></thead><tbody>
            <tr><th>队员</th>${config.missionSizes.map((size, i) => `<td><input type="number" min="1" max="${this.count}" data-size="${i}" value="${size}" aria-label="第${i + 1}场队员人数"></td>`).join('')}</tr>
            <tr><th>失败牌</th>${config.missionFails.map((fails, i) => `<td><input type="number" min="1" max="${this.count}" data-fails="${i}" value="${fails}" aria-label="第${i + 1}场失败门槛"></td>`).join('')}</tr>
            <tr><th>抽事件</th>${config.eventRounds.map((on, i) => `<td><input type="checkbox" data-round="${i}" ${checked(on)} aria-label="第${i + 1}场抽事件"></td>`).join('')}</tr></tbody></table></div></section>
            <section class="editor-section"><h3>事件池</h3><label class="sr-only" for="event-mode">选择事件池</label><select id="event-mode">${[['off', '关闭事件'], ['strategy', '策略事件'], ['chaos', '混沌事件'], ['all', '全部混搭'], ['custom', '自选卡池']].map(([id, name]) => `<option value="${id}" ${id === mode ? 'selected' : ''}>${name}</option>`).join('')}</select>
            <div class="event-editor">${Object.entries(ROUND_EVENTS).map(([id, event]) => `<label class="event-option"><input type="checkbox" data-event="${id}" ${checked(config.eventPool.includes(id))}><span><strong>${event.name}</strong><small>${event.pool === 'strategy' ? '策略' : '混沌'} · ${event.description}</small></span></label>`).join('')}</div></section>`;
        document.getElementById('workshop-fields').querySelectorAll('input, select').forEach((input) => input.addEventListener('input', () => {
            this.collect();
            if (input.dataset.event) document.getElementById('event-mode').value = 'custom';
            this.showErrors();
        }));
        document.getElementById('event-mode').onchange = (event) => {
            const mode = event.target.value;
            if (mode === 'custom') return;
            config.eventPool = mode === 'off' ? [] : GameConfig.eventIds(mode === 'all' ? null : mode);
            this.renderEditor();
        };
        this.showErrors();
    },

    collect() {
        if (!this.draft) return;
        const config = this.draft.variants[this.count];
        const root = document.getElementById('workshop-fields');
        this.draft.name = document.getElementById('template-name').value;
        root.querySelectorAll('[data-role]').forEach((input) => { config.roleCounts[input.dataset.role] = input.valueAsNumber; });
        config.goodSlots = document.getElementById('good-slots').valueAsNumber;
        config.goodPool = [...root.querySelectorAll('[data-good-pool]:checked')].map((input) => input.dataset.goodPool);
        config.evilSlots = document.getElementById('evil-slots').valueAsNumber;
        config.evilPool = [...root.querySelectorAll('[data-evil-pool]:checked')].map((input) => input.dataset.evilPool);
        config.neutralSlots = document.getElementById('neutral-slots').valueAsNumber;
        config.neutralPool = [...root.querySelectorAll('[data-neutral]:checked')].map((input) => input.dataset.neutral);
        config.exileEnabled = document.getElementById('exile-enabled').checked;
        config.assassinationEnabled = document.getElementById('assassination-enabled').checked;
        config.maxExiles = document.getElementById('exile-limit').value === 'unlimited' ? null : Number(document.getElementById('exile-limit').value);
        config.rejectionLimit = document.getElementById('rejection-limit').valueAsNumber;
        root.querySelectorAll('[data-size]').forEach((input) => { config.missionSizes[Number(input.dataset.size)] = input.valueAsNumber; });
        root.querySelectorAll('[data-fails]').forEach((input) => { config.missionFails[Number(input.dataset.fails)] = input.valueAsNumber; });
        root.querySelectorAll('[data-round]').forEach((input) => { config.eventRounds[Number(input.dataset.round)] = input.checked; });
        config.eventPool = [...root.querySelectorAll('[data-event]:checked')].map((input) => input.dataset.event);
    },

    showErrors(message = '') {
        const errors = [];
        for (let n = 5; n <= 10; n++) errors.push(...GameConfig.validate(this.draft.variants[n], n).map((error) => `${n} 人：${error}`));
        if (!this.draft.name.trim()) errors.unshift('请填写模板名称');
        const status = document.getElementById('workshop-errors');
        status.classList.toggle('has-error', !!errors.length);
        status.textContent = errors.length ? errors.join('；') : message || '5—10 人配置均有效，可直接应用或保存。';
        ['template-save', 'template-apply', 'template-export'].forEach((id) => { document.getElementById(id).disabled = !!errors.length || (id === 'template-apply' && (!RoomManager.isHost || RoomManager.roomState !== 'waiting')); });
        const config = this.draft.variants[this.count];
        const total = Object.values(config.roleCounts).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0)
            + (config.goodSlots || 0) + (config.evilSlots || 0) + (config.neutralSlots || 0);
        document.getElementById('role-total').textContent = `${total} / ${this.count} 席`;
        return errors;
    },

    save() {
        this.collect();
        try { GameConfig.save(this.draft); this.showErrors('已保存到本机'); this.renderLobby(); }
        catch (error) { this.showErrors('保存失败：' + error.message); }
    },

    async apply() {
        this.collect();
        const button = document.getElementById('template-apply');
        button.disabled = true;
        try {
            await RoomManager.updateTemplate(this.draft);
            document.getElementById('workshop-dialog').close();
            UI.showToast('卡池配置已同步至全员');
        } catch (error) { this.showErrors(error.message); }
    },

    export() {
        this.collect();
        try {
            const url = URL.createObjectURL(new Blob([GameConfig.stringify(this.draft)], { type: 'application/json' }));
            const link = document.createElement('a');
            link.href = url; link.download = 'avalon-template.json'; document.body.appendChild(link); link.click(); link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
        } catch (error) { this.showErrors(error.message); }
    },

    updateGame(game) {
        const slot = document.getElementById('round-context');
        const detailBanner = document.getElementById('event-detail-banner');
        if (slot && detailBanner) {
            const event = game?.activeEvent && ROUND_EVENTS[game.activeEvent.id];
            if (game && event && game.phase !== 'night') {
                const eventKey = `${game.gameId}:${game.currentMission}:${game.activeEvent.id}`;
                if (this._lastEventRevealKey !== eventKey) {
                    this._lastEventRevealKey = eventKey;
                    detailBanner.hidden = false;
                }
                slot.innerHTML = `<button type="button" id="event-pill-toggle" class="event-badge-btn ${event.pool}">${this.e(event.name)}${game.activeEvent.revoked ? '(已撤)' : ''}</button>`;
                detailBanner.innerHTML = `<strong>${event.pool === 'chaos' ? '⚡ 混沌事件' : '📜 策略事件'} · ${this.e(event.name)}${game.activeEvent.revoked ? '（已撤销）' : ''}：</strong>${this.e(event.description)}`;
                document.getElementById('event-pill-toggle').onclick = () => {
                    detailBanner.hidden = !detailBanner.hidden;
                };
            } else {
                slot.innerHTML = game ? `<span class="score-mini-pill">好人 ${GameManager.missionScore(game, true)} : ${GameManager.missionScore(game, false)} 坏人</span>` : '';
                detailBanner.hidden = true;
                detailBanner.innerHTML = '';
            }
        }
        if (game?.phase !== 'roundSkill') { clearInterval(this.clock); this.clock = null; this.skillKey = null; }
        if (document.getElementById('reference-dialog')?.open) this.renderReference();
    },

    skillState(game) {
        return GameManager.privateGameId === game.gameId ? GameManager.privateExpansion : null;
    },

    syncSkillDraft(game) {
        const key = `${game.gameId}:${game.currentMission}`;
        if (this.skillKey !== key) {
            this.skillKey = key;
            this.skillTargets = [];
            this.skillPending = false;
            this.skillPredictions = [...(this.skillState(game)?.predictions || [true, false, true])];
        }
        const role = GameManager.getMyRole(game);
        const id = RoomManager.playerId;
        const eligibleTargets = GameManager.remainingPlayerIds(game).filter((pid) => pid !== id);
        this.skillTargets = this.skillTargets.filter((pid) => eligibleTargets.includes(pid));
        return { role, eligibleTargets };
    },

    toggleSkillTarget(playerId) {
        const game = GameManager.gameData;
        if (!game || game.phase !== 'roundSkill' || this.skillPending) return;
        const { role, eligibleTargets } = this.syncSkillDraft(game);
        if (!eligibleTargets.includes(playerId)) return;
        const count = ['spy', 'witness'].includes(role?.id) ? 2 : 1;
        if (this.skillTargets.includes(playerId)) {
            this.skillTargets = this.skillTargets.filter((item) => item !== playerId);
        } else if (count === 1) {
            this.skillTargets = [playerId];
        } else if (this.skillTargets.length < count) {
            this.skillTargets.push(playerId);
        }
        window.onGameChange?.(game);
    },

    renderSkillInRoom(game) {
        const { role, eligibleTargets } = this.syncSkillDraft(game);
        const state = this.skillState(game);
        const id = RoomManager.playerId;
        const active = GameManager.getActivePlayerIds(game).includes(id);
        const submitted = state?.submittedMission === game.currentMission;
        const canUse = state && !state.used && active && !submitted && (['witness', 'spy'].includes(role?.id)
            || (['oathkeeper', 'blackguard'].includes(role?.id) && GameManager.canExile(game)) || (role?.id === 'gambler' && game.currentMission === 0));
        const count = ['spy', 'witness'].includes(role?.id) ? 2 : 1;
        const validGambler = role?.id !== 'gambler' || (this.skillPredictions.includes(true) && this.skillPredictions.includes(false));

        UI.renderWerewolfSeats(GameManager.players, game, {
            selectableIds: canUse && role?.id !== 'gambler' && !this.skillPending ? eligibleTargets : [],
            skillTargets: this.skillTargets,
            onSelect: (pid) => this.toggleSkillTarget(pid)
        });

        let bodyHTML = '';
        if (!state || !role) {
            bodyHTML = '<p class="stage-sub">正在同步技能状态…</p>';
        } else if (submitted) {
            bodyHTML = '<p class="stage-pill-box">✓ 已确认，等待其余玩家…</p>';
        } else if (!active) {
            bodyHTML = '<p class="stage-sub">你已出局，等待在场玩家确认…</p>';
        } else if (canUse && role.id === 'gambler') {
            bodyHTML = `
                <p class="stage-sub">点按切换前三轮成败预测（须含胜与负）：</p>
                <div class="gambler-pills">
                    ${this.skillPredictions.map((val, idx) => `<button type="button" class="gambler-toggle ${val ? 'is-win' : 'is-fail'}" data-pred-idx="${idx}">第${idx + 1}轮：${val ? '成功' : '失败'}</button>`).join('')}
                </div>
            `;
        } else if (canUse) {
            const pickedText = this.skillTargets.length ? this.names(this.skillTargets) : `请点左右座位选 ${count} 人`;
            bodyHTML = `
                <p class="stage-sub"><strong>${role.icon} ${this.e(role.name)}</strong>：${role.id === 'witness' ? '请任选 2 名其他在场座位（排查至今是否出过失败牌）' : `请点选 ${count} 名其他在场座位`}</p>
                <div class="stage-pill-box">${this.e(pickedText)}</div>
            `;
        } else {
            bodyHTML = '<p class="stage-sub">本轮你无须发动技能，点下方「跳过」即可（加密同步不暴露身份）。</p>';
        }

        UI.renderCenterStage(`
            <div class="stage-card-inner">
                <div class="stage-clock-badge"><span id="skill-countdown">20s</span> · <span id="skill-progress">0/0</span></div>
                <h3 class="stage-title">🔒 回合前秘密行动</h3>
                ${bodyHTML}
            </div>
        `);

        document.querySelectorAll('[data-pred-idx]').forEach((btn) => {
            btn.onclick = () => {
                if (this.skillPending) return;
                const i = Number(btn.dataset.predIdx);
                this.skillPredictions[i] = !this.skillPredictions[i];
                this.renderSkillInRoom(game);
            };
        });

        if (!state || !role || submitted || !active) {
            UI.renderDockActions(`<div class="dock-status-text">${submitted ? '✓ 已响应，等待其他玩家…' : '等待秘密窗口结束…'}</div>`);
        } else {
            const useDisabled = this.skillPending || !validGambler || (role.id !== 'gambler' && this.skillTargets.length !== count);
            UI.renderDockActions(`
                <button id="skill-pass" type="button" class="btn btn-secondary" ${this.skillPending ? 'disabled' : ''}>
                    <span>${role.id === 'gambler' ? '保留默认' : '跳过'}</span>
                </button>
                ${canUse ? `<button id="skill-use" type="button" class="btn btn-primary" ${useDisabled ? 'disabled' : ''}><span>${role.id === 'gambler' ? '确认预测' : '✨ 发动技能'}</span></button>` : ''}
            `);
            document.getElementById('skill-pass').onclick = () => this.submitSkill('pass');
            if (document.getElementById('skill-use')) document.getElementById('skill-use').onclick = () => this.submitSkill('use');
        }

        const tick = () => {
            const seconds = Math.max(0, Math.ceil((GameManager.gameData?.skillDeadline - Date.now()) / 1000));
            const cdEl = document.getElementById('skill-countdown');
            const pgEl = document.getElementById('skill-progress');
            if (cdEl) cdEl.textContent = `${seconds}s`;
            if (pgEl) pgEl.textContent = `已确认 ${GameManager.gameData?.skillSubmittedCount || 0}/${GameManager.getActivePlayerIds().length}`;
        };
        clearInterval(this.clock); tick(); this.clock = setInterval(tick, 250);
    },

    async submitSkill(choice) {
        if (this.skillPending) return;
        this.skillPending = true;
        const key = this.skillKey;
        if (GameManager.gameData?.phase === 'roundSkill') this.renderSkillInRoom(GameManager.gameData);
        try { await database.sendAction('submitRoundSkill', { choice, targets: [...this.skillTargets], predictions: [...this.skillPredictions] }, { sealToHost: true }); }
        catch (error) { UI.showToast(error.message); }
        finally {
            this.skillPending = false;
            if (this.skillKey === key && GameManager.gameData?.phase === 'roundSkill') this.renderSkillInRoom(GameManager.gameData);
        }
    },

    openReference(kind, focusEntryId = null) {
        this.reference = kind;
        this.focusEntryId = focusEntryId;
        this.renderReference();
        const dialog = document.getElementById('reference-dialog');
        if (!dialog.open) dialog.showModal();
        if (focusEntryId) {
            const target = document.getElementById(focusEntryId);
            if (target) {
                const parentDetails = target.closest('details');
                if (parentDetails) parentDetails.open = true;
                target.scrollIntoView({ block: 'center', behavior: 'smooth' });
            }
        }
    },

    resultText(result) {
        const names = this.names(result.targets);
        if (result.kind === 'spy') return `${names}：${result.sameTeam ? '同一阵营' : '不同阵营'}`;
        if (result.kind === 'witness') return `截至第 ${result.mission} 轮，${names}：${result.hasFail ? '至少一人打过失败牌' : '均未查出失败牌'}`;
        return `第 ${result.mission} 轮，已保护 ${names}（本轮结束到期）`;
    },

    guideHTML() {
        return `<div class="guide-cards">
            <section class="guide-card">
                <h3>🎯 胜负条件</h3>
                <ul>
                    <li><strong style="color: var(--good-color);">🔵 好人阵营</strong>：累计 <strong>3 点任务成功</strong>，并在终局刺杀中藏好<strong>梅林</strong>。</li>
                    <li><strong style="color: var(--evil-color);">🔴 坏人阵营</strong>：累计 <strong>3 点任务失败</strong>，或令提案<strong>连续 5 次被否决</strong>，或终局<strong>刺中梅林</strong>翻盘。</li>
                    <li><strong style="color: var(--neutral-color);">🟣 中立角色</strong>（娱乐混战开启）：各自达成专属目标（如呆呆鸟被放逐、赌徒猜中前 3 轮等）即刻单独或共同获胜。</li>
                </ul>
            </section>
            <section class="guide-card">
                <h3>🎲 鹅鸭杀式盲抽神职怎么玩？</h3>
                <ol>
                    <li><strong>必出 + 随机盲抽</strong>：标记「必出」的角色一定在场；标记「🎲随机」的神职会按设定数量秘密抽取，终局前没人知道具体抽到了哪几个神职（坏人也可焊跳随机池里的好人神职！）。</li>
                    <li><strong>每轮四步</strong>：队长点座位组队 → 全员赞成/反对亮票 → 车上队员匿名出牌 → 法官台洗牌翻开结果。</li>
                </ol>
            </section>
        </div>`;
    },

    rolesCatalogHTML() {
        const config = this.currentConfig();
        const renderRoleItem = (role, extraTag = '') => `<article id="role-${role.id}" class="catalog-entry ${this.focusEntryId === 'role-' + role.id ? 'is-focused' : ''}">
            <h4>${role.icon} ${role.name} <small class="catalog-team-badge ${role.team}">${({ good: '好人', evil: '坏人', neutral: '中立' })[role.team]}</small>${extraTag}</h4>
            <p>${this.e(role.description)}</p></article>`;
        const renderEventItem = ([id, event]) => `<article id="event-${id}" class="catalog-entry ${this.focusEntryId === 'event-' + id ? 'is-focused' : ''}">
            <h4>⚡ ${event.name} <small class="catalog-team-badge">${event.pool === 'strategy' ? '策略事件' : '混沌事件'}</small></h4>
            <p>${this.e(event.description)}</p></article>`;

        if (!config) {
            return `<p class="hint">共 19 种角色 · 8 张事件卡。进房后此处将自动置顶本局必出与随机池角色。</p>
                ${['good', 'evil', 'neutral'].map((team) => `<section class="reference-section"><h3>${({ good: '🔵 好人阵营', evil: '🔴 坏人阵营', neutral: '🟣 中立阵营' })[team]}</h3>${Object.values(ROLES).filter((role) => role.team === team).map((r) => renderRoleItem(r)).join('')}</section>`).join('')}
                ${['strategy', 'chaos'].map((pool) => `<section class="reference-section"><h3>${pool === 'strategy' ? '策略事件' : '混沌事件'}</h3>${Object.entries(ROUND_EVENTS).filter(([, event]) => event.pool === pool).map(renderEventItem).join('')}</section>`).join('')}`;
        }

        const fixedRoles = Object.keys(config.roleCounts || {}).filter((id) => (config.roleCounts[id] || 0) > 0).map((id) => GameConfig.role(id)).filter(Boolean);
        const randomGoodRoles = (config.goodSlots > 0 ? config.goodPool || [] : []).map((id) => GameConfig.role(id)).filter(Boolean);
        const randomEvilRoles = (config.evilSlots > 0 ? config.evilPool || [] : []).map((id) => GameConfig.role(id)).filter(Boolean);
        const randomNeutralRoles = (config.neutralSlots > 0 ? config.neutralPool || [] : []).map((id) => GameConfig.role(id)).filter(Boolean);

        const activeRoleSet = new Set(GameConfig.possibleRoleIds(config));
        const unusedRoles = Object.values(ROLES).filter((role) => !activeRoleSet.has(role.id));
        const activeEvents = Object.entries(ROUND_EVENTS).filter(([id]) => (config.eventPool || []).includes(id));

        return `
            <section class="reference-section">
                <h3>📌 本局必出角色</h3>
                ${fixedRoles.map((r) => renderRoleItem(r, (config.roleCounts[r.id] > 1 ? `<small class="catalog-team-badge">×${config.roleCounts[r.id]}</small>` : ''))).join('')}
            </section>
            ${randomGoodRoles.length ? `<section class="reference-section">
                <h3>🎲 好人随机神职池（秘密抽 ${config.goodSlots} 种）</h3>
                ${randomGoodRoles.map((r) => renderRoleItem(r)).join('')}
            </section>` : ''}
            ${randomEvilRoles.length ? `<section class="reference-section">
                <h3>🎲 坏人随机神职池（秘密抽 ${config.evilSlots} 种）</h3>
                ${randomEvilRoles.map((r) => renderRoleItem(r)).join('')}
            </section>` : ''}
            ${randomNeutralRoles.length ? `<section class="reference-section">
                <h3>🟣 中立随机候选池（秘密抽 ${config.neutralSlots} 人）</h3>
                ${randomNeutralRoles.map((r) => renderRoleItem(r)).join('')}
            </section>` : ''}
            ${activeEvents.length ? `<section class="reference-section"><h3>⚡ 本局事件池（${activeEvents.length} 张）</h3>${activeEvents.map(renderEventItem).join('')}</section>` : ''}
            ${unusedRoles.length ? `<details class="unused-catalog"><summary>查看本局未启用的其余角色（${unusedRoles.length} 种）</summary>
                <section class="reference-section">${unusedRoles.map((r) => renderRoleItem(r)).join('')}</section>
            </details>` : ''}
        `;
    },

    renderReferenceTabs() {
        const tabsEl = document.getElementById('reference-tabs');
        if (!tabsEl) return;
        const inGame = !!GameManager.gameData;
        const inRoom = !!RoomManager.currentRoom;
        const tabs = [
            ['roles', inRoom || inGame ? '🎭 本局卡池' : '🎭 全部角色'],
            ['guide', '📖 怎么玩'],
            ...(inGame ? [['intel', '🕵️ 我的情报'], ['history', GameManager.gameData?.phase === 'ended' ? '📊 复盘表' : '🕒 票型记录']] : [])
        ];
        if (!tabs.some(([id]) => id === this.reference)) this.reference = tabs[0][0];
        tabsEl.innerHTML = tabs.map(([id, label]) => `<button type="button" data-ref-tab="${id}" aria-pressed="${this.reference === id}">${label}</button>`).join('');
        tabsEl.querySelectorAll('[data-ref-tab]').forEach((btn) => {
            btn.onclick = () => {
                this.reference = btn.dataset.refTab;
                this.focusEntryId = null;
                this.renderReference();
            };
        });
    },

    renderReference() {
        const root = document.getElementById('reference-content');
        const title = document.getElementById('reference-title');
        const dialog = document.getElementById('reference-dialog');
        if (!root || !title || !dialog) return;
        const game = GameManager.gameData;
        const scroll = dialog.scrollTop;
        this.renderReferenceTabs();

        if (this.reference === 'guide') {
            title.textContent = '30 秒速通指南';
            root.innerHTML = this.guideHTML();
        } else if (this.reference === 'roles') {
            title.textContent = this.currentConfig() ? '本局角色卡池' : '全部角色图鉴';
            root.innerHTML = this.rolesCatalogHTML();
        } else if (this.reference === 'intel') {
            title.textContent = '我的秘密情报';
            const state = game && this.skillState(game);
            const info = GameManager.privateGameId === game?.gameId ? GameManager.privateNightInfo : [];
            root.innerHTML = `<p class="hint">仅你可见，身边有人时注意防窥。</p>${info.map((item) => `<article class="catalog-entry"><h4>${this.e(item.label)}</h4><p>${this.e(item.text || this.names(item.players))}</p></article>`).join('')}
                ${state?.predictions ? `<p class="intel-line">🎲 前三轮预测：${state.predictions.map((v) => v ? '成功' : '失败').join(' / ')}</p>` : ''}
                ${state?.bountyTargets ? `<p class="intel-line">🎯 悬赏目标：${this.e(this.names(state.bountyTargets))}</p>` : ''}
                ${(state?.results || []).map((result) => `<p class="intel-line">✨ ${this.e(this.resultText(result))}</p>`).join('')}
                ${GameManager.lastPrivateInquisitorResult?.gameId === game?.gameId ? `<p class="intel-line">🔍 审判官：${this.e(GameManager.lastPrivateInquisitorResult.player)} 在第 ${GameManager.lastPrivateInquisitorResult.mission} 轮提交 ${['Fail', '失败', false].includes(GameManager.lastPrivateInquisitorResult.vote) ? '失败' : '成功'}牌</p>` : ''}
                ${!info.length && !state?.results?.length && !state?.predictions && !state?.bountyTargets && GameManager.lastPrivateInquisitorResult?.gameId !== game?.gameId ? '<p style="padding: 16px 0; color: var(--text-muted);">你本局暂无额外夜间视野或查验记录，请结合座位票型推理。</p>' : ''}`;
        } else {
            title.textContent = game?.phase === 'ended' ? '终局完整复盘' : '本局票型与行动记录';
            root.innerHTML = this.historyHTML(game);
        }
        if (!this.focusEntryId) dialog.scrollTop = scroll;
    },

    historyHTML(game) {
        if (!game) return '<p>开局后会记录本局时间线。</p>';
        const lines = (game.history || []).map((entry) => {
            let text = '';
            if (entry.type === 'event') text = '抽到事件：' + ROUND_EVENTS[entry.eventId].name;
            if (entry.type === 'eventRevoked') text = entry.reason;
            if (entry.type === 'skillWindow') text = '进入秘密技能窗口';
            if (entry.type === 'proposal') text = this.name(entry.captainId) + (entry.team ? ' 提议队伍：' + this.names(entry.team) : ' 提议放逐：' + this.name(entry.target));
            if (entry.type === 'vote') text = `提案${entry.approved ? '通过' : '否决'}。` + Object.entries(entry.votes).map(([id, value]) => `${this.name(id)} ${value ? '赞成' : '反对'}`).join('；');
            if (entry.type === 'mission') text = `任务${entry.success ? '成功' : '失败'}，${entry.failCount} 张失败牌，计 ${entry.weight} 点。队伍：${this.names(entry.team)}`;
            if (entry.type === 'exile') text = this.name(entry.playerId) + ' 被放逐';
            if (entry.type === 'protected') text = this.name(entry.playerId) + ' 获得保护，本次放逐被抵消';
            if (entry.type === 'notice') text = entry.text;
            return `<li><span class="timeline-round">第 ${entry.mission} 轮</span><p>${this.e(text)}</p></li>`;
        });
        let html = `<p class="hint">${game.phase === 'ended' ? this.e(game.winReason || '') : '进行中仅展示公共记录；真实身份、出牌与秘密技能在终局后完整公开。'}</p><ol class="game-timeline">${lines.join('') || '<li>暂无公共记录。</li>'}</ol>`;
        if (game.phase === 'ended' && game.winners !== 'aborted' && game.revealedDetails) {
            const details = game.revealedDetails;
            const cellLabel = (id, i) => {
                const val = details.missionHistory[id]?.[i];
                if (val === true) return '成功';
                if (val === false) return details.tricksterMaskedMission?.[id] === i ? '失败(诡计)' : '失败';
                return '—';
            };
            const skillLine = (entry) => {
                if (entry.kind === 'powerVote') {
                    return `第 ${entry.mission} 轮发动双倍权重票（投${entry.approve ? '赞成' : '反对'}）`;
                }
                return entry.result ? this.resultText(entry.result) : '修改前三轮预测';
            };
            html += `<section class="reference-section"><h3>真实身份与任务牌</h3><div class="table-scroll"><table class="replay-table"><thead><tr><th>玩家 / 身份</th>${[1, 2, 3, 4, 5].map((n) => `<th>第 ${n} 轮</th>`).join('')}</tr></thead><tbody>${game.playerOrder.map((id) => `<tr><th>${this.e(this.name(id))}<small>${this.e(GameConfig.role(game.revealedRoles?.[id])?.name || '未知')}</small></th>${[0, 1, 2, 3, 4].map((i) => `<td>${cellLabel(id, i)}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>
                <section class="reference-section"><h3>技能与秘密目标</h3>${details.skills.map((entry) => `<p class="intel-line">${this.e(this.name(entry.playerId))}：${this.e(skillLine(entry))}</p>`).join('')}
                ${Object.entries(details.alibis || {}).map(([id, rId]) => `<p class="intel-line">🎭 ${this.e(this.name(id))} 获知未出场假跳神职：${this.e(GameConfig.role(rId)?.name || rId)}</p>`).join('')}
                ${Object.entries(details.predictions).map(([id, values]) => `<p class="intel-line">${this.e(this.name(id))} 预测：${values.map((v) => v ? '成功' : '失败').join(' / ')}</p>`).join('')}
                ${Object.entries(details.bountyTargets).map(([id, targets]) => `<p class="intel-line">${this.e(this.name(id))} 的赏金目标：${this.e(this.names(targets))}</p>`).join('')}
                ${Object.entries(details.inquisitorResults || {}).map(([id, result]) => `<p class="intel-line">${this.e(this.name(id))} 查验：${this.e(result.player)} 在第 ${result.mission} 轮显示为 ${['Fail', '失败', false].includes(result.vote) ? '失败' : '成功'}牌</p>`).join('')}</section>`;
        } else if (game.phase === 'ended') html += '<p>对局中止，未公开缺失的秘密记录。</p>';
        return html;
    }
};
window.Workshop = Workshop;
