// Loaded only by browser-smoke.html, in a separate iframe with memory-only storage.
// Supports both deterministic UI snapshot scenes and full single-player interactive free-play with AI bots & seat switching.
(() => {
    const storage = new Map();
    Object.defineProperty(window, 'localStorage', { value: {
        getItem: (key) => storage.get(key) || null,
        setItem: (key, value) => storage.set(key, String(value)),
        removeItem: (key) => storage.delete(key)
    } });

    const clone = (value) => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
    const KNIGHT_NAMES = ['亚瑟王', '梅林', '兰斯洛特', '莫德雷德', '珀西瓦尔', '桂妮薇儿', '奥伯伦', '加拉哈德', '高文', '莫甘娜'];

    let room = null;
    let secrets = null;
    let handler = null;
    let autoBots = false;
    let botTimer = null;
    let hostAdvanceTimer = null;
    const listeners = [];

    function getAtPath(root, path) {
        const parts = path.split('/').filter(Boolean);
        return parts.reduce((cur, key) => cur?.[key], root);
    }

    function setAtPath(target, path, val) {
        const parts = path.split('/').filter(Boolean);
        if (!parts.length) return val;
        let cur = target;
        for (let i = 0; i < parts.length - 1; i++) {
            if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {};
            cur = cur[parts[i]];
        }
        if (val === null || val === undefined) delete cur[parts[parts.length - 1]];
        else cur[parts[parts.length - 1]] = clone(val);
        return target;
    }

    const reference = (path = '') => {
        const relPath = path.replace(/^\/?rooms\/[^/]+\/?/, '');
        return {
            child: (child) => reference((path ? path + '/' : '') + child),
            once: async () => {
                const val = relPath ? getAtPath(room, relPath) : room;
                return { val: () => clone(val), exists: () => val !== null && val !== undefined };
            },
            set: async (val) => {
                if (!relPath) room = clone(val);
                else if (room) setAtPath(room, relPath, val);
                sync();
            },
            update: async (patch) => {
                if (!room) return;
                const cur = relPath ? (getAtPath(room, relPath) || {}) : room;
                const next = { ...clone(cur), ...clone(patch) };
                if (!relPath) room = next;
                else setAtPath(room, relPath, next);
                sync();
            },
            transaction: async (updater) => {
                const currentVal = clone(relPath ? getAtPath(room, relPath) : room);
                const updated = updater(currentVal);
                if (updated === undefined) {
                    return { committed: false, snapshot: { val: () => clone(relPath ? getAtPath(room, relPath) : room) } };
                }
                if (!relPath) room = clone(updated);
                else if (room) setAtPath(room, relPath, updated);
                sync();
                return { committed: true, snapshot: { val: () => clone(relPath ? getAtPath(room, relPath) : room) } };
            },
            on() {},
            off() {},
            onDisconnect: () => ({ update: async () => {}, cancel: async () => {} })
        };
    };

    function deliverPrivateToActivePlayer(messages = []) {
        for (const msg of messages) {
            if (msg.value?.type === 'role' && secrets?.privateStates) {
                secrets.privateStates[msg.playerId] = clone(msg.value);
            }
            if (msg.playerId === RoomManager.playerId) {
                listeners.forEach((cb) => cb(clone(msg.value)));
            }
        }
    }

    async function executeActionAs(actorId, action, payload = {}) {
        if (!room || !handler) return null;
        const result = await handler({ action, payload, senderPlayerId: actorId, room });
        if (!result?.room) return result;
        room = result.room;
        secrets = result.secrets;
        deliverPrivateToActivePlayer(result.privateMessages || []);
        sync();
        return result;
    }

    window.database = {
        connected: true,
        ready: true,
        client: null,
        transportId: 'local-fixture-transport',
        publicSigningKey: 'local-sign',
        publicEncryptionKey: 'local-enc',
        brokerUrl: 'memory://ui-fixture',
        ref: (p) => reference(p),
        connectForRoom: async () => {},
        disconnectRoom: async () => {},
        getHostSecrets: () => secrets ? clone(secrets) : null,
        setHostSecrets: (value) => { secrets = value ? clone(value) : null; },
        registerActionHandler: (value) => { handler = value; },
        onPrivateMessage: (callback) => listeners.push(callback),
        publishPrivate: async (playerId, value) => {
            if (secrets) {
                secrets.privateStates = secrets.privateStates || {};
                secrets.privateStates[playerId] = clone(value);
            }
            if (playerId === RoomManager.playerId) {
                listeners.forEach((cb) => cb(clone(value)));
            }
        },
        clearPrivate: async () => {},
        reconnectNow() {},
        sendAction: async (action, payload = {}) => {
            const actorId = RoomManager.playerId || 'p0';
            const result = await executeActionAs(actorId, action, payload);
            if (!result?.room) throw new Error(result?.error || '操作失败');
            return { ok: true, result: result.result };
        }
    };

    function notifyParentSeats() {
        if (!room?.players || window.parent === window) return;
        const ordered = UI.getPlayerDisplayOrder(room.players, room.game);
        const seats = ordered.map((id, idx) => {
            const p = room.players[id];
            const roleName = secrets?.roles?.[id] ? GameConfig.role(secrets.roles[id])?.name : '';
            const suffix = [p?.isHost ? '房主' : '', room.game?.exiledPlayers?.includes(id) ? '已放逐' : ''].filter(Boolean).join('/');
            return {
                id,
                label: `${idx + 1}号 ${p?.name || id}${suffix ? ` (${suffix})` : ''}${room.game?.phase === 'ended' && roleName ? ` · ${roleName}` : ''}`
            };
        });
        const parentOrigin = new URL(document.baseURI).origin;
        window.parent.postMessage({ type: 'avalon-ui-state', seats, activePlayerId: RoomManager.playerId, phase: room.game?.phase || 'lobby' }, parentOrigin);
    }

    function sync() {
        if (!room) {
            UI.showView('home');
            return;
        }
        RoomManager.currentRoom = room.code;
        RoomManager.hostId = room.host;
        RoomManager.isHost = room.host === RoomManager.playerId;
        RoomManager.latestSettings = room.settings;
        RoomManager.latestPlayers = room.players;
        RoomManager.roomState = room.state;
        RoomManager.roomRef = reference('rooms/' + room.code);
        GameManager.players = room.players;

        const displayCode = document.getElementById('display-room-code');
        if (displayCode) displayCode.textContent = room.code;

        UI.updateBrokerStatus('connected', '已连接本地自由试玩环境');
        App.updateLobbyPanels();

        if (!room.game || room.state === 'waiting') {
            window.onGameChange(null);
            App.collapseRolePanel();
            UI.showView('lobby');
            UI.renderLobbyPlayers(room.players);
        } else {
            window.onGameChange(room.game);
        }
        notifyParentSeats();
        scheduleBotStep();
    }

    function switchActiveSeat(playerId) {
        if (!room?.players?.[playerId]) return;
        App.clearPhaseTimers();
        clearTimeout(hostAdvanceTimer);
        RoomManager.playerId = playerId;
        RoomManager.playerName = room.players[playerId].name;
        RoomManager.isHost = room.host === playerId;
        GameManager.selectionDraft = null;
        UI.nightCardRevealed = false;
        App.assassinDraftTarget = null;
        App.collapseRolePanel();

        const priv = secrets?.privateStates?.[playerId];
        if (priv) {
            GameManager.lastPrivateInquisitorResult = secrets?.inquisitorResults?.[playerId] || null;
            listeners.forEach((cb) => cb(clone(priv)));
        } else {
            GameManager.privateRoleId = null;
            GameManager.privateNightInfo = [];
            GameManager.privateExpansion = null;
            GameManager.privatePowerVoteUsed = false;
            GameManager.privateTricksterUsed = false;
        }
        sync();
    }

    function pickBotTeam(game, captainId) {
        const size = GameManager.getCurrentMissionSize(game);
        const candidates = GameManager.getActivePlayerIds(game);
        const ordered = [captainId, ...candidates.filter((id) => id !== captainId).sort(() => Math.random() - 0.5)];
        let validTeam = null;
        const search = (items, need, prefix = []) => {
            if (validTeam) return;
            if (need === 0) {
                if (!GameManager.teamConstraintError(game, prefix)) validTeam = prefix;
                return;
            }
            for (let i = 0; i <= items.length - need; i++) {
                search(items.slice(i + 1), need - 1, [...prefix, items[i]]);
                if (validTeam) return;
            }
        };
        search(ordered, size);
        return validTeam || ordered.slice(0, size);
    }

    function computeBotVote(game, voterId) {
        const limit = GameManager.rules(game).rejectionLimit;
        const isHammer = (game.rejectCount || 0) >= limit - 1;
        const role = GameConfig.role(secrets?.roles?.[voterId]);
        const captainId = game.playerOrder[game.captainIndex || 0];
        if (voterId === captainId) return true;

        if (game.voteType === 'mission') {
            const team = game.selectedTeam || [];
            const evilOnTeam = team.some((pid) => GameConfig.role(secrets?.roles?.[pid])?.team === 'evil');
            if (role?.team === 'evil') {
                if (isHammer) return false;
                return evilOnTeam ? Math.random() < 0.85 : Math.random() < 0.2;
            }
            if (isHammer) return true;
            if (team.includes(voterId)) return true;
            const tainted = team.some((pid) => GameManager._hasFailedMissionParticipation?.(game, pid));
            return tainted ? Math.random() < 0.35 : Math.random() < 0.72;
        }
        return Math.random() < 0.55;
    }

    function scheduleBotStep() {
        clearTimeout(botTimer);
        clearTimeout(hostAdvanceTimer);
        if (!autoBots || !room?.game || room.state !== 'playing' || room.game.phase === 'ended') return;

        const game = room.game;
        const myId = RoomManager.playerId;

        if ((game.phase === 'voteResult' || game.phase === 'missionResult') && !RoomManager.isHost) {
            hostAdvanceTimer = setTimeout(() => {
                if (!autoBots || !room?.game) return;
                if (room.game.phase === 'voteResult') executeActionAs(room.host, 'proceedVoteResult', {});
                else if (room.game.phase === 'missionResult') executeActionAs(room.host, 'proceedMissionResult', {});
            }, 3000);
            return;
        }

        botTimer = setTimeout(async () => {
            if (!autoBots || !room?.game || room.state !== 'playing') return;
            const g = room.game;
            const activeIds = GameManager.getActivePlayerIds(g);

            if (g.phase === 'night') {
                let changed = false;
                for (const id of activeIds) {
                    if (id !== myId && !room.players[id]?.isReady) {
                        room.players[id].isReady = true;
                        changed = true;
                    }
                }
                if (activeIds.length > 0 && activeIds.every((id) => room.players[id]?.isReady)) {
                    await executeActionAs(room.host, 'reconcilePresence', {});
                } else if (changed) {
                    sync();
                }
                return;
            }

            if (g.phase === 'roundSkill') {
                const pendingBot = activeIds.find((id) => id !== myId && !Object.hasOwn(secrets?.expansion?.submissions || {}, id));
                if (pendingBot) {
                    await executeActionAs(pendingBot, 'submitRoundSkill', { choice: 'pass' });
                }
                return;
            }

            if (g.phase === 'captainChoice') {
                const capId = g.playerOrder[g.captainIndex || 0];
                if (capId && capId !== myId) {
                    await executeActionAs(capId, 'chooseAction', { actionType: 'mission' });
                }
                return;
            }

            if (g.phase === 'selectTeam') {
                const capId = g.playerOrder[g.captainIndex || 0];
                if (capId && capId !== myId) {
                    const team = pickBotTeam(g, capId);
                    await executeActionAs(capId, 'confirmTeam', {
                        gameId: g.gameId,
                        selectionRevision: g.selectionRevision || 0,
                        selectedTeam: team
                    });
                }
                return;
            }

            if (g.phase === 'selectExile') {
                const capId = g.playerOrder[g.captainIndex || 0];
                if (capId && capId !== myId) {
                    const target = activeIds.find((id) => id !== capId);
                    if (target) {
                        await executeActionAs(capId, 'confirmExile', {
                            gameId: g.gameId,
                            selectionRevision: g.selectionRevision || 0,
                            targetPlayerId: target
                        });
                    }
                }
                return;
            }

            if (g.phase === 'vote') {
                const unvotedBots = activeIds.filter((id) => id !== myId && g.votes?.[id] === undefined);
                if (unvotedBots.length > 0) {
                    for (const botId of unvotedBots) {
                        if (room?.game?.phase !== 'vote') break;
                        await executeActionAs(botId, 'castVote', { approve: computeBotVote(room.game, botId) });
                    }
                }
                return;
            }

            if (g.phase === 'mission') {
                const team = g.selectedTeam || [];
                const pendingTeammates = team.filter((id) => id !== myId && !g.missionSubmitted?.[id]);
                if (pendingTeammates.length > 0) {
                    for (const botId of pendingTeammates) {
                        if (room?.game?.phase !== 'mission') break;
                        const roleObj = GameConfig.role(secrets?.roles?.[botId]);
                        const used = GameManager._normalizeFailUsage(secrets?.neutralFailUsage?.[botId]);
                        const limit = GameManager.getNeutralFailLimit(roleObj);
                        const canFail = roleObj?.team === 'evil' || (roleObj?.team === 'neutral' && used < limit);
                        const existingFails = Object.values(secrets?.missionCards || {}).filter((v) => v === false).length;
                        const reqFails = GameManager.getRequiredMissionFails(room.game);
                        const playFail = canFail && existingFails < reqFails && (room.game.currentMission > 0 || Math.random() < 0.78);
                        await executeActionAs(botId, 'submitMissionCard', { success: !playFail });
                    }
                }
                return;
            }

            if (g.phase === 'assassin') {
                const assassinId = Object.keys(secrets?.roles || {}).find((id) => secrets.roles[id] === 'assassin');
                if (assassinId && assassinId !== myId && !g.assassinTarget) {
                    const targets = g.playerOrder.filter((id) => id !== assassinId && GameConfig.role(secrets.roles[id])?.team !== 'evil');
                    const pick = targets[Math.floor(Math.random() * targets.length)] || g.playerOrder.find((id) => id !== assassinId);
                    if (pick) await executeActionAs(assassinId, 'assassinate', { targetPlayerId: pick });
                }
            }
        }, 380);
    }

    function createLocalLobbyRoom(count = 6, hostName = KNIGHT_NAMES[0], presetId = 'randomGods') {
        const ids = Array.from({ length: count }, (_, i) => 'p' + i);
        const template = GameConfig.preset(presetId);
        room = {
            code: 'K7M9',
            host: 'p0',
            state: 'waiting',
            settings: { template },
            players: Object.fromEntries(ids.map((id, i) => [id, {
                name: i === 0 ? hostName : (KNIGHT_NAMES[i] || `骑士 ${i + 1}`),
                connected: true,
                isHost: i === 0,
                isReady: false,
                isExiled: false,
                left: false,
                joinedAt: i
            }]))
        };
        secrets = null;
        Object.assign(RoomManager, {
            playerId: 'p0',
            currentRoom: 'K7M9',
            isHost: true,
            hostId: 'p0',
            roomRef: reference('rooms/K7M9'),
            playerName: hostName
        });
    }

    document.addEventListener('DOMContentLoaded', () => {
        RoomManager.restoreSession = async () => false;
        RoomManager.createRoom = async (playerName) => {
            createLocalLobbyRoom(6, playerName || KNIGHT_NAMES[0], 'randomGods');
            sync();
            return 'K7M9';
        };
        RoomManager.joinRoom = async (roomCode, playerName) => {
            createLocalLobbyRoom(6, playerName || KNIGHT_NAMES[0], 'randomGods');
            room.code = (roomCode || 'K7M9').slice(0, 4).toUpperCase();
            sync();
        };
        RoomManager.leaveRoom = async () => {
            clearTimeout(botTimer);
            clearTimeout(hostAdvanceTimer);
            room = null;
            secrets = null;
            RoomManager._cleanup(true);
        };
        RoomManager.setReady = async (value) => {
            if (room?.players?.[RoomManager.playerId]) {
                room.players[RoomManager.playerId].isReady = value;
                const activeIds = GameManager.getActivePlayerIds(room.game);
                if (room.game?.phase === 'night' && activeIds.length > 0 && activeIds.every((id) => room.players[id]?.isReady)) {
                    await executeActionAs(room.host, 'reconcilePresence', {});
                    return;
                }
                sync();
            }
        };
        RoomManager.updateTemplate = async (template) => {
            if (!room) return;
            room.settings.template = GameConfig.normalizeTemplate(template);
            sync();
        };

        window.addEventListener('message', async (event) => {
            if (event.source !== parent || event.origin !== new URL(document.baseURI).origin) return;
            const data = event.data || {};

            if (data.type === 'avalon-switch-seat') {
                switchActiveSeat(data.playerId);
                return;
            }

            if (data.type === 'avalon-toggle-bots') {
                autoBots = !!data.autoBots;
                scheduleBotStep();
                return;
            }

            if (data.type !== 'avalon-ui-fixture') return;

            try {
                App.clearPhaseTimers();
                clearTimeout(botTimer);
                clearTimeout(hostAdvanceTimer);

                const { count, scene, role } = data;
                if (typeof data.autoBots === 'boolean') autoBots = data.autoBots;
                if (count < 5 || count > 10) return;

                if (scene === 'lobby') {
                    createLocalLobbyRoom(count, KNIGHT_NAMES[0], 'randomGods');
                    sync();
                    return;
                }

                if (scene === 'randomPlay') {
                    createLocalLobbyRoom(count, KNIGHT_NAMES[0], 'randomGods');
                    sync();
                    await RoomManager.startGame();
                    sync();
                    return;
                }

                if (scene === 'classicPlay') {
                    createLocalLobbyRoom(count, KNIGHT_NAMES[0], 'classic');
                    sync();
                    await RoomManager.startGame();
                    sync();
                    return;
                }

                const ids = Array.from({ length: count }, (_, i) => 'p' + i);
                const template = GameConfig.preset('chaos');
                room = {
                    code: 'K7M9',
                    host: 'p0',
                    state: 'playing',
                    settings: { template },
                    players: Object.fromEntries(ids.map((id, i) => [id, {
                        name: KNIGHT_NAMES[i] || `骑士 ${i + 1}`,
                        connected: true,
                        isHost: i === 0,
                        isReady: scene !== 'night' || i > 1,
                        joinedAt: i
                    }]))
                };
                Object.assign(RoomManager, {
                    playerId: 'p0',
                    currentRoom: 'K7M9',
                    isHost: true,
                    hostId: 'p0',
                    roomRef: reference('rooms/K7M9'),
                    playerName: KNIGHT_NAMES[0]
                });

                const isMidGameScene = ['board', 'vote', 'voteResult'].includes(scene);
                const myAssignedRole = scene === 'ended' ? 'spy' : scene === 'board' ? 'inquisitor' : ['night', 'vote', 'voteResult'].includes(scene) ? 'merlin' : role;
                const roles = Object.fromEntries(ids.map((id, i) => [id, i === 0 ? myAssignedRole : i === 1 ? (myAssignedRole === 'merlin' ? 'percival' : 'merlin') : i === 2 ? 'assassin' : i === 3 ? 'morgana' : 'loyal']));
                const rules = GameConfig.base(count);
                for (const id of Object.values(roles)) rules.roleCounts[id] = (rules.roleCounts[id] || 0) + 1;
                if (isMidGameScene) {
                    rules.missionSizes = count >= 8 ? [3, 4, 3, 4, 4] : [2, 3, 3, 4, 4];
                    rules.missionFails = [1, 1, 1, 2, 1];
                }
                Object.assign(rules, { version: 1, templateName: '本地界面验收', eventPool: isMidGameScene ? ['regroup'] : ['reinforcement'] });

                room.game = {
                    gameId: 'ui-' + Date.now(),
                    rules,
                    phase: scene === 'night' ? 'night' : 'captainChoice',
                    playerOrder: ids,
                    captainIndex: 0,
                    currentMission: isMidGameScene ? 2 : role === 'witness' ? 1 : 0,
                    selectionRevision: 1,
                    selectedTeam: [],
                    exiledPlayers: [],
                    missionResults: isMidGameScene ? [true, false, null, null, null] : [role === 'witness' ? false : null, null, null, null, null],
                    missionTeamHistory: { 0: ['p0', 'p1'], 1: ['p1', 'p2', 'p3'] },
                    history: [],
                    rejectCount: isMidGameScene ? 1 : 0
                };
                secrets = {
                    gameId: room.game.gameId,
                    roles,
                    missionCards: {},
                    missionHistory: { p0: { 0: true }, p1: { 0: true, 1: true }, p2: { 0: false, 1: false }, p3: { 1: true } },
                    privateStates: {}
                };
                const nightCtx = GameManager.createExpansionSecrets(secrets, ids, rules);
                GameManager.players = room.players;
                const roleAssignments = Object.fromEntries(Object.entries(roles).map(([id, r]) => [id, GameConfig.role(r)]));
                for (const id of ids) {
                    secrets.privateStates[id] = {
                        type: 'role',
                        gameId: room.game.gameId,
                        roleId: roles[id],
                        nightInfo: getNightInfo(roleAssignments[id], roleAssignments, id, nightCtx),
                        powerVoteUsed: false,
                        tricksterUsed: false,
                        expansion: GameManager.expansionForPlayer(secrets, id)
                    };
                }

                if (scene === 'night') {
                    GameManager.gameData = room.game;
                    listeners.forEach((callback) => callback(clone(secrets.privateStates.p0)));
                    sync();
                    return;
                }

                const messages = [];
                GameManager.beginExpansionRound(room.game, secrets, messages);

                if (scene === 'board') {
                    room.game.phase = 'selectTeam';
                    room.game.actionType = 'mission';
                    room.game.activeEvent = { id: 'regroup', mission: 2, revoked: false };
                    GameManager.gameData = room.game;
                    listeners.forEach((callback) => callback(clone(secrets.privateStates.p0)));
                    PlayerNotes.useGame(window.database.brokerUrl, RoomManager.currentRoom, RoomManager.playerId, room.game);
                    PlayerNotes.set('p0', { judgment: 'good', roleId: '' });
                    PlayerNotes.set('p1', { judgment: 'good', roleId: '' });
                    sync();
                    GameManager.selectTeamMember('p0');
                    GameManager.selectTeamMember('p1');
                    return;
                }

                if (scene === 'vote' || scene === 'voteResult') {
                    const team = ['p0', 'p2', 'p5'].filter((pid) => ids.includes(pid));
                    room.game.actionType = 'mission';
                    room.game.voteType = 'mission';
                    room.game.selectedTeam = team;
                    room.game.activeEvent = { id: 'regroup', mission: 2, revoked: false };
                    PlayerNotes.useGame(window.database.brokerUrl, RoomManager.currentRoom, RoomManager.playerId, room.game);
                    PlayerNotes.set('p0', { judgment: 'good', roleId: '' });
                    PlayerNotes.set('p2', { judgment: 'good', roleId: '' });
                    PlayerNotes.set('p3', { judgment: 'suspicious', roleId: '' });
                    if (ids.includes('p4')) PlayerNotes.set('p4', { judgment: 'good', roleId: '' });
                    if (ids.includes('p5')) PlayerNotes.set('p5', { judgment: 'good', roleId: '' });

                    if (scene === 'vote') {
                        room.game.phase = 'vote';
                        room.game.votes = { p1: true, p2: true, p3: false, p4: true, p5: true, p6: false };
                    } else {
                        room.game.phase = 'voteResult';
                        room.game.votes = { p0: true, p1: true, p2: true, p3: false, p4: true, p5: true, p6: false, p7: false };
                        room.game.voteResultApproved = true;
                        room.game.voteResultApproves = 5;
                        room.game.voteResultRejects = 3;
                    }
                    GameManager.gameData = room.game;
                    listeners.forEach((callback) => callback(clone(secrets.privateStates.p0)));
                    sync();
                    const detailBanner = document.getElementById('event-detail-banner');
                    if (detailBanner && scene === 'vote') detailBanner.hidden = true;
                    return;
                }

                if (scene === 'ended') {
                    room.game.currentMission = 2;
                    room.game.missionResults = [true, true, true, null, null];
                    secrets.missionHistory = Object.fromEntries(ids.slice(0, 3).map((id) => [id, { 0: true, 1: true, 2: true }]));
                    const result = { kind: 'spy', targets: ['p1', 'p2'], sameTeam: false, mission: 2 };
                    secrets.expansion.log = [{ playerId: 'p0', role: 'spy', mission: 2, result }];
                    room.game.history = [0, 1, 2].map((index) => ({ seq: index + 1, mission: index + 1, type: 'mission', team: ['p0', 'p1', 'p2'], success: true, failCount: 0, weight: 1 }));
                    GameManager._applyEndedState(room.game, 'good', '好人累计三点任务进度，刺客未能找出梅林');
                    GameManager.revealExpansion(room.game, secrets);
                } else {
                    for (const id of ids.slice(1)) {
                        if (room.game.phase === 'roundSkill') {
                            await executeActionAs(id, 'submitRoundSkill', { choice: 'pass' });
                        }
                    }
                }
                GameManager.gameData = room.game;
                listeners.forEach((callback) => callback(clone(secrets.privateStates.p0)));
                sync();
            } catch (error) {
                console.error(error);
                UI.showToast(error.message, 10000);
            }
        });
    });
})();
