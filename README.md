<p align="center">
  <img src="resources/icon.png" width="128" height="128" alt="L4NT3RN" />
</p>

<h1 align="center">L4NT3RN</h1>

<p align="center">
  A modern, open-source client for <a href="https://www.play.net/dr/">DragonRealms</a>
</p>

<p align="center">
  <img src="https://img.shields.io/github/v/release/jackfperryjr/magiloom?style=flat-square&color=6467dc&label=latest" alt="Latest Release" />
  <img src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS%20%7C%20Linux%20%7C%20Web-6467dc?style=flat-square" alt="Platform" />
  <img src="https://img.shields.io/badge/built%20with-Electron%20%2B%20React-d07400?style=flat-square" alt="Built with Electron + React" />
</p>

<p align="center">
  <img src="resources/screenshot-game.png" alt="L4NT3RN's game window: story output, vitals bar, and Room, Map and Experience panels" width="860" />
</p>

---

## <img src="docs/loomy/loomy-4.png" alt="" height="30" align="top" /> Features

- **Live game data**: vitals, roundtime, spell prep, room, hands and active spells, all parsed from the game's XML stream as you play
- **Automapper**: a map that draws itself from the game's room IDs; click a room to walk there, import and export Genie maps
- **Panels**: room, map, experience, active spells, combat, conversation, inventory, wealth, wounds and more, each one resizable, collapsible and optional, with the layout saved per character
- **Experience tracking**: every skill's rank and learning state, ranks gained this session, TDPs and favors
- **Inventory manager**: worn, held and stowed items as a sortable table or cards, with nested containers
- **Wounds at a glance**: a body figure showing wounds and scars by location; empaths can switch it to their patient
- **Scripting**: a built-in engine for Genie and Wizard `.cmd` scripts, plus optional [Lich5](https://lichproject.org/)
- **Highlights, aliases and triggers**: Genie-style, with class toggles and Genie config import
- **Living atmosphere**: Elanthian day and night and weather over the game window, with optional ambient sound
- **Themes**: nine of them, each with a full palette for vitals, speech, warnings and the rest
- **Auto-update**: new releases download in the background and install when you're ready

---

## <img src="docs/loomy/loomy-2.png" alt="" height="30" align="top" /> Download

Grab the latest installer from the [Releases page](https://github.com/jackfperryjr/magiloom/releases/latest).

| Platform | File                                                             |
| -------- | ---------------------------------------------------------------- |
| Windows  | `L4NT3RN-Setup.exe`                                              |
| macOS    | `L4NT3RN-arm64.dmg` (Apple silicon) or `L4NT3RN-x64.dmg` (Intel) |
| Linux    | `L4NT3RN.AppImage`                                               |

> **Windows note:** You may see a SmartScreen prompt on first launch. Click **More info → Run anyway**. This is expected for apps without a paid code-signing certificate.

Then:

1. Launch L4NT3RN and sign in with your Simutronics account.
2. Pick your character.
3. Play. Panels fill in as game data arrives.

For a full walkthrough, see the **[Player Guide](GUIDE.md)**.

---

## <img src="docs/loomy/loomy-1.png" alt="" height="30" align="top" /> In the Browser

L4NT3RN also runs as a web app at **[l4nt3rn.app/play](https://l4nt3rn.app/play)**, on desktop and mobile browsers, and installs to a phone's home screen. **Web accounts are by invitation**: you can ask for one from the **Create account** form.

The desktop app talks to DragonRealms directly. A browser can't open that kind of connection (or run Lich), so the web app goes through the L4NT3RN server instead:

```mermaid
flowchart LR
    subgraph you["Your devices"]
        desktop["🖥️ Desktop app"]
        web["🌐 Web app<br/>(browser / phone)"]
    end

    server["☁️ L4NT3RN server<br/><i>always-on butler</i>"]
    vault[("🗄️ Storage vault<br/><i>never forgets</i>")]
    game["🐉 DragonRealms<br/>game servers"]
    friend["🌐 Another player"]

    desktop -->|connects directly| game
    web -->|connects through| server
    server -->|holds your connection<br/>+ runs Lich| game
    server <-->|settings · scripts · maps · messages| vault
    friend <-->|character-to-character<br/>messaging| server

    classDef device fill:#6467dc,stroke:#4a4dc0,color:#fff
    classDef cloud fill:#d07400,stroke:#a85c00,color:#fff
    classDef store fill:#2f855a,stroke:#22633f,color:#fff
    classDef gm fill:#444,stroke:#222,color:#fff
    class desktop,web,friend device
    class server cloud
    class vault store
    class game gm
```

- The server holds your connection to DragonRealms, and runs Lich if you use it. Your character stays connected when you close the tab or lock your phone.
- Your settings, scripts and maps are stored on the server, so every device you sign in on gets the same setup.
- Since the server knows who's online, players can message each other character-to-character, separate from in-game chat.

---

## <img src="docs/loomy/loomy-3.png" alt="" height="30" align="top" /> Lich Scripting

Lich is optional — L4NT3RN works as a standalone client without it.

1. Install Ruby and [Lich5](https://github.com/elanthia-online/lich-5) via the Ruby4Lich5 installer.
2. In L4NT3RN's **⚙ Settings**, set the **Lich path** to your `lich.rbw` (e.g. `C:\Ruby4Lich5\Lich5\lich.rbw`).
3. Log in normally — L4NT3RN handles authentication and launches Lich automatically.

Once connected with Lich active, `;commands` route through Lich's scripting engine.

In the browser, Lich runs on the L4NT3RN server instead, in its own sandbox per account. Your setup files and your own `.lic` scripts can be kept in a GitHub repo and synced in on every push (**Settings → Lich → GitHub sync**).

---

## <img src="docs/loomy/loomy-1.png" alt="" height="30" align="top" /> Wizard Scripting

L4NT3RN also has its own **built-in script engine** for classic `.cmd` scripts — the same format used by the Wizard and Genie front-ends. Unlike Lich, this needs no Ruby and no extra setup: it runs right inside the app and works on any connection, direct or through Lich.

1. In **⚙ Settings → Scripts**, point the **Scripts folder** at a directory of your `.cmd` files.
2. Open the **Scripts** panel from the sidebar to see, run, and stop them — or type a script by name in the command bar.

Scripts are triggered with a leading `.` (to keep them distinct from Lich's `;`):

- `.hunt` — run the `hunt.cmd` script
- `.hunt orc` — run it with an argument (available inside the script as `%1`)
- `.stop` / `.kill` — halt all running scripts

The engine aims for full **Genie compatibility**, so common commands like `put`, `echo`, `pause`, `match`/`matchwait`, `waitfor`, `goto`, `gosub`, variables, counters, and conditionals all work as you'd expect. You can even wire scripts into your [aliases and triggers](GUIDE.md) so they fire automatically.

---

## <img src="docs/loomy/loomy-4.png" alt="" height="30" align="top" /> Tech Stack

| Layer    | Technology                                                                                    |
| -------- | --------------------------------------------------------------------------------------------- |
| Shell    | [Electron](https://www.electronjs.org/) 45                                                    |
| UI       | [React](https://react.dev/) 18 + [Jotai](https://jotai.org/)                                  |
| Build    | [electron-vite](https://electron-vite.org/) + [electron-builder](https://www.electron.build/) |
| Protocol | Simutronics SGE / StormFront XML                                                              |

The README screenshot is the real app fed an invented game session: `npm run screenshots` regenerates it.

---

<p align="center">
  L4NT3RN is an unofficial community client &mdash; DragonRealms is a product of <a href="https://www.play.net">Simutronics Corp</a>.
</p>
