<div align="center">
  <img src="https://img.shields.io/badge/Next.js-black?style=for-the-badge&logo=next.js&logoColor=white" alt="Next.js" />
  <img src="https://img.shields.io/badge/SQLite-07405E?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Docker-2CA5E0?style=for-the-badge&logo=docker&logoColor=white" alt="Docker" />
</div>

<h1 align="center">Recommendarr</h1>

<p align="center">
  A self-hosted, AI-powered media recommendation engine that analyzes your watch history and automatically adds personalized movie and TV show recommendations directly to <b>Radarr</b> and <b>Sonarr</b>. 
</p>

## ✨ Features

- **Automated Discovery**: Analyzes your watch history from **Plex**, **Jellyfin**, or **Emby**.
- **Dual Recommendation Engines**: Uses both **TMDb** for related content and **OpenAI** (or compatible LLMs) for deep, personalized AI recommendations.
- **Direct Integration**: Adds approved media straight into Radarr and Sonarr—no Jellyseerr or Overseerr required.
- **Guided Setup Wizard**: A discovery-first, 5-step onboarding UI with a final review screen to connect all your services in minutes.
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

On your first visit, you will be greeted by the **Setup Wizard**, which will walk you through setting up your ecosystem in 5 easy steps:

1. **Media Server**: Connect Plex, Jellyfin, or Emby to allow Recommendarr to read your Watch History.
2. **Sonarr**: Connect your Sonarr instance for handling TV Series.
3. **Radarr**: Connect your Radarr instance for handling Movies.
4. **AI Recommender (Optional)**: Provide an OpenAI API key (or compatible local LLM URL) for context-aware, hyper-personalized recommendations.
5. **Review**: Confirm the discovered defaults and save the full stack before the first run.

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

## 🏗 Built With
- [Next.js](https://nextjs.org/) (App Router & Server Actions)
- [Better-SQLite3](https://github.com/WiseLibs/better-sqlite3) (Zero-config embedded DB)
- [Docker](https://www.docker.com/) (Standalone Next.js output)

## 🤝 Contribution
Contributions, issues, and feature requests are welcome! Feel free to check the [issues page](https://github.com/panic3564/recommendarr/issues).
