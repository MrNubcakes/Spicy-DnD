# Strip Dungeon companion app

Static PWA served by GitHub Pages from the root of `main` (https://mrnubcakes.github.io/Spicy-DnD/).

- All app code is in `index.html` (one file: CSS + JS). No build step.
- Every release: bump `VERSION` in `sw.js`, otherwise installed phones keep the old cached copy.
  Phones then show an "Update ready, tap to reload" button.
- Game state and the players' cards live in each phone's localStorage (`sd-state`). Never change
  that key or the state shape without migrating old data; players' written cards must survive updates.
- Rules source of truth: the "Strip Dungeon" Claude Doc. Layers = 5 x 6 HP; Kael 6 mana, Lira 8;
  Recharge 1/2/3 flames.
- Keep the repo content neutral: no card text or adult content in the code beyond the five mild samples.
- Online rooms (Firebase project `game-night-c72bd`, Realtime Database, anonymous auth, Spark plan).
  Path `rooms/<40-hex id>`; id = SHA-256 of room name + passphrase. Card text is AES-GCM encrypted
  client-side (PBKDF2 key from the passphrase); only `f`, `iv`, `ct`, `by`, `used`, `w` (writer's hero index) are stored.
  Heroes, `scene` and `pause` are plain. Local state keeps `room` {name,pass,me} and `local` (the
  one-phone game saved while in a room). Do not change the room id or key derivation: it would
  orphan existing rooms and their cards.
- Game master (scripted DM): `STORY` (5 scenes of steps: trap, hazard, fight, search, riddle, loot,
  rest, win), `FOES`, `HS` (hero combat stats) in `index.html`. Live state is `ADV`: local `S.adv`,
  online `rooms/<id>/adv`. The phone that ends a hero turn runs the enemy turns (`driveFoes`).
  Hero actions only show on that hero's phone in a room. Future AI narration should hook into
  `addLog`/`renderStory` text, keeping the rules engine deterministic. Balance was checked with a
  scripted full playthrough (wins without retries when Recharges are used between scenes).
- Testers: first open shows an 18+ welcome, the video offer, the dice choice, then a 4-step setup guide
  (`setupGuide`: one phone or two / names or room + invite / write cards / ready; `S.setupDone`, Menu → Setup guide); Menu has How to play, dice mode, Send feedback, Share.
  Feedback is pushed to `feedback/<id>` (write-only rule; Nate reads it in the Firebase console).
  Bump `APPV` in index.html together with `VERSION` in sw.js.
- Table view: `#table=<invite code>` turns a browser (TV, tablet, laptop) into a read-only map:
  one connected dungeon (`buildDungeon()`, 4000x2400 world) with fog of war: rooms past the current
  scene are hidden, earlier rooms dimmed, and the camera pans to `ROOMS[scene].cam`. Tokens sit at
  `SPOTS2`. Narration and hero status in a side panel. (`mapArt`/`SPOTS` are the old per-scene maps, unused.)
  Phones broadcast each roll to `rooms/<id>/roll` and the table replays it big. The table does not
  claim a hero or write presence.
- AI narration: Cloudflare Worker `worker/narrator.js` deployed by hand at
  https://strip-dungeon-narrator.natekarasevich.workers.dev (secret `ANTHROPIC_API_KEY`, model
  claude-haiku-5-5, only accepts the github.io origin). The phone that commits new log lines posts
  them to the worker and stores the reply in `adv/narr`. Narration is decoration only; the engine
  decides outcomes. Menu toggle `S.ai`. Never send card text to the worker.
- Drinking option (Menu, per phone, `S.drinks`, off by default): a shot gives +3 HP or +1 mana, one
  per scene (`hero.dr`) and `DRINK_CAP` = 5 per game (`hero.drT`). In a fight it uses the bonus
  action. Keep it weaker than a 1-flame Recharge.
- How-to-play video: `media/how-to-play.mp4` (2:20 at 1.2x, captions + AI voiceover, built from real app
  footage). Offered once after the 18+ welcome (`S.vidAsked`) and in Menu → Watch how to play.
  The service worker skips `/media/` so the video streams instead of being cached.
- Deck rule: 1-flame cards are a shared pile anyone draws. 2- and 3-flame cards are personal: a card
  written by hero `w` can only be drawn for hero `1-w` (`draw(f,max,forHero)`, `okFor`). Recharges,
  forfeits and rewards pass the hero the card is for. One-phone mode asks who wrote each card.
- Enemies are distinct creatures from real mythology (no numbered duplicates): Redcap, Boggart,
  Knocker, Spriggan (fae band, `pack`); Doppelgänger, Eidolon (`psy`); Salamander, Ifrit, Undine
  (`breath`); Tsukumogami (`stick`); Fáfnir (`fire`, `boss`). Old keys (kobold, shade, mephit, mimic,
  wyrm) are aliases so saved games keep working. Scene 1 is The Redcap Bridge, scene 5 Fáfnir's Hoard.
- Spoken narrator: on reopening a game it reads a recap after the first tap (`recapLines`, 🔊 Read button replays it). `say()` queue reads scene intros, every step's prompt (incl. the first and rests),
  AI narration, and whose turn it is (announced after that action's narration arrives; `flushTurn`).
  Card text is never read aloud. Voice `storyteller` = Pluto at 0.9x + fireside narration style.
  Per-device `S.voice`: premium (worker `/speak` → Workers AI `@cf/deepgram/aura-2-en`, voice
  picked per device in Menu → Narrator voice, default `draco`; GET /speak streams and is edge-cached; needs a Workers AI binding named `AI` on the worker), device (speechSynthesis), off.
  Default: premium on the Table view and the Fighter's phone, off on the Cleric's phone in a room.
  Falls back to the device voice after two premium failures. Audio unlocks on the first tap.
