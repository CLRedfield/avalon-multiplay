const test = require('node:test');
const assert = require('node:assert/strict');
const { FakeBroker, createContext, loadAdapter } = require('./helpers/mqtt-fixture');
const { loadGame } = require('./helpers/game-fixture');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function until(check, ms = 3500) {
    const stop = Date.now() + ms;
    while (!check()) {
        if (Date.now() > stop) throw new Error('Timed out waiting for relay');
        await wait(10);
    }
}

function player(t, network, allowed, customize) {
    const context = createContext();
    loadAdapter(context, { multi: true });
    const db = context.database = context.window.database;
    const { RoomManager: rm, MQTTBrokerConfig: config } = loadGame(context);
    context.localStorage.setItem('avalon_mqtt_broker', config.alternatives[2]);
    context.mqtt.connect = (url, options) => {
        const index = config.routes.findIndex(route => route.url === url);
        assert.ok(index >= 0);
        if (!allowed.includes(index)) throw new Error('unreachable');
        const socket = network[index].connect(options);
        customize?.(index, socket);
        return socket;
    };
    db.initialWaitMs = 100;
    db.discoveryWaitMs = 2200;
    db.retryDelayMs = 75;
    db.requestTimeoutMs = 3200;
    t.after(() => db.disconnectRoom());
    return { db, config, rm, context };
}

test('independently reachable paths can share one signed room, even with different first routes', async t => {
    const network = [new FakeBroker(), new FakeBroker(), new FakeBroker()];
    const host = player(t, network, [0, 1]);
    const guest = player(t, network, [1, 2], (index, socket) => {
        if (index !== 1) return;
        const subscribe = socket.subscribe.bind(socket);
        socket.subscribe = (...args) => setTimeout(() => subscribe(...args), 100);
    });
    const phone = player(t, network, [0]);
    host.context.localStorage.setItem('avalon_session_v5', JSON.stringify({
        roomCode: 'ABCD', playerId: 'previous', brokerUrl: host.config.alternatives[2]
    }));
    assert.equal(await host.rm.restoreSession(), null);
    const code = await host.rm.createRoom('Host');
    assert.equal(host.config.defaultBroker, 'auto-v6');
    assert.equal(host.config.routes[0].url, 'wss://public.cloud.shiftr.io/');
    assert.match(code, /^[A-Z2-9]{4}$/);
    assert.equal(network[0].clients.size, 1, 'temporary probes are released');
    assert.equal(network[1].clients.size, 1);
    await Promise.all([guest.rm.joinRoom(code, 'Guest'), phone.rm.joinRoom(code, 'Phone')]);
    await until(() => [host, guest, phone].every(p => Object.keys(p.rm.latestPlayers).length === 3));
    await guest.rm.setReady(true);
    await until(() => phone.rm.latestPlayers[guest.rm.playerId]?.isReady);
    assert.equal(host.db.envelope.version, 4);
    assert.ok(network.every(b => b.retained.size === 0));
    assert.ok(network.flatMap(b => b.sent).every(m => m.topic.startsWith('avalon-multiplay/v6/')));
});

test('host rejects an echo-only route and a denied SUBACK without dropping the working route', async t => {
    const network = [new FakeBroker(), new FakeBroker(), new FakeBroker()];
    const host = player(t, network, [0, 1, 2], (index, socket) => {
        if (index === 1) socket.subscribe = (topics, opts, cb) => cb(null, [{ qos: 128 }]);
    });
    // Deliver the host's own echo but not its challenge to the second client.
    const send = network[0].publish.bind(network[0]);
    network[0].publish = (topic, data, opts) => {
        network[0].filter = (_, __, dest) => dest.options.clientId.length === 22;
        send(topic, data, opts);
    };
    const code = await host.rm.createRoom('Host');
    assert.deepEqual([...host.db.client.lineNames], ['EMQX']);
    assert.equal(network[1].clients.size, 0);
    const guest = player(t, network, [2]);
    await guest.rm.joinRoom(code, 'Guest');
    assert.equal(Object.keys(host.rm.latestPlayers).length, 2);
    await Promise.all([host.db.disconnectRoom(), guest.db.disconnectRoom()]);
    assert.ok(network.every(b => b.clients.size === 0));
});

