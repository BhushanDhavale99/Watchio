<div align="center">

<img src="client/public/brand/watchio-w.png" alt="Watchio Logo" width="140" />

# Watchio

**Discover. Compare. Watch.**

A cinematic platform to discover movies and TV series, compare titles, organize your watchlist, and find your next favourite.

</div>

---

## 🎬 About

Watchio brings entertainment discovery and comparison into one place. Explore a wide collection of movies and TV series, compare your favourites, keep track of what you watch, and discover titles based on your activity.

Built with a modern web stack, Watchio combines an immersive interface with personalized features to make discovering what to watch easier.

## ✨ Features

| Feature | Experience |
|---|---|
| 🎬 **Explore the Cinematic World** | Discover trending, popular, and top-rated movies and TV series. |
| 🔎 **Find Your Next Favourite** | Search titles effortlessly and explore results using advanced filters. |
| 📚 **Your Personal Watchlist** | Organize your entertainment into Completed and Plan to Watch. |
| 🏆 **Your Top 3 Picks** | Showcase your three favourite titles in a ranked collection. |
| 👤 **Your Watchio Profile** | Manage your profile, avatar, and personal entertainment activity. |
| 🔐 **Your Personal Space** | Create an account and securely access your personalized Watchio experience. |

## ⚔️ Special Feature — Watchio Comparison Engine

Compare two movies, TV series, or seasons through detailed, confidence-adjusted scoring.

- **Multiple Modes:** Movie, TV Series, and Season comparisons.
- **Smart Scoring:** Evaluate titles across relevant factors.
- **Winner Reveal:** Discover the winner with an immersive animation.

<div align="center">

<img src="./docs/images/watchio-comparison.png" alt="Watchio Comparison Engine" width="100%" />

*The Watchio head-to-head comparison experience.*

</div>

## 🧠 Special Feature — Watchio Recommendations

Discover movies and TV series through a hybrid recommendation system that considers:

- **Content Similarity:** Finds titles with similar characteristics.
- **Viewing Activity:** Uses completed titles from your watchlist.
- **Co-Watch Patterns:** Identifies titles commonly enjoyed together.
- **Bayesian Scoring:** Improves recommendation reliability.

A smarter way to discover what to watch next.

## 🛠️ Tech Stack

| Category | Technologies |
|---|---|
| Frontend | React 19, Vite, JavaScript |
| Styling | Tailwind CSS 4 |
| UI Components | Radix UI, Lucide React |
| Animations | Motion |
| Backend | Node.js, Express 5 |
| Database | Supabase, PostgreSQL |
| Authentication | Supabase Auth |
| Content Data | TMDB API |
| Additional Ratings | OMDb API (optional) |

## 🏗️ Architecture

```mermaid
flowchart TD
    A[React Frontend] --> B[Express Backend]
    B --> C[TMDB API]
    B --> D[OMDb API]
    B --> E[Supabase]
    E --> F[PostgreSQL]
    E --> G[Supabase Auth]
    E --> H[Supabase Storage]
```

## 🚀 Getting Started

### Prerequisites

- Node.js 20 LTS or newer
- npm 10 or newer
- Supabase account
- TMDB API Read Access Token
- OMDb API key (optional)

### 1. Clone the repository

```bash
git clone https://github.com/BhushanDhavale99/Watchio.git
cd Watchio
```

### 2. Install dependencies

```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 3. Configure environment variables

Create a `.env` file in the project root using `.env.example` as a reference.

Configure the required credentials:

- Supabase URL and keys
- TMDB API Read Access Token
- OMDb API key (optional)

Also configure server settings such as `PORT`, `CLIENT_URL`, and `NODE_ENV` as required.

### 4. Set up Supabase

Apply the SQL migrations located in:

```text
supabase/migrations/
```

Configure Supabase Authentication and the avatar storage bucket as described in the deployment documentation.

### 5. Run Watchio

Start both the frontend and backend development servers:

```bash
npm run dev
```

Open the local frontend URL displayed in your terminal.

## 📁 Project Structure

```text
Watchio/
│
├── client/                 # React frontend
│   ├── public/             # Logo, icons and static assets
│   └── src/                # Pages, components and frontend logic
│
├── server/                 # Express backend
│   ├── routes/             # API routes
│   ├── services/           # Business logic and integrations
│   └── tests/              # Backend tests
│
├── supabase/
│   ├── migrations/         # Database migrations
│   └── rollbacks/          # Rollback SQL scripts
│
├── docs/
│   └── images/
│       └── watchio-comparison.png
│
├── .env.example            # Environment variable template
└── package.json
```

---

<div align="center">

**Watchio — Discover. Compare. Watch.**

</div>
