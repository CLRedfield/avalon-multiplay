const Workshop = {
    draft: null,
    count: 5,
    reference: 'roles',
    focusEntryId: null,
    skillKey: null,
    skillTargets: [],
    skillPredictions: [true, false, true],
    skillPending: false,
    clock: null,
    _lastEventRevealKey: null,
    e(value) { return UI.escapeHTML(value); },
    name(id) { return UI.seatLabel ? UI.seatLabel(id) : (GameManager.players[id]?.name || id); },
    names(ids) { return (ids || []).map((id) => this.name(id)).join('、'); },
    countPlayers() { return Object.values(RoomManager.latestPlayers || {}).filter((p) => p && !p.left && p.connected !== false).length; },
    template() { return RoomManager.latestSettings?.template || GameConfig.preset('classic'); },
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
    summary(config) {
        const roleChips = Object.entries(config.roleCounts).filter(([, count]) => count > 0)
            .map(([id, count]) => {
                const role = GameConfig.role(id);
                return `<button type="button" class="recipe-chip team-${role.team}" data-focus-entry="role-${role.id}">${role.icon} ${this.e(role.name)}${count > 1 ? ` ×${count}` : ''}</button>`;
            }).join('');
        const poolChips = config.neutralSlots
            ? `<div class="recipe-pool-block"><span class="recipe-subcaption">随机中立 ×${config.neutralSlots}（点按查看技能）：</span><div class="recipe-chip-list">${config.neutralPool.map((id) => {
                const role = GameConfig.role(id);
                return `<button type="button" class="recipe-chip team-neutral" data-focus-entry="role-${role.id}">${role.icon} ${this.e(role.name)}</button>`;
            }).join('')}</div></div>`
            : '';
        const eventChips = config.eventPool.length
            ? config.eventPool.map((id) => `<button type="button" class="recipe-chip event-chip" data-focus-entry="event-${id}">⚡ ${this.e(ROUND_EVENTS[id].name)}</button>`).join('')
            : '<span class="hint">本局不启用随机事件</span>';
        return `<div class="recipe-summary">
            <p class="recipe-subcaption">出场角色（点击标签看说明）：</p>
            <div class="recipe-chip-list">${roleChips}</div>
            ${poolChips}
            <dl class="recipe-facts">
                <div><dt>五轮任务人数</dt><dd>${config.missionSizes.join(' / ')} 人</dd></div>
                <div><dt>失败牌门槛</dt><dd>${config.missionFails.join(' / ')} 张</dd></div>
                <div><dt>放逐上限</dt><dd>${!config.exileEnabled ? '关闭' : config.maxExiles === null ? '不限次数' : `最多 ${config.maxExiles} 次`}</dd></div>
                <div><dt>否决 / 刺杀</dt><dd>${config.rejectionLimit} 次判负 · ${config.assassinationEnabled ? '有刺杀' : '无刺杀'}</dd></div>
            </dl>
            <details class="recipe-details"><summary>展开事件池与结算细则</summary>
                <div class="recipe-chip-list" style="margin: 8px 0;">${eventChips}</div>
                <p>抽牌轮次：${config.eventRounds.map((on, i) => on ? `第${i + 1}轮` : null).filter(Boolean).join('、') || '不抽牌'}（每轮最多一张，否决与放逐不重抽）。</p>
                <p>累计三点任务进度或放逐全部坏人触发好人结算；开启刺杀且刺客未退房时，刺客（含已被放逐）仍可执行终局刺杀。中立即时胜利优先，同一结算点达标的中立玩家共同获胜。</p>
            </details></div>`;
    },
    renderLobby() {
        const mount = document.getElementById('workshop-lobby');
        if (!mount) return;
        const connected = this.countPlayers();
        const n = Math.max(5, Math.min(10, connected));
        const template = this.template();
        const config = template.variants[n];
        let saved = [], storageError = '';
        try { saved = GameConfig.loadSaved(); } catch (_) { storageError = '本机模板暂不可读取，仍可使用预设或导入文件。'; }
        const choices = [...GameConfig.presets(), ...saved];
        if (!choices.some((item) => item.id === template.id && JSON.stringify(item) === JSON.stringify(template))) choices.push(template);
        const selected = choices.findLastIndex((item) => item.id === template.id && JSON.stringify(item) === JSON.stringify(template));
        const host = RoomManager.isHost && RoomManager.roomState === 'waiting';
        const countLabel = connected < 5 ? `当前 ${connected} 人 · 预览 5 人局` : `${n} 人局配方`;
        const hasNeutral = config.neutralSlots > 0
            || Object.entries(config.roleCounts).some(([id, count]) => count > 0 && GameConfig.role(id)?.team === 'neutral');
        const purityBadge = hasNeutral
            ? '<span class="mode-purity-pill has-neutral">含中立角色</span>'
            : '<span class="mode-purity-pill is-pure">纯阵营 · 无中立</span>';
        mount.innerHTML = `<div class="section-heading"><div><span class="eyebrow">玩法配置 · ${countLabel}</span><h3 class="lobby-template-heading">${this.e(template.name)} ${purityBadge}</h3></div><button type="button" id="lobby-guide" class="pill-link-btn">📖 怎么玩</button></div>
            ${host ? `<label class="sr-only" for="preset-select">选择玩法模板</label><select id="preset-select">${choices.map((item, index) => `<option value="${index}" ${index === selected ? 'selected' : ''}>${this.e(item.name)}</option>`).join('')}</select>
            <div class="workshop-toolbar">${hasNeutral ? '<button type="button" id="switch-classic-btn" class="text-button">✨ 一键切回经典无中立</button>' : ''}<button type="button" id="edit-template" class="text-button">⚙️ 自定义模板</button><button type="button" id="import-template" class="text-button">📂 导入 JSON</button></div>` : ''}
            ${this.summary(config)}${storageError ? `<p class="hint">${storageError}</p>` : ''}`;
        document.getElementById('lobby-guide').onclick = () => this.openReference('guide');
        this.bindRecipeChips(mount);
        if (host) {
            const switchClassicBtn = document.getElementById('switch-classic-btn');
            if (switchClassicBtn) {
                switchClassicBtn.onclick = async () => {
                    switchClassicBtn.disabled = true;
                    try {
                        await RoomManager.updateTemplate(GameConfig.preset('classic'));
                        UI.showToast('已切换为经典阿瓦隆（纯阵营 · 无中立）');
                    } catch (error) {
                        UI.showToast(error.message);
                    } finally {
                        this.renderLobby();
                    }
                };
            }
            document.getElementById('edit-template').onclick = () => this.openEditor(template);
            document.getElementById('import-template').onclick = () => document.getElementById('template-import').click();
            document.getElementById('preset-select').onchange = async (event) => {
                const choice = choices[Number(event.target.value)];
                event.target.disabled = true;
                try { await RoomManager.updateTemplate(choice); }
                catch (error) { UI.showToast(error.message); }
                finally { this.renderLobby(); }
            };
        }
    },
    openEditor(template, copy = false) {
        this.draft = GameConfig.clone(template);
        if (copy || GameConfig.presets().some((item) => item.id === template.id)) {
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
        const roles = ['good', 'evil', 'neutral'].map((team) => `<section class="editor-role-group"><h4>${({ good: '好人', evil: '坏人', neutral: '固定中立' })[team]}</h4>
            ${Object.values(ROLES).filter((role) => role.team === team).map((role) => `<label class="role-count-row"><span title="${this.e(role.description)}">${role.icon} ${role.name}</span><input type="number" data-role="${role.id}" min="0" max="${['loyal', 'minion'].includes(role.id) ? 10 : 1}" value="${config.roleCounts[role.id] || 0}" aria-label="${role.name}人数"></label>`).join('')}</section>`).join('');
        const same = (ids) => ids.length === config.eventPool.length && ids.every((id) => config.eventPool.includes(id));
        const mode = config.eventPool.length === 0 ? 'off' : same(GameConfig.eventIds('strategy')) ? 'strategy' : same(GameConfig.eventIds('chaos')) ? 'chaos' : same(GameConfig.eventIds()) ? 'all' : 'custom';
        document.getElementById('workshop-fields').innerHTML = `<section class="editor-section"><div class="section-heading"><h3>角色名额</h3><span id="role-total"></span></div><div class="role-editor-grid">${roles}</div>
            <div class="neutral-editor"><label>随机中立席位 <input id="neutral-slots" type="number" min="0" max="5" value="${config.neutralSlots}"></label><p class="hint">候选池按席位随机抽取，不会与固定身份重复。</p>
            <div class="check-list">${Object.values(ROLES).filter((role) => role.team === 'neutral').map((role) => `<label><input type="checkbox" data-neutral="${role.id}" ${checked(config.neutralPool.includes(role.id))}>${role.name}</label>`).join('')}</div></div></section>
            <section class="editor-section"><h3>任务与胜负</h3><div class="check-list"><label><input id="exile-enabled" type="checkbox" ${checked(config.exileEnabled)}>允许放逐</label><label><input id="assassination-enabled" type="checkbox" ${checked(config.assassinationEnabled)}>开启刺杀</label></div>
            <div class="rule-inputs"><label>成功放逐上限<select id="exile-limit"><option value="unlimited" ${config.maxExiles === null ? 'selected' : ''}>不限</option>${Array.from({ length: 11 }, (_, i) => `<option value="${i}" ${config.maxExiles === i ? 'selected' : ''}>${i} 次</option>`).join('')}</select></label>
            <label>连续否决上限<input id="rejection-limit" type="number" min="1" max="10" value="${config.rejectionLimit}"></label></div>
            <div class="table-scroll"><table class="mission-editor"><caption>五轮任务配方</caption><thead><tr><th>规则</th>${[1, 2, 3, 4, 5].map((i) => `<th>第 ${i} 轮</th>`).join('')}</tr></thead><tbody>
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
        status.textContent = errors.length ? errors.join('；') : message || '5—10 人配方均通过校验，可直接应用到房间或保存。';
        ['template-save', 'template-apply', 'template-export'].forEach((id) => { document.getElementById(id).disabled = !!errors.length || (id === 'template-apply' && (!RoomManager.isHost || RoomManager.roomState !== 'waiting')); });
        const config = this.draft.variants[this.count];
        document.getElementById('role-total').textContent = `${Object.values(config.roleCounts).reduce((a, b) => a + (Number.isFinite(b) ? b : 0), 0) + (config.neutralSlots || 0)} / ${this.count} 席`;
        return errors;
    },
    save() {
        this.collect();
        try { GameConfig.save(this.draft); this.showErrors('模板已保存到本机'); this.renderLobby(); }
        catch (error) { this.showErrors('保存失败：' + error.message + '。可导出 JSON 保留配置。'); }
    },
    async apply() {
        this.collect();
        const button = document.getElementById('template-apply');
        button.disabled = true;
        try {
            await RoomManager.updateTemplate(this.draft);
            document.getElementById('workshop-dialog').close();
            UI.showToast('玩法已同步给全员');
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
        const eligibleTargets = role?.id === 'witness'
            ? (game.missionTeamHistory?.[game.currentMission - 1] || []).filter((pid) => pid !== id)
            : GameManager.remainingPlayerIds(game).filter((pid) => pid !== id);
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
            bodyHTML = '<p class="stage-sub">正在加密同步技能状态…</p>';
        } else if (submitted) {
            bodyHTML = '<p class="stage-pill-box">✓ 已加密确认，等待其余玩家…</p>';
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
                <p class="stage-sub"><strong>${role.icon} ${this.e(role.name)}</strong>：${role.id === 'witness' ? '请点选上一轮 2 名其他队员' : `请点选 ${count} 名其他在场座位`}</p>
                <div class="stage-pill-box">${this.e(pickedText)}</div>
            `;
        } else {
            bodyHTML = '<p class="stage-sub">本轮你无须发动窗口技能，点下方「跳过」即可（加密传输不暴露身份）。</p>';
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
        if (result.kind === 'witness') return `第 ${result.mission} 轮，${names}：${result.hasFail ? '至少一人出了失败牌' : '均出成功牌'}`;
        return `第 ${result.mission} 轮，已保护 ${names}（本轮结束到期）`;
    },
    guideHTML() {
        return `<div class="guide-cards">
            <section class="guide-card">
                <h3>🎯 各阵营怎么赢？</h3>
                <ul>
                    <li><strong style="color: var(--good-color);">🔵 好人阵营</strong>：累计 <strong>3 点任务成功进度</strong>（或放逐全部坏人），并在终局刺杀中保护<strong>梅林</strong>不被刺客认出。</li>
                    <li><strong style="color: var(--evil-color);">🔴 坏人阵营</strong>：累计 <strong>3 点任务失败进度</strong>，或令提案<strong>连续否决达上限</strong>（默认 5 次），或在终局由<strong>刺客刺中梅林</strong>翻盘。</li>
                    <li><strong style="color: var(--neutral-color);">🟣 中立角色</strong>（若本局启用）：达成各自专属目标（如呆呆鸟被放逐、军火商活完第 5 轮、赌徒猜中前 3 轮等）时<strong>优先截胡获胜</strong>。</li>
                </ul>
            </section>
            <section class="guide-card">
                <h3>🔄 每轮桌面 4 步流程</h3>
                <ol>
                    <li><strong>秘密准备（可选）</strong>：若本局含秘密主动技能，全员同步进入 20 秒窗口，点座位发动或点跳过，不暴露身份。</li>
                    <li><strong>队长点座组队 / 放逐</strong>：轮值队长直接点击左右 1—10 号座位挑人上车，或提名放逐一名嫌疑人。</li>
                    <li><strong>全员表决亮票</strong>：底部一键投赞成/反对，开票后每个座位右上角直接亮出 👍/👎 票签。</li>
                    <li><strong>车上匿名出牌</strong>：好人只能出成功牌，坏人与部分中立可出失败牌，中央法官台统一翻开混洗后的牌面。</li>
                </ol>
            </section>
        </div>`;
    },
    rolesCatalogHTML() {
        const config = this.currentConfig();
        const renderRoleItem = (role) => `<article id="role-${role.id}" class="catalog-entry ${this.focusEntryId === 'role-' + role.id ? 'is-focused' : ''}">
            <h4>${role.icon} ${role.name} <small class="catalog-team-badge ${role.team}">${({ good: '好人', evil: '坏人', neutral: '中立' })[role.team]}</small></h4>
            <p>${this.e(role.description)}</p></article>`;
        const renderEventItem = ([id, event]) => `<article id="event-${id}" class="catalog-entry ${this.focusEntryId === 'event-' + id ? 'is-focused' : ''}">
            <h4>⚡ ${event.name} <small class="catalog-team-badge">${event.pool === 'strategy' ? '策略事件' : '混沌事件'}</small></h4>
            <p>${this.e(event.description)}</p></article>`;

        if (!config) {
            return `<p class="hint">共 19 个角色 · 8 张事件卡。进房后此处会自动置顶本局启用的角色与事件。</p>
                ${['good', 'evil', 'neutral'].map((team) => `<section class="reference-section"><h3>${({ good: '🔵 好人阵营', evil: '🔴 坏人阵营', neutral: '🟣 中立阵营' })[team]}</h3>${Object.values(ROLES).filter((role) => role.team === team).map(renderRoleItem).join('')}</section>`).join('')}
                ${['strategy', 'chaos'].map((pool) => `<section class="reference-section"><h3>${pool === 'strategy' ? '策略事件' : '混沌事件'}</h3>${Object.entries(ROUND_EVENTS).filter(([, event]) => event.pool === pool).map(renderEventItem).join('')}</section>`).join('')}`;
        }

        const activeRoleSet = new Set([
            ...Object.keys(config.roleCounts).filter((id) => config.roleCounts[id] > 0),
            ...(config.neutralSlots > 0 ? config.neutralPool : [])
        ]);
        const activeEventSet = new Set(config.eventPool || []);
        const activeRoles = Object.values(ROLES).filter((role) => activeRoleSet.has(role.id));
        const unusedRoles = Object.values(ROLES).filter((role) => !activeRoleSet.has(role.id));
        const activeEvents = Object.entries(ROUND_EVENTS).filter(([id]) => activeEventSet.has(id));
        const unusedEvents = Object.entries(ROUND_EVENTS).filter(([id]) => !activeEventSet.has(id));

        return `<section class="reference-section">
                <h3>🎯 本局出场与候选角色（${activeRoles.length} 种）</h3>
                ${activeRoles.map(renderRoleItem).join('')}
            </section>
            ${activeEvents.length ? `<section class="reference-section"><h3>⚡ 本局启用事件（${activeEvents.length} 张）</h3>${activeEvents.map(renderEventItem).join('')}</section>` : ''}
            ${(unusedRoles.length || unusedEvents.length) ? `<details class="unused-catalog"><summary>查看其余本局未启用的角色与事件</summary>
                ${unusedRoles.length ? `<section class="reference-section"><h3>未启用角色</h3>${unusedRoles.map(renderRoleItem).join('')}</section>` : ''}
                ${unusedEvents.length ? `<section class="reference-section"><h3>未启用事件</h3>${unusedEvents.map(renderEventItem).join('')}</section>` : ''}
            </details>` : ''}`;
    },
    renderReferenceTabs() {
        const tabsEl = document.getElementById('reference-tabs');
        if (!tabsEl) return;
        const inGame = !!GameManager.gameData;
        const inRoom = !!RoomManager.currentRoom;
        const tabs = [
            ['guide', '📖 怎么玩'],
            ['roles', inRoom || inGame ? '🎭 本局角色' : '🎭 全部角色'],
            ...(inRoom || inGame ? [['rules', '📜 配方']] : []),
            ...(inGame ? [['intel', '🕵️ 我的情报'], ['history', GameManager.gameData?.phase === 'ended' ? '📊 复盘表' : '🕒 票型记录']] : [])
        ];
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
            title.textContent = '30 秒新手速通指南';
            root.innerHTML = this.guideHTML();
        } else if (this.reference === 'roles') {
            title.textContent = this.currentConfig() ? '本局角色与事件说明' : '全部角色与事件图鉴';
            root.innerHTML = this.rolesCatalogHTML();
        } else if (this.reference === 'rules') {
            title.textContent = game?.rules?.templateName || this.template().name;
            root.innerHTML = this.summary(game?.rules || this.template().variants[Math.max(5, Math.min(10, this.countPlayers()))]);
            this.bindRecipeChips(root);
        } else if (this.reference === 'intel') {
            title.textContent = '我的秘密情报';
            const state = game && this.skillState(game);
            const info = GameManager.privateGameId === game?.gameId ? GameManager.privateNightInfo : [];
            root.innerHTML = `<p class="hint">仅你可见（身边有其他玩家时注意防窥）。信息来自真实记录，阵营整局固定。</p>${info.map((item) => `<article class="catalog-entry"><h4>${this.e(item.label)}</h4><p>${this.e(this.names(item.players))}</p></article>`).join('')}
                ${state?.predictions ? `<p class="intel-line">🎲 前三轮预测：${state.predictions.map((v) => v ? '成功' : '失败').join(' / ')}</p>` : ''}
                ${state?.bountyTargets ? `<p class="intel-line">🎯 悬赏目标：${this.e(this.names(state.bountyTargets))}</p>` : ''}
                ${(state?.results || []).map((result) => `<p class="intel-line">✨ ${this.e(this.resultText(result))}</p>`).join('')}
                ${GameManager.lastPrivateInquisitorResult?.gameId === game?.gameId ? `<p class="intel-line">🔍 审判官：${this.e(GameManager.lastPrivateInquisitorResult.player)} 在第 ${GameManager.lastPrivateInquisitorResult.mission} 轮提交 ${['Fail', '失败', false].includes(GameManager.lastPrivateInquisitorResult.vote) ? '失败' : '成功'}牌</p>` : ''}
                ${!info.length && !state?.results?.length && !state?.predictions && !state?.bountyTargets && GameManager.lastPrivateInquisitorResult?.gameId !== game?.gameId ? '<p style="padding: 16px 0; color: var(--text-muted);">你本局暂无额外视野或查验记录，请结合座位票型与车次推理。</p>' : ''}`;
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
        let html = `<p class="hint">${game.phase === 'ended' ? this.e(game.winReason || '') : '对局进行中仅展示公共记录；真实任务牌、技能和秘密目标在正常结算后全部公开。'}</p><ol class="game-timeline">${lines.join('') || '<li>暂无公共记录。</li>'}</ol>`;
        if (game.phase === 'ended' && game.winners !== 'aborted' && game.revealedDetails) {
            const details = game.revealedDetails;
            html += `<section class="reference-section"><h3>真实身份与任务牌</h3><div class="table-scroll"><table class="replay-table"><thead><tr><th>玩家 / 身份</th>${[1, 2, 3, 4, 5].map((n) => `<th>第 ${n} 轮</th>`).join('')}</tr></thead><tbody>${game.playerOrder.map((id) => `<tr><th>${this.e(this.name(id))}<small>${this.e(GameConfig.role(game.revealedRoles?.[id])?.name || '未知')}</small></th>${[0, 1, 2, 3, 4].map((i) => `<td>${details.missionHistory[id]?.[i] === true ? '成功' : details.missionHistory[id]?.[i] === false ? '失败' : '—'}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>
                <section class="reference-section"><h3>技能与秘密目标</h3>${details.skills.map((entry) => `<p class="intel-line">${this.e(this.name(entry.playerId))}：${this.e(entry.result ? this.resultText(entry.result) : '修改前三轮预测')}</p>`).join('')}
                ${Object.entries(details.predictions).map(([id, values]) => `<p class="intel-line">${this.e(this.name(id))} 预测：${values.map((v) => v ? '成功' : '失败').join(' / ')}</p>`).join('')}
                ${Object.entries(details.bountyTargets).map(([id, targets]) => `<p class="intel-line">${this.e(this.name(id))} 的赏金目标：${this.e(this.names(targets))}</p>`).join('')}
                ${Object.entries(details.inquisitorResults || {}).map(([id, result]) => `<p class="intel-line">${this.e(this.name(id))} 查验：${this.e(result.player)} 在第 ${result.mission} 轮提交 ${['Fail', '失败', false].includes(result.vote) ? '失败' : '成功'}牌</p>`).join('')}</section>`;
        } else if (game.phase === 'ended') html += '<p>对局中止，未公开缺失的秘密记录。</p>';
        return html;
    }
};
window.Workshop = Workshop;
