# Desktop Pet

Upload any PNG. It becomes a companion that lives above your other windows,
comes alive with subtle procedural animation, and gently helps you through the day.

Built for low cognitive load: no dashboard, no score, no guilt, no backlog.

---

## Requirements

- macOS 13 Ventura or later (Apple Silicon or Intel)
- Xcode Command Line Tools (`xcode-select --install`). There is no Xcode
  project: `build.sh` compiles with `swiftc` directly.
- A current Node.js, only to run the tests (v14 is too old). The app itself needs no Node.

## Run it

```bash
git clone https://github.com/Mobin1910/desktop-pet.git
cd desktop-pet
./build.sh && open "build/Desktop Pet.app"
```

`./build.sh --universal` builds for both arm64 and x86_64.

## Share it

```bash
./package.sh
```

Produces `dist/DesktopPet-<version>-universal.zip` — a universal build (Apple
Silicon **and** Intel) with setup instructions inside. Archived with `ditto`,
not `zip`, so the bundle and its signature survive the round trip.

There is no Apple Developer certificate here, so the app is ad-hoc signed and
the recipient has to clear the quarantine flag once:

```bash
xattr -cr "/Applications/Desktop Pet.app"
```

That is in the bundled README too. The proper fix is a paid Developer ID plus
notarisation, at which point the app opens with a double-click like any other.

About 1.5 MB on disk, most of it the bundled character image. ~70 MB resident while idle. No dependencies, no `node_modules`,
no account, no server — everything lives in a JSON file on your Mac.

## Test it

```bash
./test/run.sh
```

422 assertions across four suites: natural-language parsing, carry-forward rules,
the interruption governor, reminder backoff, payday/weekend edge cases, the
gravity body (fall time checked against √(2h/g), bounce damping, friction, wall
reflection, impact thresholds), PNG alpha-trimming against pixel-exact ground
truth, the two-window persistence rules, and a **tone test** that scans every
line the pet can say for guilt, blame or obligation and fails the build if any
appears.

---

## Technology choice

**Native Swift/AppKit shell + WKWebView renderer.** The reasoning:

| Requirement | Why this stack |
|---|---|
| Transparent, frameless, always-on-top | `NSPanel` at `.floating`, direct OS control |
| Lightweight while idle | ~1.5 MB / ~70 MB. Electron would be ~250 MB / ~300 MB for a pet that must be invisible-cost |
| Animation quality | The character renders in WKWebView — GPU-composited CSS transforms, same as Chromium |
| Global shortcuts | Carbon `RegisterEventHotKey` — **no Accessibility permission needed** |
| Tray, launch-at-login, sleep/wake, multi-monitor | First-class AppKit APIs |

The character and all UI are plain HTML/CSS/JS, so the renderer is portable to a
Tauri or Electron shell if Windows/Linux is ever needed. macOS-only today.

---

## Playing with it

| Gesture | What happens |
|---|---|
| **Click** | Pet it. Emoji reactions, happy hop. Repeat for escalating affection. Never a task prompt. |
| **Double-click** | Today's checklist |
| **Right-click** | A tray of random treats. It has opinions about them. |
| **Drag** | It dangles and swings behind your hand with spring physics |
| **Drop it** | It falls, bounces, lands. Over ~120 px it hurts; over ~340 px it *really* hurts, sulks, then forgives you |
| **Throw it sideways** | It arcs, lands, slides, and bounces off the wall |
| **Leave it alone** | It hops along the floor by itself every 30–70 s |
| **Ignore it for 2 min** | It slides off the bottom of the screen — and slides back the moment it has something to say |
| **Menu bar** | Talk to it now · Check in on today · Give it a treat · Add task · Pause · Settings |
| **⌘⌥P / ⌘⌥N / ⌘⌥T / ⌘⌥M** | Talk · Add task · Today · Pause reminders |

There is deliberately **no hunger, no decay, no streak and no meter**. Feeding and
petting are pure delight you can ignore forever without the pet being worse off.
A companion that can be neglected is a companion that can't generate guilt.

---

## Architecture

