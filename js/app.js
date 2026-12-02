const App = {
    phaseTimers: {
        voteResult: null,
        missionResult: null,
        roundSkill: null,
        assassinReconnect: null
    },
    countdownIntervals: {
        voteResult: null,
        missionResult: null
    },
    nicknameKey: 'avalon_player_name_v1',
    roomActionPending: false,
    sessionRestorePending: true,
    orphanedGameAbortPending: false,
    pendingActions: new Set(),

    init() {
        this.restoreSavedNickname();
        this.setupBrokerSelector();
        this.applyInviteFromUrl();
        this.bindEvents();
        Workshop.init();
        UI.renderRuleSummaries();
        UI.showView('home');
        this.setHomeActionsBusy(true);
        this.restoreSession().finally(() => {
            this.sessionRestorePending = false;
            this.setHomeActionsBusy(false);
        });
    },

    restoreSavedNickname() {
        const nameInput = document.getElementById('player-name');
        if (!nameInput) return;
        try {
            const saved = localStorage.getItem(this.nicknameKey);
            if (saved && !nameInput.value) nameInput.value = saved.slice(0, 12);
        } catch (_) { /* Ignore storage restrictions */ }
    },

    saveNickname(name) {
        if (!name) return;
        try { localStorage.setItem(this.nicknameKey, name.slice(0, 12)); } catch (_) { /* Ignore */ }
    },

    applyInviteFromUrl() {
        try {
            const params = new URLSearchParams(window.location.search);
            const roomParam = (params.get('room') || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
            const brokerParam = params.get('broker');
            if (brokerParam && MQTTBrokerConfig.alternatives.includes(brokerParam)) {
                const selected = MQTTBrokerConfig.setSelectedBroker(brokerParam);
                const select = document.getElementById('broker-select');
                if (select) select.value = selected;
                this.updateBrokerSummaryLabel(selected);
            }
            if (roomParam.length === 4) {
                const codeInput = document.getElementById('room-code');
                const joinBtn = document.getElementById('join-room-btn');
                const inviteBanner = document.getElementById('invite-banner');
                const inviteText = document.getElementById('invite-banner-text');
                if (codeInput) codeInput.value = roomParam;
                if (joinBtn) {
                    joinBtn.classList.remove('btn-secondary');
                    joinBtn.classList.add('btn-primary');
                    joinBtn.querySelector('span').textContent = `加入房间 ${roomParam}`;
                }
                if (inviteBanner && inviteText) {
                    inviteBanner.hidden = false;
                    inviteText.textContent = `📩 已自动填入邀请房间 ${roomParam} 并对齐联机服务器，确认昵称后点「加入房间」即可`;
                }
            }
        } catch (_) { /* Ignore malformed URLs */ }
    },

    clearInviteQueryFromUrl() {
        try {
            if (!window.location.search) return;
            const cleanUrl = window.location.pathname + window.location.hash;
            window.history.replaceState(null, '', cleanUrl);
            const inviteBanner = document.getElementById('invite-banner');
            if (inviteBanner) inviteBanner.hidden = true;
        } catch (_) { /* Ignore */ }
    },

    updateBrokerSummaryLabel(brokerUrl = MQTTBrokerConfig.getSelectedBroker()) {
        const summaryLabel = document.getElementById('broker-summary-label');
        if (summaryLabel) {
            summaryLabel.textContent = `（当前：${MQTTBrokerConfig.getBrokerLabel(brokerUrl)}）`;
        }
    },

    setHomeActionsBusy(isBusy) {
        const createButton = document.getElementById('create-room-btn');
        const joinButton = document.getElementById('join-room-btn');
        const brokerSelect = document.getElementById('broker-select');
        if (createButton) createButton.disabled = isBusy;
        if (joinButton) joinButton.disabled = isBusy;
        if (brokerSelect) brokerSelect.disabled = isBusy;
    },

    async runGameAction(action, failureLabel = '操作失败') {
        if (this.pendingActions.has(failureLabel)) return null;
        this.pendingActions.add(failureLabel);
        try {
            return await action();
        } catch (error) {
            console.warn('[App] Game action failed', error);
            UI.showToast(`${failureLabel}: ${error.message || error}`);
            return null;
        } finally {
            this.pendingActions.delete(failureLabel);
        }
    },

    setupBrokerSelector() {
        const select = document.getElementById('broker-select');
        if (!select) return;

        select.innerHTML = '';
        MQTTBrokerConfig.alternatives.forEach((brokerUrl) => {
            const option = document.createElement('option');
            option.value = brokerUrl;
            option.textContent = MQTTBrokerConfig.getBrokerLabel(brokerUrl);
            select.appendChild(option);
        });
        const current = MQTTBrokerConfig.getSelectedBroker();
        select.value = current;
        this.updateBrokerSummaryLabel(current);

        select.addEventListener('change', () => {
            const selected = MQTTBrokerConfig.setSelectedBroker(select.value);
            this.updateBrokerSummaryLabel(selected);
            UI.updateBrokerStatus('idle', `已选择 ${MQTTBrokerConfig.getBrokerLabel(selected)}`);
        });

        window.addEventListener('avalon-broker-status', (event) => {
            const detail = event.detail || {};
            UI.updateBrokerStatus(detail.state, detail.message);
        });
    },

    bindEvents() {
        document.getElementById('reconnect-btn').addEventListener('click', () => database.reconnectNow());
        document.getElementById('player-notes-btn').addEventListener('click', () => UI.openPlayerNotes());
        document.getElementById('player-notes-close').addEventListener('click', () => document.getElementById('player-notes-dialog').close());
        document.getElementById('player-notes-clear').addEventListener('click', () => {
            PlayerNotes.clear();
            UI.renderPlayerNotes();
        });
        window.addEventListener('avalon-room-resumed', () => {
            if (!RoomManager.roomRef) return;
            if (GameManager.gameData) window.onGameChange(GameManager.gameData);
            if (RoomManager.isHost && RoomManager.roomState === 'playing' && GameManager.gameData?.phase !== 'ended') {
                database.sendAction('reconcilePresence', {}).catch(() => undefined);
            }
        });
        document.getElementById('create-room-btn').addEventListener('click', () => this.createRoom());
        document.getElementById('join-room-btn').addEventListener('click', () => this.joinRoom());

        document.getElementById('room-code').addEventListener('input', (event) => {
            event.target.value = event.target.value.toUpperCase();
        });

        document.getElementById('player-name').addEventListener('keypress', (event) => {
            if (event.key === 'Enter') {
                const code = document.getElementById('room-code')?.value.trim();
                if (code) this.joinRoom();
                else this.createRoom();
            }
        });

        document.getElementById('room-code').addEventListener('keypress', (event) => {
            if (event.key === 'Enter') this.joinRoom();
        });

        document.getElementById('copy-code-btn').addEventListener('click', () => this.copyRoomCode());
        document.getElementById('share-invite-btn')?.addEventListener('click', () => this.shareRoomInvite());
        document.getElementById('start-game-btn').addEventListener('click', () => this.startGame());
        document.getElementById('leave-room-btn').addEventListener('click', () => this.leaveRoom());

        document.getElementById('ready-btn').addEventListener('click', () => this.setReady());
        document.getElementById('vote-approve').addEventListener('click', () => this.castVote(true));
        document.getElementById('vote-reject').addEventListener('click', () => this.castVote(false));
        document.getElementById('vote-continue-btn')?.addEventListener('click', () => this.proceedVoteResultNow());
        document.getElementById('mission-success').addEventListener('click', () => this.submitMissionCard(true));
        document.getElementById('mission-fail').addEventListener('click', () => this.confirmAndSubmitFailCard());
        document.getElementById('mission-continue-btn')?.addEventListener('click', () => this.proceedMissionResultNow());
        document.getElementById('inquisitor-btn').addEventListener('click', () => this.showInquisitorModal());
        document.getElementById('inquisitor-cancel').addEventListener('click', () => this.hideInquisitorModal());
        document.getElementById('inquisitor-modal')?.addEventListener('click', (event) => {
            if (event.target.id === 'inquisitor-modal') this.hideInquisitorModal();
        });
        document.getElementById('return-lobby-btn').addEventListener('click', () => this.backToLobby());

        document.getElementById('role-info-toggle')?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.toggleRolePanel();
        });
        document.addEventListener('click', (event) => {
            const panel = document.getElementById('role-info-panel');
            if (panel?.classList.contains('expanded') && !panel.contains(event.target)) {
                this.collapseRolePanel();
            }
        });

        window.addEventListener('avalon-inquisitor-result', (event) => {
            const result = event.detail;
            if (!result) return;
            const voteText = ['Fail', '失败', false].includes(result.vote) ? '失败' : '成功';
            UI.showToast(`${result.player} 在第 ${result.mission} 场任务提交了：${voteText}牌`, 6000);
        });
    },

    async restoreSession() {
        try {
            const restored = await RoomManager.restoreSession();
            if (!restored) return;

            this.clearInviteQueryFromUrl();
            document.getElementById('display-room-code').textContent = restored.roomCode;
            this.updateLobbyPanels();

            if (restored.state === 'waiting') {
                UI.showView('lobby');
                UI.renderLobbyPlayers(RoomManager.latestPlayers);
                this.updateLobbyPanels();
            }

            UI.showToast('已恢复房间连接');
        } catch (error) {
            console.warn('[App] Session restore failed', error);
            UI.showToast('恢复连接失败，已保留房间记录；可刷新重试。', 6000);
        }
    },

    updateLobbyPanels() {
        const hostPanel = document.getElementById('host-panel');
        const guestPanel = document.getElementById('guest-panel');

        hostPanel.style.display = RoomManager.isHost ? 'block' : 'none';
        guestPanel.style.display = RoomManager.isHost ? 'none' : 'block';

        Workshop.renderLobby();
        if (RoomManager.roomState !== 'waiting') document.getElementById('workshop-dialog').close();
    },

    clearTimer(timerKey) {
        if (this.phaseTimers[timerKey]) {
            clearTimeout(this.phaseTimers[timerKey]);
            this.phaseTimers[timerKey] = null;
        }
    },

    clearCountdownInterval(intervalKey) {
        if (this.countdownIntervals[intervalKey]) {
            clearInterval(this.countdownIntervals[intervalKey]);
            this.countdownIntervals[intervalKey] = null;
        }
    },

    clearCountdownIntervals(exceptKeys = []) {
        Object.keys(this.countdownIntervals).forEach((key) => {
            if (!exceptKeys.includes(key)) {
                this.clearCountdownInterval(key);
            }
        });
    },

    clearPhaseTimers(exceptKeys = []) {
        Object.keys(this.phaseTimers).forEach((timerKey) => {
            if (!exceptKeys.includes(timerKey)) {
                this.clearTimer(timerKey);
            }
        });
        this.clearCountdownIntervals(exceptKeys);
    },

    startCountdown(intervalKey, elementId, seconds = 5) {
        if (this.countdownIntervals[intervalKey]) return;
        let countdown = seconds;
        const countdownEl = document.getElementById(elementId);
        if (countdownEl) countdownEl.textContent = countdown;
        this.countdownIntervals[intervalKey] = setInterval(() => {
            countdown--;
            if (countdown >= 0 && countdownEl) {
                countdownEl.textContent = countdown;
            } else {
                this.clearCountdownInterval(intervalKey);
            }
        }, 1000);
    },

    updateResultAdvanceButtons(game = GameManager.gameData) {
        const voteBtn = document.getElementById('vote-continue-btn');
        const missionBtn = document.getElementById('mission-continue-btn');
        if (voteBtn) voteBtn.style.display = RoomManager.isHost && game?.phase === 'voteResult' ? 'block' : 'none';
        if (missionBtn) missionBtn.style.display = RoomManager.isHost && game?.phase === 'missionResult' ? 'block' : 'none';
    },

    proceedVoteResultNow() {
        if (!RoomManager.isHost || GameManager.gameData?.phase !== 'voteResult') return;
        this.clearTimer('voteResult');
        this.clearCountdownInterval('voteResult');
        return this.runGameAction(() => GameManager._proceedAfterVoteResult(), '推进投票结果失败');
    },

    proceedMissionResultNow() {
        if (!RoomManager.isHost || GameManager.gameData?.phase !== 'missionResult') return;
        this.clearTimer('missionResult');
        this.clearCountdownInterval('missionResult');
        return this.runGameAction(() => GameManager._proceedAfterMissionResult(), '推进任务结果失败');
    },

    scheduleVoteResultAdvance() {
        if (!RoomManager.isHost || this.phaseTimers.voteResult) return;

        this.phaseTimers.voteResult = setTimeout(async () => {
            this.phaseTimers.voteResult = null;

            const phaseSnapshot = await RoomManager.roomRef.child('game/phase').once('value');
            if (phaseSnapshot.val() !== 'voteResult') return;

            try {
                await GameManager._proceedAfterVoteResult();
            } catch (error) {
                console.warn('[App] Vote-result advance failed; retrying', error);
                this.scheduleVoteResultAdvance();
            }
        }, 5000);
    },

    scheduleMissionResultAdvance() {
        if (!RoomManager.isHost || this.phaseTimers.missionResult) return;

        this.phaseTimers.missionResult = setTimeout(async () => {
            this.phaseTimers.missionResult = null;

            const phaseSnapshot = await RoomManager.roomRef.child('game/phase').once('value');
            if (phaseSnapshot.val() !== 'missionResult') return;

            try {
                await GameManager._proceedAfterMissionResult();
            } catch (error) {
                console.warn('[App] Mission-result advance failed; retrying', error);
                this.scheduleMissionResultAdvance();
            }
        }, 5000);
    },

    resumeHostControlledPhase() {
        if (!RoomManager.isHost || !GameManager.gameData) return;

        switch (GameManager.gameData.phase) {
            case 'roundSkill':
                this.scheduleSkillsAdvance();
                break;
            case 'voteResult':
                this.scheduleVoteResultAdvance();
                break;
            case 'missionResult':
                this.scheduleMissionResultAdvance();
                break;
            case 'ended':
                break;
        }
    },

    scheduleSkillsAdvance() {
        if (!RoomManager.isHost || this.phaseTimers.roundSkill || GameManager.gameData?.phase !== 'roundSkill') return;
        const gameId = GameManager.gameData.gameId;
        const mission = GameManager.gameData.currentMission;
        this.phaseTimers.roundSkill = setTimeout(async () => {
            this.phaseTimers.roundSkill = null;
            if (GameManager.gameData?.gameId !== gameId || GameManager.gameData?.currentMission !== mission || GameManager.gameData?.phase !== 'roundSkill') return;
            try { await database.sendAction('advanceSkills', {}); }
            catch (_) {
                this.phaseTimers.roundSkill = setTimeout(() => { this.phaseTimers.roundSkill = null; this.scheduleSkillsAdvance(); }, 1000);
            }
        }, Math.max(0, GameManager.gameData.skillDeadline - Date.now()) + 30);
    },

    updateResultControls() {
        document.getElementById('return-lobby-btn').style.display = RoomManager.isHost ? 'block' : 'none';
        document.getElementById('result-host-waiting').style.display = RoomManager.isHost ? 'none' : 'block';
    },

    abortOrphanedGameIfNeeded(game = GameManager.gameData) {
        if (
            this.orphanedGameAbortPending
            || !RoomManager.isHost
            || RoomManager.gameStartPending
            || RoomManager.roomState !== 'playing'
            || !game
            || game.phase === 'ended'
            || database.getHostSecrets?.()?.gameId === game.gameId
        ) {
            return;
        }

        this.orphanedGameAbortPending = true;
        RoomManager.roomRef.child('game').transaction((currentGame) => {
            if (!currentGame || currentGame.phase === 'ended') return;
            currentGame.phase = 'ended';
            currentGame.winners = 'aborted';
            currentGame.winReason = '原房主离线；为避免秘密身份泄露，本局已安全中止';
            return currentGame;
        }, undefined, false).catch((error) => {
            console.warn('[App] Failed to abort orphaned game', error);
        }).finally(() => {
            this.orphanedGameAbortPending = false;
        });
    },

    async createRoom() {
        if (this.roomActionPending || this.sessionRestorePending) return;

        const name = document.getElementById('player-name').value.trim();
        if (!name) {
            UI.showToast('请先输入你的昵称');
            document.getElementById('player-name')?.focus();
            return;
        }

        this.saveNickname(name);
        this.roomActionPending = true;
        this.setHomeActionsBusy(true);

        try {
            const code = await RoomManager.createRoom(name);
            this.clearInviteQueryFromUrl();
            document.getElementById('display-room-code').textContent = code;
            UI.showView('lobby');
            UI.renderLobbyPlayers(RoomManager.latestPlayers);
            this.updateLobbyPanels();
            UI.showToast('房间创建成功: ' + code);
        } catch (error) {
            RoomManager._cleanup(true);
            UI.showToast('创建失败: ' + error.message);
        } finally {
            this.roomActionPending = false;
            this.setHomeActionsBusy(false);
        }
    },

    async joinRoom() {
        if (this.roomActionPending || this.sessionRestorePending) return;

        const name = document.getElementById('player-name').value.trim();
        const code = document.getElementById('room-code').value.trim().toUpperCase();

        if (!name) {
            UI.showToast('请先输入你的昵称');
            document.getElementById('player-name')?.focus();
            return;
        }

        if (!code) {
            UI.showToast('请输入 4 位房间号');
            document.getElementById('room-code')?.focus();
            return;
        }

        this.saveNickname(name);
        this.roomActionPending = true;
        this.setHomeActionsBusy(true);

        try {
            await RoomManager.joinRoom(code, name);
            this.clearInviteQueryFromUrl();
            document.getElementById('display-room-code').textContent = code;
            UI.showView('lobby');
            UI.renderLobbyPlayers(RoomManager.latestPlayers);
            this.updateLobbyPanels();
            UI.showToast('已加入房间 ' + code);
        } catch (error) {
            RoomManager._cleanup(true);
            UI.showToast('加入失败: ' + error.message);
        } finally {
            this.roomActionPending = false;
            this.setHomeActionsBusy(false);
        }
    },

    async copyTextToClipboard(text) {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(text);
            return;
        }
        const input = document.createElement('textarea');
        input.value = text;
        input.style.position = 'fixed';
        input.style.opacity = '0';
        document.body.appendChild(input);
        input.select();
        document.execCommand('copy');
        document.body.removeChild(input);
    },

    async copyRoomCode() {
        const code = RoomManager.currentRoom;
        if (!code) return;
        try {
            await this.copyTextToClipboard(code);
            UI.showToast('已复制房间号: ' + code);
        } catch (_) {
            UI.showToast('房间号: ' + code);
        }
    },

    buildInviteUrl() {
        const url = new URL(window.location.href);
        url.search = '';
        url.hash = '';
        url.searchParams.set('room', RoomManager.currentRoom);
        const broker = database.brokerUrl || MQTTBrokerConfig.getSelectedBroker();
        if (broker) url.searchParams.set('broker', broker);
        return url.toString();
    },

    async shareRoomInvite() {
        const code = RoomManager.currentRoom;
        if (!code) return;
        const inviteUrl = this.buildInviteUrl();
        const shareText = `来玩阿瓦隆！房间号 ${code}，点击链接自动对齐服务器直接进房：${inviteUrl}`;
        try {
            await this.copyTextToClipboard(shareText);
            UI.showToast('已复制邀请链接，可直接粘贴发给好友！', 4000);
        } catch (_) { /* Fallback to share sheet if available */ }
        if (navigator.share) {
            try {
                await navigator.share({ title: `阿瓦隆房间 ${code}`, text: `来玩阿瓦隆！房间号 ${code}`, url: inviteUrl });
            } catch (_) { /* User dismissed native share sheet; clipboard already copied */ }
        }
    },

    async leaveRoom() {
        if (this.roomActionPending) return;
        const ok = await UI.confirmAction({
            title: '退出当前房间？',
            message: RoomManager.roomState === 'playing'
                ? '当前对局正在进行中，退出后将按永久离场处理。确定离开吗？'
                : '确定要离开当前等待大厅吗？',
            confirmText: '确认退出',
            danger: true
        });
        if (!ok) return;

        this.roomActionPending = true;
        try {
            await RoomManager.leaveRoom();
            this.clearPhaseTimers();
            this.collapseRolePanel();
            document.getElementById('role-info-panel').style.display = 'none';
            UI.showView('home');
            UI.showToast('已离开房间');
        } catch (error) {
            UI.showToast('离开失败: ' + error.message);
        } finally {
            this.roomActionPending = false;
        }
    },

    async startGame() {
        try {
            await RoomManager.startGame();
        } catch (error) {
            UI.showToast('开始失败: ' + error.message);
        }
    },

    async setReady() {
        await this.runGameAction(async () => {
            await RoomManager.setReady(true);
            document.getElementById('ready-btn').style.display = 'none';
            UI.maskRoleCard();
            UI.showToast('已隐藏身份并准备就绪');
        }, '准备失败');
    },

    castVote(approve) {
        return this.runGameAction(() => GameManager.castVote(approve), '投票失败');
    },

    submitMissionCard(success) {
        return this.runGameAction(() => GameManager.submitMissionCard(success), '提交任务牌失败');
    },

    async confirmAndSubmitFailCard() {
        const myRole = GameManager.getMyRole();
        const remaining = GameManager.getRemainingFailUses(myRole);
        const extra = Number.isFinite(remaining) ? `（提交后本局剩余 ${Math.max(0, remaining - 1)} 次破坏机会）` : '';
        const ok = await UI.confirmAction({
            title: '确认提交「失败牌」？',
            message: `你即将暗中破坏本次任务${extra}。提交后不可撤回，确定继续吗？`,
            confirmText: '确认破坏',
            danger: true
        });
        if (!ok) return;
        return this.submitMissionCard(false);
    },

    voteInitiateTribunal(agree) {
        return GameManager.voteToInitiateTribunal(agree);
    },

    castTribunalVote(targetId) {
        return GameManager.castTribunalVote(targetId);
    },

    async assassinate(targetId) {
        const targetName = GameManager.players?.[targetId]?.name || targetId;
        const ok = await UI.confirmAction({
            title: `刺杀「${targetName}」？`,
            message: `若 ${targetName} 是梅林则坏人直接翻盘获胜，否则好人获胜。确认出刀吗？`,
            confirmText: '确认刺杀',
            danger: true
        });
        if (!ok) return;

        await this.runGameAction(() => GameManager.assassinate(targetId), '刺杀失败');
    },

    showInquisitorModal() {
        if (!GameManager.canUseInquisitorSkill()) {
            UI.showToast('当前不能使用该技能');
            return;
        }

        const eligibleTargets = GameManager.getInquisitorEligibleTargetIds(GameManager.gameData);
        if (eligibleTargets.length === 0) {
            UI.showToast('上一轮没有可查看的上车玩家');
            return;
        }

        const modalDescription = document.querySelector('#inquisitor-modal p');
        const lastMission = GameManager.getLastCompletedMissionIndex(GameManager.gameData);
        if (modalDescription) {
            modalDescription.textContent = lastMission === null
                ? '选择上一轮上车的玩家，查看其任务牌'
                : `选择第 ${lastMission + 1} 场任务中的其他队员，私下查看其真实任务牌`;
        }

        UI.renderInquisitorTargets(GameManager.players, GameManager.gameData);
        document.getElementById('inquisitor-modal').style.display = 'flex';
    },

    hideInquisitorModal() {
        const modal = document.getElementById('inquisitor-modal');
        if (modal) modal.style.display = 'none';
    },

    async useInquisitorSkill(targetId) {
        const result = await this.runGameAction(
            () => GameManager.useInquisitorSkill(targetId),
            '使用审判官技能失败'
        );
        this.hideInquisitorModal();

        if (!result || result.delivered) return;

        if (result.noData) {
            UI.showToast('第一轮没有可查看的任务记录');
            return;
        }

        const voteText = ['Fail', '失败', false].includes(result.vote) ? '失败' : '成功';
        UI.showToast(`${result.player} 在第 ${result.mission} 场任务提交了：${voteText}牌`, 5000);
    },

    async backToLobby() {
        if (RoomManager.isHost) {
            await RoomManager.resetToLobby();
        }

        UI.showView('lobby');
        this.collapseRolePanel();
        document.getElementById('role-info-panel').style.display = 'none';
    },

    collapseRolePanel() {
        const panel = document.getElementById('role-info-panel');
        if (!panel) return;
        panel.classList.remove('expanded');
        document.getElementById('role-info-toggle')?.setAttribute('aria-expanded', 'false');
        const masked = document.getElementById('role-panel-masked');
        const revealed = document.getElementById('role-panel-revealed');
        if (masked) masked.hidden = false;
        if (revealed) revealed.hidden = true;
    },

    toggleRolePanel() {
        const panel = document.getElementById('role-info-panel');
        if (!panel) return;
        const willExpand = !panel.classList.contains('expanded');
        panel.classList.toggle('expanded', willExpand);
        document.getElementById('role-info-toggle')?.setAttribute('aria-expanded', String(willExpand));
        const masked = document.getElementById('role-panel-masked');
        const revealed = document.getElementById('role-panel-revealed');
        if (masked) masked.hidden = willExpand;
        if (revealed) revealed.hidden = !willExpand;
    },

    showRolePanel(role, playerNames = {}) {
        const panel = document.getElementById('role-info-panel');
        if (!panel) return;
        if (!role || GameManager.gameData?.phase === 'ended' || GameManager.gameData?.phase === 'night') {
            this.collapseRolePanel();
            panel.style.display = 'none';
            return;
        }

        panel.style.display = 'block';
        panel.dataset.team = role.team;
        document.getElementById('role-panel-icon').textContent = role.icon || '?';
        document.getElementById('role-panel-name').textContent = role.name || '未知';
        document.getElementById('role-panel-desc').textContent = UI.getRoleDescription(role);
        const nightEl = document.getElementById('role-panel-night');
        if (nightEl) {
            nightEl.innerHTML = UI.buildPrivateIntelLines(GameManager.privateNightInfo, playerNames, GameManager.gameData);
        }
    },

    refreshSelectionView() {
        if (RoomManager.currentRoom && ['selectTeam', 'selectExile'].includes(GameManager.gameData?.phase)) {
            window.onGameChange(GameManager.gameData);
        }
    },

    selectTeamMember(playerId) {
        return this.runGameAction(() => GameManager.selectTeamMember(playerId));
    },

    chooseAction(actionType) {
        return this.runGameAction(() => GameManager.chooseActionType(actionType));
    },

    cancelActionChoice() {
        return this.runGameAction(() => GameManager.cancelActionChoice(), '返回重选失败');
    },

    confirmTeamForVote() {
        return this.runGameAction(() => GameManager.confirmTeamForVote());
    },

    selectExileTarget(playerId) {
        return this.runGameAction(() => GameManager.selectExileTarget(playerId));
    },

    confirmExileForVote() {
        return this.runGameAction(() => GameManager.confirmExileForVote());
    }
};

