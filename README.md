# Switchback

A mountain racing game that runs in the browser. It is a static site (no build step, no database) plus one tiny relay function for online play.

## Host it on Hostinger from GitHub

1. In hPanel open **Websites > Dashboard** for your site, then **Advanced > Git**.
2. Press **Connect with GitHub**, allow the Hostinger app, and give it access to this repository.
3. Choose this repository and the `main` branch. Leave the deploy directory as the root (`public_html`), which should be empty first. Press **Deploy**.
4. Turn on automatic deployment there if you want every push to go live by itself.

Use the plain Git feature, not the "Node.js app" option: there is nothing to build. The site must be on **https**.
`.htaccess` sets file types and caching, and hides the repository files.

After an update: press **Deploy** in the same Git page (unless automatic deployment is on), then **Performance > CDN > Flush cache** if your site uses the CDN.

Map and texture files end in `.bin` on purpose. The CDN shrinks files it recognises as images, and a shrunk height map breaks the mountains. If you edit anything in `js/`, `lib/`, `css/`, `assets/` or `fonts/`, run `node tools/stamp.mjs` before you commit: it updates the version number that keeps old and new files from mixing.

**Keep the Vercel project online.** Shared hosting cannot run the online-play relay, so the game always uses `https://switchback-racer.vercel.app/api/relay` (see `js/config.js`). Players on your Hostinger site and on the Vercel site can race each other.

## Host it on Vercel

Import this repository, or run `npx vercel --prod` in this folder. No settings are needed.

## How online play works

- **Play online** finds an open public race (up to 8 people). Empty seats are filled with AI.
- **Custom room** gives a 6-character code. The code is random, one of about 887 million.
- The **special code** opens a room with no player limit. The game stores only its fingerprint, not the code.
- Players are introduced through this site's own relay (`api/relay.js`, runs on Vercel), with free public MQTT relays as backup. Then cars talk browser to browser (WebRTC). If a network blocks the direct link, car positions go through the relay instead, with more delay.
- If the host leaves, another player becomes host.

### Before you promote it widely

The site relay keeps rooms in the memory of one function instance. Under heavy traffic Vercel can run several, and players on different ones then meet through the public relays, which are free test services with no uptime promise. For a serious launch, create your own MQTT-over-WebSocket broker (HiveMQ Cloud and EMQX have hosted plans) and put its `wss://` address in `js/config.js` under `brokers`.
Direct links let players' browsers see each other's IP address, as in most peer-to-peer games. Results are not cheat-proof, because no server checks them.
Rooms without a limit still have a practical one: every car costs data and graphics. Expect about 20 to 30 people on good computers.

### Change the special code

Open the site, press F12, and run this in the Console with your own code in CAPITALS:

    crypto.subtle.digest('SHA-256', new TextEncoder().encode('switchback:' + 'YOUR-CODE')).then(b => console.log([...new Uint8Array(b)].map(x => x.toString(16).padStart(2, '0')).join('')))

Paste the result into `unlimitedHash` in `js/config.js`.

## Controls

| Action | Keys |
| --- | --- |
| Steer, gas, brake | WASD or arrows |
| Drift | Space (automatic on touch screens) |
| Nitro | Shift or N |
| Camera, TV view, look back | C, V, B |
| Reset, pause, mute | R, Esc, M |

Phones and tablets get on-screen buttons.

## Graphics and physics

Instanced wind-blown grass, anisotropic brushed-metal rims, contact shadows, impulse-based rigid-body crashes (`js/phys.js`), cloth flags (`js/cloth.js`), and a trackside broadcast camera (in `js/race.js`). Grass density and shading scale with the Graphics setting.

Loading: `tools/boot.js` is copied into `index.html` by `node tools/stamp.mjs` (run it after any change). It downloads the small `assets/q/` pictures and one car first, shows the seconds left, and the sharp pictures follow behind the menu.

Car and driving detail, one file each, joined through `js/plug.js` and `js/mods.js`:

- `loft.js` lofted bodywork, `param.js` parametric wheels, tyres and brakes, `decals.js` liveries, numbers and plates, `bump.js` paint flake, carbon, tyre tread and road relief.
- `envmap.js` moving reflections, `ray.js` suspension and camera ray casts, `flow.js` potential-flow air, spray and slipstream, `attrs.js` per-vertex dirt, wet, snow and dents, `feel.js` camera, wind and vibration.

- Erosion noise carves water-cut gullies into the mountains (`js/terrainfx.js`), baked on the graphics card at load.
- PBR terrain, rock, road, water and cars. Low graphics uses simpler terrain shading.
- Ambient occlusion and sun rays (Medium and High), bloom, sharpening and smooth edges (all settings). The game lowers its own resolution when the frame rate drops.
- Wave shader: Gerstner waves, shore foam, depth colour and mountain reflections.
- Atmospheric scattering and ray-marched volumetric clouds (`js/atmos.js`).
- Per-object motion blur (Medium and High, can be turned off in Settings) and a colour grade for each weather (`js/post.js`).

## Credits

Made by **Sheikh Abir Ali**, open for collaboration: [portfolio](https://sheikhabirali.netlify.app/), [LinkedIn](https://linkedin.com/in/sheikhabirali), [email](mailto:sheikhabirali@gmail.com).

Cars, cabins, ground, trees and sounds come from artists who share their work freely; see `CREDITS.md` and the Credits page (`credits.html`). Keep that page online: some licences (CC BY) require it. Music, tracks and code are original. Car names are made up, and no real maker's badges are used.
three.js (MIT, `lib/THREE-LICENSE.txt`), fflate (MIT). Barlow Condensed font (SIL Open Font License, `fonts/OFL.txt`).
