# FAD Fill-in

The **Furries After Dark** website, plus fill-in forms for Discord tickets.

Today a ticket goes like: member opens a ticket → staff ask for a link → hours later the member answers → staff ask for layers → next day a screenshot → staff ask for proof of login… With these forms the member answers **everything staff need in one go**, gets a code like `FAD-7KQ2XM`, and pastes it in their ticket. Staff get one complete message in their channel and approve it in one click.

It runs next to the existing ticket bot (it uses Discord's HTTP API only, no bot gateway), as a Pterodactyl server that updates itself from git.

## What's in it

- **New website**: home, FAQ, rules, forms, support us, privacy. Dark neon look in the logo's cyan / magenta / yellow. Works on phones.
- **Log in with Discord** (no passwords). Staff and leadership are recognised by their roles in the server.
- **Forms**, each asking up front for what staff keep asking for in tickets:
  - **Verified Artist / Seller**: platform, profile link, logged-in profile screenshot, at least 2 finished pieces, a screenshot with the layers panel showing, price list link.
  - **Join request / Entry check**: where they found the server, and *the inviter's username* if a friend invited them, age (18+ enforced), about, previous accounts, rules agreement.
  - **General support** and **Minecraft support** (username, edition, coordinates, time).
  - **Talk to the leadership team**: only leadership can see these, posted to a separate channel.
  - **Age verification**: a guide only. ID is never uploaded to the website; it stays in the private ticket.
- **Staff channel post**: every form lands in your staff channel through a webhook, with the answers and the pictures attached and a link to the full request. The post changes colour as its status changes.
- **Staff queue** on the site (`/staff`): filter, search by code / username / ID, Approve, Ask for more info, Deny, staff-only notes, Close/Reopen. Shows the account age too.
- **My requests** (`/me`): members see their status and staff messages, and can add more info and pictures when asked.
- **Optional bot token**: DMs members when staff respond, and gives the Verified Artist/Seller role automatically on approve.
- Pictures are checked (real PNG/JPG/WebP/GIF only), visible only to the sender and staff, and deleted 30 days after a request is finished.

## Run it inside Pterodactyl

1. **Import the egg.** *Admin → Nests →* pick or create a nest *→ Import Egg*, upload `egg/egg-fad-website.json`.
2. **Create the server** with the *FAD Website* egg. 256 MB RAM and 1 GB disk are plenty. Its port is the website's port.
3. **Make a Discord app** at <https://discord.com/developers/applications> (or use your existing bot's app):
   - *OAuth2*: copy the **Client ID**, reset and copy the **Client Secret**, and add the redirect `https://YOUR-SITE/auth/callback` (exactly your Public URL + `/auth/callback`).
4. **Make webhooks**: in a private staff channel, *Edit Channel → Integrations → Webhooks → New Webhook → Copy URL*. Do the same in a leadership-only channel.
5. **Fill in the Startup variables** (*Admin → Servers →* the server *→ Startup*): Public URL, server ID, client ID and secret, staff and leadership role IDs, both webhook URLs. (Turn on *Developer Mode* in Discord to right-click → *Copy ID*.)
6. **Optional**: bot token + Verified Artist role ID for DMs and automatic roles. The bot only needs to be in the server with *Manage Roles*, and its role must be above the artist role. Your existing bot's token works too: this site never connects to the gateway, so it won't interfere.
7. **Start the server**. The console tells you if a setting is missing.

For HTTPS on your domain, put Nginx, Caddy or a Cloudflare Tunnel in front of the port, then set `COOKIE_SECURE=true` and `TRUST_PROXY=true`.

### Your own text and logo

Updates replace everything that is in git, so put your own things in `data/` (never touched by updates):

- **Text** (FAQ, rules, support links, highlights): copy `content/site.json` to `data/site.json` and edit it in the Pterodactyl file manager. Changes show up on the next page load, no restart. `**bold**` and `[links](https://…)` work. *The rules in there are placeholders: replace them with the real ones.*
- **Logo**: upload the FAD logo as `data/branding/logo.png` (or `.webp` / `.svg`). It's used in the header, the home page and as the favicon.

### Updates

Same as the other eggs:

- On every start it pulls the latest version of its branch and reinstalls.
- While running it checks every 30 minutes (*Update check interval*) and restarts itself when there's a new version.
- If a new version fails to install, it rolls back and skips that version until a newer one is pushed.
- `data/` (submissions, pictures, your text and logo) is never touched. If someone edits tracked files by hand, updates pause instead of overwriting them.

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
| `src/forms.js` | Every form and question. Add or change questions here. |
| `src/views.js` | The pages. |
| `src/server.js` | Routes: forms, member pages, staff queue. |
| `src/discord.js` | Login, webhooks, optional DMs and roles. |
| `content/site.json` | Default site text (override in `data/site.json`). |
| `egg/`, `scripts/` | Pterodactyl egg, start loop, self-updater. |
