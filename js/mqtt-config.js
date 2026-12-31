// New rooms have a stable identity across all relays. The old endpoints
// are accepted only for explicit v5 links and previously saved sessions.
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const DEFAULT_BROKER = 'auto-v6';
const BROKER_ALTERNATIVES = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker-cn.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
];

const MQTTBrokerConfig = {
    defaultBroker: DEFAULT_BROKER,
    alternatives: BROKER_ALTERNATIVES,
    relay: 'https://avalon-clredfield.floot.app',
    routes: [
        // Public demo credentials published at https://shiftr.io/try/
        { name: 'Shiftr', url: 'wss://public.cloud.shiftr.io/', options: { username: 'public', password: 'public' } },
        { name: 'ConnectMQ', url: 'wss://broker.connectmq.com:8084/mqtt' },
        { name: 'EMQX', url: 'wss://broker.emqx.io:8084/mqtt' }
    ],

    getSelectedBroker() {
        // Do not pin new rooms to a previous device's localStorage preference.
        return this.defaultBroker;
    },

    createCode() {
        const bytes = crypto.getRandomValues(new Uint8Array(4));
        return Array.from(bytes, (byte) => ROOM_ALPHABET[byte & 31]).join('');
    },

    getBrokerLabel(brokerUrl) {
        if (brokerUrl === DEFAULT_BROKER) return '自动多线';
        return ['EMQX', 'EMQX CN', 'HiveMQ', 'Mosquitto'][BROKER_ALTERNATIVES.indexOf(brokerUrl)] || '联机节点';
    }
};

window.DEFAULT_BROKER = DEFAULT_BROKER;
window.BROKER_ALTERNATIVES = BROKER_ALTERNATIVES;
window.MQTTBrokerConfig = MQTTBrokerConfig;
