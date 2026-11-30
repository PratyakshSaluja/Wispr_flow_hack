# Brik Voice

A voice-first operations dashboard for small Indian online brands: orders, courier deliveries, failed
deliveries, customer returns and exchanges, stock, cart conversion, WhatsApp campaigns and journeys. You speak; Brik answers in one line, opens the right screen
and applies the exact filters. Follow-ups ("only COD", "what about last week", "open the second one")
narrow the same list. English and Hinglish both work.

Built for the "India Runs on Voice" hackathon, Small business track.

All data is generated demo data for a made-up store ("Brik Demo Store"). There are no integrations, no
database and no login. The data is seeded, dated relative to today, and stable for the day.

## Run it

```sh
docker compose up --build
```

Open http://localhost:3000. No `.env` file or API key is needed.

## How to talk to it

**With Wispr Flow:** press `/` (or Cmd/Ctrl+K) to focus the command bar, hold your Flow shortcut, speak,
release. Flow types the words into the bar and Brik runs them automatically.

**With the browser mic:** click the mic button in the command bar (Chrome and Edge support it), speak,
and Brik runs the command when you stop. Replies are read aloud when you use the mic, or when "Speak
replies" is on.

You can always type instead and press Enter.

### Things to say

| English | Hinglish |
| --- | --- |
| Show failed deliveries from the last 7 days | Pichle 7 din ke failed deliveries dikhao |
| Only COD | Sirf COD |
| What about last week? | Pichle hafte ka kya? |
| COD parcels that failed twice | COD wale parcels jo do baar fail hue |
| Which city has the most returns? | Sabse zyada returns kis city se? |
| What's the RTO rate for COD this month? | Is mahine COD ka RTO rate batao |
| What is stuck? | Kaun se parcel atke hue hain? |
| Open the second one | Doosra wala kholo |
| Where is order 10234? | Order 10234 kahan hai? |
| Why did order 10234 come back? | Order 10234 wapas kyun aaya? |
| Mark these for reattempt | Inko reattempt ke liye mark karo |
| Add them to the call list | Inko call list mein daalo |
| Which products are running low? | Kaun sa stock khatam ho raha hai? |
| Best campaign by ROAS | Sabse achha campaign dikhao |
| Show return requests | Exchange wale dikhao |
| Why are people returning the rug? | Refund kitna pending hai? |
| Approve it / offer an exchange instead | Isko approve kar do |
| How is my cart converting? | Cart conversion kitna hai? |
| Where are people dropping off? | Abandoned cart dikhao |
| Win back customers who haven't ordered in 30 days with free shipping | Sabko Diwali offer bhejo |
| When a COD delivery fails, WhatsApp the customer | |
| How did we do today? | Aaj ka report batao |
| Remove Jaipur / clear filters / go back | Jaipur hatao / saaf karo / wapas jao |
| Export, dark mode, help | |

Say "help" or "what can I say" in the app for the full list.

## Optional AI fallback

Commands are understood by a deterministic rule parser that runs in the browser, with no network.
If the parser cannot understand something (heavy Hindi, Devanagari, a mis-heard word) and the server
has an Anthropic API key, the browser sends the text to the server's `/api/interpret` route, which asks
Claude to rewrite it into one short canonical English command. The rule parser then runs that command,
so the AI never touches the data directly.

Everything works without a key; the command bar shows "AI fallback: key not set". To turn it on:

```sh
cp .env.example .env    # then put your key in ANTHROPIC_API_KEY
docker compose up --build
```

`BRIK_AI_MODEL` optionally overrides the model (default `claude-opus-5-5`).

## Local development

Requires Node 22 or newer.

```sh
npm install
npm run dev        # Vite dev server on http://localhost:5173
npm start          # API server on :3000 (Vite proxies /api to it); optional in dev
npm test           # vitest
npm run build      # type-check and build to dist/
npm start          # after a build, serves dist/ and the API on http://localhost:3000
```

## Architecture

- `src/data.ts`: seeded demo data (about 600 orders over 45 days, products, campaigns) with
  courier-style AWBs and scan trails.
- `src/query.ts`: pure functions over that data: URL filters, list rows, summaries (RTO rate =
  returns / (delivered + returns)), grouping, inventory cover, reports and rupee formatting.
- `src/voice/`: the voice engine. `parse` turns an utterance (English or Hinglish) into a typed
  command; `execute` turns the command into a reply, a URL and an optional effect. Browser speech
  input/output lives here too.
- `src/returns/`, `src/cart/`: two self-contained modules (customer returns and exchanges, and analytics
  for the storefront cart). Each has its own seeded data derived from the orders, its own queries, and
  its own voice parser and runner that the engine routes to.
- `src/journeys/`, `src/broadcasts/`: WhatsApp journeys (event-triggered) and campaigns (one-off sends)
  built from a spoken sentence. Demo only: nothing is ever sent.
- `src/ui/`, `src/pages/`: the React app. Every filter lives in the URL, so voice only navigates and
  the screens read the URL.
- `server.mjs`: a plain Node `http` server that serves `dist/` (with SPA fallback) and two routes:
  `GET /api/health` and `POST /api/interpret`. The Anthropic SDK is loaded only when a key is set.
- `Dockerfile`: multi-stage build on `node:22-alpine`; the final image runs as a non-root user with
  only production dependencies, `server.mjs` and `dist/`.
