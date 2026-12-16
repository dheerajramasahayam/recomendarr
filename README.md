<div align="center">
  <img src="https://img.shields.io/badge/Next.js-black?style=for-the-badge&logo=next.js&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/SQLite-07405E?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Docker-2CA5E0?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
</div>

<h1 align="center">Recommendarr</h1>

<p align="center">
  A self-hosted, AI-powered media recommendation engine that analyzes your watch history and automatically requests personalized movie and TV show recommendations through <b>Seerr</b> (Jellyseerr/Overseerr), which forwards them to <b>Radarr</b> and <b>Sonarr</b>. 
</p>

## ✨ Features

- **Automated Discovery**: Analyzes your watch history from **Plex**, **Jellyfin**, or **Emby**.
- **Dual Recommendation Engines**: Uses both **TMDb** for related content and **OpenAI**, **Ollama**, or any OpenAI-compatible LLM for deep, personalized AI recommendations.
- **Seerr Integration**: Approved recommendations are requested through Seerr (Jellyseerr/Overseerr), which routes them into Radarr and Sonarr using its own profiles and folders. Falls back to direct Sonarr/Radarr adds when Seerr isn't configured.
- **Guided Setup Wizard**: A discovery-first, 6-step onboarding UI with a final review screen to connect all your services in minutes.
- **UI-Driven Configuration**: No complex `.env` files to manage. Settings are editable from a beautiful web interface and persisted in a lightweight SQLite database.

---

## � App Preview

<p align="center">
  <img src="docs/recommendarr_demo_v3_0_1.webp" alt="Recommendarr Demo" width="100%">
</p>

<details>
<summary><b>Click to view more screenshots</b></summary>

<br/>

**Dashboard Overview**
<img src="docs/dashboard.png" alt="Dashboard" width="100%">

**Smart AI Recommendations**
<img src="docs/recommendations.png" alt="Recommendations" width="100%">

**Library Tracking**
<img src="docs/library.png" alt="Library" width="100%">

**Connection Testing & Settings**
<img src="docs/settings.png" alt="Settings" width="100%">

**Real-time System Logs**
<img src="docs/logs.png" alt="Logs" width="100%">

</details>

### 📺 Supported Media Servers

Recommendarr supports **Plex**, **Jellyfin**, and **Emby** out of the box. Choose your server during setup — the wizard dynamically adapts fields and instructions for each.

<table>
<tr>
<td align="center"><b>📺 Plex</b></td>
<td align="center"><b>🟣 Jellyfin</b></td>
<td align="center"><b>🟢 Emby</b></td>
</tr>
<tr>
<td><img src="docs/setup-plex.png" alt="Plex Setup" width="300"></td>
<td><img src="docs/setup-jellyfin.png" alt="Jellyfin Setup" width="300"></td>
<td><img src="docs/setup-emby.png" alt="Emby Setup" width="300"></td>
</tr>
</table>

---

## �🚀 Getting Started

Recommendarr is designed to be ridiculously easy to spin up, primarily via Docker. All configuration and API keys are handled entirely through the Web UI during the initial Setup Wizard.

### Option 1: Docker Compose (Recommended)

1. Create a `docker-compose.yml` file:
```yaml
services:
  recommendarr:
    image: ghcr.io/panic3564/recommendarr:latest
    container_name: recommendarr
    ports:
      - "3000:3000"
    volumes:
      - recommendarr-data:/app/data
    restart: unless-stopped

volumes:
  recommendarr-data:
```

2. Start the container:
```bash
docker-compose up -d
```

### Option 2: Docker CLI (`docker run`)

If you prefer to run the container directly without Compose:
```bash
docker run -d \
  --name recommendarr \
  -p 3000:3000 \
  -v recommendarr-data:/app/data \
  --restart unless-stopped \
  ghcr.io/panic3564/recommendarr:latest
```

### Option 3: Local Node.js Development
If you want to run from source or contribute to development:

1. Clone the repository:
```bash
git clone https://github.com/panic3564/recommendarr.git
cd recommendarr
```
2. Install dependencies:
```bash
npm install
```
3. Start the development server:
```bash
npm run dev
```

---

## ⚙️ Initial Setup Wizard

