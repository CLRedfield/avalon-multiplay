const UI = {
    currentView: 'home',
    nightCardRevealed: false,
    nightCardGameId: null,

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

    getSeatAvatarUrl(seatIndex = 0) {
        const idx = (Math.abs(seatIndex) % 10) + 1;
        return `assets/avatars/seat-${idx}.png`;
    },

    getPlayerDisplayOrder(players, gameData = null) {
        // Room order is independent of role assignment and legacy shuffled turn orders.
        return Object.keys(players || {})
            .filter((id) => players[id] && (!gameData?.playerOrder || gameData.playerOrder.includes(id)))
            .sort((a, b) => (players[a].joinedAt || 0) - (players[b].joinedAt || 0));
    },

    getSeatNumber(playerId, players = GameManager.players, gameData = GameManager.gameData) {
        const order = this.getPlayerDisplayOrder(players, gameData);
        const index = order.indexOf(playerId);
        return index >= 0 ? index + 1 : null;
    },

    seatLabel(playerId, players = GameManager.players, gameData = GameManager.gameData) {
        const no = this.getSeatNumber(playerId, players, gameData);
        const name = players?.[playerId]?.name || playerId;
        return no ? `${no}号 ${name}` : name;
    },

    compactNoteText(playerId) {
        if (typeof PlayerNotes === 'undefined' || !PlayerNotes.scope) return '+标记';
        const mark = PlayerNotes.get(playerId);
        const roleName = Object.values(ROLES).find((r) => r.id === mark.roleId)?.name;
        const shortJudgment = { good: '好人', suspicious: '疑似狼', evil: '铁狼' }[mark.judgment] || '';
        if (roleName && shortJudgment) return `${roleName}`;
        return roleName || shortJudgment || '+标记';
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

    renderRuleSummary() {},

    renderRuleSummaries() {},

    showView(viewId) {
        const targetId = ['home', 'lobby', 'game'].includes(viewId) ? viewId : 'game';
        document.querySelectorAll('.view').forEach((view) => view.classList.remove('active'));
        const nextView = document.getElementById(targetId + '-view');
        if (!nextView) return;

        nextView.classList.add('active');
        this.currentView = targetId;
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
        if (status) {
            status.dataset.state = state || 'idle';
            const text = status.querySelector('.broker-status-text');
            if (text) text.textContent = message || '';
        }
        const lobby = document.getElementById('lobby-network');
        if (lobby) {
            lobby.dataset.state = state || 'idle';
            const label = database.client?.lineNames?.join(' / ') || (database.brokerUrl ? MQTTBrokerConfig.getBrokerLabel(database.brokerUrl) : '');
            document.getElementById('lobby-connection-message').textContent =
                label && state === 'connected' ? label + ' · ' + message : message || '';
            document.getElementById('lobby-reconnect').hidden = !['waiting', 'offline', 'error', 'connecting'].includes(state);
        }
        const banner = document.getElementById('connection-banner');
        if (banner) {
            banner.dataset.state = state || 'connected';
            banner.title = message || '';
            const msgEl = document.getElementById('connection-message');
            if (msgEl) msgEl.textContent = message || '';
            const reconnectBtn = document.getElementById('reconnect-btn');
            if (reconnectBtn) reconnectBtn.hidden = ['connected', 'idle', undefined, ''].includes(state);
        }
    },

    updateRoomTools() {
        const hasGame = this.currentView === 'game' && !!GameManager.gameData?.gameId;
        const codeEl = document.getElementById('room-bar-code');
        if (codeEl && RoomManager.currentRoom) codeEl.textContent = RoomManager.currentRoom;
        if (!hasGame) {
            for (const id of ['player-notes-dialog', 'room-menu-dialog']) {
                const dialog = document.getElementById(id);
                if (dialog?.open) dialog.close();
            }
        }
    },

    openPlayerNotes(playerId = null) {
        if (typeof PlayerNotes === 'undefined' || !PlayerNotes.scope) return;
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
        const ordered = this.getPlayerDisplayOrder(GameManager.players, GameManager.gameData);
        ordered.forEach((playerId, idx) => {
            const player = GameManager.players[playerId];
            if (!player) return;
            const row = document.createElement('div');
            row.className = 'notes-player';
            row.dataset.playerId = playerId;
            const name = document.createElement('p');
            name.className = 'notes-player-name';
            const tags = [playerId === RoomManager.playerId ? '你' : '',
                (GameManager.gameData?.exiledPlayers || []).includes(playerId) ? '已放逐' : '',
                player.left ? '已离场' : player.connected === false ? '离线' : ''].filter(Boolean);
            name.textContent = `${idx + 1}号 ${player.name}` + (tags.length ? `（${tags.join(' / ')}）` : '');
            row.appendChild(name);
            const fields = document.createElement('div');
            fields.className = 'notes-fields';
            const mark = PlayerNotes.get(playerId);
            for (const [field, title, options] of [
                ['judgment', '阵营倾向', [['good', '好人'], ['suspicious', '疑似狼'], ['evil', '铁狼']]],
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
        });
        this.refreshNoteBadges();
    },

    refreshNoteBadges() {
        for (const button of document.querySelectorAll('.player-note-badge')) {
            const pid = button.dataset.playerId;
            button.textContent = this.compactNoteText(pid);
            button.dataset.judgment = PlayerNotes.get(pid).judgment;
        }
        const hint = document.getElementById('player-notes-hint');
        if (hint) hint.textContent = PlayerNotes.persistent
            ? '仅自己本机可见，点击座位下方标签也可快速修改；新对局自动清空。'
            : '仅自己可见。当前环境未开启本地存储，刷新后标记会清空。';
    },

    appendNoteButton(container, playerId) {
        if (typeof PlayerNotes === 'undefined' || !PlayerNotes.scope) return;
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'player-note-badge';
        button.dataset.playerId = playerId;
        button.dataset.judgment = PlayerNotes.get(playerId).judgment;
        button.textContent = this.compactNoteText(playerId);
        button.setAttribute('aria-label', `标记${GameManager.players[playerId]?.name || '玩家'}（仅自己可见）`);
        button.addEventListener('click', (event) => {
            event.stopPropagation();
            this.openPlayerNotes(playerId);
        });
        container.appendChild(button);
    },

    renderLobbyPlayers(players) {
        const list = document.getElementById('player-list');
        if (!list) return;
        list.innerHTML = '';

        const entries = this.getPlayerDisplayOrder(players)
            .filter((id) => !players[id].left).map((id) => [id, players[id]]);
        const connectedCount = entries.filter(([, player]) => player.connected !== false).length;
        const totalSlots = Math.max(6, Math.ceil(Math.max(entries.length, 5) / 2) * 2);

        for (let i = 0; i < Math.min(10, totalSlots); i++) {
            const li = document.createElement('li');
            const entry = entries[i];
            if (entry) {
                const [playerId, player] = entry;
                li.className = 'lobby-seat occupied';
                if (player.isHost) li.classList.add('host');
                if (playerId === RoomManager.playerId) li.classList.add('me');
                if (player.connected === false) li.classList.add('offline');
                li.innerHTML = `
                    <span class="lobby-seat-no">${i + 1}</span>
                    ${player.isHost ? '<span class="lobby-host-crown" title="房主">👑</span>' : ''}
                    <img class="lobby-seat-avatar" src="${this.getSeatAvatarUrl(i)}" alt="">
                    <span class="lobby-seat-name">${this.escapeHTML(player.name)}</span>
                    ${player.connected === false ? '<small class="lobby-seat-sub">离线</small>' : playerId === RoomManager.playerId ? '<small class="lobby-seat-sub is-me">我</small>' : ''}
                `;
            } else {
                li.className = 'lobby-seat empty';
                li.innerHTML = `
                    <span class="lobby-seat-no">${i + 1}</span>
                    <div class="lobby-empty-circle">+</div>
                    <span class="lobby-seat-name">虚位以待</span>
                `;
            }
            list.appendChild(li);
        }

        const countEl = document.getElementById('player-count');
        if (countEl) countEl.textContent = `(${connectedCount}/10)`;

        const startBtn = document.getElementById('start-game-btn');
        if (startBtn) {
            startBtn.disabled = connectedCount < 5;
            startBtn.querySelector('span').textContent = connectedCount < 5
                ? `开始游戏（还差 ${5 - connectedCount} 人，满 5 人可开）`
                : `🚀 开始 ${connectedCount} 人对局`;
        }
    },

    buildPrivateIntelLines(nightInfo, playerNames, game = GameManager.gameData) {
        const lines = [];
        for (const item of nightInfo || []) {
            const detail = item.text
                ? this.escapeHTML(item.text)
                : (item.players || [])
                    .map((playerId) => this.escapeHTML(this.seatLabel(playerId, GameManager.players, game)))
                    .join('、');
            lines.push(`<div class="intel-chip-row"><strong>${this.escapeHTML(item.label)}：</strong><span>${detail}</span></div>`);
        }
        const isCurrentPrivate = game && GameManager.privateGameId === game.gameId;
        const expansion = isCurrentPrivate ? GameManager.privateExpansion : null;
        if (isCurrentPrivate && ['marshal', 'agitator'].includes(GameManager.privateRoleId)) {
            lines.push(`<div class="intel-chip-row"><strong>⚡ 双倍权重票：</strong><span>${GameManager.privatePowerVoteUsed ? '本局已使用' : '可用（投票前在底栏点亮 ⚡×2）'}</span></div>`);
        }
        if (isCurrentPrivate && GameManager.privateRoleId === 'trickster') {
            lines.push(`<div class="intel-chip-row"><strong>🎭 无痕诡计牌：</strong><span>${GameManager.privateTricksterUsed ? '首张无痕破坏已触发' : '待触发（首张失败牌免疫查验）'}</span></div>`);
        }
        if (expansion?.bountyTargets?.length) {
            const names = expansion.bountyTargets.map((id) => this.escapeHTML(this.seatLabel(id, GameManager.players, game))).join('、');
            lines.push(`<div class="intel-chip-row"><strong>🎯 悬赏目标：</strong><span>${names}</span></div>`);
        }
        if (expansion?.predictions?.length) {
            const text = expansion.predictions.map((v) => v ? '成功' : '失败').join(' / ');
            lines.push(`<div class="intel-chip-row"><strong>🎲 前三轮预测：</strong><span>${text}</span></div>`);
        }
        for (const res of expansion?.results || []) {
            lines.push(`<div class="intel-chip-row"><strong>✨ 技能记录：</strong><span>${this.escapeHTML(Workshop.resultText(res))}</span></div>`);
        }
        if (GameManager.lastPrivateInquisitorResult?.gameId === game?.gameId) {
            const r = GameManager.lastPrivateInquisitorResult;
            const vText = ['Fail', '失败', false].includes(r.vote) ? '失败' : '成功';
            lines.push(`<div class="intel-chip-row"><strong>🔍 审判查验：</strong><span>${this.escapeHTML(r.player)} 第${r.mission}轮出了${vText}牌</span></div>`);
        }
        return lines.join('');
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
            const label = fails > 1 ? `${size}人<i class="compact-dot">·</i>${fails}败` : `${size}人`;

            if (missionResults[index] === true) {
                mission.classList.add('success');
                mission.innerHTML = game?.missionWeights?.[index] === 2 ? '<span>✓×2</span>' : '<span>✓</span>';
            } else if (missionResults[index] === false) {
                mission.classList.add('fail');
                mission.innerHTML = game?.missionWeights?.[index] === 2 ? '<span>✕×2</span>' : '<span>✕</span>';
            } else {
                mission.innerHTML = `<span class="${fails > 1 ? 'is-compact-text' : ''}">${label}</span>`;
                if (index === currentMission && game?.phase !== 'ended') {
                    mission.classList.add('current');
                }
            }
            mission.title = `第 ${index + 1} 轮：需 ${size} 人上车，${fails} 张失败牌判失败`;
        }
    },

    renderRejectTrack(rejectCount) {
        const limit = GameManager.rules().rejectionLimit;
        const container = document.querySelector('.reject-markers');
        if (container) {
            container.innerHTML = Array.from({ length: limit }, (_, i) => `<span class="reject-marker ${i < rejectCount ? 'active' : ''}"></span>`).join('');
        }
        const label = document.getElementById('reject-track-label');
        if (label) {
            label.textContent = `${rejectCount}/${limit}`;
            label.classList.toggle('is-danger', rejectCount >= limit - 1);
        }
    },

    renderWerewolfSeats(players, game, options = {}) {
        const leftCol = document.getElementById('seats-left');
        const rightCol = document.getElementById('seats-right');
        if (!leftCol || !rightCol) return;
        leftCol.innerHTML = '';
        rightCol.innerHTML = '';

        if (!game?.playerOrder?.length) return;

        const orderedIds = this.getPlayerDisplayOrder(players, game);
        const splitIndex = Math.ceil(orderedIds.length / 2);
        const captainId = game.playerOrder[game.captainIndex || 0];
        const activeIds = GameManager.getActivePlayerIds(game);
        const exiledPlayers = game.exiledPlayers || [];
        const nextCaptainIndex = activeIds.length > 1
            ? GameManager.getNextCaptainIndex(game.captainIndex || 0, exiledPlayers, game.playerOrder)
            : -1;
        const nextCaptainId = nextCaptainIndex >= 0 ? game.playerOrder[nextCaptainIndex] : null;
        const selectedTeam = options.selectedTeam ?? game.selectedTeam ?? [];
        const exileTarget = options.exileTarget !== undefined ? options.exileTarget : game.exileTarget;
        const selectableIds = options.selectableIds || [];
        const skillTargets = options.skillTargets || [];
        const assassinTarget = options.assassinTarget || null;

        orderedIds.forEach((playerId, index) => {
            const player = players[playerId];
            if (!player) return;
            const seatNo = index + 1;
            const isMe = playerId === RoomManager.playerId;
            const isCaptain = playerId === captainId && game.phase !== 'ended';
            const isNextCaptain = !isCaptain && playerId === nextCaptainId && game.phase !== 'ended' && activeIds.includes(playerId);
            const isExiled = exiledPlayers.includes(playerId);
            const isOffline = player.left || player.connected === false;
            const isPickable = selectableIds.includes(playerId);

            const card = document.createElement('div');
            card.className = 'seat-card';
            card.dataset.playerId = playerId;
            if (isMe) card.classList.add('is-me');
            if (isExiled) card.classList.add('is-exiled');
            if (isOffline) card.classList.add('is-offline');
            if (isPickable) card.classList.add('is-pickable');

            let badgeHTML = '';
            const showTeamHighlight = ['selectTeam', 'mission', 'missionResult'].includes(game.phase)
                || (game.phase === 'vote' && game.voteType === 'mission')
                || (game.phase === 'voteResult' && game.voteType === 'mission');
            const showExileHighlight = game.phase === 'selectExile'
                || (game.phase === 'vote' && game.voteType === 'exile')
                || (game.phase === 'voteResult' && game.voteType === 'exile');

            if (game.phase === 'ended') {
                const role = GameManager.getRoleById(game.revealedRoles?.[playerId] || game.roles?.[playerId]);
                if (role) {
                    card.classList.add(`team-${role.team}`);
                    badgeHTML = `<span class="seat-badge role-${role.team}">${role.icon}${this.escapeHTML(role.name)}</span>`;
                }
            } else if (isExiled) {
                badgeHTML = '<span class="seat-badge badge-muted">已放逐</span>';
            } else if (player.left) {
                badgeHTML = '<span class="seat-badge badge-muted">已离场</span>';
            } else if (game.phase === 'voteResult') {
                if (selectedTeam.includes(playerId) && showTeamHighlight) card.classList.add('on-team');
                if (playerId === exileTarget && showExileHighlight) card.classList.add('is-danger-target');
                if (GameManager.getActivePlayerIds(game).includes(playerId)) {
                    const approved = game.votes?.[playerId] === true;
                    badgeHTML = approved
                        ? '<span class="seat-badge badge-approve">👍赞成</span>'
                        : '<span class="seat-badge badge-reject">👎反对</span>';
                }
            } else if (game.phase === 'night') {
                badgeHTML = player.isReady
                    ? '<span class="seat-badge badge-ready">✓已备</span>'
                    : '<span class="seat-badge badge-muted">看牌中</span>';
            } else if (game.phase === 'roundSkill') {
                if (skillTargets.includes(playerId)) {
                    card.classList.add('is-skill-target');
                    badgeHTML = '<span class="seat-badge badge-skill">已选</span>';
                }
            } else if (game.phase === 'assassin') {
                if (assassinTarget === playerId) {
                    card.classList.add('is-danger-target');
                    badgeHTML = '<span class="seat-badge badge-reject">🎯刺杀</span>';
                }
            } else if (game.phase === 'tribunal') {
                const votesForSeat = Object.entries(game.tribunalVotes || {})
                    .filter(([voterId, tid]) => tid === playerId && !exiledPlayers.includes(voterId)).length;
                if (game.tribunalVotes?.[RoomManager.playerId] === playerId) card.classList.add('is-danger-target');
                if (votesForSeat > 0) badgeHTML = `<span class="seat-badge badge-reject">${votesForSeat}票</span>`;
            } else {
                if (showTeamHighlight && selectedTeam.includes(playerId)) {
                    card.classList.add('on-team');
                    if (game.phase === 'mission') {
                        badgeHTML = game.missionSubmitted?.[playerId]
                            ? '<span class="seat-badge badge-ready">✓已出</span>'
                            : '<span class="seat-badge badge-team">任务中</span>';
                    } else {
                        badgeHTML = '<span class="seat-badge badge-team">上车</span>';
                    }
                } else if (showExileHighlight && playerId === exileTarget) {
                    card.classList.add('is-danger-target');
                    badgeHTML = '<span class="seat-badge badge-reject">提名</span>';
                } else if (game.phase === 'vote' && game.votes?.[playerId] !== undefined) {
                    badgeHTML = '<span class="seat-badge badge-voted">已投</span>';
                } else if (isOffline) {
                    badgeHTML = '<span class="seat-badge badge-muted">离线</span>';
                }
            }

            card.innerHTML = `
                <span class="seat-num">${seatNo}</span>
                ${badgeHTML}
                ${isCaptain ? '<span class="seat-captain-tag">👑队长</span>' : isNextCaptain ? '<span class="seat-next-captain-tag" title="下一顺位队长">候任</span>' : ''}
                <div class="seat-avatar-box">
                    <img class="seat-avatar-img" src="${this.getSeatAvatarUrl(index)}" alt="">
                </div>
                <div class="seat-name">${this.escapeHTML(player.name)}</div>
            `;

            if (isPickable && typeof options.onSelect === 'function') {
                card.addEventListener('click', () => options.onSelect(playerId));
            } else {
                card.addEventListener('click', () => this.openPlayerNotes(playerId));
            }

            if (game.phase !== 'ended') {
                this.appendNoteButton(card, playerId);
            }

            if (index < splitIndex) leftCol.appendChild(card);
            else rightCol.appendChild(card);
        });
    },

    setPhaseSubtitle(text) {
        const el = document.getElementById('room-phase-subtitle');
        if (el) el.textContent = text;
    },

    renderCenterStage(html) {
        const stage = document.getElementById('center-stage');
        if (stage) stage.innerHTML = html;
    },

    renderDockActions(html) {
        const dock = document.getElementById('dock-actions');
        if (dock) dock.innerHTML = html;
    },

    updateInquisitorButton(canUse) {
        const button = document.getElementById('inquisitor-btn');
        if (!button) return;
        const myRole = GameManager.getMyRole();

        if (myRole?.id === 'inquisitor' && GameManager.gameData?.phase !== 'ended' && GameManager.gameData?.phase !== 'night') {
            button.style.display = 'inline-flex';
            button.disabled = !canUse;
        } else {
            button.style.display = 'none';
        }
    },

    renderInquisitorTargets(players, gameData) {
        const container = document.getElementById('inquisitor-targets');
        if (!container) return;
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
            button.textContent = this.seatLabel(playerId, players, gameData);
            button.addEventListener('click', () => App.useInquisitorSkill(playerId));
            container.appendChild(button);
        }
    }
};

window.UI = UI;