```
Sources/                    Swift shell — the OS citizen
  PetPanel.swift            transparent frameless non-activating panel
  PetController.swift       geometry, per-pixel click-through, drag, position memory
  UIWindowController.swift  onboarding + settings window
  Store.swift               JSON persistence, deep-merge, atomic writes + backup
  ScreenGeometry.swift      multi-monitor placement and recovery
  HotKeys.swift             Carbon global shortcuts (no permissions)
  StatusItemController.swift menu bar
  LaunchAtLogin.swift       SMAppService with LaunchAgent fallback
  Bridge.swift              JS ↔ Swift routing + petasset:// scheme
  Notifier.swift            native notifications, the fallback when hidden

Web/js/
  core/
    util.js                 shared helpers on one global namespace
    events.js               event bus between domain and animation
    store.js                renderer-side mirror of state, debounced writes
    time.js                 wall-clock derived, survives sleep/clock changes
  character/
    alphaBounds.js          trims transparent padding; pixel-exact, tested
    presets.js              every animation, transform-only
    engine.js               one rAF loop, one composited transform
    physics.js              spring/pendulum feel for drag and drop
    confetti.js             Friday/payday sprinkle
    world.js                floor, gravity, wandering, walls
  state/machine.js          explicit FSM, not scattered booleans
  domain/
    tasks.js                titles, days, carry-forward, anti-backlog
    interruptions.js        the "do not be annoying" governor
    reminders.js            windows, snooze, self-backoff
    conversation.js         local rule-based NLU behind a provider interface
    routine.js              morning / check-in / end-of-day / Friday / payday
    tones.js                every line the pet can say, per personality (data only)
    voice.js                which line, when: staging, rotation, naming
    pets.js                 the five most recently used characters
  pet/
    bubble.js               speech bubble, attached to the character
    dialogs.js              every conversation, and the tone rules
    play.js                 petting, treats, emoji, impact reactions
    app.js                  wiring, gestures, the single scheduling tick
  ui/
    main.js                 boots onboarding or settings, owns saving
    onboarding.js           six short first-run steps
    settings.js             every setting, bound to state in one place
    preview.js              miniature engine for the settings window

test/                       run.sh runs every suite
```

### It isn't permanent furniture

Two minutes untouched and the pet slides off the bottom of the screen. It slides
back on its own the moment it has something to say, and instantly when you ask
for it (⌘⌥P, or anything in the menu bar).

It will never leave mid-anything: not with a bubble open, not mid-conversation,
not while you're holding it, not mid-fall. A hide *you* asked for is remembered
differently from one the pet did to itself — the pet undoes its own, but respects
yours and falls back to a native notification instead. `Settings → Behaviour →
Slide away when ignored`; 0 keeps it on screen always.

### Personalities

`Settings → My Pet → Personality`. Same pet, same nudges, completely different
voice — reminders, acknowledgements, treat verdicts and the yelp when you drop it
all change with it.

| | |
|---|---|
| **Normal** | Warm, observant, a little cheeky. The default. |
| **Nirmala Tai** | Hinglish satire — your productivity is a matter of national revenue. Ships with her own face. |
| Sarcastic | Deadpan, unimpressed, weirdly fond of you. |
| Angry | Tiny creature, enormous rage, entirely on your side. |
| Gloomy | Theatrically melancholy. Fond of a sigh. |
| Chaotic | Extremely online, mildly foul-mouthed. |
| Zen | Calm, spare, unhurried. |
| Butler | Impeccably formal. |

### Nothing vanishes before you've read it

Everything the pet says stays up for **45 seconds** by default — one number in
`Settings → Check-ins → Keep messages on screen for`, applied to every
auto-dismissing bubble. Acknowledgements used to flash by in about two seconds,
which was fine for `"Nice."` and useless for a long line.

Because a message now lingers, a bubble with nothing to click is itself a dismiss
target: click it anywhere to send it away early.

### Reminders escalate, then let go

A nudge is not one line repeated. It has a stage, driven by the unanswered
streak the reminder engine already tracks:

| Stage | Reads like | Movement |
|---|---|---|
| First ask | `"Water?"` — short, usually no second line at all | gentle nod |
| Repeat | `"I think it's time we remembered water exists."` | the configured attention animation |
| Third | `"Okay, I'll leave you alone."` · *No guilt. Carry on.* | a shrug, then it retreats |