window.onSelectionDraftChange = () => App.refreshSelectionView();

window.onPlayersChange = (players) => {
    GameManager.players = players;
    App.updateLobbyPanels();

    if (
        !RoomManager.isLeaving
        && RoomManager.playerId
        && RoomManager.currentRoom
        && !players[RoomManager.playerId]
    ) {
        RoomManager._cleanup(true);
        App.clearPhaseTimers();
        App.collapseRolePanel();
        document.getElementById('role-info-panel').style.display = 'none';
        UI.showView('home');
        UI.showToast('你已不在当前房间');
        return;
    }

    if (UI.currentView === 'lobby') {
        UI.renderLobbyPlayers(players);
    }

    if (UI.currentView === 'role' && GameManager.gameData) {
        const readyStatus = UI.renderRoleReadyStatus(players, GameManager.gameData);

        if (readyStatus && readyStatus.readyCount === readyStatus.totalCount && readyStatus.totalCount > 0 && RoomManager.isHost) {
            database.sendAction('reconcilePresence', {}).catch(() => undefined);
        }
    }

    App.refreshSelectionView();
    if (document.getElementById('player-notes-dialog')?.open) UI.renderPlayerNotes();

    if (RoomManager.isHost && RoomManager.roomState === 'playing' && GameManager.gameData) {
        database.sendAction('reconcilePresence', {}).catch((error) => {
            console.warn('[App] Presence reconciliation skipped', error);
        });
    }
};

