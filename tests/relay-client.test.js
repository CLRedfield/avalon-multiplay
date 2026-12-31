const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto').webcrypto;

const base = 'avalon-multiplay/v6/rooms/ABCD/';
const roomChannel = 'avalon:ABCD';
const tick = () => new Promise(resolve => setImmediate(resolve));

function create(t) {
    const sockets = [], posts = [], received = [];
    const localStorage = { getItem: name => name === 'avalon_mqtt_broker' ? 'wss://broker.emqx.io:8084/mqtt' : null };
    class Socket {
        constructor() { sockets.push(this); }
        send(data) { this.sent = JSON.parse(data); }
        frame(data) { this.onmessage({ data: JSON.stringify(data) }); }
        close() { this.onclose?.(); }
    }
    const context = vm.createContext({
        window: {}, localStorage, crypto, WebSocket: Socket, AbortController, TextEncoder, URL,
        setTimeout, clearTimeout,
        fetch: async (address, init) => {
            const msg = JSON.parse(init.body);
            posts.push(msg);
            return { ok:true, json:async () => msg.op === 'open'
                ? { token:'test', wssEndpoint:'wss://realtime.example.test', channel:roomChannel }
                : { ok:true, delivered:2 } };
        }
    });
    for (const file of ['mqtt-config.js','relay-client.js']) {
        vm.runInContext(fs.readFileSync(path.join(__dirname,'../js',file),'utf8'),context);
    }
    const config = context.window.MQTTBrokerConfig;
    const client = context.window.AvalonRelay.connect(config.relay, {
        will:{ topic:base+'presence',payload:'offline' }
    });
    t.after(() => client.end(true,{},() => {}));
    client.on('connect', () => client.subscribe([base+'state'],{},() => {}));
    client.on('message', (topic, value) => received.push([topic, value]));
    return {client, sockets, posts, received, config};
}
const open = async socket => {
    socket.onopen();
    assert.equal(socket.sent.channel,roomChannel);
    socket.frame({subscription:{channel:roomChannel,status:'ok',id:1}});
};

test('new default ignores old public preferences and waits for the room subscription', async t => {
    const {client, sockets, config} = create(t);
    assert.equal(config.getSelectedBroker(), "auto-v6");
    assert.match(config.relay,/^https:/);
    await tick();
    const socket = sockets[0];
    socket.frame({subscription:{channel:'avalon:OTHER',status:'ok',id:1}});
    assert.equal(client.connected,false);
    await open(socket);
    assert.equal(client.connected,true);
});

test('reassembles out-of-order split payloads exactly once and filters other topics and rooms', async t => {
    const {client, sockets, received} = create(t);
    await tick();
    const socket = sockets[0];
    await open(socket);
    const payload = '身份牌🗡'.repeat(4500);
    const body = JSON.stringify([{route:'state',payload},{route:'private/another',payload:'other'}]);
    const part = n => ({channel:roomChannel,data:{id:'msg',part:n,count:2,body:n===0?body.slice(0,5124):body.slice(5124)}});
    socket.frame(part(1));
    socket.frame(part(1));
    socket.frame({...part(0),channel:'avalon:EFGH'});
    assert.equal(received.length,0);
    socket.frame(part(0));
    assert.deepEqual(received,[[base+'state',payload]]);
    client.reconnect();
    socket.frame(part(1));
    socket.frame(part(0));
    await tick();
    await open(sockets[1]);
    assert.equal(received.length,1);
    assert.equal(client.connected,true);
});

test('relay batches in publish order, acknowledges callbacks and rejects writes after close', async t => {
    const {client,sockets,posts} = create(t);
    await tick();
    await open(sockets[0]);
    const send = value => new Promise((resolve,reject) => client.publish(base+'state',value,{},e => e?reject(e):resolve()));
    await Promise.all(['A','B','C'].map(send));
    assert.deepEqual(posts[1].packets.map(p=>p.payload),['A','B','C']);
    assert.equal(posts[1].room,'ABCD');
    client.end(true,{},() => {});
    assert.equal(posts[2].packets[0].payload,'offline');
    await assert.rejects(send('D'),/中转未连接/);
    assert.equal(posts.length,3);
});
