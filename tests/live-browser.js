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
    const browser = await chromium.launch({ channel: 'chrome', headless: true, args: host ? [] : ['--host-resolver-rules=MAP broker.connectmq.com ~NOTFOUND, MAP broker.emqx.io ~NOTFOUND'] });
    const page = await browser.newPage(host ? {} : {isMobile: true, hasTouch: true, viewport: {width: 393,height: 851}});
    page.setDefaultTimeout(30000);
    page.on('pageerror', error => console.log('page error', error.message));
    page.on('console', msg => { if (['error','warning'].includes(msg.type())) console.log(msg.text().slice(0,160)); });
    const exchange = mqtt.connect('wss://broker.connectmq.com:8084/mqtt', { connectTimeout: 12000, reconnectPeriod: 0 });
    let signal, announced, timer;
    try {
        await once(exchange, 'connect');
        await exchange.subscribeAsync(root + (host ? '/ack' : '/invite'));
        exchange.on('message', (_, data) => { if (data.length < 400) signal = data.toString(); });
        await page.goto(site);
        await page.waitForFunction(() => typeof App !== 'undefined' && !App.sessionRestorePending);
        console.log('Game loaded', await page.evaluate(() => document.querySelector('script[src*="mqtt-config"]').src));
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
            await page.goto(dest.href);
            assert.equal(await page.inputValue('#room-code'), code);
            await page.fill('#player-name', 'QA-guest');
            await page.click('#join-room-btn');
            await page.waitForSelector('#lobby-view.active');
            console.log('Joined via', await page.textContent('#lobby-connection-message'));
        }
        await page.waitForFunction(() => Object.keys(RoomManager.latestPlayers).length === 2, null, {timeout: 85000});
        console.log('Two seats', await page.evaluate(() => [database.envelope.version, database.client.lineNames, Object.values(RoomManager.latestPlayers).map(p => p.name)]));
        if (!host) {
            assert.deepEqual(await page.evaluate(() => database.client.lineNames), ['Shiftr']);
            const id = await page.evaluate(() => RoomManager.playerId);
            await page.reload();
            await page.waitForSelector('#lobby-view.active');
            assert.equal(await page.evaluate(() => RoomManager.playerId),id);
            await page.evaluate(() => RoomManager.setReady(true));
            console.log('Seat and command after refresh OK');
            await wait(2500);
            await page.evaluate(() => RoomManager.leaveRoom());
        } else {
            clearInterval(timer);
            await page.waitForFunction(() => Object.values(RoomManager.latestPlayers).some(p=>p.name==='QA-guest' && p.isReady));
            await page.waitForFunction(() => Object.keys(RoomManager.latestPlayers).length === 1);
            console.log('Signed guest action and departure OK');
            await page.evaluate(() => RoomManager.leaveRoom());
        }
    } catch(e) {
        console.log('Last status', await page.evaluate(() => [document.querySelector('#broker-status')?.textContent.trim(), window.database?.connectionStatus?.message, window.database?.client?.lineNames]).catch(()=>null));
        throw e;
    } finally {
        clearInterval(timer);
        exchange.end(true);
        await browser.close();
    }
}
test().catch(error => { console.error(error); process.exitCode = 1; });