No matter which deployment method you choose, open your browser and navigate to:
**[http://localhost:3000](http://localhost:3000)**

On your first visit, you will be greeted by the **Setup Wizard**, which will walk you through setting up your ecosystem in 6 easy steps:

1. **Media Server**: Connect Plex, Jellyfin, or Emby to allow Recommendarr to read your Watch History.
2. **Sonarr**: Connect your Sonarr instance for handling TV Series.
3. **Radarr**: Connect your Radarr instance for handling Movies.
4. **Seerr**: Connect your Seerr (Jellyseerr/Overseerr) instance so recommendations are requested through it.
5. **AI Recommender (Optional)**: Provide an OpenAI API key, or point to a local LLM such as Ollama (e.g. model `qwen2.5:7b` at `http://localhost:11434/v1`, no API key needed — see [AI Providers](#-ai-providers-openai-ollama-and-other-local-llms)) for context-aware, hyper-personalized recommendations.
6. **Review**: Confirm the discovered defaults and save the full stack before the first run.

Once setup is complete, settings are permanently saved to the `recommendarr.db` SQLite database inside your Docker volume. 

*If you ever need to change API keys or URLs later, simply click on the **Settings** tab in the app.*

---

## 🔑 TMDb API Key (Required)

Recommendarr uses [TMDb](https://www.themoviedb.org/) for all movie/series metadata, posters, similar-title discovery, and keyword/creator search. A free TMDb API key is required — get one at [themoviedb.org/settings/api](https://www.themoviedb.org/settings/api) (free tier, read-only).

Provide the key in either of these ways:

1. **Web UI (recommended)**: Open **Settings → Media Server** and paste the key into the **TMDb API key** field, then click **Test connection** to verify it. Leave the field blank to keep the existing key.
2. **Environment variable**: Set `TMDB_API_KEY` on the container, e.g. in `docker-compose.yml`:
   ```yaml
   services:
     recommendarr:
       image: ghcr.io/panic3564/recommendarr:latest
       environment:
         - TMDB_API_KEY=your_tmdb_api_key_here
       # ...rest of your compose config
   ```

If both are set, the value saved in the Web UI takes precedence over the environment variable. Without a key, engine runs will log a warning and all TMDb-powered discovery will fail until one is configured.

---

## 🤖 AI Providers (OpenAI, Ollama, and other local LLMs)

The AI engine talks to any **OpenAI-compatible** `/v1/chat/completions` endpoint. Configure it under **Settings → AI** (or step 4 of the Setup Wizard):

| Field | OpenAI (cloud) | Ollama (local) |
|---|---|---|
| Provider URL | `https://api.openai.com/v1` | `http://localhost:11434/v1` |
| Model | `gpt-4o` | `qwen2.5:7b` |
| API key | Your OpenAI key | Leave empty — no key needed |

### Using Ollama locally

1. Install and start Ollama: [ollama.com](https://ollama.com)
2. Pull a model (this example uses **qwen2.5:7b** — check [ollama.com/library](https://ollama.com/library) for more, and run `ollama list` to see what you already have installed):
   ```bash
   ollama pull qwen2.5:7b
   ```
3. In Recommendarr, enable **AI recommendations** and set:
   - **Provider URL**: `http://localhost:11434/v1`
   - **Model**: `qwen2.5:7b`
   - **API key**: leave empty
4. Click **Test connection**, then save.

> **Running Recommendarr in Docker?** `localhost` inside the container is not your host. Use `http://host.docker.internal:11434/v1` as the Provider URL instead, and on Linux add `extra_hosts: ["host.docker.internal:host-gateway"]` to your compose service. Alternatively, put Ollama on the same Docker network and use its service name, e.g. `http://ollama:11434/v1`.

> **Model tips:** larger models give better JSON reasoning but need more RAM/VRAM and respond slower. `qwen2.5:7b` is a good starting point on modest hardware; try `qwen2.5:14b`, `llama3.1:8b`, or `mistral:7b` for different trade-offs. The model name you enter must exactly match a model pulled in Ollama (`ollama list`).

---

## 🏗 Built With
- [Next.js](https://nextjs.org/) (App Router & Server Actions)
- [Better-SQLite3](https://github.com/WiseLibs/better-sqlite3) (Zero-config embedded DB)
- [Docker](https://www.docker.com/) (Standalone Next.js output)

## 🤝 Contribution
Contributions, issues, and feature requests are welcome! Feel free to check the [issues page](https://github.com/panic3564/recommendarr/issues).