window.onHostChange = () => {
    App.updateLobbyPanels();
    if (GameManager.gameData?.phase === 'ended') App.updateResultControls();
    App.updateResultAdvanceButtons();
    App.resumeHostControlledPhase();
    App.abortOrphanedGameIfNeeded();
};

window.onRoomStateChange = (state) => {
    App.updateLobbyPanels();

    if (state === 'playing' && UI.currentView === 'lobby') {
        UI.showView('role');
    }

    if (state === 'waiting' && RoomManager.currentRoom && UI.currentView !== 'lobby') {
        UI.showView('lobby');
        UI.renderLobbyPlayers(RoomManager.latestPlayers);
        App.updateLobbyPanels();
        App.collapseRolePanel();
        document.getElementById('role-info-panel').style.display = 'none';
    }
};

window.onSettingsChange = (settings) => {
    RoomManager.latestSettings = settings;
    App.updateLobbyPanels();
};

window.onGameChange = (game) => {
    const previousPhase = App._lastRenderedPhase;
    App._lastRenderedPhase = game?.phase || null;

    GameManager.gameData = game;
    Workshop.updateGame(game);
    PlayerNotes.useGame(database.brokerUrl, RoomManager.currentRoom, RoomManager.playerId, game);
    GameManager.syncSelectionDraft(game);

    if (!game) {
        App.clearPhaseTimers();
        App.hideInquisitorModal();
        App.collapseRolePanel();
        return;
    }

    App.abortOrphanedGameIfNeeded(game);

    if (game.playerOrder && !game.playerOrder.includes(RoomManager.playerId)) {
        UI.showToast('你没有加入当前对局');
        return;
    }

    const playerNames = {};
    for (const [playerId, player] of Object.entries(GameManager.players || {})) {
        playerNames[playerId] = player.name;
    }

    if (previousPhase && previousPhase !== game.phase) {
        App.collapseRolePanel();
    }

    if (!['captainChoice', 'selectTeam', 'selectExile'].includes(game.phase)) {
        App.hideInquisitorModal();
    }

    App.clearPhaseTimers(
        game.phase === 'voteResult' ? ['voteResult']
            : game.phase === 'missionResult' ? ['missionResult']
            : game.phase === 'roundSkill' ? ['roundSkill']
            : []
    );
    App.updateResultAdvanceButtons(game);
    App.showRolePanel(GameManager.getMyRole(game), playerNames);

    switch (game.phase) {
        case 'roundSkill': {
            Workshop.renderSkill(game);
            App.scheduleSkillsAdvance();
            break;
        }
        case 'night': {
            const myRole = GameManager.getMyRole(game);
            UI.renderRoleCard(myRole, GameManager.privateNightInfo, playerNames);
            UI.showView('role');
            UI.renderRoleReadyStatus(GameManager.players, game);
            break;
        }

        case 'captainChoice': {
            UI.showView('game');
            UI.renderMissionTrack(game.missionResults, game.currentMission, game.playerOrder.length);
            UI.renderRejectTrack(game.rejectCount || 0);

            const captain = GameManager.getCaptain(game);
            const canExile = GameManager.canExile(game);
            document.getElementById('game-status-text').textContent = '轮到队长选择本轮行动';
            document.getElementById('captain-info').textContent = `👑 当前队长：${captain.name}`;

            UI.renderGamePlayers(GameManager.players, game, false, null);

            if (GameManager.isCaptain(game)) {
                const exileReason = !game.rules?.exileEnabled ? '本局未开启放逐'
                    : GameManager.eventId(game) === 'truce' ? '受「暂缓放逐」事件限制'
                    : `放逐次数已达上限（${game.rules.maxExiles} 次）`;
                UI.renderActionPanel(`
                    <p style="text-align: center; font-weight: 600; margin-bottom: 12px;">你是本轮队长，请选择行动：</p>
                    <div class="action-choice">
                        <button class="btn btn-primary" type="button" onclick="App.chooseAction('mission')">
                            <span>🚀 发起任务</span>
                        </button>
                        <button class="btn btn-danger" type="button" onclick="App.chooseAction('tribunal')" ${canExile ? '' : 'disabled'}>
                            <span>⚖️ 发起放逐</span>
                        </button>
                    </div>
                    <p class="hint" style="text-align: center; margin: 10px 0 0;">
                        ${canExile ? '提示：放逐过半赞成即令目标出局，不消耗任务场次；若被否决同样累计否决次数。' : `当前不可发起放逐（${exileReason}）。`}
                    </p>
                `);
            } else {
                UI.renderActionPanel(`
                    <p style="text-align: center; color: var(--text-secondary);">
                        等待队长 <strong>${UI.escapeHTML(captain.name)}</strong> 选择发起任务或放逐…
                    </p>
                `);
            }

            UI.updateInquisitorButton(GameManager.canUseInquisitorSkill());
            break;
        }

        case 'selectTeam': {
            UI.showView('game');
            UI.renderMissionTrack(game.missionResults, game.currentMission, game.playerOrder.length);
            UI.renderRejectTrack(game.rejectCount || 0);

            const captain = GameManager.getCaptain(game);
            const isCaptain = GameManager.isCaptain(game);
            const teamSize = GameManager.getCurrentMissionSize(game);
            const selectionView = GameManager.getSelectionView(game);
            const submitting = !!GameManager.selectionDraft?.submitting;
            const selectedCount = (selectionView.selectedTeam || []).length;
            const constraintErr = isCaptain && selectedCount === teamSize
                ? GameManager.teamConstraintError(game, selectionView.selectedTeam)
                : null;

            document.getElementById('game-status-text').textContent = isCaptain ? '请点选下方名片组建队伍' : '队长正在挑选任务队员';
            document.getElementById('captain-info').textContent = `👑 当前队长：${captain.name}`;

            UI.renderGamePlayers(GameManager.players, selectionView, isCaptain && !submitting, (playerId) => App.selectTeamMember(playerId));

            if (isCaptain) {
                const canReturn = GameManager.canExile(game);
                UI.renderActionPanel(`
                    <p style="text-align: center; font-weight: 600; margin-bottom: 6px;">
                        需选 ${teamSize} 名队员（已选 ${selectedCount} / ${teamSize}）
                    </p>
                    ${constraintErr ? `<p class="vote-meta-alert" style="text-align: center; font-size: 0.84rem; margin-bottom: 6px;">⚠️ ${UI.escapeHTML(constraintErr)}</p>` : '<p class="hint" style="text-align: center;">点选下方玩家卡片（选人草稿在点击确认前不会公开）</p>'}
                    <button class="btn btn-primary" type="button" onclick="App.confirmTeamForVote()" ${selectedCount === teamSize && !constraintErr && !submitting ? '' : 'disabled'}>
                        <span>${submitting ? '正在提交…' : '确认队伍并发起投票'}</span>
                    </button>
                    ${canReturn ? `<button class="btn btn-secondary" type="button" onclick="App.cancelActionChoice()" ${submitting ? 'disabled' : ''}><span>← 返回重选行动</span></button>` : ''}
                `);
            } else {
                UI.renderActionPanel(`
                    <p style="text-align: center; color: var(--text-secondary);">
                        等待队长 <strong>${UI.escapeHTML(captain.name)}</strong> 挑选 ${teamSize} 名队员…
                    </p>
                `);
            }

            UI.updateInquisitorButton(GameManager.canUseInquisitorSkill());
            break;
        }

        case 'selectExile': {
            UI.showView('game');
            UI.renderMissionTrack(game.missionResults, game.currentMission, game.playerOrder.length);
            UI.renderRejectTrack(game.rejectCount || 0);

            const captain = GameManager.getCaptain(game);
            const isCaptain = GameManager.isCaptain(game);
            const selectionView = GameManager.getSelectionView(game);
            const submitting = !!GameManager.selectionDraft?.submitting;
            const hasTarget = !!selectionView.exileTarget;
            const targetName = hasTarget ? (GameManager.players[selectionView.exileTarget]?.name || selectionView.exileTarget) : '请点击下方玩家选择';

            document.getElementById('game-status-text').textContent = isCaptain ? '请点选一名要放逐的玩家' : '队长正在选择放逐目标';
            document.getElementById('captain-info').textContent = `👑 当前队长：${captain.name}`;

            UI.renderExileTargetSelection(GameManager.players, selectionView, isCaptain && !submitting, (playerId) => App.selectExileTarget(playerId));

            if (isCaptain) {
                UI.renderActionPanel(`
                    <p style="text-align: center; font-weight: 600; margin-bottom: 6px;">放逐目标：${UI.escapeHTML(targetName)}</p>
                    <p class="hint" style="text-align: center;">不能选择自己；点击确认后全员过半赞成即放逐该玩家</p>
                    <button class="btn btn-danger" type="button" onclick="App.confirmExileForVote()" ${hasTarget && !submitting ? '' : 'disabled'}>
                        <span>${submitting ? '正在提交…' : '确认放逐目标并发起投票'}</span>
                    </button>
                    <button class="btn btn-secondary" type="button" onclick="App.cancelActionChoice()" ${submitting ? 'disabled' : ''}>
                        <span>← 返回重选行动</span>
                    </button>
                `);
            } else {
                UI.renderActionPanel(`
                    <p style="text-align: center; color: var(--text-secondary);">
                        等待队长 <strong>${UI.escapeHTML(captain.name)}</strong> 选择放逐目标…
                    </p>
                `);
            }

            UI.updateInquisitorButton(GameManager.canUseInquisitorSkill());
            break;
        }

        case 'vote': {
            UI.showView('vote');
            const hasVoted = game.votes?.[RoomManager.playerId] !== undefined;
            const activePlayers = GameManager.getActivePlayerIds(game);
            const isActive = activePlayers.includes(RoomManager.playerId);

            if (hasVoted || !isActive) {
                const votedCount = Object.keys(game.votes || {}).filter((playerId) => activePlayers.includes(playerId)).length;
                const waitingNames = activePlayers
                    .filter((pid) => game.votes?.[pid] === undefined)
                    .map((pid) => playerNames[pid] || pid);
                UI.showVoteWaiting(votedCount, activePlayers.length, waitingNames);
                break;
            }

            if (game.voteType === 'mission') {
                UI.renderVoteView(game.selectedTeam || [], GameManager.players, '是否同意这次任务队伍出发？', game);
            } else if (game.voteType === 'exile') {
                const targetName = GameManager.players[game.exileTarget]?.name || '未知';
                UI.renderExileVoteView(targetName, '是否同意放逐这名玩家？', game);
            }
            break;
        }

        case 'voteResult': {
            UI.showView('vote-result');

            const approveList = document.getElementById('vote-approve-list');
            const rejectList = document.getElementById('vote-reject-list');
            approveList.innerHTML = '';
            rejectList.innerHTML = '';

            for (const playerId of GameManager.getActivePlayerIds(game)) {
                const li = document.createElement('li');
                li.textContent = GameManager.players[playerId]?.name || playerId;

                if (game.votes?.[playerId] === true) {
                    approveList.appendChild(li);
                } else {
                    rejectList.appendChild(li);
                }
            }

            const resultStatus = document.getElementById('vote-result-status');
            if (game.voteResultApproved) {
                resultStatus.textContent = `✅ 提案通过 (${game.voteResultApproves} 赞成 : ${game.voteResultRejects} 反对)`;
                resultStatus.style.color = 'var(--accent-green)';
            } else {
                resultStatus.textContent = `❌ 提案否决 (${game.voteResultApproves} 赞成 : ${game.voteResultRejects} 反对)`;
                resultStatus.style.color = 'var(--accent-red)';
            }

            App.startCountdown('voteResult', 'vote-countdown-num', 5);
            App.scheduleVoteResultAdvance();
            break;
        }

        case 'mission': {
            UI.showView('mission');
            const selectedTeam = game.selectedTeam || [];
            const isOnTeam = selectedTeam.includes(RoomManager.playerId);
            const myRole = GameManager.getMyRole(game);
            const canFail = GameManager.canRoleSubmitFail(myRole, RoomManager.playerId, game);
            const remainingFails = GameManager.getRemainingFailUses(myRole, RoomManager.playerId, game);
            const waitingNames = selectedTeam
                .filter((pid) => !game.missionSubmitted?.[pid])
                .map((pid) => playerNames[pid] || pid);

            if (game.missionSubmitted?.[RoomManager.playerId]) {
                document.getElementById('mission-instruction').textContent = '✓ 你的任务牌已加密提交';
                const failHint = document.getElementById('mission-fail-hint');
                if (failHint) failHint.style.display = 'none';
                document.getElementById('mission-success').style.display = 'none';
                document.getElementById('mission-fail').style.display = 'none';
                document.getElementById('mission-waiting').style.display = 'block';
                const waitingNamesEl = document.getElementById('mission-waiting-names');
                if (waitingNamesEl) {
                    waitingNamesEl.textContent = waitingNames.length ? `尚未出牌队员：${waitingNames.join('、')}` : '';
                }
            } else {
                UI.renderMissionView(isOnTeam, canFail, myRole, remainingFails, waitingNames);
            }
            break;
        }

        case 'missionResult': {
            UI.showView('mission-result');
            document.getElementById('mission-success-count').textContent = game.missionResultSuccessCount || 0;
            document.getElementById('mission-fail-count').textContent = game.missionResultFailCount || 0;

            const resultStatus = document.getElementById('mission-result-status');
            if (game.missionResultSuccess) {
                resultStatus.textContent = `🎉 任务成功 · 计 ${game.missionWeights?.[game.currentMission] || 1} 点进度`;
                resultStatus.style.color = 'var(--accent-green)';
            } else {
                resultStatus.textContent = `💥 任务失败 · 计 ${game.missionWeights?.[game.currentMission] || 1} 点进度`;
                resultStatus.style.color = 'var(--accent-red)';
            }

            App.startCountdown('missionResult', 'mission-countdown-num', 5);
            App.scheduleMissionResultAdvance();
            break;
        }

        case 'tribunal': {
            UI.showView('tribunal');
            UI.renderTribunalVoting(GameManager.players, game, game.tribunalVotes?.[RoomManager.playerId]);
            break;
        }

        case 'assassin': {
            UI.showView('assassin');
            UI.renderAssassinView(GameManager.players, game, GameManager.getMyRole(game)?.id === 'assassin');
            if (RoomManager.isHost && game.assassinReconnectDeadline && !App.phaseTimers.assassinReconnect) {
                App.phaseTimers.assassinReconnect = setTimeout(() => {
                    App.phaseTimers.assassinReconnect = null;
                    database.sendAction('reconcilePresence', {}).catch(() => undefined);
                }, Math.max(0, game.assassinReconnectDeadline - Date.now()));
            }
            break;
        }

        case 'ended': {
            UI.showView('result');
            UI.renderResult(game, GameManager.players);
            App.updateResultControls();
            break;
        }
    }
};

document.addEventListener('DOMContentLoaded', () => {
    App.init();
});
