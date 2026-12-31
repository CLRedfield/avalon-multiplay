// Run separately on two machines with the same test ID. No player data or retained posts.
const mqtt = require('mqtt');
const {randomUUID} = require('node:crypto');
const peer = process.argv[2];
const testId = process.argv[3] || process.env.GITHUB_RUN_ID;
if (!['host', 'guest'].includes(peer) || !testId) throw new Error('Specify host|guest and test ID');
const root = 'avalon-multiplay/health/' + testId + '/' + (process.env.GITHUB_RUN_ATTEMPT || '1');
const other = peer === 'host' ? 'guest' : 'host';
const targets = [
    ['wss://mqtt.eclipseprojects.io/mqtt'],
    ['wss://public.cloud.shiftr.io/', {username: 'public', password: 'public'}],
    ['wss://broker.connectmq.com:8084/mqtt'],
    ['wss://broker.emqx.io:8084/mqtt']
];
async function check([url, options]) {
    const nonce = randomUUID();
    return new Promise(resolve => {
        const client = mqtt.connect(url, {...options, reconnectPeriod: 0, connectTimeout: 12000, protocolVersion: 4});
        let timer, done = false, listening = false, reply = false, request = false;
        const deadline = setTimeout(() => finish(listening ? 'no round trip' : 'no connection'), 65000);
        function finish(status) {
            if (done) return;
            done = true;
            clearInterval(timer);
            clearTimeout(deadline);
            client.end(true);
            console.log(peer, url, status);
            resolve(status === 'OK');
        }
        client.on('error', error => finish(error.message));
        client.on('connect', () => client.subscribe(root + '/' + peer, { qos: 1 }, (error, grants) => {
            if (error || grants.some(g => g.qos >= 128)) return finish('subscription refused');
            listening = true;
            const send = () => client.publish(root + '/' + other, 'ping ' + nonce, {qos: 1});
            timer = setInterval(send, 4000);
            send();
        }));
        client.on('message', (topic, data) => {
            const body = data.toString();
            if (body === 'pong ' + nonce) reply = true;
            if (/^ping [a-f0-9-]{36}$/.test(body)) {
                request = true;
                client.publish(root + '/' + other, 'pong ' + body.slice(5), {qos: 1});
            }
            if (request && reply) setTimeout(() => finish('OK'), 5000);
        });
    });
}
Promise.all(targets.map(check)).then(results => { if (!results.some(Boolean)) process.exitCode = 1; });
