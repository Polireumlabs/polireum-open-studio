# Polireum Open Studio

A small, open-source (MIT) web app that runs on your own computer and creates
images, video and audio through the public Polireum API with **your own API key**.

- **The app is free.** Download it, read it, change it, share it.
- **Generation is paid.** Every image, video or audio job is charged in credits
  to the Polireum account that owns the API key you enter. You always see the
  price first and must approve it before anything is charged.

## Quick start

You need [Node.js](https://nodejs.org) 20 or newer. Nothing else is installed.

```
node server.mjs
```

Then open <http://localhost:4173> in your browser.

1. Paste your Polireum API key (create one in your Polireum dashboard under API keys).
2. Pick Image, Video or Audio, choose a model and write a prompt.
3. Press **Get price** (free). The exact cost in credits is shown.
4. Press **Approve and generate** to start the job. Only now can credits be spent.
5. Wait for the result, then open or save the file. Result links are kept by the
   provider for a limited time, so save what you want to keep.

To use another port: `PORT=5000 node server.mjs`.

## How it works

`server.mjs` serves the page from `public/` and forwards a short, fixed list of
requests to `https://polireum.dev/v1`:

| Local route | Polireum API | Charged? |
| --- | --- | --- |
| `GET /api/models` | `GET /v1/models` | No |
| `GET /api/account` | `GET /v1/account` | No |
| `POST /api/{image,video,audio}/quotes` | `POST /v1/{...}/quotes` | No |
| `POST /api/{image,video,audio}/jobs` | `POST /v1/{...}/jobs` | Yes, when the job succeeds |
| `GET /api/{image,video,audio}/jobs/<id>` | `GET /v1/{...}/jobs/<id>` | No |

A job is sent with the quote, your prompt, `max_spend_cents` equal to the quoted
price and a unique `Idempotency-Key`. If the answer is lost, **Retry same
request** re-sends the same key, so the API returns the same job instead of
starting a second one. Nothing is ever submitted or retried automatically.

## Your key and your privacy

- The key lives only in the memory of the open page. It is not written to disk,
  cookies or browser storage, and it is gone when you reload or close the tab.
- The local server passes the key to `https://polireum.dev` and nowhere else. It
  does not log requests, keys or prompts.
- The server listens on `127.0.0.1` only and refuses requests that do not come
  from its own page, so other sites and other computers cannot use it.
- There are no dependencies, analytics or third-party scripts.

## Limits

- Text prompts only: no reference photos and no video upscaling.
- Models marked "not open yet" in `GET /v1/models` cannot be selected.
- Your jobs list covers this session only; your account keeps the full history.

## Testing without spending

`POLIREUM_API_BASE` may point to a mock on your own machine
(`http://127.0.0.1:<port>/v1` or `http://localhost:<port>/v1`). Any other
address is refused, so the key can only ever go to polireum.dev or to localhost.

## License

MIT. See `LICENSE`.
