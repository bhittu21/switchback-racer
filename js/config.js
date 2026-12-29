// Everything a site owner may want to change lives here.
export const CONFIG = {
  maxPlayers: 8,
  // SHA-256 of the special code that opens rooms with no player limit. See README to change it.
  unlimitedHash: '2e392e5782225e16236da83c00dfadb75472bfe7a9c5384b1e57c1068f40829a',
  // Online play goes through this relay (api/relay.js, running free on Vercel), whichever host serves the pages.
  // That is why the Vercel project must stay online even when the site itself is on Hostinger. '' turns it off.
  relay: 'https://switchback-racer.vercel.app/api/relay',
  // Backup: free public relays. Players are introduced through a relay, then cars talk browser to browser.
  // For a busy site, replace them with your own MQTT-over-WebSocket broker (wss://...).
  brokers: ['wss://broker.emqx.io:8084/mqtt', 'wss://broker.hivemq.com:8884/mqtt', 'wss://test.mosquitto.org:8081/mqtt'],
  // STUN finds a direct route between two players. Add a TURN server here for the strictest networks.
  ice: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }],
  topic: 'switchback-racer/v1'
};
