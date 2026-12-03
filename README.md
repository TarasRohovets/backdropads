<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/backdropads-logo-on-dark.svg">
    <img src="docs/brand/backdropads-logo-on-light.svg" alt="BackdropAds" width="380">
  </picture>
</h1>

<p align="center"><b>Turn your product into ads in minutes.</b> Open source, on your own AI keys.</p>

[![License: AGPL v3](https://img.shields.io/badge/license-AGPL--3.0-blue.svg)](LICENSE)
![Self-hosted](https://img.shields.io/badge/self--hosted-Docker-2496ED)
![Next.js](https://img.shields.io/badge/web-Next.js%2015-black)
![.NET](https://img.shields.io/badge/api-.NET%209-512BD4)

**Start from a photo, a link or a short description, pick an ad style, and get finished image and video ads.**
They come out sized for Instagram, Facebook, TikTok, YouTube, Pinterest and Google Display. Many products? Run
up to 10 photos in one go.

An ad style is a flow: a few steps written as plain sentences ("clean backdrop", then "add a headline"). Use a
ready-made one or write your own, pick the AI model, see what it will cost before it runs, and download the
results.

BackdropAds is open source and you host it yourself. You plug in your own Google or OpenAI key and pay them
directly: about $0.03 for an image with Nano Banana, about $0.70 for a 10-second video with Gemini Omni.
No subscription, no credits, no markup.

This repository is the whole app. One command starts it. There is no account to create.

![BackdropAds dashboard: describe the ad, pick a model, see the cost before you generate](docs/screenshots/dashboard.png)

## Features

- **Flows.** Chain steps written as plain sentences (clean backdrop, then headline, then format) into a
  pipeline that ends in images or videos. Start from one of the starter flows or from a blank one.
- **Create with AI.** Say what you need in one message ("3 images of my candle: cosy at home, as a gift, 20% off")
  and Claude builds the flow: one card per image, each with its own prompt. Check the plan and the estimated cost,
  pick the image or video model, then generate them all.
- **Edit several photos at once.** Add up to 6 product photos and say "edit these 3 photos: on marble, on a beach,
  in a living room". Each card edits its own photo; Claude looks at the photos to write the edits.
- **A chat inside every flow.** "Keep the 3 images, but add a cup of tea in each." Claude changes the cards in the
  context of that flow. Every change is a version (v1 is how it started), and any version can be restored.
- **Run on photos.** Pick up to 10 photos and the flow runs once for each, one after another. One flow, a whole
  set of ads.
- **Made for the platform.** Tell an output where the ad will run (Instagram, Facebook, TikTok, YouTube,
  Pinterest, Google Display) and which format (feed, story, reel, short, pin), and it comes out in that size.
- **Results in one place.** Every ad a flow has produced sits in a strip under the board, ready to open or
  download.
- **Share flows as files.** Export a flow and import it somewhere else. A file carries the steps and settings,
  never your photos.
- **Start from anything.** A prompt, a photo, several photos, or a link to a page. Refer to photos in the
  prompt: "put the serum from image 1 next to the cream from image 2".
- **Sized for every platform.** Pick the platform and placement (feed, story, reel, short, pin, display) and
  the ad comes out in the right shape.
- **Pick the model.** Nano Banana, Nano Banana Pro and GPT Image for images; Gemini Omni (the default) and Seedance
  for video. Each shows its estimated cost before you generate.
- **Photos in video.** Attach photos to a video and say in the prompt how to use them: as the person, the product,
  the scene or the first frame. They go to Gemini Omni and Seedance as reference images.
- **No silent swaps.** If the model you picked isn't responding, you're offered a working one. You choose.
- **Upload library.** Every photo, PDF and text file you upload stays available for the next ad. PDFs and text
  are read by Claude first, so only the relevant facts reach the image or video prompt.
- **Every image is an ad, and stays as it was made.** My Ads holds everything you generate. Each ad keeps the prompt
  and settings that made it. Change the prompt, or say "make the background darker" in the chat under the image,
  and you get a new ad that points back to the one it was made from.
- **Ad copy.** Pick an ad (or drop any image or video), choose where it runs (Instagram, TikTok, Facebook, LinkedIn,
  X, Pinterest, Shopify, Google Ads), and Claude writes the caption or ad text within that platform's limits, with
  hashtags if you want them. The copy is saved with the ad.
- **Analyze image.** Drop an image or a short video and Claude describes what is in it (subjects, setting, light,
  style, camera, text, and a timeline for videos) and writes a prompt that recreates the look. Use it in Create or as
  a card in a flow.
- **History.** Everything you made, in one table: images, videos, flow runs, prompts, analyses and copy.
- **Prompts.** Write a rough idea and "Improve with AI" rewrites it the way image and video models follow best. Or
  ask for a set ("I need 3 photos: x, y, z") written for the model you pick, then generate the whole set in a flow or
  use one prompt in Create. Save the prompts that work, and pick saved prompts or analyses straight from the flow
  chat. Pick Claude Sonnet, Opus or Fable for the writing.
- **Folders and versions.** Sort saved ads into folders (and folders inside folders), and label versions (v1, v2…)
  right on the ad card.
- **Brand kits and workspaces.** One workspace per brand, project or client, each with its own colors, voice and ads.
- **Know what you spend.** Usage and estimated cost for the last 7 and 30 days, per model.
- **Easy on a small machine.** AI jobs go through a queue (2 images and 1 video at a time by default), so a
  batch never starts everything at once.
- **Models that stay current.** Providers retire models all the time. A weekly check tells you when one is gone,
  and one button (**Update models**) moves every model to its provider's newest version.

| Every model shows its cost | A flow: steps in, ads out |
|---|---|
| ![Model picker with the estimated cost per image](docs/screenshots/models.png) | ![A three-step flow that ends in an image](docs/screenshots/flow.png) |

## What it costs

You pay the AI providers, nothing else. Estimates at list prices:

| | Model | Estimated cost |
|---|---|---|
| Image | Nano Banana 2.1 | $0.03 to $0.05 per image |
| Image | GPT Image 2.6 Flare | $0.05 to $0.21 per image |
| Image | Nano Banana Pro | $0.13 per image |
| Video | Gemini Omni 1.2 Flash | $0.07 to $0.10 per second |
| Video | Seedance 2.5 Flash | $0.15 per second (720p) |
| Video | Seedance 2.5 | $0.23 to $0.57 per second |
| Text | Analyze image / Ad copy (Claude Opus) | about $0.06 to $0.11 each |

The app shows the estimate for every model before you generate. Your provider's invoice is the truth.

## Quick start

You need [Docker](https://docs.docker.com/get-docker/) and one AI key (Google or OpenAI).

```bash
git clone https://github.com/TarasRohovets/backdropads.git
cd backdropads
cp .env.example .env        # paste your key(s) into .env
docker compose up -d
```

Open **http://localhost:3000** and start creating.

- **No key yet?** Set `AI_USE_MOCK=true` in `.env` to look around with placeholder results.
- **Another port?** Set `WEB_PORT` in `.env`.
- **Updating?** `git pull && docker compose up -d --build`. Your data stays in two Docker volumes (`db` and `media`).

## AI providers

Add the keys you have to `.env`. A provider without a key is skipped. **Settings → System** shows which are set.

| Provider | `.env` key | Powers |
|---|---|---|
| [Google Gemini API](https://aistudio.google.com/apikey) | `GOOGLE_API_KEY` | Nano Banana, Nano Banana Pro, Gemini Omni video |
| [OpenAI](https://platform.openai.com/api-keys) | `OPENAI_API_KEY` | GPT Image Flare, image edits |
| [Anthropic](https://platform.claude.com/settings/keys) | `ANTHROPIC_API_KEY` | Claude for text work: reading attached files, prompts, flow chat, Analyze image, Ad copy |
| [BytePlus ModelArk](https://console.byteplus.com/ark) | `SEEDANCE_API_KEY` | Seedance 2.5 and 2.5 Flash video (activate the models in the ModelArk console first) |

One key is enough to start. A Google key alone covers images and video. Add an Anthropic key if you attach
PDFs or text files: Claude reads them, and without the key they are not read.

## Keeping models current

AI providers ship new model versions every few weeks and switch old ones off. BackdropAds handles that in two steps:

- **A weekly check** asks each provider whether the models you use still exist and shows the result in
  **Settings → System**. It only reports.
- **Update models** (the button at the top of that page) asks OpenAI, Google and Anthropic for the newest version of
  every model and switches to it. It's free, takes a few seconds, and **Use built-in versions** undoes it.
  BytePlus has no model listing, so Seedance is updated with the app.

![Settings: the Update models button, usage and API key status](docs/screenshots/settings.png)

Model ids in the app name a family, not a version (`gpt-image-flare`, `nano-banana`). The version each one runs
is a setting in `api/appsettings.json`, and the button saves newer ones in the database on top of it.

## Security

BackdropAds has **no accounts and no sign-in**. Whoever can open the app can use it, and every ad they generate
is paid for with your AI keys.

- **Private by default.** It only answers on the computer it runs on (`BIND_ADDRESS=127.0.0.1`).
- **Trusted network?** Set `BIND_ADDRESS=0.0.0.0` in `.env` to reach it from other devices.
- **Not for the public internet as it is.** For remote access, put your own protection in front of port 3000:
  a VPN such as Tailscale or WireGuard, or a reverse proxy (Caddy, nginx) with a password and HTTPS.
- **Keys stay on the server.** They live in `.env`. They are never stored in the database or sent to the browser.
- **Only the web app is exposed.** The database and the API are not reachable from outside Docker.
- **Rate limits** (`RateLimits` in `api/appsettings.json`) cap how fast anything can spend your AI budget.

## How it's built

```
web/   Next.js app: the UI. Proxies /api and /media to the API, so the browser talks to one origin.
api/   .NET 9 API: generation pipeline, flows, uploads, settings. PostgreSQL via Dapper.
```

- **Database:** PostgreSQL. The schema is plain SQL in `api/migrations/`, applied on startup.
- **Files:** a folder on a Docker volume. Set `Azure__BlobConnectionString` and `Azure__ContainerName` on the
  API to use Azure Blob Storage instead.
- **Models:** `api/appsettings.json` holds the model versions and the order "Auto" tries them in.

## Development

Run the database in Docker and the two apps on your machine:

```bash
docker compose -f docker-compose.yml -f compose.dev.yml up -d db

cd api
export ConnectionStrings__PostgresConnection="Host=localhost;Database=backdropads;Username=backdropads;Password=backdropads"
export AI__Google__ApiKey=...          # or put settings in api/appsettings.Development.json (gitignored)
dotnet run                             # http://localhost:5210, Swagger at /swagger

cd web
npm install
npm run dev                            # http://localhost:3000
```

To change the schema, add the next file to `api/migrations/` (for example `002_add_x.sql`). Every file runs at
startup in name order, so each must be safe to run twice (`IF NOT EXISTS`).

## Contributing

Issues and pull requests are welcome. For anything larger than a fix, open an issue first so we can agree on
the approach.

By contributing you agree that your contribution is licensed under AGPL-3.0 and may also be included in
hosted editions of BackdropAds.

## License

[AGPL-3.0](LICENSE). Copyright (c) 2026 Taras Rohovets.

Use it, self-host it and change it freely. If you run a modified version as a service for other people, you
must publish your changes under the same license.
