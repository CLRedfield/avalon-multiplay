const UI = {
    currentView: 'home',

    escapeHTML(value) {
        return String(value ?? '')
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;')
            .replace(/'/g, '&#039;');
    },

    getRoleDescription(role) {
        if (!role) return '';
        return role.description || '';
    },

    ensureRuleMount(containerSelector, mountId, beforeSelector = null) {
        const parent = document.querySelector(containerSelector);
        if (!parent) return null;

        let mount = document.getElementById(mountId);
        if (!mount) {
            mount = document.createElement('div');
            mount.id = mountId;
            const beforeNode = beforeSelector ? parent.querySelector(beforeSelector) : null;
            if (beforeNode) {
                parent.insertBefore(mount, beforeNode);
            } else {
                parent.appendChild(mount);
            }
        }

        return mount;
    },

    renderRuleSummary(mountId) {
        const container = document.getElementById(mountId);
        if (!container) return;
        container.innerHTML = mountId === 'home-rules'
            ? `<div class="rules-card">
                <ul class="rules-list">
                    <li><strong>快速开局</strong>：支持 5—10 人手机同玩。房主创建房间后点「复制邀请链接」发给好友，好友点开即可自动对齐服务器并填入房间号。</li>
                    <li><strong>核心目标</strong>：好人争取完成 3 场任务并隐藏梅林；坏人设法破坏任务、促成连续否决或终局刺中梅林；中立角色各自追逐专属胜利条件。</li>
                    <li><strong>线下防窥</strong>：对局中身份默认折叠隐藏，点击左下角胶囊才展开查看，避免围坐时屏幕穿帮。</li>
                </ul>
            </div>` : '';
    },

    renderRuleSummaries() {
        const homeMount = this.ensureRuleMount('#home-view .container', 'home-rules');
        const lobbyMount = this.ensureRuleMount('#lobby-view .container', 'lobby-rules', '#host-panel');

        if (homeMount) this.renderRuleSummary(homeMount.id);
        if (lobbyMount) this.renderRuleSummary(lobbyMount.id);
    },

    showView(viewId) {
        document.querySelectorAll('.view').forEach((view) => view.classList.remove('active'));
        const nextView = document.getElementById(viewId + '-view');
        if (!nextView) return;

        nextView.classList.add('active');
        this.currentView = viewId;
        this.updateRoomTools();
    },

    showToast(message, duration = 3000) {
        const toast = document.getElementById('toast');
        if (!toast) return;
        toast.textContent = message;
        toast.classList.add('show');
        clearTimeout(this._toastTimer);
        this._toastTimer = setTimeout(() => toast.classList.remove('show'), duration);
    },

    confirmAction({ title = '请确认操作', message = '', confirmText = '确认', cancelText = '取消', danger = true } = {}) {
        const dialog = document.getElementById('confirm-dialog');
        if (!dialog || typeof dialog.showModal !== 'function') {
            return Promise.resolve(typeof confirm === 'function' ? confirm(message || title) : true);
        }
        document.getElementById('confirm-dialog-title').textContent = title;
        document.getElementById('confirm-dialog-message').textContent = message;
        const okBtn = document.getElementById('confirm-dialog-ok');
        const cancelBtn = document.getElementById('confirm-dialog-cancel');
        okBtn.textContent = confirmText;
        cancelBtn.textContent = cancelText;
        okBtn.className = danger ? 'btn btn-danger' : 'btn btn-primary';

        return new Promise((resolve) => {
            let settled = false;
            const finish = (value) => {
                if (settled) return;
                settled = true;
                dialog.removeEventListener('close', onClose);
                if (dialog.open) dialog.close();
                resolve(value);
            };
            const onClose = () => finish(false);
            okBtn.onclick = () => finish(true);
            cancelBtn.onclick = () => finish(false);
            dialog.addEventListener('close', onClose, { once: true });
            if (!dialog.open) dialog.showModal();
        });
    },

    updateBrokerStatus(state, message) {
        const status = document.getElementById('broker-status');
        if (!status) return;
        status.dataset.state = state || 'idle';
        const text = status.querySelector('.broker-status-text');
        if (text) text.textContent = message || '';
        const banner = document.getElementById('connection-banner');
        if (banner) {
            banner.dataset.state = state || 'idle';
            document.getElementById('connection-message').textContent = message || '';
            document.getElementById('reconnect-btn').hidden = ['connected', 'idle'].includes(state);
        }
    },

    updateRoomTools() {
        const inRoom = this.currentView !== 'home' && !!RoomManager.currentRoom;
        const banner = document.getElementById('connection-banner');
        if (banner) banner.hidden = !inRoom;
        const hasGame = inRoom && this.currentView !== 'lobby' && !!GameManager.gameData?.gameId;
        const button = document.getElementById('player-notes-btn');
        if (button) button.hidden = !hasGame;
        const dialog = document.getElementById('player-notes-dialog');
        if (!hasGame && dialog?.open) dialog.close();
    },

    openPlayerNotes(playerId = null) {
        this.renderPlayerNotes();
        const dialog = document.getElementById('player-notes-dialog');
        if (!dialog.open) dialog.showModal();
        if (playerId) {
            const row = [...document.querySelectorAll('.notes-player')].find((item) => item.dataset.playerId === playerId);
            row?.scrollIntoView({ block: 'nearest' });
            row?.querySelector('select')?.focus();
        }
    },

    renderPlayerNotes() {
        const list = document.getElementById('player-notes-list');
        if (!list || typeof PlayerNotes === 'undefined') return;
        list.replaceChildren();
        for (const playerId of this.getPlayerDisplayOrder(GameManager.players, GameManager.gameData)) {
            const player = GameManager.players[playerId];
            const row = document.createElement('div');
            row.className = 'notes-player';
            row.dataset.playerId = playerId;
            const name = document.createElement('p');
            name.className = 'notes-player-name';
            const tags = [playerId === RoomManager.playerId ? '你' : '',
                (GameManager.gameData?.exiledPlayers || []).includes(playerId) ? '已放逐' : '',
                player.left ? '已离场' : player.connected === false ? '离线' : ''].filter(Boolean);
            name.textContent = player.name + (tags.length ? `（${tags.join(' / ')}）` : '');
            row.appendChild(name);
            const fields = document.createElement('div');
            fields.className = 'notes-fields';
            const mark = PlayerNotes.get(playerId);
            for (const [field, title, options] of [
                ['judgment', '阵营判断', Object.entries(PlayerNotes.judgments)],
                ['roleId', '猜测身份', Object.values(ROLES).map((role) => [role.id, role.name])]
            ]) {
                const label = document.createElement('label');
                label.textContent = title;
                const select = document.createElement('select');
                select.setAttribute('aria-label', `${player.name}的${title}`);
                for (const [value, text] of [['', '未标记'], ...options]) {
                    const option = document.createElement('option');
                    option.value = value;
                    option.textContent = text;
                    select.appendChild(option);
                }
                select.value = mark[field];
                select.addEventListener('change', () => {
                    PlayerNotes.set(playerId, { ...PlayerNotes.get(playerId), [field]: select.value });
                    this.refreshNoteBadges();
                });
                label.appendChild(select);
                fields.appendChild(label);
            }
            row.appendChild(fields);
            list.appendChild(row);
        }
        this.refreshNoteBadges();
    },

    refreshNoteBadges() {
        for (const button of document.querySelectorAll('.player-note-badge')) {
            const label = PlayerNotes.label(button.dataset.playerId);
            button.textContent = label || '＋ 标记';
            button.dataset.judgment = PlayerNotes.get(button.dataset.playerId).judgment;
        }
        for (const pill of document.querySelectorAll('.vote-note-pill')) {
            const label = PlayerNotes.label(pill.dataset.playerId);
            pill.textContent = label || '＋标记';
            pill.dataset.judgment = PlayerNotes.get(pill.dataset.playerId).judgment;
        }
        const hint = document.getElementById('player-notes-hint');
        if (hint) hint.textContent = PlayerNotes.persistent
            ? '仅自己可见，自动保存在此浏览器；新对局会清空。'
            : '仅自己可见。浏览器未允许保存，当前标记刷新后会丢失。';
    },

    appendNoteButton(container, playerId) {
        if (typeof PlayerNotes === 'undefined' || !PlayerNotes.scope) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'player-note-badge';
        button.dataset.playerId = playerId;
        button.dataset.judgment = PlayerNotes.get(playerId).judgment;
        button.textContent = PlayerNotes.label(playerId) || '＋ 标记';
        button.setAttribute('aria-label', `标记${GameManager.players[playerId]?.name || '玩家'}（仅自己可见）`);
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            this.openPlayerNotes(playerId);
        });
        container.appendChild(button);
    },

    attachVoteNotePill(span, playerId) {
        if (typeof PlayerNotes === 'undefined' || !PlayerNotes.scope || !playerId) return;
        const mark = PlayerNotes.get(playerId);
        const label = PlayerNotes.label(playerId);
        span.classList.add('has-note');
        span.title = '点击查看或修改个人标记';
        const pill = document.createElement('small');
        pill.className = 'vote-note-pill';
        pill.dataset.playerId = playerId;
        pill.dataset.judgment = mark.judgment;
        pill.textContent = label || '＋标记';
        span.appendChild(pill);
        span.addEventListener('click', () => this.openPlayerNotes(playerId));
    },

    getPlayerDisplayOrder(players, gameData = null) {
        // Room order is independent of role assignment and legacy shuffled turn orders.
        return Object.keys(players || {})
            .filter((id) => players[id] && (!gameData?.playerOrder || gameData.playerOrder.includes(id)))
            .sort((a, b) => (players[a].joinedAt || 0) - (players[b].joinedAt || 0));
    },

    renderLobbyPlayers(players) {
        const list = document.getElementById('player-list');
        if (!list) return;
        list.innerHTML = '';

        const entries = this.getPlayerDisplayOrder(players)
            .filter((id) => !players[id].left).map((id) => [id, players[id]]);
        const connectedCount = entries.filter(([, player]) => player.connected !== false).length;

        for (const [playerId, player] of entries) {
            const li = document.createElement('li');
            const suffix = [];

            if (player.connected === false) suffix.push('离线');
            if (playerId === RoomManager.playerId) suffix.push('你');

            const nameSpan = document.createElement('span');
            nameSpan.textContent = suffix.length > 0
                ? `${player.name} (${suffix.join(' / ')})`
                : player.name;
            li.appendChild(nameSpan);

            if (player.isHost) li.classList.add('host');
            if (playerId === RoomManager.playerId) li.classList.add('me');
            if (player.connected === false) li.classList.add('offline');
            if (player.isExiled) li.classList.add('exiled');
            list.appendChild(li);
        }

        document.getElementById('player-count').textContent = `(${connectedCount}/10)`;

        const startBtn = document.getElementById('start-game-btn');
        if (startBtn) {
            startBtn.disabled = connectedCount < 5;
            startBtn.querySelector('span').textContent = connectedCount < 5
                ? `开始游戏（还差 ${5 - connectedCount} 人，满 5 人可开）`
                : `开始 ${connectedCount} 人对局`;
        }
    },

    renderRoleReadyStatus(players, gameData) {
        const container = document.getElementById('ready-status');
        if (!container) return null;

        container.innerHTML = '';

        const playerOrder = this.getPlayerDisplayOrder(players, gameData).filter((playerId) => {
            const player = players[playerId];
            return player && !player.left && player.connected !== false;
        });
        let readyCount = 0;
        const waitingNames = [];

        for (const playerId of playerOrder) {
            const player = players[playerId];
            if (!player) continue;

            const isReady = !!player.isReady;
            if (isReady) readyCount++;
            else waitingNames.push(player.name);

            const div = document.createElement('div');
            div.className = 'ready-player' + (isReady ? ' ready' : '');
            div.innerHTML = `
                <span class="ready-icon">${isReady ? '✓' : '○'}</span>
                <span class="ready-name">${this.escapeHTML(player.name)}</span>
            `;
            container.appendChild(div);
        }

        const progress = document.getElementById('ready-progress');
        if (progress) {
            progress.textContent = `${readyCount} / ${playerOrder.length} 已准备`;
        }
        const waitingEl = document.getElementById('ready-waiting-names');
        if (waitingEl) {
            waitingEl.textContent = waitingNames.length ? `等待确认：${waitingNames.join('、')}` : '';
        }

        return {
            readyCount,
            totalCount: playerOrder.length
        };
    },

    buildPrivateIntelLines(nightInfo, playerNames, game = GameManager.gameData) {
        const lines = [];
        for (const item of nightInfo || []) {
            const names = (item.players || [])
                .map((playerId) => this.escapeHTML(playerNames[playerId] || playerId))
                .join('、');
            lines.push(`<div><strong>${this.escapeHTML(item.label)}：</strong>${names}</div>`);
        }
        const expansion = game && GameManager.privateGameId === game.gameId ? GameManager.privateExpansion : null;
        if (expansion?.bountyTargets?.length) {
            const names = expansion.bountyTargets.map((id) => this.escapeHTML(playerNames[id] || id)).join('、');
            lines.push(`<div><strong>🎯 悬赏目标：</strong>${names}</div>`);
        }
        if (expansion?.predictions?.length) {
            const text = expansion.predictions.map((v) => v ? '成功' : '失败').join(' / ');
            lines.push(`<div><strong>🎲 默认预测：</strong>${text}（首轮窗口可改）</div>`);
        }
        return lines.join('');
    },

    maskRoleCard() {
        const card = document.getElementById('my-role-card');
        if (!card) return;
        card.classList.remove('good', 'evil', 'neutral', 'revealed');
        document.getElementById('role-icon').textContent = '🙈';
        document.getElementById('role-name').textContent = '身份已隐藏（防窥中）';
        document.getElementById('role-description').textContent = '等待其他玩家准备…如需再次确认可点击卡片翻开';
        document.getElementById('role-info').innerHTML = '';
    },

    renderRoleCard(role, nightInfo, playerNames) {
        const card = document.getElementById('my-role-card');
        const icon = document.getElementById('role-icon');
        const name = document.getElementById('role-name');
        const description = document.getElementById('role-description');
        const info = document.getElementById('role-info');
        const readyBtn = document.getElementById('ready-btn');
        const alreadyReady = !!GameManager.players?.[RoomManager.playerId]?.isReady;

        if (!role) {
            card.classList.remove('good', 'evil', 'neutral', 'revealed');
            icon.textContent = '❓';
            name.textContent = '正在接收身份…';
            description.textContent = '';
            info.innerHTML = '';
            card.onclick = null;
            return;
        }

        const showRevealed = () => {
            card.classList.add('revealed', role.team);
            icon.textContent = role.icon;
            name.textContent = `${role.name}（${({ good: '好人阵营', evil: '坏人阵营', neutral: '中立角色' })[role.team]}）`;
            description.textContent = this.getRoleDescription(role);
            info.innerHTML = this.buildPrivateIntelLines(nightInfo, playerNames);
            if (!GameManager.players?.[RoomManager.playerId]?.isReady && readyBtn) {
                readyBtn.style.display = 'block';
            }
        };

        if (alreadyReady) {
            this.maskRoleCard();
            if (readyBtn) readyBtn.style.display = 'none';
        } else {
            card.classList.remove('good', 'evil', 'neutral', 'revealed');
            icon.textContent = '❓';
            name.textContent = '点击翻开身份牌';
            description.textContent = '确认周围没人偷看屏幕后点击查看';
            info.innerHTML = '';
        }

        card.onclick = () => {
            if (card.classList.contains('revealed')) {
                this.maskRoleCard();
            } else {
                showRevealed();
            }
        };
    },

    renderMissionTrack(results, currentMission, playerCount) {
        const game = GameManager.gameData;
        const sizes = game?.rules?.missionSizes || MISSION_SIZES[playerCount] || [2, 3, 2, 3, 3];
        const missionResults = results || [null, null, null, null, null];

        for (let index = 0; index < 5; index++) {
            const mission = document.getElementById('mission-' + (index + 1));
            if (!mission) continue;

            mission.classList.remove('current', 'success', 'fail');
            const size = index === currentMission && game ? GameManager.getCurrentMissionSize(game) : sizes[index];
            const fails = index === currentMission && game ? GameManager.getRequiredMissionFails(game) : game?.rules?.missionFails[index] || (index === 3 && playerCount >= 7 ? 2 : 1);
            mission.innerHTML = `<span>${size}</span>${fails > 1 && missionResults[index] === null ? `<small class="mission-fail-badge">${fails}败</small>` : ''}`;
            mission.title = `第 ${index + 1} 场：需 ${size} 人上车，${fails} 张失败牌判失败`;

            if (missionResults[index] === true) {
                mission.classList.add('success');
                mission.innerHTML = game?.missionWeights?.[index] === 2 ? '<span>✓×2</span>' : '<span>✓</span>';
            } else if (missionResults[index] === false) {
                mission.classList.add('fail');
                mission.innerHTML = game?.missionWeights?.[index] === 2 ? '<span>✕×2</span>' : '<span>✕</span>';
            } else if (index === currentMission) {
                mission.classList.add('current');
            }
        }

        const trackHint = document.getElementById('mission-track-hint');
        if (trackHint && game) {
            const curSize = GameManager.getCurrentMissionSize(game);
            const curFails = GameManager.getRequiredMissionFails(game);
            trackHint.textContent = `当前第 ${currentMission + 1} 场：选 ${curSize} 名队员 · ${curFails === 1 ? '出现 1 张失败牌即失败' : `需至少 ${curFails} 张失败牌才失败`}`;
        }
    },

    renderRejectTrack(rejectCount) {
        const limit = GameManager.rules().rejectionLimit;
        const container = document.querySelector('.reject-markers');
        if (container) {
            container.innerHTML = Array.from({ length: limit }, (_, i) => `<div class="reject-marker ${i < rejectCount ? 'active' : ''}" title="${i + 1} / ${limit}"></div>`).join('');
        }
        const label = document.getElementById('reject-track-label');
        if (label) {
            label.textContent = `${rejectCount}/${limit}`;
            label.classList.toggle('is-danger', rejectCount >= limit - 1);
        }
    },

    renderGamePlayers(players, gameData, selectable = false, onSelect = null) {
        const container = document.getElementById('game-players');
        container.innerHTML = '';

        if (!gameData?.playerOrder?.length) return;

        const captainId = gameData.playerOrder[gameData.captainIndex || 0];
        const selectedTeam = gameData.selectedTeam || [];
        const exiledPlayers = gameData.exiledPlayers || [];

        for (const playerId of this.getPlayerDisplayOrder(players, gameData)) {
            const player = players[playerId];
            if (!player) continue;

            const tag = [];
            if (playerId === captainId) tag.push('👑 队长');
            if (playerId === RoomManager.playerId) tag.push('你');
            if (exiledPlayers.includes(playerId)) tag.push('已放逐');
            else if (player.left) tag.push('已离场');
            else if (player.connected === false) tag.push('离线');

            const isSelected = selectedTeam.includes(playerId);
            const div = document.createElement('div');
            div.className = 'game-player';
            if (playerId === captainId) div.classList.add('captain');
            if (isSelected) div.classList.add('on-team');
            if (exiledPlayers.includes(playerId)) div.classList.add('exiled');
            if (player.left || player.connected === false) div.classList.add('offline');
            if (selectable && !exiledPlayers.includes(playerId) && !player.left && player.connected !== false) {
                div.classList.add('is-selectable');
            }

            div.innerHTML = `
                ${isSelected ? '<span class="selection-corner-badge team-badge">✓ 已选</span>' : ''}
                <div class="player-name">${this.escapeHTML(player.name)}</div>
                <div class="player-tag">${tag.join(' · ')}</div>
            `;

            if (selectable && !exiledPlayers.includes(playerId) && !player.left && player.connected !== false) {
                div.addEventListener('click', () => onSelect?.(playerId));
            }

            this.appendNoteButton(div, playerId);

            container.appendChild(div);
        }
    },

    renderActionPanel(content) {
        document.getElementById('action-panel').innerHTML = content;
    },

    renderVoteMeta(game = GameManager.gameData) {
        const meta = document.getElementById('vote-meta');
        if (!meta) return;
        if (!game) {
            meta.style.display = 'none';
            meta.innerHTML = '';
            return;
        }
        const captainName = GameManager.getCaptain(game).name;
        const missionNum = (game.currentMission || 0) + 1;
        const rejectCount = game.rejectCount || 0;
        const limit = GameManager.rules(game).rejectionLimit;
        const activeCount = GameManager.getActivePlayerIds(game).length;
        const threshold = GameManager.approvalThreshold(game, activeCount);
        const isHammer = rejectCount >= limit - 1;
        const scrutiny = game.voteType === 'mission' && GameManager.isScrutinyActive?.(game);
        meta.style.display = 'block';
        meta.innerHTML = `
            <div class="vote-meta-facts">
                <span>第 ${missionNum} 场</span>
                <span>提案队长：<strong>${this.escapeHTML(captainName)}</strong></span>
                <span>连续否决：<strong>${rejectCount} / ${limit}</strong></span>
                <span>通过门槛：<strong>${threshold} / ${activeCount} 赞成</strong></span>
            </div>
            ${scrutiny ? '<div class="vote-meta-scrutiny">⚖️ 审慎表决生效中（前两次提案提高赞成门槛，两次否决后恢复过半）</div>' : ''}
            ${isHammer ? '<div class="vote-meta-alert">⚠️ 生死锤：本次提案若被否决，坏人将直接获胜！</div>' : ''}
        `;
    },

    renderVoteView(team, players, description, game = GameManager.gameData) {
        document.getElementById('vote-title').textContent = '队伍投票';
        document.getElementById('vote-description').textContent = description;
        this.renderVoteMeta(game);

        const teamDiv = document.getElementById('vote-team');
        teamDiv.innerHTML = '';

        for (const playerId of this.getPlayerDisplayOrder(players, { playerOrder: team })) {
            const span = document.createElement('span');
            span.className = 'team-member';
            span.textContent = players[playerId]?.name || playerId;
            this.attachVoteNotePill(span, playerId);
            teamDiv.appendChild(span);
        }

        document.getElementById('vote-approve').style.display = 'inline-flex';
        document.getElementById('vote-reject').style.display = 'inline-flex';
        document.getElementById('vote-waiting').style.display = 'none';
    },

    showVoteWaiting(castCount, totalCount, waitingNames = []) {
        this.renderVoteMeta(GameManager.gameData);
        document.getElementById('vote-approve').style.display = 'none';
        document.getElementById('vote-reject').style.display = 'none';
        document.getElementById('vote-waiting').style.display = 'block';
        document.getElementById('votes-cast').textContent = castCount;
        document.getElementById('votes-total').textContent = totalCount;
        const waitingEl = document.getElementById('vote-waiting-names');
        if (waitingEl) {
            waitingEl.textContent = waitingNames.length ? `等待表决：${waitingNames.join('、')}` : '';
        }
    },

    renderMissionView(isOnTeam, canFail, role = null, remainingFails = Infinity, waitingNames = []) {
        const instruction = document.getElementById('mission-instruction');
        const failHint = document.getElementById('mission-fail-hint');
        const successBtn = document.getElementById('mission-success');
        const failBtn = document.getElementById('mission-fail');
        const waiting = document.getElementById('mission-waiting');
        const waitingNamesEl = document.getElementById('mission-waiting-names');

        if (waitingNamesEl) {
            waitingNamesEl.textContent = waitingNames.length ? `尚未出牌队员：${waitingNames.join('、')}` : '';
        }

        if (failHint) {
            const limit = GameManager.getNeutralFailLimit(role);
            if (isOnTeam && role?.team === 'neutral' && limit > 0 && Number.isFinite(remainingFails)) {
                failHint.style.display = 'block';
                failHint.textContent = `你的身份整局最多提交 ${limit} 次失败牌（当前剩余 ${remainingFails} 次）`;
            } else if (isOnTeam && !canFail) {
                failHint.style.display = 'block';
                failHint.textContent = '你的身份只能提交成功牌（所有队员的任务牌将混洗后统一公布张数）';
            } else if (isOnTeam && canFail) {
                failHint.style.display = 'block';
                failHint.textContent = '任务牌将匿名混洗公布，不会暴露具体出牌人';
            } else {
                failHint.style.display = 'none';
                failHint.textContent = '';
            }
        }

        if (isOnTeam) {
            instruction.textContent = '你是本场任务队员，请秘密选择任务牌';
            successBtn.style.display = 'inline-flex';
            failBtn.style.display = canFail ? 'inline-flex' : 'none';
            waiting.style.display = 'none';
        } else {
            instruction.textContent = '你不在本场任务队伍中';
            successBtn.style.display = 'none';
            failBtn.style.display = 'none';
            waiting.style.display = 'block';
        }
    },

    renderTribunalPrompt(voted) {
        if (voted) {
            this.renderActionPanel(`
                <p style="text-align: center; color: var(--text-secondary);">
                    等待其他玩家决定是否发起放逐...
                </p>
            `);
            return;
        }

        this.renderActionPanel(`
            <p style="text-align: center; margin-bottom: 16px;">是否发起放逐？</p>
            <div class="action-choice">
                <button class="btn btn-danger" onclick="App.voteInitiateTribunal(true)">
                    <span>发起放逐</span>
                </button>
                <button class="btn btn-secondary" onclick="App.voteInitiateTribunal(false)">
                    <span>跳过</span>
                </button>
            </div>
        `);
    },

    renderTribunalVoting(players, gameData, myVote) {
        const container = document.getElementById('tribunal-players');
        container.innerHTML = '';

        document.getElementById('tribunal-phase').textContent = myVote
            ? '等待其他玩家投票...'
            : '选择一名玩家进行放逐';

        const exiledPlayers = gameData.exiledPlayers || [];
        const voteCount = {};

        for (const [voterId, targetId] of Object.entries(gameData.tribunalVotes || {})) {
            if (!exiledPlayers.includes(voterId)) {
                voteCount[targetId] = (voteCount[targetId] || 0) + 1;
            }
        }

        for (const playerId of this.getPlayerDisplayOrder(players, gameData)) {
            if (exiledPlayers.includes(playerId)) continue;

            const div = document.createElement('div');
            div.className = 'tribunal-player';
            if (myVote === playerId) div.classList.add('voted');

            div.innerHTML = `
                <div class="player-name">${this.escapeHTML(players[playerId]?.name || playerId)}</div>
                ${voteCount[playerId] ? `<div class="vote-count">${voteCount[playerId]} 票</div>` : ''}
            `;

            if (!myVote && playerId !== RoomManager.playerId) {
                div.addEventListener('click', () => App.castTribunalVote(playerId));
            }

            container.appendChild(div);
        }
    },

    renderAssassinView(players, gameData, isAssassin) {
        const instruction = document.getElementById('assassin-instruction');
        const targets = document.getElementById('assassin-targets');
        const waiting = document.getElementById('assassin-waiting');

        targets.innerHTML = '';

        if (!isAssassin) {
            instruction.textContent = '';
            waiting.style.display = 'block';
            return;
        }

        instruction.textContent = '好人已达成阵营胜利条件。请点选你认为是「梅林」的玩家执行刺杀（刺中即翻盘）：';
        waiting.style.display = 'none';

        for (const playerId of this.getPlayerDisplayOrder(players, gameData)) {
            if (playerId === RoomManager.playerId) continue;

            const div = document.createElement('div');
            div.className = 'assassin-target';
            const exileLabel = (gameData.exiledPlayers || []).includes(playerId) ? '（已放逐）' : '';
            div.innerHTML = `<div class="player-name">${this.escapeHTML(players[playerId]?.name || playerId)}${exileLabel}</div>`;
            div.addEventListener('click', () => App.assassinate(playerId));
            this.appendNoteButton(div, playerId);
            targets.appendChild(div);
        }
    },

    renderResult(gameData, players) {
        const card = document.querySelector('.result-card');
        const title = document.getElementById('result-title');
        const description = document.getElementById('result-description');
        const rolesDiv = document.getElementById('all-roles');
        const neutralDiv = document.getElementById('neutral-results');

        card.classList.remove('good-win', 'evil-win');
        if (gameData.winners === 'good') {
            card.classList.add('good-win');
            title.textContent = '🔵 好人阵营获胜';
        } else if (gameData.winners === 'neutral') {
            title.textContent = '🟣 中立角色获胜';
        } else if (gameData.winners === 'aborted') {
            title.textContent = '对局已安全中止';
        } else {
            card.classList.add('evil-win');
            title.textContent = '🔴 坏人阵营获胜';
        }

        description.textContent = gameData.winReason || '';
        rolesDiv.innerHTML = '';

        for (const playerId of this.getPlayerDisplayOrder(players, gameData)) {
            const role = GameManager.getRoleById(gameData.revealedRoles?.[playerId] || gameData.roles?.[playerId]);
            if (!role) continue;

            const item = document.createElement('div');
            item.className = 'role-reveal-item';
            item.innerHTML = `
                <span>${this.escapeHTML(players[playerId]?.name || playerId)}</span>
                <span class="role-tag ${role.team}">${role.icon} ${role.name}</span>
            `;
            rolesDiv.appendChild(item);
        }

        const neutralResults = GameManager.checkNeutralWin();
        if (!neutralResults.length) {
            neutralDiv.innerHTML = '';
            return;
        }

        neutralDiv.innerHTML = '<h4>中立角色结算</h4>';
        neutralResults.forEach((result) => {
            neutralDiv.innerHTML += `
                <div style="margin: 8px 0;">
                    <strong>${this.escapeHTML(result.playerName)}</strong> (${result.role.name}): ${result.won ? '🏆 达成胜利' : '未达成'}
                    <br><small style="color: var(--text-muted);">${this.escapeHTML(result.reason)}</small>
                </div>
            `;
        });
    },

    updateInquisitorButton(canUse) {
        const button = document.getElementById('inquisitor-btn');
        if (!button) return;
        const myRole = GameManager.getMyRole();

        if (myRole?.id === 'inquisitor') {
            button.style.display = 'block';
            button.disabled = !canUse;
        } else {
            button.style.display = 'none';
        }
    },

    renderInquisitorTargets(players, gameData) {
        const container = document.getElementById('inquisitor-targets');
        container.innerHTML = '';
        const eligibleTargets = GameManager.getInquisitorEligibleTargetIds(gameData);

        if (eligibleTargets.length === 0) {
            container.innerHTML = '<p class="hint">上一轮没有可查看的上车玩家</p>';
            return;
        }

        for (const playerId of this.getPlayerDisplayOrder(players, { playerOrder: eligibleTargets })) {
            const button = document.createElement('button');
            button.type = 'button';
            button.className = 'btn btn-secondary';
            button.textContent = players[playerId]?.name || playerId;
            button.addEventListener('click', () => App.useInquisitorSkill(playerId));
            container.appendChild(button);
        }
    },

    renderExileVoteView(targetName, description, game = GameManager.gameData) {
        document.getElementById('vote-title').textContent = '放逐投票';
        document.getElementById('vote-description').textContent = description;
        this.renderVoteMeta(game);

        const teamDiv = document.getElementById('vote-team');
        teamDiv.innerHTML = '';

        const span = document.createElement('span');
        span.className = 'team-member exile-target';
        span.textContent = '目标: ' + targetName;
        span.style.borderColor = 'var(--accent-red)';
        span.style.background = 'rgba(239, 68, 68, 0.16)';
        this.attachVoteNotePill(span, game?.exileTarget || null);
        teamDiv.appendChild(span);

        document.getElementById('vote-approve').style.display = 'inline-flex';
        document.getElementById('vote-reject').style.display = 'inline-flex';
        document.getElementById('vote-waiting').style.display = 'none';
    },

    renderExileTargetSelection(players, gameData, selectable, onSelect) {
        const container = document.getElementById('game-players');
        container.innerHTML = '';

        if (!gameData?.playerOrder?.length) return;

        const captainId = gameData.playerOrder[gameData.captainIndex || 0];
        const exiledPlayers = gameData.exiledPlayers || [];

        for (const playerId of this.getPlayerDisplayOrder(players, gameData)) {
            const player = players[playerId];
            if (!player) continue;

            const tag = [];
            if (playerId === captainId) tag.push('👑 队长');
            if (playerId === RoomManager.playerId) tag.push('你');
            if (exiledPlayers.includes(playerId)) tag.push('已放逐');
            else if (player.left) tag.push('已离场');
            else if (player.connected === false) tag.push('离线');

            const isTarget = playerId === gameData.exileTarget;
            const canPick = selectable && playerId !== captainId && !exiledPlayers.includes(playerId) && !player.left && player.connected !== false;
            const div = document.createElement('div');
            div.className = 'game-player';
            if (playerId === captainId) div.classList.add('captain');
            if (isTarget) div.classList.add('exile-selected');
            if (exiledPlayers.includes(playerId)) div.classList.add('exiled');
            if (player.left || player.connected === false) div.classList.add('offline');
            if (canPick) div.classList.add('is-selectable');

            div.innerHTML = `
                ${isTarget ? '<span class="selection-corner-badge exile-badge">🎯 目标</span>' : ''}
                <div class="player-name">${this.escapeHTML(player.name)}</div>
                <div class="player-tag">${tag.join(' · ')}</div>
            `;

            if (canPick) {
                div.addEventListener('click', () => onSelect?.(playerId));
            }

            this.appendNoteButton(div, playerId);

            container.appendChild(div);
        }
    }
};

window.UI = UI;
