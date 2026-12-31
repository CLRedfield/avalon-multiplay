// Live relay for GitHub Pages. HTTPS sends are serialized per connection;
// a room-scoped WebSocket receives the exact JSON strings signed by the game.
(function () {
    class RelayClient {
        constructor(origin, options) {
            this.endpoint = origin + '/_api/relay';
            this.will = options.will;
            this.prefix = this.will.topic.slice(0, -'presence'.length);
            this.room = this.prefix.split('/').slice(-2)[0];
            this.events = new Map();
            this.topics = new Set();
            this.parts = new Map();
            this.queue = [];
            this.sequence = 0;
            this.failures = 0;
            this.connected = false;
            this.closed = false;
            this.unload = (event) => { if (!event.persisted) this.goodbye(); };
            window.addEventListener?.('pagehide', this.unload);
            this.open();
        }

        on(name, fn) { this.events.set(name, fn); return this; }
        emit(name, ...args) { this.events.get(name)?.(...args); }

        async post(data, keepalive = false) {
            const controller = new AbortController();
            const timer = setTimeout(() => controller.abort(), 5500);
            try {
                const res = await fetch(this.endpoint, {
                    method: 'POST', credentials: 'omit', referrerPolicy: 'no-referrer', keepalive,
                    body: JSON.stringify({ room: this.room, ...data }), signal: controller.signal
                });
                if (!res.ok) throw new Error('中转服务暂不可用 (' + res.status + ')');
                return await res.json();
            } finally { clearTimeout(timer); }
        }

        async open() {
            if (this.closed) return;
            clearTimeout(this.retry);
            const seq = ++this.sequence;
            const current = () => seq === this.sequence && !this.closed;
            this.deadline = setTimeout(() => {
                if (current()) this.drop(new Error('中转握手超时'));
            }, 7800);
            try {
                this.stage = 'https';
                const lease = await this.post({ op: 'open' });
                if (!current()) return;
                const url = new URL(lease.wssEndpoint);
                if (url.protocol !== 'wss:' || !lease.token || lease.channel !== 'avalon:' + this.room) {
                    throw new Error('中转服务响应无效');
                }
                url.searchParams.set('token', lease.token);
                this.stage = 'websocket';
                const ws = this.socket = new WebSocket(url.toString());
                ws.onopen = () => {
                    if (!current()) return;
                    this.stage = 'subscribe';
                    ws.send(JSON.stringify({ action: 'subscribe', channel: lease.channel, id: 1 }));
                };
                ws.onmessage = (e) => {
                    if (!current()) return;
                    let frame;
                    try { frame = JSON.parse(e.data); } catch { return; }
                    if (frame.subscription?.channel === lease.channel && frame.subscription.id === 1) {
                        if (frame.subscription.status !== 'ok') {
                            this.drop(new Error('中转服务拒绝房间订阅'));
                        } else if (!this.connected) {
                            clearTimeout(this.deadline);
                            this.stage = 'ready';
                            this.connected = true;
                            this.failures = 0;
                            this.emit('connect');
                        }
                    } else if (this.connected && frame.channel === lease.channel && frame.data) {
                        this.receive(frame.data);
                    }
                };
                ws.onerror = () => { if (current()) this.drop(new Error('无法连接中转频道')); };
                ws.onclose = () => { if (current()) this.drop(); };
            } catch (error) {
                if (current()) this.drop(error);
            }
        }

        subscribe(topics, options, done) {
            if (!Array.isArray(topics)) topics = [topics];
            this.topics = new Set(topics);
            done(null, topics.map((topic) => ({ topic, qos: 1 })));
        }

        receive({ id, part, count, body }) {
            if (typeof id !== 'string' || typeof body !== 'string' || !Number.isInteger(count) ||
                count < 1 || count > 32 || !Number.isInteger(part) || part < 0 || part >= count) return;
            const now = Date.now();
            for (const [key, frame] of this.parts) if (frame.expires <= now) this.parts.delete(key);
            let batch = this.parts.get(id);
            if (!batch) {
                if (this.parts.size >= 24) this.parts.delete(this.parts.keys().next().value);
                batch = { pieces: new Array(count), received: 0, expires: now + 12000 };
                this.parts.set(id, batch);
            }
            if (batch.pieces.length !== count || batch.pieces[part] !== undefined) return;
            batch.pieces[part] = body;
            if (++batch.received !== count) return;
            this.parts.delete(id);
            let packets;
            try { packets = JSON.parse(batch.pieces.join('')); } catch { return; }
            if (!Array.isArray(packets)) return;
            for (const packet of packets) {
                const topic = this.prefix + packet.route;
                if (this.topics.has(topic) && typeof packet.payload === 'string') {
                    this.emit('message', topic, packet.payload);
                }
            }
        }

        publish(topic, payload, options, done = () => {}) {
            if (!this.connected || !topic.startsWith(this.prefix)) return done(new Error('中转未连接'));
            // This service has no retained inbox. A delete is already satisfied.
            if (!payload) return done(null);
            const packet = { route: topic.slice(this.prefix.length), payload };
            const size = new TextEncoder().encode(JSON.stringify(packet)).length;
            if (size > 455000 || this.queue.length >= 128) return done(new Error('中转发送队列已满'));
            this.queue.push({ packet, size, done });
            if (!this.sending && !this.flushTimer) this.flushTimer = setTimeout(() => this.flush(), 12);
        }

        async flush() {
            this.flushTimer = null;
            if (!this.connected || this.sending || !this.queue.length) return;
            const seq = this.sequence;
            const batch = this.sending = [];
            let bytes = 0;
            while (batch.length < 32 && this.queue.length && bytes + this.queue[0].size <= 455000) {
                const outgoing = this.queue.shift();
                batch.push(outgoing);
                bytes += outgoing.size;
            }
            try {
                const ack = await this.post({ op: 'send', packets: batch.map((entry) => entry.packet) });
                if (seq !== this.sequence) return;
                if (!ack.ok || !ack.delivered) throw new Error('消息未送达房间频道');
                this.sending = null;
                for (const entry of batch) entry.done(null);
                this.flush();
            } catch (error) {
                if (seq === this.sequence) this.drop(error);
            }
        }

        goodbye() {
            if (!this.connected || !this.will.payload) return;
            const packets = [{ route: 'presence', payload: this.will.payload }];
            this.post({ op: 'send', packets }, true).catch(() => undefined);
        }

        reset() {
            ++this.sequence;
            clearTimeout(this.deadline);
            clearTimeout(this.flushTimer);
            clearTimeout(this.retry);
            this.flushTimer = null;
            this.connected = false;
            this.socket?.close();
            this.socket = null;
            this.parts.clear();
            const pending = [...(this.sending || []), ...this.queue];
            this.queue = [];
            this.sending = null;
            for (const { done } of pending) done(new Error('中转连接中断'));
        }

        drop(error) {
            if (this.closed) return;
            this.reset();
            this.emit('close');
            if (error) this.emit('error', error);
            if (this.closed) return;
            this.retry = setTimeout(() => this.reconnect(), Math.min(8000, 750 * (2 ** this.failures++)));
        }

        reconnect() {
            if (this.closed) return;
            const notify = this.connected;
            this.reset();
            if (notify) this.emit('close');
            this.emit('reconnect');
            this.open();
        }

        end(force, options, done) {
            if (!this.closed) {
                this.goodbye();
                this.closed = true;
                window.removeEventListener?.('pagehide', this.unload);
                this.reset();
            }
            done?.();
        }
    }
    window.AvalonRelay = { connect: (url, options) => new RelayClient(url, options) };
})();
