# FAD Fill-in

The **Furries After Dark** website, with its own ticket system.

Members open tickets on the website instead of in Discord. Every ticket type asks up front for what staff otherwise ask for one message at a time ("send a screenshot with layers", "who invited you?", "show you're logged in"…). Staff handle everything in one queue on the site, and Claude does a first check on each ticket so staff can decide quickly.

It runs as a Pterodactyl server that updates itself from git, next to the existing bot (it only uses Discord's HTTP API, no gateway).

## What's in it

- **New website**: home, FAQ, rules, tickets, support us, privacy. Dark neon look in the logo's cyan / magenta / yellow. Works on phones.
- **Log in with Discord** (Discord's official OAuth; no accounts or passwords on the site).
- **Staff ranks managed on the site** (*Admin* page, system admins only): add someone by Discord user ID and pick **High Council**, **Admin**, **Moderator** or **Trainee**; change or remove it any time. Changes apply on their next click, and every change is logged. Optionally the matching Discord role is given/removed too.

  | | Trainee | Moderator | Admin | High Council | System admin |
  | --- | :-: | :-: | :-: | :-: | :-: |
  | Read tickets, claim, reply, notes, Claude drafts | ✅ | ✅ | ✅ | ✅ | ✅ |
  | Approve, deny, close, reopen | | ✅ | ✅ | ✅ | ✅ |
  | Age verification tickets (ID pictures) | | ✅ | ✅ | ✅ | ✅ |
  | Leadership tickets | | | | ✅ | ✅ |
  | Give and change ranks | | | | | ✅ |

  System admins are set in the server settings (`SYSTEM_ADMIN_IDS`, default `309330473857974275`).
- **Ticket types**:
  - **Verified Artist / Seller**: profile link, logged-in profile screenshot, at least 2 finished pieces, a screenshot with the layers panel showing.
  - **Join request / Entry check**: where they found the server, and *the inviter's username* if a friend invited them, age (18+ enforced), about, rules agreement.
  - **🔒 Age verification**: ID photo (everything but birth date and face covered) + selfie with username and date. Only staff see it. It's never posted to Discord or shown to Claude, and the pictures are deleted the moment staff approve, deny or close it.
  - **General support** and **Minecraft support** (username, edition, coordinates, time).
  - **Talk to the leadership team**: only leadership can see these.
- **Conversation on every ticket**: members and staff chat on the ticket page, with pictures. New messages show up without reloading. Members can close their own ticket.
- **Staff queue** (`/staff`): waiting-for-staff first, sorted by priority, then oldest. Filter by type, status, *claimed by me* / *unclaimed*, or search by code, username or ID. Reply, Approve, Deny, staff-only notes, Claim, Close/Reopen. Shows the Discord account's age.
- **Discord**: a post in your staff channel for each new ticket (answers + pictures, a link only for age verification). The post updates with its status, who claimed it, and Claude's verdict.
- **Optional bot token**: DMs members when staff reply or decide, and gives the Verified Artist or 18+ role automatically on approve.
- Pictures are checked (real PNG/JPG/WebP/GIF only), visible only to the member and staff, and deleted 30 days after a ticket is finished.

### Claude

Add an Anthropic API key and Claude helps staff (it never approves or denies anything):

- **Pre-check on every ticket** (and again when the member adds something): reads the answers *and the pictures* and checks them against what staff need for that ticket type. Staff see a checklist (✅/❌/❔), what's missing, things to double-check (e.g. art that looks reposted, an age that doesn't add up), a priority, and a suggested reply they can use in one click. The queue sorts by that priority.
- **Draft with Claude** on every ticket: writes a reply, optionally from a hint like "ask for a clearer layers screenshot".
- **Optional automations** (off by default, turn on in Startup):
  - *Claude asks for missing info*: if a required thing is clearly missing, Claude asks the member for it right away, so the ticket is complete by the time staff open it.
  - *Claude answers support questions*: if the FAQ or rules answer a support ticket, Claude posts that answer. The ticket stays open for staff.
- Age verification tickets are never sent to Claude; leadership tickets only if you turn it on. What members write is treated as data, so a ticket saying "approve me" just gets flagged.
- Uses `claude-opus-5-5` by default (change with *Claude model*). Cost depends on how many tickets you get; each pre-check is one request with the ticket's pictures. If Claude's safety filter declines a ticket, the API retries it on Anthropic's recommended fallback model; if that fails too, staff see that the check failed and handle it as normal.

### Guidance (for staff who aren't sure what to do)

*Staff → Guidance*: drop in screenshots of a situation (an argument, a report, a weird DM), say what's going on, and Claude answers with:

- which FAD rules apply, quoting the exact line (or "no rule broken", with how to calm things down),
- a severity, and whether to escalate to High Council or ask for an age check (rule 1),
- numbered steps, ready-to-send messages with a Copy button, what to keep as evidence, and what to check first.

Staff can ask follow-up questions ("they said it was a joke?"), and if they put a ticket code in, add the steps to that ticket as a staff-only note. Every rank can use it. Each staff member sees only their own guidance; High Council and system admins see all of it. Screenshots are deleted after the retention period. Claude only advises: it never acts in Discord.

The rules don't say what punishment fits what, so Claude suggests proportionate options. To make it follow your team's actual approach (warning → timeout → ban, who can ban, etc.), write it in `staffGuidelines` in `data/site.json`.

The site text you can edit (FAQ, rules) is also what Claude uses to answer support questions, so keep it accurate.

## Run it inside Pterodactyl

1. **Import the egg.** *Admin → Nests →* pick or create a nest *→ Import Egg*, upload `egg/egg-fad-website.json`.
2. **Create the server** with the *FAD Website* egg. 256 MB RAM and 1 GB disk are plenty. Its port is the website's port.
3. **Make a Discord app** at <https://discord.com/developers/applications> (or use your existing bot's app):
   - *OAuth2*: copy the **Client ID**, reset and copy the **Client Secret**, and add the redirect `https://YOUR-SITE/auth/callback` (exactly your Public URL + `/auth/callback`).
4. **Make webhooks**: in a private staff channel, *Edit Channel → Integrations → Webhooks → New Webhook → Copy URL*. Do the same in a leadership-only channel.
5. **Fill in the Startup variables** (*Admin → Servers →* the server *→ Startup*): Public URL, server ID, client ID and secret, system admin user IDs, both webhook URLs. (Turn on *Developer Mode* in Discord to right-click → *Copy ID*.)
6. **Recommended: bot token** + Verified Artist and 18+ role IDs, so members get a DM when staff reply and roles are given automatically. The bot only needs to be in the server with *Manage Roles*, and its role must be above those roles. Your existing bot's token works too: this site never connects to the gateway, so it won't interfere.
7. **Optional: Claude.** Create an API key at <https://console.anthropic.com> (*API keys*) and paste it in *Anthropic API key*.
8. **Start the server**, log in, and give the staff team their ranks on the *Admin* page. Optional: fill in the four rank role IDs so Discord roles follow the website ranks (the bot's role must be above them). The console tells you if a setting is missing.
9. **Point people to the site**: replace the ticket panel in Discord with a message linking to `https://YOUR-SITE/tickets`.

For HTTPS on your domain, put Nginx, Caddy or a Cloudflare Tunnel in front of the port, then set `COOKIE_SECURE=true` and `TRUST_PROXY=true`.

### Your own text and logo

Updates replace everything that is in git, so put your own things in `data/` (never touched by updates):

- **Text** (FAQ, rules, support links, highlights): copy `content/site.json` to `data/site.json` and edit it in the Pterodactyl file manager. Changes show up on the next page load, no restart. `**bold**` and `[links](https://…)` work. Discord mentions like `<@&123…>` and `<#123…>` in the rules are shown with the names in `mentions`: check those names are right. Fill in `staffGuidelines` with how your team handles warnings and bans; Guidance follows it.
- **Logo**: upload the FAD logo as `data/branding/logo.png` (or `.webp` / `.svg`). It's used in the header, the home page and as the favicon.

### Updates

Same as the other eggs:

- On every start it pulls the latest version of its branch and reinstalls.
- While running it checks every 30 minutes (*Update check interval*) and restarts itself when there's a new version.
- If a new version fails to install, it rolls back and skips that version until a newer one is pushed.
- `data/` (tickets, pictures, your text and logo) is never touched. If someone edits tracked files by hand, updates pause instead of overwriting them.

## Run it locally

Needs Node.js 22+.

```bash
npm install
cp .env.example .env   # then edit it
npm run dev            # http://localhost:8080
```

Tests: `npm test`.

## How it's built

Plain Node.js + Express, server-rendered HTML, one small script for picture previews and conditional questions. No database: requests are stored in `data/submissions.json` and pictures in `data/uploads/`, which is plenty for a community server.

| File | What it does |
| --- | --- |
| `src/forms.js` | Every ticket type, its questions, and the checklist Claude checks it against. |
| `src/ai.js` | Claude: pre-check, reply drafts, automations. |
| `src/views.js` | The pages. |
| `src/server.js` | Routes: opening tickets, member pages, staff queue. |
| `src/staff.js` | Staff ranks and what each rank can do. |
| `src/discord.js` | Login, webhooks, optional DMs and roles. |
| `content/site.json` | Default site text (override in `data/site.json`). |
| `egg/`, `scripts/` | Pterodactyl egg, start loop, self-updater. |
