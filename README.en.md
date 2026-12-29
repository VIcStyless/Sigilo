# Sigilo

[Español](README.md)

Real-life hide and seek, with your whole neighbourhood as the board. Some hide, others hunt, and every now and then the phone says where everyone is. Free, no ads and open source, for Android, iPhone and the browser.

<p>
  <img src="docs/img/inicio.webp" width="19%" alt="Front page: a chase around a park in 3D">
  <img src="docs/img/partida.webp" width="19%" alt="A match on the 3D map">
  <img src="docs/img/rayosx.webp" width="19%" alt="X-ray: a city of glass and rivals shown as skeletons">
  <img src="docs/img/repeticion.webp" width="19%" alt="Replay with a player's point of view">
  <img src="docs/img/personaje.webp" width="19%" alt="The character's wardrobe">
</p>

## Play

- **Browser:** [sigilo.fly.dev](https://sigilo.fly.dev). Keep the screen on: no browser gives GPS with the phone locked.
- **Android:** download [Sigilo.apk](https://github.com/VIcStyless/Sigilo/releases/latest/download/Sigilo.apk) and open it. Android 8 or later. It keeps working in your pocket.
- **iPhone:** it is not on the App Store. [Releases](https://github.com/VIcStyless/Sigilo/releases/latest) has an unsigned `Sigilo.ipa` that you can install with AltStore or Sideloadly and your own Apple account. iOS 16 or later.

You must be 14 or over. Play as a guest, with just a name and your year of birth, or sign in with an email and a password. The email is not stored, only a scrambled fingerprint that lets the server recognise it.

## What is in it

**22 modes**

| Mode | |
|---|---|
| Classic | Hide and seek with a whole city as the board |
| Infection | One is infected. Soon everyone will be |
| Cops and robbers | You get caught, but your friends can break you out |
| Freeze tag | Tagged means frozen, until someone thaws you |
| Capture the flag | Two teams, two flags, one line to cross |
| Assassins | Everyone has a target. You are someone's |
| Bomb tag | Pass it before it blows |
| Mr. X | He sees all of you. You only see him now and then |
| Sardines | Hide and seek in reverse: find them and squeeze in |
| Mystery | One of you is the murderer |
| Meteor shower | Nobody is after you. The sky is just falling |
| Hot and cold | No pings. Just temperature |
| Extraction | Steal the data and get out before they lock you in |
| Witness | The ping is not a dot: it is a photo of what you see |
| The mole | One of the hunters works for the other side |
| Escort | Take the VIP from stop to stop untouched |
| Gold rush | The map is full of coins. And thieves |
| King of the hill | The higher you are, the more you score |
| Operator | One sees the map. The rest only hear their voice |
| Red light | When it sounds, do not even breathe |
| Silence | Your phone is listening. Make noise and it gives you away |
| Free for all | Everyone hunts. Everyone runs |

**The match**

- A round zone or one you draw, which shrinks and moves. Almost everything can be set, and an assistant builds the match from a sentence.
- 30 perks: drone, decoys, mines, smoke, blackout, second life, X-ray that turns the city into glass…
- Several ways to catch: by distance, PIN, QR, bumping phones or with a photo. Whoever is caught can appeal.
- Real height: the barometer and GPS tell which floor everyone is on.
- Pings with a photo from the back camera, the front one or both, if each player agrees.
- Camera mode: rivals appear in 3D on the real street.
- Game rivals to practise on your own.

**Afterwards**

- 3D replay, with the points of view of those who chose to record, all at once or picking the best.
- A 3D character with 150 cosmetics, or yourself: the app scans your face or your whole body, and the photos never leave your phone.
- Match credits, and Cores that stay with you. You can give them away, use them for bribes and earn them with challenges. They cannot be bought with money.
- Chats with voice notes, photos, polls and replies. Communities with channels, roles, permissions and meetups.

## Why the GPS does not get lost

Almost every complaint about games like this one is about the same thing, so Sigilo was built around it:

- On Android and iPhone, a service of our own sends the position with the screen off, without relying on the web side of the app. If GPS goes quiet, it wakes it up again.
- With no coverage, it keeps the route and hands it over later, in order.
- The server filters out impossible jumps and notices when a phone is at rest, so nobody moves 100 metres while sitting on a bench.
- Every marker says how old it is and its margin of error. When in doubt, nobody is caught or out of the zone.
- The match lives on the server: if someone's app closes or the host leaves, it goes on.

All of this is tested with the game's simulator, which plays the 22 modes, and on a virtual Android and a virtual iPhone with the screen off, no coverage and the app force-closed (`e2e/`).

## Privacy and safety

- GPS only works during a match or when you press the locate button. Each phone only receives what its player may see.
- Routes, ping photos and recordings are deleted after 7 days.
- Private matches by code, direct messages only between friends, blocking, reports and an emergency button that stops the match.
- Your account is deleted right away from Settings. [Privacy policy](https://sigilo.fly.dev/privacy.html).

## Development

A TypeScript monorepo with [pnpm](https://pnpm.io). Needs Node 24.7 or later.

```sh
pnpm install
(cd apps/mobile && npm run models)   # models for the 3D scan, once
pnpm dev                             # server on :8787 and app on :5173
pnpm check                           # types and tests
```

| Folder | What it holds |
|---|---|
| `packages/core` | Rules, geometry, GPS filter, modes and protocol. No dependencies |
| `apps/server` | Server: Fastify, WebSocket and SQLite. It decides everything that happens in a match |
| `apps/mobile` | The app: React, MapLibre, three.js and Capacitor |
| `packages/tracker` | Each phone's own side, in Kotlin and Swift |
| `e2e` | End-to-end tests: browser, Android and iPhone |

- **Android:** `sh scripts/droid.sh` (JDK 21 and the Android SDK). The test build talks to the server on your computer: `adb reverse tcp:8787 tcp:8787`.
- **iPhone:** `sh scripts/apple.sh` (a Mac with Xcode 26).

Bugs and ideas go in [Issues](https://github.com/VIcStyless/Sigilo/issues). Report security problems in private, from the Security tab.

## Your own server

```sh
docker build -t sigilo .
docker run -p 8080:8080 -v sigilo:/data -e PUBLIC_URL=https://your-domain sigilo
```

There is also a `fly.toml` for [Fly.io](https://fly.io). The app looks for the server at the address in `apps/mobile/src/lib/net.ts`.

| Variable | What for |
|---|---|
| `PUBLIC_URL` | The server's address, for links |
| `GROQ_API_KEY` | Optional. A referee that answers questions, matches from a sentence, match stories and help sorting reports. Without it, everything works with built-in answers |
| `SMTP_USER`, `SMTP_PASS` | Optional. The account that sends a code to people who forget their password. With Gmail, `SMTP_PASS` is an [app password](https://support.google.com/accounts/answer/185833). Without them, people get back in with their recovery key |
| `SMTP_HOST`, `SMTP_PORT`, `MAIL_FROM` | Optional. Another mail server and sender. By default, `smtp.gmail.com`, `465` and the account itself |
| `MEDIA_MAX_MB` | Room for photos and recordings. When full, the oldest leave first |
| `ANDROID_CERTS` | Fingerprint of the certificate you sign your Android version with |
| `IP_HEADER` | With a proxy in front, the header where it writes the caller's address (`x-real-ip`, `x-forwarded-for`…). On Fly.io it is set by itself |

To become an administrator: `node server.js grant admin "Name#ABCD"` and restart.

## Licence

[AGPL-3.0](LICENSE), with a [permission for app stores](LICENSE-EXCEPTION.md). What comes from others is in [NOTICE.md](NOTICE.md).
