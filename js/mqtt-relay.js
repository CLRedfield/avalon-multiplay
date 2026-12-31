// One logical connection for the room. Each MQTT connection has its own
// subscription, watchdog and retry loop. Never relay incoming packets onward.
(function () {
    class MqttRelay {
        constructor(mqtt, routes, options, topics, probeHost) {
            this.mqtt = mqtt;
            this.topics = topics;
            this.probeHost = probeHost;
            this.handlers = new Map();
            this.recent = new Map();
            this.stopped = false;
            this.paths = routes.map(route => ({ route, failures: 0, ready: false }));
            // Dropping one socket must not disconnect a seat on the other paths.
            // Signed heartbeats handle an abrupt loss of all paths.
            this.options = { ...options, reconnectPeriod: 0 };
            delete this.options.will;
            this.paths.forEach(path => this.open(path));
        }

        get connected() { return this.paths.some(path => path.ready); }
        get lineNames() { return this.paths.filter(path => path.ready).map(path => path.route.name); }

        on(event, listener) {
            if (!this.handlers.has(event)) this.handlers.set(event, []);
            this.handlers.get(event).push(listener);
            return this;
        }

        emit(event, ...args) {
            for (const fn of this.handlers.get(event) || []) fn(...args);
        }

        open(path) {
            if (this.stopped || path.socket) return;
            clearTimeout(path.retry);
            const { url, options } = path.route;
            const settings = { ...this.options, ...options };
            let socket;
            const current = () => !this.stopped && socket === path.socket;
            const fail = () => { if (current()) this.fail(path); };
            try {
                socket = path.socket = this.mqtt.connect(url, { ...settings });
            } catch (_) {
                this.fail(path);
                return;
            }
            path.timer = setTimeout(fail, 9000);
            socket.on('error', fail);
            socket.on('offline', fail);
            socket.on('close', fail);
            socket.on('message', (topic, payload, packet) => {
                if (!current() || packet?.retain) return;
                const body = payload.toString();
                if (!path.ready) {
                    if (path.returnTrip && topic === this.topics.presence && body === path.returnTrip) {
                        this.activate(path);
                    }
                    return;
                }
                if (topic === this.topics.presence && body === path.pulse) path.echoAt = Date.now();
                this.receive(path, topic, payload, body);
            });
            socket.on('connect', () => {
                if (!current()) return;
                socket.subscribe(Object.values(this.topics), { qos: 1 }, (error, grants) => {
                    if (!current()) return;
                    if (error || grants?.some(g => g.qos >= 128)) return fail();
                    if (!this.probeHost) return this.activate(path);
                    // A local echo proves little. Pass a fresh challenge from
                    // the host to a second MQTT client and back before creating.
                    this.probe(path, settings, current, fail);
                });
            });
        }

        probe(path, settings, current, fail) {
            const topic = this.topics.presence;
            const token = Array.from(crypto.getRandomValues(new Uint32Array(4))).join('-');
            const challenge = JSON.stringify({ type: 'relay-test', token });
            const answer = JSON.stringify({ type: 'relay-reply', token });
            let probe;
            try {
                probe = path.probe = this.mqtt.connect(path.route.url, {
                    ...settings, clientId: settings.clientId + 'p'
                });
            } catch (_) { fail(); return; }
            const active = () => current() && path.probe === probe;
            const failed = () => { if (active()) fail(); };
            probe.on('error', failed);
            probe.on('close', failed);
            probe.on('message', (name, payload) => {
                if (!active() || name !== topic || payload.toString() !== challenge) return;
                path.returnTrip = answer;
                probe.publish(topic, answer, { qos: 1, retain: false });
            });
            probe.on('connect', () => {
                if (!active()) return;
                probe.subscribe(topic, { qos: 1 }, (error, grants) => {
                    if (!active()) return;
                    if (error || grants?.some(g => g.qos >= 128)) return failed();
                    path.socket.publish(topic, challenge, { qos: 1, retain: false });
                });
            });
        }

        activate(path) {
            const first = !this.connected;
            clearTimeout(path.timer);
            this.closeProbe(path);
            path.ready = true;
            path.failures = 0;
            path.echoAt = Date.now();
            this.emit(first ? 'connect' : 'pathAdded');
        }

        closeProbe(path) {
            const probe = path.probe;
            path.probe = null;
            path.returnTrip = null;
            probe?.end(true);
        }

        close(path) {
            clearTimeout(path.retry);
            clearTimeout(path.timer);
            const socket = path.socket;
            path.socket = null;
            path.ready = false;
            path.pulse = null;
            this.closeProbe(path);
            socket?.end(true);
        }

        fail(path) {
            const wasReady = path.ready;
            this.close(path);
            if (this.stopped) return;
            if (wasReady) this.emit(this.connected ? 'pathLost' : 'offline');
            const delay = Math.min(30000, 1200 * 2 ** Math.min(path.failures++, 5));
            path.retry = setTimeout(() => this.open(path), delay + Math.random() * 400);
        }

        receive(path, topic, payload, body) {
            // Suppress copies on other paths, never a retry on the original
            // path. The host also deduplicates requests by signed request ID.
            const key = topic + '\n' + body;
            const now = Date.now();
            const prior = this.recent.get(key);
            if (prior && prior.path !== path && now - prior.at < 1400) return;
            this.recent.delete(key);
            this.recent.set(key, { at: now, path });
            if (this.recent.size > 128) this.recent.delete(this.recent.keys().next().value);
            this.emit('message', topic, payload);
        }

        publish(topic, payload, options, callback) {
            const pulse = topic === this.topics.presence && options.qos === 0;
            if (pulse) {
                for (const path of this.paths) {
                    if (path.ready && Date.now() - path.echoAt > 19000) this.fail(path);
                }
            }
            const paths = this.paths.filter(path => path.ready);
            let pending = paths.length;
            if (!pending) return callback(new Error('所有线路暂时断开'));
            // First success wins. One stalled PUBACK cannot block the room.
            let done = false;
            for (const path of paths) {
                if (pulse) path.pulse = payload;
                const finish = error => {
                    if (done || (error && --pending > 0)) return;
                    done = true;
                    callback(error);
                };
                try {
                    // v6 uses live discovery and signed sync, never stale retained snapshots.
                    path.socket.publish(topic, payload, { ...options, retain: false }, finish);
                } catch (error) { finish(error); }
            }
        }

        reconnect() {
            if (this.stopped) return;
            const wasConnected = this.connected;
            this.paths.forEach(path => this.close(path));
            if (wasConnected) this.emit('offline');
            this.emit('reconnect');
            this.paths.forEach(path => this.open(path));
        }

        wake() {
            for (const path of this.paths) if (!path.socket) this.open(path);
        }

        end(force, options, callback) {
            this.stopped = true;
            this.paths.forEach(path => this.close(path));
            this.recent.clear();
            this.handlers.clear();
            callback?.();
        }
    }
    window.MqttRelay = MqttRelay;
})();
