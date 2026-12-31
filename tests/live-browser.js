const mqtt = require('mqtt');
const { chromium } = require('playwright-core');
const { once } = require('node:events');
const assert = require('node:assert/strict');
const peer = process.argv[2];
const host = peer === 'host';
const root = 'avalon-multiplay/check/' + process.env.GITHUB_RUN_ID + '/' + process.env.GITHUB_RUN_ATTEMPT;
const site = process.env.LIVE_URL || 'http://127.0.0.1:4173/';
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
async function test() {
    const blocked = {
        phone: ['broker.connectmq.com', 'broker.emqx.io'],
        backup: ['public.cloud.shiftr.io', 'broker.emqx.io'],
        manual: ['public.cloud.shiftr.io']
    }[peer] || [];
    const args = blocked.length ? ['--host-resolver-rules=' + blocked.map(h => 'MAP ' + h + ' ~NOTFOUND').join(', ')] : [];
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args });
    const page = await browser.newPage(host ? {} : {isMobile: true, hasTouch: true, viewport: {width: 393,height: 851}});
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => console.log('page error', error.message));
    page.on('console', msg => { if (['error','warning'].includes(msg.type())) console.log(msg.text().slice(0,160)); });
    const exchange = mqtt.connect('wss://broker.connectmq.com:8084/mqtt', { connectTimeout: 12000, reconnectPeriod: 0 });
    let signal, timer;
    try {
        await once(exchange, 'connect');
        await exchange.subscribeAsync(root + (host ? '/ack' : '/invite'));
        exchange.on('message', (_, data) => { if (data.length < 400) signal = data.toString(); });
        await page.goto(site);
        await page.waitForFunction(() => typeof App !== 'undefined' && !App.sessionRestorePending);
        console.log('Game loaded', await page.evaluate(() => document.querySelector('script[src*="mqtt-config"]').src));
        assert.ok(await page.evaluate(() => !!window.MqttRelay && MQTTBrokerConfig.getSelectedBroker() === 'auto-v6'));
        if (host) {
            await page.fill('#player-name', 'QA-host');
            await page.click('#create-room-btn');
            await page.waitForSelector('#lobby-view.active');
            const invite = await page.evaluate(() => App.buildInviteUrl());
            console.log('Created via', await page.textContent('#lobby-connection-message'));
            timer = setInterval(() => exchange.publish(root + '/invite', invite), 1500);
        } else {
            for (let i=0; i<350 && !signal; i++) await wait(200);
            assert.ok(signal, 'No invitation received');
            const invite = new URL(signal);
            const dest = new URL(site);
            assert.equal(invite.origin, dest.origin);
            assert.equal(invite.pathname, dest.pathname);
            const code = invite.searchParams.get('room');
            assert.match(code, /^[A-Z0-9]{4}$/);
            dest.search = invite.search;
            if (peer === 'guest') {
                await page.evaluate(url => {
                    const clipboardData = new DataTransfer();
                    clipboardData.setData('text/plain', url);
                    document.querySelector('#room-code').dispatchEvent(new ClipboardEvent('paste', {clipboardData, cancelable: true}));
                }, dest.href);
            } else if (peer === 'manual') {
                await page.fill('#room-code', code.toLowerCase());
            } else {
                await page.goto(dest.href);
            }
            assert.equal(await page.inputValue('#room-code'), code);
            await page.waitForFunction(() => !App.sessionRestorePending);
            await page.fill('#player-name', 'QA-' + peer);
            await page.click('#join-room-btn');
            await page.waitForSelector('#lobby-view.active');
            console.log('Joined via', await page.textContent('#lobby-connection-message'));
        }
        if (peer === 'phone') assert.deepEqual(await page.evaluate(() => database.client.lineNames), ['Shiftr']);
        if (peer === 'backup') assert.deepEqual(await page.evaluate(() => database.client.lineNames), ['ConnectMQ']);
        await page.waitForFunction(() => Object.keys(RoomManager.latestPlayers).length === 5, null, {timeout: 90000});
        console.log('Five seats', await page.evaluate(() => [database.envelope.version, database.client.lineNames, Object.values(RoomManager.latestPlayers).map(p => p.name)]));
        clearInterval(timer);
        if (host) {
            await wait(1500);
            await page.click('#start-game-btn');
        }
        await page.waitForSelector('#game-view.active');
        await page.waitForSelector('#ready-btn');
        assert.ok(await page.evaluate(() => !!GameManager.getMyRole()?.id));
        console.log('Received private card OK');
        if (peer === 'phone') {
            const id = await page.evaluate(() => RoomManager.playerId);
            await page.reload();
            await page.waitForSelector('#game-view.active');
            await page.waitForSelector('#ready-btn');
            assert.equal(await page.evaluate(() => RoomManager.playerId), id);
            assert.ok(await page.evaluate(() => !!GameManager.getMyRole()?.id));
            console.log('Seat and card after refresh OK');
        }
        if (peer === 'guest') {
            const paths = await page.evaluate(() => database.client.lineNames);
            if (paths.length > 1) {
                // Test a real path failure without bringing down other clients.
                await page.evaluate(() => {
                    const path = database.client.paths.find(p => p.ready);
                    path.socket.stream.destroy();
                });
                await page.waitForFunction(count => database.client.lineNames.length < count && database.ready, paths.length);
                console.log('Single path lost, still connected', await page.evaluate(() => database.client.lineNames));
            }
        }
        await page.click('#ready-btn');
        await page.waitForFunction(() => GameManager.gameData?.phase && GameManager.gameData.phase !== 'night', null, {timeout: 40000});
        console.log('All ready', await page.evaluate(() => [database.envelope.version, GameManager.gameData.phase]));
        await wait(1500);
    } catch(e) {
        console.log('Last status', await page.evaluate(() => [document.querySelector('#broker-status')?.textContent.trim(), window.database?.connectionStatus?.message, window.database?.client?.lineNames, Object.keys(window.RoomManager?.latestPlayers || {}).length, window.database?.envelope?.version, window.database?.envelope?.room?.game?.phase]).catch(()=>null));
        throw e;
    } finally {
        clearInterval(timer);
        exchange.end(true);
        await browser.close();
    }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
