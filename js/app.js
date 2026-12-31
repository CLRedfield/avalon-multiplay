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
    assassinDraftTarget: null,
    powerVoteArmed: false,
    _autoMissionChoiceKey: null,
    roomActionPending: false,
    sessionRestorePending: true,
    invite: null,
    privateSyncTimer: null,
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
        this.restoreSession();
    },

    restoreSavedNickname() {
        const nameInput = document.getElementById('player-name');
        if (!nameInput) return;
        try {
            const saved = localStorage.getItem(this.nicknameKey);
            if (saved && !nameInput.value) nameInput.value = saved.slice(0, 12);
        } catch (_) { /* Ignore */ }
    },

    saveNickname(name) {
        if (!name) return;
        try { localStorage.setItem(this.nicknameKey, name.slice(0, 12)); } catch (_) { /* Ignore */ }
    },

    applyInviteFromUrl() {
        try {
            const params = new URLSearchParams(window.location.search);
            const roomParam = (params.get('room') || '').trim().toUpperCase();
            const brokerParam = params.get('broker');
            if (/^[A-Z0-9]{4}$/.test(roomParam)) {
                const broker = MQTTBrokerConfig.alternatives.includes(brokerParam) ? brokerParam : null;
                this.invite = { code: roomParam, broker };
                const codeInput = document.getElementById('room-code');
                const joinBtn = document.getElementById('join-room-btn');
                const inviteBanner = document.getElementById('invite-banner');
                const inviteText = document.getElementById('invite-banner-text');
                if (codeInput) codeInput.value = roomParam;
                if (joinBtn) {
                    joinBtn.classList.remove('btn-secondary');
                    joinBtn.classList.add('btn-primary');
                    joinBtn.querySelector('span').textContent = `加入 ${roomParam}`;
                }
                if (inviteBanner && inviteText) {
                    inviteBanner.hidden = false;
                    inviteText.textContent = `📩 好友邀请你加入房间 ${roomParam}，确认昵称后点「加入」即可`;
                }
            }
        } catch (_) { /* Ignore */ }
    },

    clearInviteQueryFromUrl() {
        this.invite = null;
        const banner = document.getElementById('invite-banner');
        if (banner) banner.hidden = true;
        const joinBtn = document.getElementById('join-room-btn');
        if (joinBtn) {
            joinBtn.classList.remove('btn-primary');
            joinBtn.classList.add('btn-secondary');
            joinBtn.querySelector('span').textContent = '加入房间';
        }
        try {
            if (!window.location.search) return;
            const url = new URL(window.location.href);
            url.searchParams.delete('room');
            url.searchParams.delete('broker');
            window.history.replaceState(null, '', url);
        } catch (_) { /* Sandboxed previews may disallow replaceState. */ }
    },

    updateBrokerSummaryLabel(brokerUrl = MQTTBrokerConfig.getSelectedBroker()) {
        const summaryLabel = document.getElementById('broker-summary-label');
        if (summaryLabel) {
            summaryLabel.textContent = `（${MQTTBrokerConfig.getBrokerLabel(brokerUrl)}）`;
        }
    },

    setHomeActionsBusy(isBusy) {
        const createButton = document.getElementById('create-room-btn');
        const joinButton = document.getElementById('join-room-btn');
        const brokerSelect = document.getElementById('broker-select');
        if (createButton) createButton.disabled = isBusy;
        if (joinButton) joinButton.disabled = isBusy;
        if (brokerSelect) brokerSelect.disabled = isBusy;
        for (const id of ['player-name', 'room-code', 'resume-btn', 'forget-btn']) {
            const el = document.getElementById(id);
            if (el) el.disabled = isBusy;
        }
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
        for (const id of ['reconnect-btn', 'lobby-reconnect']) {
            document.getElementById(id)?.addEventListener('click', () => database.reconnectNow());
        }
        document.getElementById('resume-btn')?.addEventListener('click', () => this.restoreSession());
        document.getElementById('forget-btn')?.addEventListener('click', () => {
            RoomManager._clearSession(this.failedSessionId);
            document.getElementById('resume-actions').hidden = true;
            UI.updateBrokerStatus('idle', '已取消自动恢复，可以创建或加入房间');
        });
        document.getElementById('room-code-pill')?.addEventListener('click', () => this.copyRoomCode());
        document.getElementById('player-notes-btn')?.addEventListener('click', () => UI.openPlayerNotes());
        document.getElementById('room-menu-btn')?.addEventListener('click', () => this.openRoomMenu());
        document.getElementById('menu-copy-invite-btn')?.addEventListener('click', () => {
            document.getElementById('room-menu-dialog')?.close();
            this.shareRoomInvite();
        });
        document.getElementById('menu-reset-lobby-btn')?.addEventListener('click', () => this.confirmResetToLobby());
        document.getElementById('menu-leave-room-btn')?.addEventListener('click', () => {
            document.getElementById('room-menu-dialog')?.close();
            this.leaveRoom();
        });
        document.getElementById('player-notes-close')?.addEventListener('click', () => document.getElementById('player-notes-dialog').close());
        document.getElementById('player-notes-clear')?.addEventListener('click', () => {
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
            event.target.value = event.target.value.normalize('NFKC').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 4);
            if (this.invite && this.invite.code !== event.target.value) this.clearInviteQueryFromUrl();
            const node = MQTTBrokerConfig.brokerForCode(event.target.value);
            UI.updateBrokerStatus('idle', node ? '将通过 ' + MQTTBrokerConfig.getBrokerLabel(node) + ' 加入房间' : '请输入 4 位房间号');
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

        document.getElementById('inquisitor-btn')?.addEventListener('click', () => this.showInquisitorModal());
        document.getElementById('inquisitor-cancel')?.addEventListener('click', () => this.hideInquisitorModal());
        document.getElementById('inquisitor-modal')?.addEventListener('click', (event) => {
            if (event.target.id === 'inquisitor-modal') this.hideInquisitorModal();
        });

        document.getElementById('role-info-toggle')?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.toggleRolePanel();
        });
        document.getElementById('role-popover-close')?.addEventListener('click', (event) => {
            event.stopPropagation();
            this.collapseRolePanel();
        });
        document.addEventListener('click', (event) => {
            const panel = document.getElementById('role-info-panel');
            const toggle = document.getElementById('role-info-toggle');
            if (panel && !panel.hidden && !panel.contains(event.target) && !toggle?.contains(event.target)) {
                this.collapseRolePanel();
            }
        });

        window.addEventListener('avalon-inquisitor-result', (event) => {
            const result = event.detail;
            if (!result) return;
            const voteText = ['Fail', '失败', false].includes(result.vote) ? '失败' : '成功';
            UI.showToast(`${result.player} 在第 ${result.mission} 轮提交了：${voteText}牌`, 6000);
        });
    },

    async restoreSession() {
        this.sessionRestorePending = true;
        this.setHomeActionsBusy(true);
        const actions = document.getElementById('resume-actions');
        if (actions) actions.hidden = true;
        try {
            const restored = await RoomManager.restoreSession(this.invite);
            if (!restored) return;

            this.clearInviteQueryFromUrl();
            document.getElementById('display-room-code').textContent = restored.roomCode;
            const barCode = document.getElementById('room-bar-code');
            if (barCode) barCode.textContent = restored.roomCode;
            this.updateLobbyPanels();

            if (restored.state === 'waiting') {
                UI.showView('lobby');
                UI.renderLobbyPlayers(RoomManager.latestPlayers);
                this.updateLobbyPanels();
            }

            UI.showToast('已恢复房间连接');
        } catch (error) {
            RoomManager._cleanup(false);
            if (error.code === 'SESSION_IN_USE') {
                UI.updateBrokerStatus('idle', '原座位已在其他标签页连接，这里可以用新身份加入');
                return;
            }
            const session = RoomManager._loadSession();
            if (session && actions) {
                this.failedSessionId = session.playerId;
                actions.hidden = false;
                document.getElementById('resume-btn').textContent = '重连房间 ' + session.roomCode;
            }
            UI.updateBrokerStatus('error', '恢复失败 · ' + error.message);
        } finally {
            this.sessionRestorePending = false;
            this.setHomeActionsBusy(false);
        }
    },

    updateLobbyPanels() {
        const hostPanel = document.getElementById('host-panel');
        const guestPanel = document.getElementById('guest-panel');

        if (hostPanel) hostPanel.style.display = RoomManager.isHost ? 'block' : 'none';
        if (guestPanel) guestPanel.style.display = RoomManager.isHost ? 'none' : 'block';

        Workshop.renderLobby();
        if (RoomManager.roomState !== 'waiting') document.getElementById('workshop-dialog')?.close();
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
        const setEl = () => {
            const el = document.getElementById(elementId);
            if (el) el.textContent = countdown;
        };
        setEl();
        this.countdownIntervals[intervalKey] = setInterval(() => {
            countdown--;
            if (countdown >= 0) {
                setEl();
            } else {
                this.clearCountdownInterval(intervalKey);
            }
        }, 1000);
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
            default:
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
            document.getElementById('resume-actions').hidden = true;
            document.getElementById('room-code').value = '';
            document.getElementById('display-room-code').textContent = code;
            const barCode = document.getElementById('room-bar-code');
            if (barCode) barCode.textContent = code;
            UI.showView('lobby');
            UI.renderLobbyPlayers(RoomManager.latestPlayers);
            this.updateLobbyPanels();
            const fallback = database.brokerUrl !== MQTTBrokerConfig.getSelectedBroker();
            UI.showToast(fallback ? '已切换到 ' + MQTTBrokerConfig.getBrokerLabel(database.brokerUrl) + ' · 房间 ' + code : '房间已创建: ' + code);
        } catch (error) {
            RoomManager._cleanup(false);
            UI.updateBrokerStatus('error', '创建失败 · ' + error.message);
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

        if (!/^[A-Z0-9]{4}$/.test(code)) {
            UI.showToast('请输入 4 位房间号');
            document.getElementById('room-code')?.focus();
            return;
        }

        this.saveNickname(name);
        this.roomActionPending = true;
        this.setHomeActionsBusy(true);

        try {
            await RoomManager.joinRoom(code, name, this.invite?.code === code ? this.invite.broker : null);
            this.clearInviteQueryFromUrl();
            document.getElementById('resume-actions').hidden = true;
            document.getElementById('display-room-code').textContent = code;
            const barCode = document.getElementById('room-bar-code');
            if (barCode) barCode.textContent = code;
            UI.showView('lobby');
            UI.renderLobbyPlayers(RoomManager.latestPlayers);
            this.updateLobbyPanels();
            UI.showToast('已加入房间 ' + code);
        } catch (error) {
            RoomManager._cleanup(false);
            UI.updateBrokerStatus('error', '加入失败 · ' + error.message);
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
            UI.showToast('已复制邀请链接，可直接发到群里！', 4000);
        } catch (_) { /* Fallback */ }
        if (navigator.share) {
            try {
                await navigator.share({ title: `阿瓦隆房间 ${code}`, text: `来玩阿瓦隆！房间号 ${code}`, url: inviteUrl });
            } catch (_) { /* Dismissed */ }
        }
    },

    async leaveRoom() {
        if (this.roomActionPending) return;
        const offline = database.ready === false || database.connected === false || database.connectionStatus?.state === 'waiting';
        const ok = await UI.confirmAction({
            title: offline ? '断开连接并返回首页？' : '退出当前房间？',
            message: offline ? '将清除本机的恢复入口，其他人可能要等掉线宽限期结束后才看到你离开。' : RoomManager.roomState === 'playing'
                ? '对局正在进行中，退出将按永久离场处理。确定离开吗？'
                : '确定要离开当前候场房间吗？',
            confirmText: '确认退出',
            danger: true
        });
        if (!ok) return;

        this.roomActionPending = true;
        try {
            if (offline) RoomManager._cleanup(true);
            else await RoomManager.leaveRoom();
            this.clearPhaseTimers();
            this.collapseRolePanel();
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

    toggleNightCard() {
        UI.nightCardRevealed = !UI.nightCardRevealed;
        if (GameManager.gameData) window.onGameChange(GameManager.gameData);
    },

    async setReady() {
        await this.runGameAction(async () => {
            UI.nightCardRevealed = false;
            await RoomManager.setReady(true);
            UI.showToast('已收起底牌并准备就绪');
        }, '准备失败');
    },

    togglePowerVote() {
        if (!GameManager.canUsePowerVote()) return;
        this.powerVoteArmed = !this.powerVoteArmed;
        if (GameManager.gameData) window.onGameChange(GameManager.gameData);
    },

    castVote(approve) {
        const usePower = this.powerVoteArmed && GameManager.canUsePowerVote();
        this.powerVoteArmed = false;
        return this.runGameAction(() => GameManager.castVote(approve, usePower), '投票失败');
    },

    submitMissionCard(success) {
        return this.runGameAction(() => GameManager.submitMissionCard(success), '提交任务牌失败');
    },

    async confirmAndSubmitFailCard() {
        const myRole = GameManager.getMyRole();
        const remaining = GameManager.getRemainingFailUses(myRole);
        const extra = Number.isFinite(remaining) ? `（提交后本局还剩 ${Math.max(0, remaining - 1)} 次破坏机会）` : '';
        const ok = await UI.confirmAction({
            title: '确认提交「破坏任务」？',
            message: `你即将暗中打出一张失败牌${extra}。提交后不可撤回，确定继续吗？`,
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

    selectAssassinDraft(targetId) {
        if (targetId === RoomManager.playerId) return;
        this.assassinDraftTarget = this.assassinDraftTarget === targetId ? null : targetId;
        if (GameManager.gameData) window.onGameChange(GameManager.gameData);
    },

    async confirmAssassinate() {
        const targetId = this.assassinDraftTarget;
        if (!targetId) return;
        const label = UI.seatLabel(targetId);
        const ok = await UI.confirmAction({
            title: `刺杀「${label}」？`,
            message: `若 ${label} 是梅林则坏人直接翻盘获胜，否则好人获胜。确认出刀吗？`,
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
            UI.showToast('上一轮没有可查验的队员');
            return;
        }
        const modalDescription = document.querySelector('#inquisitor-modal p');
        const lastMission = GameManager.getLastCompletedMissionIndex(GameManager.gameData);
        if (modalDescription && lastMission !== null) {
            modalDescription.textContent = `选择第 ${lastMission + 1} 轮上车的其他队员，私下查看其真实任务牌`;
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
        UI.showToast(`${result.player} 在第 ${result.mission} 轮提交了：${voteText}牌`, 5000);
    },

    openRoomMenu() {
        const dialog = document.getElementById('room-menu-dialog');
        if (!dialog) return;
        const codeEl = document.getElementById('menu-room-code');
        if (codeEl) codeEl.textContent = RoomManager.currentRoom || '----';
        const resetBtn = document.getElementById('menu-reset-lobby-btn');
        if (resetBtn) resetBtn.hidden = !RoomManager.isHost;
        if (!dialog.open) dialog.showModal();
    },

    async confirmResetToLobby() {
        document.getElementById('room-menu-dialog')?.close();
        if (!RoomManager.isHost) return;
        if (GameManager.gameData && GameManager.gameData.phase !== 'ended') {
            const ok = await UI.confirmAction({
                title: '结束本局并返回大厅？',
                message: '全员将立即回到候场大厅（保留全员座位，方便切换经典/扩展玩法或等待好友加入后重开）。',
                confirmText: '返回大厅',
                danger: true
            });
            if (!ok) return;
        }
        await this.runGameAction(async () => {
            await this.backToLobby();
            UI.showToast('已返回候场大厅');
        }, '返回大厅失败');
    },

    async backToLobby() {
        if (RoomManager.isHost) {
            await RoomManager.resetToLobby();
        }
        this.collapseRolePanel();
        UI.showView('lobby');
    },

    collapseRolePanel() {
        const panel = document.getElementById('role-info-panel');
        if (!panel) return;
        panel.hidden = true;
        panel.style.display = 'none';
        document.getElementById('role-info-toggle')?.setAttribute('aria-expanded', 'false');
    },

    toggleRolePanel() {
        const panel = document.getElementById('role-info-panel');
        if (!panel || !GameManager.getMyRole()) return;
        const willShow = panel.hidden || panel.style.display === 'none';
        panel.hidden = !willShow;
        panel.style.display = willShow ? 'block' : 'none';
        document.getElementById('role-info-toggle')?.setAttribute('aria-expanded', String(willShow));
    },

    syncRolePopover(role, playerNames = {}) {
        const toggleBtn = document.getElementById('role-info-toggle');
        const panel = document.getElementById('role-info-panel');
        if (!toggleBtn || !panel) return;

        if (!role) {
            toggleBtn.disabled = true;
            this.collapseRolePanel();
            return;
        }
        toggleBtn.disabled = false;
        document.getElementById('role-panel-icon').textContent = role.icon || '?';
        document.getElementById('role-panel-name').textContent = role.name || '未知';
        const teamEl = document.getElementById('role-panel-team');
        if (teamEl) {
            teamEl.textContent = ({ good: '好人阵营', evil: '坏人阵营', neutral: '中立角色' })[role.team] || '';
            teamEl.className = `role-team-pill team-${role.team}`;
        }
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
        UI.showView('home');
        UI.showToast('你已不在当前房间');
        return;
    }

    if (UI.currentView === 'lobby') {
        UI.renderLobbyPlayers(players);
    }

    if (GameManager.gameData) {
        if (GameManager.gameData.phase === 'night' && RoomManager.isHost) {
            const active = GameManager.getActivePlayerIds(GameManager.gameData);
            if (active.length > 0 && active.every((id) => players[id]?.isReady)) {
                database.sendAction('reconcilePresence', {}).catch(() => undefined);
            }
        }
        window.onGameChange(GameManager.gameData);
    }

    if (document.getElementById('player-notes-dialog')?.open) UI.renderPlayerNotes();

    if (RoomManager.isHost && RoomManager.roomState === 'playing' && GameManager.gameData) {
        database.sendAction('reconcilePresence', {}).catch(() => undefined);
    }
};

window.onHostChange = () => {
    App.updateLobbyPanels();
    if (GameManager.gameData) window.onGameChange(GameManager.gameData);
    App.resumeHostControlledPhase();
    App.abortOrphanedGameIfNeeded();
};

window.onRoomStateChange = (state) => {
    App.updateLobbyPanels();

    if (state === 'playing' && UI.currentView === 'lobby') {
        UI.showView('game');
    }

    if (state === 'waiting' && RoomManager.currentRoom && UI.currentView !== 'lobby') {
        App.collapseRolePanel();
        UI.showView('lobby');
        UI.renderLobbyPlayers(RoomManager.latestPlayers);
        App.updateLobbyPanels();
    }
};

window.onSettingsChange = (settings) => {
    RoomManager.latestSettings = settings;
    App.updateLobbyPanels();
};

window.onGameChange = (game) => {
    const previousPhase = App._lastRenderedPhase;
    App._lastRenderedPhase = game?.phase || null;

    clearTimeout(App.privateSyncTimer);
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

    if (UI.nightCardGameId !== game.gameId) {
        UI.nightCardGameId = game.gameId;
        UI.nightCardRevealed = false;
        App.assassinDraftTarget = null;
        App.powerVoteArmed = false;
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
        if (game.phase !== 'assassin') App.assassinDraftTarget = null;
        if (game.phase !== 'vote') App.powerVoteArmed = false;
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

    UI.showView('game');
    const barCode = document.getElementById('room-bar-code');
    if (barCode && RoomManager.currentRoom) barCode.textContent = RoomManager.currentRoom;

    const myRole = GameManager.getMyRole(game);
    App.syncRolePopover(myRole, playerNames);
    UI.renderMissionTrack(game.missionResults, game.currentMission, game.playerOrder.length);
    UI.renderRejectTrack(game.rejectCount || 0);
    UI.updateInquisitorButton(GameManager.canUseInquisitorSkill());

    const roundNo = (game.currentMission || 0) + 1;
    const captain = GameManager.getCaptain(game);
    const captainSeat = UI.seatLabel(captain.id, GameManager.players, game);
    const activePlayers = GameManager.getActivePlayerIds(game);
    const nextCapIdx = activePlayers.length > 1
        ? GameManager.getNextCaptainIndex(game.captainIndex || 0, game.exiledPlayers || [], game.playerOrder || [])
        : -1;
    const nextCaptainId = nextCapIdx >= 0 ? game.playerOrder[nextCapIdx] : null;
    const nextCaptainSeat = nextCaptainId && nextCaptainId !== captain.id
        ? UI.seatLabel(nextCaptainId, GameManager.players, game)
        : null;

    switch (game.phase) {
        case 'night': {
            UI.setPhaseSubtitle('开局准备 · 查看秘密底牌');
            UI.renderWerewolfSeats(GameManager.players, game);
            const isReady = !!GameManager.players?.[RoomManager.playerId]?.isReady;
            const readyCount = activePlayers.filter((pid) => GameManager.players?.[pid]?.isReady).length;
            const waitingList = activePlayers.filter((pid) => !GameManager.players?.[pid]?.isReady).map((pid) => `${UI.getSeatNumber(pid)}号`);

            if (!myRole) {
                // A broker can acknowledge a private card while a mobile client
                // is still resubscribing. Ask for the same sealed card again.
                App.privateSyncTimer = setTimeout(() => {
                    if (GameManager.gameData?.gameId === game.gameId && !GameManager.getMyRole() && database.ready) {
                        database.reconnectNow();
                    }
                }, 4500);
                UI.renderCenterStage(`
                    <div class="stage-card-inner">
                        <p class="stage-eyebrow">加密发牌中</p>
                        <h3 class="stage-title">正在接收你的底牌…</h3>
                    </div>
                `);
                UI.renderDockActions('<div class="dock-status-text">正在同步房间密钥…</div>');
                break;
            }

            if (UI.nightCardRevealed) {
                const intelHTML = UI.buildPrivateIntelLines(GameManager.privateNightInfo, playerNames, game);
                UI.renderCenterStage(`
                    <div class="night-flip-card revealed team-${myRole.team}" onclick="App.toggleNightCard()">
                        <span class="night-role-emoji">${myRole.icon}</span>
                        <h3 class="stage-title">${UI.escapeHTML(myRole.name)} <small class="role-team-pill team-${myRole.team}">${({ good: '好人', evil: '坏人', neutral: '中立' })[myRole.team]}</small></h3>
                        <p class="stage-sub">${UI.escapeHTML(UI.getRoleDescription(myRole))}</p>
                        ${intelHTML ? `<div class="night-intel-box">${intelHTML}</div>` : ''}
                        <span class="flip-hint">点击卡片可立即盖回防窥</span>
                    </div>
                `);
            } else {
                UI.renderCenterStage(`
                    <div class="night-flip-card masked" onclick="App.toggleNightCard()">
                        <div class="masked-seal">🎭</div>
                        <h3 class="stage-title">${isReady ? '底牌已隐藏（防窥中）' : '点击翻看你的底牌'}</h3>
                        <p class="stage-sub">${isReady ? `已准备 (${readyCount}/${activePlayers.length})，可随时点击复查` : '确认身边无人偷看屏幕后点击翻开'}</p>
                        ${waitingList.length ? `<p class="stage-meta">等待准备：${waitingList.join('、')}</p>` : ''}
                    </div>
                `);
            }

            if (isReady) {
                UI.renderDockActions(`<div class="dock-status-text">✓ 已准备 (${readyCount}/${activePlayers.length})</div>`);
            } else {
                UI.renderDockActions(`
                    <button id="ready-btn" type="button" class="btn btn-primary" onclick="App.setReady()">
                        <span>${UI.nightCardRevealed ? '记住并隐藏底牌，准备' : '直接准备'}</span>
                    </button>
                `);
            }
            break;
        }

        case 'roundSkill': {
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · 回合前秘密行动`);
            Workshop.renderSkillInRoom(game);
            App.scheduleSkillsAdvance();
            break;
        }

        case 'captainChoice': {
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · 队长选择行动`);
            UI.renderWerewolfSeats(GameManager.players, game);
            const isCaptain = GameManager.isCaptain(game);
            const canExile = GameManager.canExile(game);
            const teamSize = GameManager.getCurrentMissionSize(game);
            const failsReq = GameManager.getRequiredMissionFails(game);

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <span class="stage-eyebrow">第 ${roundNo} 轮队长</span>
                    <h3 class="stage-title">👑 ${UI.escapeHTML(captainSeat)}</h3>
                    <div class="stage-pill-box">本轮需组 ${teamSize} 人${failsReq > 1 ? ` · ${failsReq} 张失败牌判败` : ''}</div>
                    <p class="stage-meta">${isCaptain ? (canExile ? '请在下方选择发起任务或提名放逐' : '正在进入选人组队…') : '等待队长组织本轮队伍…'}</p>
                </div>
            `);

            if (isCaptain) {
                UI.renderDockActions(canExile ? `
                    <button type="button" class="btn btn-primary" onclick="App.chooseAction('mission')">
                        <span>🚀 发起任务</span>
                    </button>
                    <button type="button" class="btn btn-danger" onclick="App.chooseAction('tribunal')">
                        <span>⚖️ 放逐</span>
                    </button>
                ` : `
                    <button type="button" class="btn btn-primary" onclick="App.chooseAction('mission')">
                        <span>🚀 开始选人组队</span>
                    </button>
                `);
                if (!canExile) {
                    const autoKey = `${game.gameId}:${game.currentMission}:${game.rejectCount || 0}:${captain.id}`;
                    if (App._autoMissionChoiceKey !== autoKey) {
                        App._autoMissionChoiceKey = autoKey;
                        queueMicrotask(() => {
                            if (GameManager.gameData?.phase === 'captainChoice' && GameManager.isCaptain() && !GameManager.canExile()) {
                                App.chooseAction('mission');
                            }
                        });
                    }
                }
            } else {
                UI.renderDockActions(`<div class="dock-status-text">等待 ${UI.escapeHTML(captainSeat)} 组织队伍…</div>`);
            }
            break;
        }

        case 'selectTeam': {
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · 队长挑选队员`);
            const isCaptain = GameManager.isCaptain(game);
            const teamSize = GameManager.getCurrentMissionSize(game);
            const selectionView = GameManager.getSelectionView(game);
            const submitting = !!GameManager.selectionDraft?.submitting;
            const picked = selectionView.selectedTeam || [];
            const constraintErr = isCaptain && picked.length === teamSize
                ? GameManager.teamConstraintError(game, picked)
                : null;

            UI.renderWerewolfSeats(GameManager.players, selectionView, {
                selectedTeam: picked,
                selectableIds: isCaptain && !submitting ? activePlayers : [],
                onSelect: (pid) => App.selectTeamMember(pid)
            });

            const pickedLabels = picked.length
                ? picked.map((pid) => `<span class="inline-seat-chip">${UI.escapeHTML(UI.seatLabel(pid, GameManager.players, game))}</span>`).join('<span class="chip-sep">·</span>')
                : '尚未点选座位';

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <span class="stage-eyebrow">👑 ${UI.escapeHTML(captainSeat)} 组队中</span>
                    <h3 class="stage-title">${isCaptain ? `请点左右座位选人 (${picked.length}/${teamSize})` : `队长正在挑选 ${teamSize} 名队员`}</h3>
                    <div class="stage-pill-box">${pickedLabels}</div>
                    ${constraintErr ? `<p class="stage-alert">⚠️ ${UI.escapeHTML(constraintErr)}</p>` : `<p class="stage-meta">${isCaptain ? '确认发车前草稿仅自己可见' : '确认提案后进入全员公开表决'}${nextCaptainSeat ? `<br>下任顺位：${UI.escapeHTML(nextCaptainSeat)}` : ''}</p>`}
                </div>
            `);

            if (isCaptain) {
                const canReturn = GameManager.canExile(game);
                UI.renderDockActions(`
                    ${canReturn ? `<button type="button" class="btn btn-secondary btn-dock-sub" onclick="App.cancelActionChoice()" ${submitting ? 'disabled' : ''}><span>重选</span></button>` : ''}
                    <button type="button" class="btn btn-primary" onclick="App.confirmTeamForVote()" ${picked.length === teamSize && !constraintErr && !submitting ? '' : 'disabled'}>
                        <span>${submitting ? '提交中…' : `确认发车 (${picked.length}/${teamSize})`}</span>
                    </button>
                `);
            } else {
                UI.renderDockActions(`<div class="dock-status-text">等待 ${UI.escapeHTML(captainSeat)} 确认队伍…</div>`);
            }
            break;
        }

        case 'selectExile': {
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · 队长提名放逐`);
            const isCaptain = GameManager.isCaptain(game);
            const selectionView = GameManager.getSelectionView(game);
            const submitting = !!GameManager.selectionDraft?.submitting;
            const targetId = selectionView.exileTarget;

            UI.renderWerewolfSeats(GameManager.players, selectionView, {
                exileTarget: targetId,
                selectableIds: isCaptain && !submitting ? activePlayers.filter((pid) => pid !== captain.id) : [],
                onSelect: (pid) => App.selectExileTarget(pid)
            });

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <span class="stage-eyebrow">👑 ${UI.escapeHTML(captainSeat)} 发起放逐</span>
                    <h3 class="stage-title">${isCaptain ? '请点选一名放逐目标' : '队长正在选择放逐目标'}</h3>
                    <div class="stage-pill-box is-danger">${targetId ? UI.escapeHTML(UI.seatLabel(targetId, GameManager.players, game)) : '尚未点选目标'}</div>
                    <p class="stage-meta">过半赞成即出局，不消耗任务轮次</p>
                </div>
            `);

            if (isCaptain) {
                UI.renderDockActions(`
                    <button type="button" class="btn btn-secondary btn-dock-sub" onclick="App.cancelActionChoice()" ${submitting ? 'disabled' : ''}><span>重选</span></button>
                    <button type="button" class="btn btn-danger" onclick="App.confirmExileForVote()" ${targetId && !submitting ? '' : 'disabled'}>
                        <span>${submitting ? '提交中…' : '确认提名投票'}</span>
                    </button>
                `);
            } else {
                UI.renderDockActions(`<div class="dock-status-text">等待 ${UI.escapeHTML(captainSeat)} 提名…</div>`);
            }
            break;
        }

        case 'vote': {
            const isMissionVote = game.voteType === 'mission';
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · ${isMissionVote ? '队伍表决' : '放逐表决'}`);
            UI.renderWerewolfSeats(GameManager.players, game);

            const votedCount = activePlayers.filter((pid) => game.votes?.[pid] !== undefined).length;
            const waitingSeats = activePlayers.filter((pid) => game.votes?.[pid] === undefined).map((pid) => `${UI.getSeatNumber(pid)}号`);
            const threshold = GameManager.approvalThreshold(game, activePlayers.length);
            const limit = GameManager.rules(game).rejectionLimit;
            const isHammer = (game.rejectCount || 0) >= limit - 1;
            const scrutiny = isMissionVote && GameManager.isScrutinyActive?.(game);
            const hasVoted = game.votes?.[RoomManager.playerId] !== undefined;
            const canVote = activePlayers.includes(RoomManager.playerId) && !hasVoted;

            const subjectText = isMissionVote
                ? (game.selectedTeam || []).map((pid) => `<span class="inline-seat-chip">${UI.escapeHTML(UI.seatLabel(pid, GameManager.players, game))}</span>`).join('<span class="chip-sep">·</span>')
                : `放逐目标：<span class="inline-seat-chip">${UI.escapeHTML(UI.seatLabel(game.exileTarget, GameManager.players, game))}</span>`;

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <h3 class="stage-title">${isMissionVote ? '是否同意本轮队伍<wbr>出发？' : '是否同意放逐<wbr>该玩家？'}</h3>
                    <div class="stage-pill-box ${isMissionVote ? '' : 'is-danger'}">${subjectText}</div>
                    <p class="stage-meta">队长：${UI.escapeHTML(captainSeat)}${nextCaptainSeat && !isHammer ? ` · 下任：${UI.escapeHTML(nextCaptainSeat)}` : ''}<br>需 ${threshold}/${activePlayers.length} 票赞成通过 · 已投 ${votedCount}/${activePlayers.length}</p>
                    ${scrutiny ? '<p class="stage-notice">⚖️ 审慎表决：前两次提案提高门槛</p>' : ''}
                    ${isHammer ? '<p class="stage-alert">⚠️ 第 5 次生死锤：若被否决坏人直接获胜！</p>' : ''}
                    ${hasVoted && waitingSeats.length ? `<p class="stage-meta">等待：${waitingSeats.join('、')}</p>` : ''}
                </div>
            `);

            if (canVote) {
                const canPower = GameManager.canUsePowerVote(game);
                if (!canPower) App.powerVoteArmed = false;
                UI.renderDockActions(`
                    ${canPower ? `<button id="power-vote-toggle" type="button" class="btn btn-dock-sub power-vote-btn ${App.powerVoteArmed ? 'is-armed' : ''}" onclick="App.togglePowerVote()" title="整局一次：使本轮你的投票计为 2 票"><span>⚡×2</span></button>` : ''}
                    <button id="vote-approve" type="button" class="btn btn-approve" onclick="App.castVote(true)">
                        <span>👍 赞成${App.powerVoteArmed ? '×2' : ''}</span>
                    </button>
                    <button id="vote-reject" type="button" class="btn btn-reject" onclick="App.castVote(false)">
                        <span>👎 反对${App.powerVoteArmed ? '×2' : ''}</span>
                    </button>
                `);
            } else {
                UI.renderDockActions(`<div class="dock-status-text">${hasVoted ? '✓ 已投票，等待全员亮票…' : '你已出局，等待表决结果…'}</div>`);
            }
            break;
        }

        case 'voteResult': {
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · 票型公示`);
            UI.renderWerewolfSeats(GameManager.players, game);

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <span class="stage-eyebrow">全员亮票结果</span>
                    <h3 class="stage-title ${game.voteResultApproved ? 'text-approve' : 'text-reject'}">
                        ${game.voteResultApproved ? '✅ 提案通过' : '❌ 提案否决'} (${game.voteResultApproves} : ${game.voteResultRejects})
                    </h3>
                    ${game.voteResultHasPower ? '<p class="stage-notice">⚡ 本轮出现双倍权重票</p>' : ''}
                    <p class="stage-sub">各座位右上角已亮出真实票型</p>
                    <p class="stage-meta"><strong id="vote-countdown-num">5</strong> 秒后自动继续</p>
                </div>
            `);

            UI.renderDockActions(RoomManager.isHost
                ? `<button id="vote-continue-btn" type="button" class="btn btn-primary" onclick="App.proceedVoteResultNow()"><span>立即继续 →</span></button>`
                : '<div class="dock-status-text">正在公示座位票型…</div>');

            App.startCountdown('voteResult', 'vote-countdown-num', 5);
            App.scheduleVoteResultAdvance();
            break;
        }

        case 'mission': {
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · 车上秘密出牌`);
            UI.renderWerewolfSeats(GameManager.players, game);

            const team = game.selectedTeam || [];
            const isOnTeam = team.includes(RoomManager.playerId);
            const hasSubmitted = !!game.missionSubmitted?.[RoomManager.playerId];
            const canFail = GameManager.canRoleSubmitFail(myRole, RoomManager.playerId, game);
            const remainingFails = GameManager.getRemainingFailUses(myRole, RoomManager.playerId, game);
            const limit = GameManager.getNeutralFailLimit(myRole);
            const waitingSeats = team.filter((pid) => !game.missionSubmitted?.[pid]).map((pid) => `${UI.getSeatNumber(pid)}号`);

            let roleRuleNote = '';
            if (isOnTeam && !hasSubmitted) {
                if (myRole?.team === 'neutral' && limit > 0 && Number.isFinite(remainingFails)) {
                    roleRuleNote = `本局最多可出 ${limit} 次失败牌（剩余 ${remainingFails} 次）`;
                } else if (!canFail) {
                    roleRuleNote = '你的身份只能出成功牌（牌面将混洗后匿名公布）';
                } else {
                    roleRuleNote = '出牌结果将混洗后匿名公布，不会暴露出牌人';
                }
            }

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <span class="stage-eyebrow">任务执行中</span>
                    <h3 class="stage-title">${isOnTeam && !hasSubmitted ? '🎯 请在下方秘密出牌' : '等待车上队员出牌'}</h3>
                    <div class="stage-pill-box">${team.map((pid) => `<span class="inline-seat-chip">${UI.escapeHTML(UI.seatLabel(pid, GameManager.players, game))}</span>`).join('<span class="chip-sep">·</span>')}</div>
                    ${roleRuleNote ? `<p class="stage-sub">${roleRuleNote}</p>` : ''}
                    ${waitingSeats.length ? `<p class="stage-meta">尚未出牌：${waitingSeats.join('、')}</p>` : ''}
                </div>
            `);

            if (isOnTeam && !hasSubmitted) {
                UI.renderDockActions(`
                    <button id="mission-success" type="button" class="btn btn-approve" onclick="App.submitMissionCard(true)">
                        <span>✅ 任务成功</span>
                    </button>
                    ${canFail ? `<button id="mission-fail" type="button" class="btn btn-reject" onclick="App.confirmAndSubmitFailCard()"><span>❌ 破坏任务</span></button>` : ''}
                `);
            } else {
                UI.renderDockActions(`<div class="dock-status-text">${hasSubmitted ? '✓ 任务牌已交，等待队友…' : '等待车上队员完成任务…'}</div>`);
            }
            break;
        }

        case 'missionResult': {
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · 任务翻牌结果`);
            UI.renderWerewolfSeats(GameManager.players, game);

            const sCount = game.missionResultSuccessCount || 0;
            const fCount = game.missionResultFailCount || 0;
            const weight = game.missionWeights?.[game.currentMission] || 1;
            const cardsHTML = [
                ...Array.from({ length: sCount }, () => '<span class="flipped-card card-ok">✓ 成功</span>'),
                ...Array.from({ length: fCount }, () => '<span class="flipped-card card-fail">✕ 失败</span>')
            ].join('');

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <span class="stage-eyebrow">混洗翻牌结果 · 计 ${weight} 点进度</span>
                    <h3 class="stage-title ${game.missionResultSuccess ? 'text-approve' : 'text-reject'}">
                        ${game.missionResultSuccess ? '🎉 任务成功' : '💥 任务失败'}
                    </h3>
                    <div class="flipped-cards-row">${cardsHTML}</div>
                    <p class="stage-meta"><strong id="mission-countdown-num">5</strong> 秒后自动继续</p>
                </div>
            `);

            UI.renderDockActions(RoomManager.isHost
                ? `<button id="mission-continue-btn" type="button" class="btn btn-primary" onclick="App.proceedMissionResultNow()"><span>立即继续 →</span></button>`
                : '<div class="dock-status-text">正在结算本轮任务…</div>');

            App.startCountdown('missionResult', 'mission-countdown-num', 5);
            App.scheduleMissionResultAdvance();
            break;
        }

        case 'tribunal': {
            UI.setPhaseSubtitle(`第 ${roundNo} 轮 · 放逐会议`);
            const myVote = game.tribunalVotes?.[RoomManager.playerId];
            const canPick = !myVote && activePlayers.includes(RoomManager.playerId);
            UI.renderWerewolfSeats(GameManager.players, game, {
                selectableIds: canPick ? activePlayers.filter((pid) => pid !== RoomManager.playerId) : [],
                onSelect: (pid) => App.castTribunalVote(pid)
            });
            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <h3 class="stage-title">⚖️ 放逐投票</h3>
                    <p class="stage-sub">${myVote ? `你已投给 ${UI.escapeHTML(UI.seatLabel(myVote))}，等待其他玩家…` : '请直接点击左右座位投票放逐一名嫌疑人'}</p>
                </div>
            `);
            UI.renderDockActions(`<div class="dock-status-text">${myVote ? '✓ 已投票，等待结算…' : '请点击座位头像投票'}</div>`);
            break;
        }

        case 'assassin': {
            UI.setPhaseSubtitle('终局阶段 · 刺客指刀');
            const isAssassin = myRole?.id === 'assassin';
            const candidates = UI.getPlayerDisplayOrder(GameManager.players, game).filter((pid) => pid !== RoomManager.playerId);
            if (App.assassinDraftTarget && !candidates.includes(App.assassinDraftTarget)) {
                App.assassinDraftTarget = null;
            }

            UI.renderWerewolfSeats(GameManager.players, game, {
                selectableIds: isAssassin ? candidates : [],
                assassinTarget: App.assassinDraftTarget,
                onSelect: (pid) => App.selectAssassinDraft(pid)
            });

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <span class="stage-eyebrow">好人已达成胜利条件</span>
                    <h3 class="stage-title text-reject">🗡️ 刺客终局指刀</h3>
                    ${isAssassin
                        ? `<div class="stage-pill-box is-danger">${App.assassinDraftTarget ? `瞄准：${UI.escapeHTML(UI.seatLabel(App.assassinDraftTarget))}` : '请点击左右座位瞄准「梅林」'}</div>
                           <p class="stage-meta">刺中梅林则坏人直接翻盘获胜</p>`
                        : '<p class="stage-sub">等待刺客在座位中指认梅林…</p>'}
                </div>
            `);

            if (isAssassin) {
                const label = App.assassinDraftTarget ? `刺杀 ${UI.getSeatNumber(App.assassinDraftTarget)}号` : '请先点击座位选择目标';
                UI.renderDockActions(`
                    <button type="button" class="btn btn-danger" onclick="App.confirmAssassinate()" ${App.assassinDraftTarget ? '' : 'disabled'}>
                        <span>🗡️ ${UI.escapeHTML(label)}</span>
                    </button>
                `);
            } else {
                UI.renderDockActions('<div class="dock-status-text">等待刺客最终出刀…</div>');
            }

            if (RoomManager.isHost && game.assassinReconnectDeadline && !App.phaseTimers.assassinReconnect) {
                App.phaseTimers.assassinReconnect = setTimeout(() => {
                    App.phaseTimers.assassinReconnect = null;
                    database.sendAction('reconcilePresence', {}).catch(() => undefined);
                }, Math.max(0, game.assassinReconnectDeadline - Date.now()));
            }
            break;
        }

        case 'ended': {
            UI.setPhaseSubtitle('对局结束 · 全员身份揭晓');
            UI.renderWerewolfSeats(GameManager.players, game);

            const titleMap = {
                good: ['🔵 好人阵营获胜', 'text-good'],
                neutral: ['🟣 中立角色获胜', 'text-neutral'],
                aborted: ['⚪ 对局安全中止', '']
            };
            const [winTitle, winClass] = titleMap[game.winners] || ['🔴 坏人阵营获胜', 'text-reject'];
            const neutralResults = GameManager.checkNeutralWin();
            const neutralHTML = neutralResults.length
                ? `<div class="stage-neutral-box">${neutralResults.map((r) => `<div><strong>${UI.escapeHTML(UI.seatLabel(r.playerId))}</strong>(${r.role.name})：${r.won ? '🏆 获胜' : '未达成'}</div>`).join('')}</div>`
                : '';

            UI.renderCenterStage(`
                <div class="stage-card-inner">
                    <span class="stage-eyebrow">各座位已翻开真实身份</span>
                    <h3 class="stage-title ${winClass}">${winTitle}</h3>
                    <p class="stage-sub">${UI.escapeHTML(game.winReason || '')}</p>
                    ${neutralHTML}
                    <button type="button" class="btn btn-secondary btn-compact" style="margin-top: 10px;" onclick="Workshop.openReference('history')">
                        <span>📊 查看每轮真实出牌与技能表</span>
                    </button>
                </div>
            `);

            UI.renderDockActions(RoomManager.isHost
                ? `<button id="return-lobby-btn" type="button" class="btn btn-primary" onclick="App.backToLobby()"><span>返回大厅 / 再来一局</span></button>`
                : '<div class="dock-status-text">等待房主开启下一局…</div>');
            break;
        }
    }
};

document.addEventListener('DOMContentLoaded', () => {
    App.init();
});