Each of the five reminder types has its own pools, so water and stretch never
share a sentence shape. The name appears in greetings, the sign-off, end of day,
Friday and payday — and about a quarter of reminders. Never on a short
acknowledgement, because `"Nice."` doesn't need your name.

**All copy lives in `Web/js/domain/tones.js`** — pure data, no logic, built to be
edited. `voice.js` holds every selection decision. The tones file header
documents each slot and the rules the tests enforce.

### It says why, not just what

Reminders name the reason they are firing: *"About an hour since your last one.
Time for some water?"* rather than *"Water check"*. The elapsed time is real —
derived from when you last actually did it, falling back to when we last asked,
then to when today's window opened, and admitting "a little while" when it
genuinely doesn't know.

Lines rotate and never repeat back to back. Every built-in line contains a
"please" or a question mark: it is an invitation, never an instruction. When
you've ignored something a few times the pet gets *quieter*, not pushier —
*"Water, whenever you get a chance. I've stopped counting."* All of it lives in
`domain/voice.js` and all of it is enforced by tests.

### Recent pets

Upload a PNG and it becomes the pet immediately; the last five you've used stay
in a small strip under `Settings → My Pet`. Clicking one switches instantly — no
restart — and touches nothing but the picture: tasks, reminders, schedules, your
name, tone and every other preference are left exactly as they were, enforced by
the fact that the settings window never writes the `tasks` key at all.

Re-uploading the same PNG is recognised by content hash and just moves that pet
back to the front instead of storing a second copy. Remove the active one and the
next most recent takes over.

### It lives on the floor

Gravity is on by default. The pet stands on the bottom of the usable screen area
(on top of the Dock, not behind it), hops along it now and then, and obeys a real
integrator: `G = 2200 px/s²`, restitution `0.34`, ground friction, wall bounce.

The division of labour matters. The renderer integrates the body and asks the
shell to move the window; **the shell clamps to the display**, so the floor and
the side walls are enforced in exactly one place and no physics bug can throw the
pet off screen or lose its remembered spot. At rest the body costs nothing — a
single timer waits for the next wander instead of a frame loop spinning on no
work. Turn it off in Settings → My Pet → Gravity.

### Four design decisions worth knowing

**1. Animation only ever touches transforms.** Position, rotation, scale, opacity
and small squash/stretch — never a filter, never a per-frame pixel operation.
That is what keeps any uploaded PNG looking like itself. Measured at default
"low" intensity: motion is confined to the character's own footprint and changes
0.2–0.4% of the stage per frame. Alive, not distracting.

**2. Each window writes only the state it owns.** The pet owns `tasks`,
`sessions`, `runtime`; the settings window owns `character`, `preferences`,
`wellbeing`, `onboarded`. Both send *patches* that the shell deep-merges.
Previously both sent full snapshots, so a stale flush from the pet could wipe a
character the user had just chosen — which is exactly what happened in testing.

**3. It keeps animating whether or not you touch it.** Idleness does not wind the
animation down — being alive is the point. (`Quieten when idle` is there if you
want the battery-saving behaviour.) Anything the pet opens and you ignore
retreats by itself after 2 minutes, so a panel never sits there waiting.

**4. Nothing interrupts without asking the governor.** Quiet hours, a minimum gap,
a hard hourly ceiling, snooze, skip, pause-for-an-hour, pause-for-today and
"I'm busy" are all enforced in one file. Ignore a reminder repeatedly and it asks
*less* often, then stands down for the day. If the pet is ever annoying,
`domain/interruptions.js` is the only place to look.

---

## Where your data lives

```
~/Library/Application Support/DesktopPet/
  state.json          tasks, reminders, preferences, history
  state.json.bak      last known-good copy, written before every save
  characters/<id>.png your character images
```

Replacing a character keeps the previous image until the new one is confirmed
loaded, and a missing image never costs you a task — the pet shows a placeholder
and offers to fix itself.

---

## Licence

MIT. See [LICENSE](LICENSE).