test('duplicate deliveries, a stalled ACK and losing one socket neither duplicate a seat nor mark it offline', async t => {
    const network = [new FakeBroker(), new FakeBroker(), new FakeBroker()];
    const host = player(t, network, [0, 1, 2]);
    const guest = player(t, network, [0, 1, 2]);
    const code = await host.rm.createRoom('Host');
    await guest.rm.joinRoom(code, 'Guest');
    assert.equal(host.db.envelope.version, 2);
    for (const socket of network[1].clients) {
        const publish = socket.publish.bind(socket);
        socket.publish = (topic, body, opts) => publish(topic, body, opts);
    }
    for (const socket of [...network[0].clients]) socket.drop();
    assert.ok(host.db.ready && guest.db.ready);
    assert.equal(host.db.offlineTimers.size, 0);
    await guest.rm.setReady(true);
    assert.equal(host.db.envelope.version, 3);
    assert.ok(host.rm.latestPlayers[guest.rm.playerId].isReady);
    assert.equal(Object.keys(host.rm.latestPlayers).length, 2);
    assert.ok([...network[1].clients].every(socket => !socket.options.will));
    const id = guest.rm.playerId;
    await guest.db.disconnectRoom();
    await guest.rm.restoreSession();
    assert.equal(guest.rm.playerId, id);
    assert.equal(host.rm.latestPlayers[id].transportId, guest.db.transportId);
    assert.equal(Object.keys(host.rm.latestPlayers).length, 2);
});

test('no common route reports missing host, not a successful join or stale cache', async t => {
    const network = [new FakeBroker(), new FakeBroker(), new FakeBroker()];
    const host = player(t, network, [0]);
    const guest = player(t, network, [1]);
    const code = await host.rm.createRoom('Host');
    guest.db.discoveryWaitMs = 100;
    await assert.rejects(guest.rm.joinRoom(code, 'Guest'), /ConnectMQ.*未收到房主回应/);
    assert.equal(network[1].clients.size, 0);
    assert.equal(guest.db.client, null);
    assert.equal(guest.rm._loadSession(), null);
    assert.equal(Object.keys(host.rm.latestPlayers).length, 1);
});

test('complete socket loss restores the same seat and syncs a missed lobby update', async t => {
    const network = [new FakeBroker(), new FakeBroker(), new FakeBroker()];
    const host = player(t, network, [0, 1]);
    const allowed = [0];
    const guest = player(t, network, allowed);
    const code = await host.rm.createRoom('Host');
    await guest.rm.joinRoom(code, 'Guest');
    const id = guest.rm.playerId;
    [...network[0].clients].find(c => c.options.clientId === guest.db.transportId).drop();
    assert.equal(guest.db.ready, false);
    await host.rm.setReady(true);
    allowed.splice(0, 1, 1);
    guest.db.reconnectNow();
    await until(() => guest.db.ready && guest.rm.latestPlayers[host.rm.playerId]?.isReady);
    assert.equal(guest.rm.playerId, id);
    assert.deepEqual([...guest.db.client.lineNames], ['ConnectMQ']);
    assert.equal(Object.keys(host.rm.latestPlayers).length, 2);
});

test('an isolated client cannot create a room even when it gets all its own messages', async t => {
    const network = [new FakeBroker(), new FakeBroker(), new FakeBroker()];
    const host = player(t, network, [0]);
    const broker = network[0];
    broker.filter = (_, __, socket) => socket.options.clientId.length === 22;
    const creation = host.rm.createRoom('Host');
    const rejected = assert.rejects(creation, /连接已关闭/);
    await until(() => broker.sent.some(m => JSON.parse(m.payload).type === 'relay-test'));
    await wait(250);
    assert.equal(host.db.connected, false);
    assert.equal(host.rm.currentRoom, null);
    assert.equal(host.rm._loadSession(), null);
    await host.db.disconnectRoom();
    await rejected;
    assert.equal(broker.clients.size, 0);
});

test('the previous single-server session remains recoverable through an explicit v5 invite', async t => {
    const network = [new FakeBroker(), new FakeBroker(), new FakeBroker()];
    const host = player(t, network, [0, 1, 2]);
    const { config, rm, context, db } = host;
    const old = config.alternatives[0];
    config.defaultBroker = old;
    context.mqtt.connect = (url, options) => {
        assert.equal(url, old);
        return network[0].connect(options);
    };
    const code = await rm.createRoom('Host');
    const playerId = rm.playerId;
    context.localStorage.setItem('avalon_session_v5', context.localStorage.getItem(rm.sessionKey));
    context.localStorage.removeItem(rm.sessionKey);
    await db.disconnectRoom();
    config.defaultBroker = 'auto-v6';
    assert.equal(await rm.restoreSession(), null);
    await rm.restoreSession({code, broker: old});
    assert.equal(rm.playerId, playerId);
    assert.equal(db.brokerUrl, old);
    assert.equal(config.getSelectedBroker(), 'auto-v6');
});
