// Room codes reserve the low two bits of the last symbol for the node.
// Keep the order stable so a four-character code works across browsers.
const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const BROKER_ALTERNATIVES = [
    'wss://broker.emqx.io:8084/mqtt',
    'wss://broker-cn.emqx.io:8084/mqtt',
    'wss://broker.hivemq.com:8884/mqtt',
    'wss://test.mosquitto.org:8081/mqtt'
];
const DEFAULT_BROKER = BROKER_ALTERNATIVES[0];
const MQTT_BROKER_STORAGE_KEY = 'avalon_mqtt_broker';

const MQTTBrokerConfig = {
    defaultBroker: DEFAULT_BROKER,
    alternatives: BROKER_ALTERNATIVES,
    preferred: null,

    getSelectedBroker() {
        if (this.preferred) return this.preferred;
        try {
            const saved = localStorage.getItem(MQTT_BROKER_STORAGE_KEY);
            return BROKER_ALTERNATIVES.includes(saved) ? saved : DEFAULT_BROKER;
        } catch (error) {
            return DEFAULT_BROKER;
        }
    },

    setSelectedBroker(brokerUrl) {
        const selected = BROKER_ALTERNATIVES.includes(brokerUrl) ? brokerUrl : DEFAULT_BROKER;
        this.preferred = selected;
        try {
            localStorage.setItem(MQTT_BROKER_STORAGE_KEY, selected);
        } catch (error) { /* Keep this tab's preference even without storage. */ }
        return selected;
    },

    createCode(brokerUrl) {
        const node = BROKER_ALTERNATIVES.indexOf(brokerUrl);
        if (node < 0) throw new Error('请选择可用的联机节点');
        const bytes = crypto.getRandomValues(new Uint8Array(4));
        bytes[3] = (bytes[3] & 28) | node;
        return Array.from(bytes, (byte) => ROOM_ALPHABET[byte & 31]).join('');
    },

    brokerForCode(code) {
        if (code?.length !== 4 || !Array.from(code).every((ch) => ROOM_ALPHABET.includes(ch))) return null;
        return BROKER_ALTERNATIVES[ROOM_ALPHABET.indexOf(code[3]) & 3];
    },

    getBrokerLabel(brokerUrl) {
        return ['EMQX', 'EMQX CN', 'HiveMQ', 'Mosquitto'][BROKER_ALTERNATIVES.indexOf(brokerUrl)] || '联机节点';
    }
};

window.DEFAULT_BROKER = DEFAULT_BROKER;
window.BROKER_ALTERNATIVES = BROKER_ALTERNATIVES;
window.MQTTBrokerConfig = MQTTBrokerConfig;
