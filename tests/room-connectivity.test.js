const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeBroker, createContext, loadAdapter } = require('./helpers/mqtt-fixture');
const { loadGame } = require('./helpers/game-fixture');

function client(t, broker) {
    const context = createContext(broker);
    loadAdapter(context);
    const db = context.database = context.window.database;
    const { RoomManager: rm, MQTTBrokerConfig: config } = loadGame(context);
    db.initialWaitMs = 75;
    db.discoveryWaitMs = 3200;
    db.retryDelayMs = 75;
    t.after(() => db.disconnectRoom());
    return { context, rm, config, db };
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function until(check, timeout = 3000) {
    const deadline = Date.now() + timeout;
    while (!check()) {
        if (Date.now() >= deadline) throw new Error('Timed out waiting for room state');
        await wait(10);
    }
}

test('host answers live discovery with no retained messages and retries a lost probe and join receipt', async (t) => {
    const broker = new FakeBroker();
    const host = client(t, broker);
    const guest = client(t, broker);
    const code = await host.rm.createRoom('房主');
    broker.retained.clear();
    let probes = 0;
    let replies = 0;
    broker.filter = (topic, payload, target) => {
        if (target === host.db.client && topic.endsWith('/presence') && JSON.parse(payload).type === 'online') return false;
        if (target === host.db.client && topic.endsWith('/presence') && JSON.parse(payload).type === 'discover') {
            return ++probes > 1;
        }
        if (target === guest.db.client && topic.includes('/responses/')) return ++replies > 1;
        return true;
    };
    await guest.rm.joinRoom(code.toLowerCase(), '访客');
    assert.ok(probes >= 2 && replies >= 2);
    assert.equal(host.db.envelope.version, 2);
    assert.equal(Object.keys(host.rm.latestPlayers).length, 2);
    assert.equal(guest.rm.latestPlayers[guest.rm.playerId].name, '访客');
    const actions = broker.sent.filter(({ topic }) => topic.endsWith('/commands')).map(({ payload }) => JSON.parse(payload));
    assert.ok(actions.every((action) => action.action === 'join' && !action.value));
    assert.equal(new Set(actions.map((action) => action.requestId)).size, 1);
    assert.equal(host.db.discoveryTimers.length + guest.db.discoveryTimers.length, 0);
});

test('simultaneous clients get exactly nine guest seats even with no retained room', async (t) => {
    const broker = new FakeBroker();
    const host = client(t, broker);
    const code = await host.rm.createRoom('房主');
    const publish = broker.publish.bind(broker);
    broker.publish = (topic, payload, options) => publish(topic, payload, { ...options, retain: false });
    broker.retained.clear();
    const clients = Array.from({ length: 10 }, () => client(t, broker));
    const results = await Promise.allSettled(clients.map(({ rm }, i) => rm.joinRoom(code, '同学' + i)));
    const denied = results.filter((result) => result.status === 'rejected');
    assert.equal(denied.length, 1);
    assert.match(denied[0].reason.message, /房间已满/);
    await until(() => clients.every(({ rm }, i) => results[i].status === 'rejected' || Object.keys(rm.latestPlayers).length === 10));
    const players = Object.values(host.rm.latestPlayers);
    assert.equal(players.length, 10);
    assert.equal(players.filter((p) => p.isHost).length, 1);
    assert.equal(new Set(players.map((p) => p.joinedAt)).size, 10);
    assert.equal(host.db.envelope.version, 10);
});

test('room code selects the working node when the first broker rejects a subscription', async (t) => {
    const broker = new FakeBroker();
    const host = client(t, broker);
    const guest = client(t, broker);
    const { alternatives } = host.config;
    const attempted = [];
    host.context.mqtt.connect = (url, options) => {
        attempted.push(url);
        const socket = broker.connect(options);
        if (url === alternatives[0]) socket.subscribe = (topics, opts, cb) => cb(null, [{ qos: 128 }]);
        return socket;
    };
    guest.config.setSelectedBroker(alternatives[3]);
    const code = await host.rm.createRoom('host');
    assert.deepEqual(attempted, [alternatives[0], alternatives[1]]);
    assert.equal(host.config.brokerForCode(code), alternatives[1]);
    await guest.rm.joinRoom(code, 'guest');
    assert.equal(guest.db.brokerUrl, alternatives[1]);
    assert.equal(broker.clients.size, 2);
    for (const node of alternatives) {
        for (let i = 0; i < 64; i++) {
            const generated = host.config.createCode(node);
            assert.equal(generated.length, 4);
            assert.equal(guest.config.brokerForCode(generated), node);
        }
    }
});

test('publishing without any inbound echo cannot masquerade as a working host', async (t) => {
    const broker = new FakeBroker();
    const host = client(t, broker);
    broker.filter = () => false;
    await assert.rejects(host.rm.createRoom('host'), /节点均不可用/);
    assert.equal(broker.clients.size, 0);
    assert.equal(broker.retained.size, 0);
    assert.equal(host.rm._loadSession(), null);
});

test('expired room and malformed input fail without leaving open clients or background probes', async (t) => {
    const broker = new FakeBroker();
    const guest = client(t, broker);
    guest.db.discoveryWaitMs = 90;
    await assert.rejects(guest.rm.joinRoom('AB/+', 'guest'), /4 位/);
    assert.equal(broker.clients.size, 0);
    await assert.rejects(guest.rm.joinRoom('ABCD', 'guest'), /未收到房主回应/);
    assert.equal(broker.clients.size, 0);
    assert.equal(guest.db.pendingRequests.size, 0);
    assert.equal(guest.db.initialStateWaiters.length, 0);
    assert.equal(guest.db.discoveryTimers.length, 0);
    assert.equal(guest.db.ready, false);
    assert.equal(guest.db.client, null);
});

test('a new invitation wins over a different saved game and node, even without writable storage', async (t) => {
    const broker = new FakeBroker();
    const guest = client(t, broker);
    const other = guest.config.alternatives[2];
    guest.context.localStorage.setItem(guest.rm.sessionKey, JSON.stringify({
        roomCode: 'EFGH', playerId: 'previous', brokerUrl: other
    }));
    assert.equal(await guest.rm.restoreSession({ code: 'ABCD', broker: other }), null);
    assert.equal(await guest.rm.restoreSession({ code: 'EFGH', broker: guest.config.defaultBroker }), null);
    assert.equal(guest.rm._loadSession().playerId, 'previous');
    assert.equal(broker.clients.size, 0);
    guest.context.localStorage.setItem = () => { throw new Error('read only'); };
    guest.config.setSelectedBroker(other);
    assert.equal(guest.config.getSelectedBroker(), other);
});

test('a refreshed guest reuses its signed seat after broker cache loss; a late close cannot erase a new connection', async (t) => {
    const broker = new FakeBroker();
    const host = client(t, broker);
    const guest = client(t, broker);
    const code = await host.rm.createRoom('host');
    await guest.rm.joinRoom(code, 'guest');
    const id = guest.rm.playerId;
    const old = guest.db.client;
    const end = old.end.bind(old);
    old.end = (force, opts, cb) => end(force, opts, () => setTimeout(cb, 250));
    const closing = guest.db.disconnectRoom();
    broker.retained.clear();
    const restored = await guest.rm.restoreSession();
    await closing;
    assert.equal(restored.roomCode, code);
    assert.equal(guest.rm.playerId, id);
    assert.equal(guest.db.roomCode, code);
    assert.equal(guest.db.ready, true);
    assert.equal(guest.db.connected, true);
    assert.equal(Object.keys(host.rm.latestPlayers).length, 2);
    assert.equal(host.rm.latestPlayers[id].transportId, guest.db.transportId);
    assert.equal(guest.db.pendingRequests.size, 0);
});

test('after a lobby handoff a new guest can discover the successor without a cached snapshot', async (t) => {
    const broker = new FakeBroker();
    const host = client(t, broker);
    const guest = client(t, broker);
    const code = await host.rm.createRoom('host');
    await guest.rm.joinRoom(code, 'successor');
    await host.rm.leaveRoom();
    await until(() => guest.rm.isHost);
    broker.retained.clear();
    const next = client(t, broker);
    await next.rm.joinRoom(code, 'newcomer');
    assert.equal(next.rm.hostId, guest.rm.playerId);
    assert.equal(Object.keys(next.rm.latestPlayers).length, 2);
});

test('same-round readiness is serialized once per seat without blocking on another seat’s PUBACK', async (t) => {
    const broker = new FakeBroker();
    const host = client(t, broker);
    const guest = client(t, broker);
    const code = await host.rm.createRoom('Host');
    await guest.rm.joinRoom(code, 'Guest');
    const ref = host.db.ref('rooms/' + code);
    const game = { gameId: 'first', phase: 'night', currentMission: 0, selectionRevision: 0 };
    await ref.update({ state: 'playing', game });
    await until(() => guest.db.envelope.room.game?.gameId === 'first');
    const before = host.db.envelope.version;
    const original = host.db._publishRaw.bind(host.db);
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    t.after(release);
    let queued = 0;
    host.db.retryDelayMs = guest.db.retryDelayMs = 3500;
    host.db._publishRaw = async (topic, payload, options) => {
        if (topic.endsWith('/state') && ++queued === 1) {
            await original(topic, payload, options);
            return held;
        }
        return original(topic, payload, options);
    };
    const completed = Promise.all([host.rm.setReady(true), guest.rm.setReady(true)]);
    try {
        await until(() => queued === 2, 1500);
        assert.equal(host.db.envelope.version, before + 2);
        assert.ok(Object.values(host.db.envelope.room.players).every((p) => p.isReady));
    } finally {
        release();
        await completed;
    }
    const submissions = broker.sent.filter((m) => m.topic.endsWith('/commands') && JSON.parse(m.payload).path?.[2] === 'isReady');
    assert.equal(submissions.length, 1);
    assert.equal(JSON.parse(submissions[0].payload).baseVersion, before);
    assert.equal(guest.db.envelope.version, before + 2);
    assert.equal(host.db.lastPublishedVersion, before + 2);
    await ref.child('game').update({ gameId: 'second' });
    const stale = await guest.db._requestMutation({
        operation: 'set', path: ['players', guest.rm.playerId, 'isReady'], value: false,
        baseVersion: before, context: game
    });
    assert.equal(stale.ok, false);
    assert.match(stale.error, /准备阶段已变化/);
    assert.equal(host.db.envelope.room.players[guest.rm.playerId].isReady, true);
});

test('a queued sync cannot cancel a newer disconnect, even when signature checks finish out of order', async (t) => {
    const broker = new FakeBroker();
    const host = client(t, broker);
    const guest = client(t, broker);
    const code = await host.rm.createRoom('Host');
    await guest.rm.joinRoom(code, 'Guest');
    const id = guest.rm.playerId;
    const original = host.db._verifyCommand.bind(host.db);
    let release;
    let checking = false;
    const held = new Promise((resolve) => { release = resolve; });
    t.after(release);
    host.db._verifyCommand = async (command, key) => {
        if (command.action === 'sync') {
            checking = true;
            await held;
        }
        return original(command, key);
    };
    const resync = guest.db._synchronize();
    await until(() => checking);
    guest.db.client.drop();
    await until(() => host.db.offlineTimers.has(id));
    release();
    await host.db.commandQueue;
    assert.ok(host.db.offlineTimers.has(id));
    guest.db.client.reconnect();
    await until(() => guest.db.ready && !host.db.offlineTimers.has(id));
    await resync;
    assert.equal(host.db.envelope.room.players[id].connected, true);
});
