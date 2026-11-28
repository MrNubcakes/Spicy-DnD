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
  client-side (PBKDF2 key from the passphrase); only `f`, `iv`, `ct`, `by`, `used` are stored.
  Heroes, `scene` and `pause` are plain. Local state keeps `room` {name,pass,me} and `local` (the
  one-phone game saved while in a room). Do not change the room id or key derivation: it would
  orphan existing rooms and their cards.
