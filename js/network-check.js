// Exercise the live service without joining a game or reading saved seats.
(() => {
    const outputs = [...document.querySelectorAll('output')];
    const info = document.getElementById('info');
    const retry = document.getElementById('retry');
    function run() {
        retry.disabled = true;
        retry.textContent = '检测中…';
        info.textContent = '正在建立两个独立的测试连接…';
        for (const item of outputs) {
            item.textContent = '待检测';
            item.removeAttribute('data-done');
            item.removeAttribute('data-error');
        }
        const started = Date.now();
        let done = false, ready = 0, step = 0;
        const peers = [];
        const timer = setTimeout(() => finish(false), 14500);
        function mark(i) {
            while (step < i) {
                outputs[step].textContent = '已通过';
                outputs[step++].setAttribute('data-done', '');
            }
            if (step < 3) outputs[step].textContent = '检测中…';
        }
        function finish(success) {
            if (done) return;
            done = true;
            clearTimeout(timer);
            for (const client of peers) client.end(true, {}, () => {});
            if (success) {
                mark(3);
                info.textContent = '这台设备可以双向收发消息。请让好友也检测一次，双方刷新游戏后使用新房间号。';
            } else {
                if (peers.length && peers.every(p => p.stage && p.stage !== 'https')) mark(Math.max(1, step));
                outputs[step].textContent = '未通过';
                outputs[step].setAttribute('data-error', '');
                info.textContent = [
                    '访问 HTTPS 中转失败。请换用其他网络，或返回游戏自动尝试其他线路。',
                    '当前网络无法订阅实时频道。请切换网络，或返回游戏使用自动多线。',
                    '已连上中转，但消息没有完整送达。请重试，或返回游戏查看双方是否有共同线路。'
                ][step];
            }
            retry.textContent = '重新检测';
            retry.disabled = false;
            // The relay's status page can embed this check. Report no game data.
            if (window.parent !== window) {
                const origin = document.referrer && new URL(document.referrer).origin;
                if ([MQTTBrokerConfig.relay, 'https://546e4f56-579b-4717-9578-da66b4fafe26.sandbox.floot.app'].includes(origin)) {
                    window.parent.postMessage({type:'avalon-network', success, step, ms: Date.now()-started}, origin);
                }
            }
        }
        mark(0);
        try {
            // 0 is outside the room-code alphabet. This cannot join a generated room.
            const nonce = Array.from(crypto.getRandomValues(new Uint8Array(8)), n => n.toString(16).padStart(2,'0')).join('');
            const room = '0' + nonce.slice(0,3).toUpperCase();
            const topic = 'avalon-multiplay/v6/rooms/' + room + '/presence';
            function send(i) {
                const payload = JSON.stringify({protocol:3,type:'discover',roomCode:room,nonce,i});
                peers[i].publish(topic, payload, {}, error => { if (error) finish(false); });
            }
            for (let i = 0; i < 2; i++) {
                const client = window.AvalonRelay.connect(MQTTBrokerConfig.relay, { will: { topic } });
                peers.push(client);
                client.on('close', () => finish(false));
                client.on('connect', () => {
                    client.subscribe([topic], {}, () => {
                        mark(1);
                        if (++ready === 2) {
                            mark(2);
                            info.textContent = '正在检查两个连接之间的消息往返…';
                            send(0);
                        }
                    });
                });
                client.on('message', (_, body) => {
                    const data = JSON.parse(body);
                    if (done || data.nonce !== nonce || data.i !== 1 - i) return;
                    if (i === 1) send(1);
                    else finish(true);
                });
            }
        } catch { finish(false); }
    }
    retry.onclick = run;
    run();
})();
