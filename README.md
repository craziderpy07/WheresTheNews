# [Where's the News?](https://wheres-the-news.vercel.app/)

Where's the News? is a browser-based geography and news game inspired by games such as Wordle and GeoGuessr. Players are presented with news or historical events from around the world and must guess where each event occurred by selecting a location on an interactive map.

Each game consists of five stages. Players earn points based on how close their guess is to the correct location. The game combines news, history, and geography to create an entertaining and educational experience.

## Running Locally

To play without installing anything, open the [live game](https://wheres-the-news.vercel.app/). To run the app on your computer, you'll need [Node.js with npm](https://nodejs.org/), a copy of the repository, and a configured [Supabase](https://supabase.com/dashboard) development project. Python and Gemini are only needed to import new events.

### 1. Install the web app

Open a terminal in Visual Studio Code or your preferred editor. With [Git](https://git-scm.com/) installed, run these commands.

```bash
git clone https://github.com/craziderpy07/WheresTheNews.git
cd WheresTheNews
npm install
```

If you downloaded the [repository](https://github.com/craziderpy07/WheresTheNews) as a ZIP, extract it, open the folder containing `package.json`, and run `npm install` there. Run all remaining commands from that folder.

The install script copies the Cesium globe files into `public/cesium/`. The app sets the asset URL in `next.config.js` automatically.

### 2. Connect to Supabase

**Using an existing development database?** If the project already has the game tables, migrations, and event data, skip to [step 3](#3-configure-the-web-app).

**Starting with an empty database?** Get the base schema from the project team first. The three SQL files in `supabase/migrations/` do not create `profiles`. Restore those tables and their associated permissions before applying the migrations.

In the Supabase SQL Editor, run any unapplied files in this order.

| File | What it does |
| --- | --- |
| `supabase/migrations/003_game_events.sql` | Creates the table that stores game_events and a table that stores event_answers along with metadata such as location |
| `supabase/migrations/001_daily_challenges.sql` | Creates the table that stores each day's five event IDs. |
| `supabase/migrations/002_completed_game_sessions.sql` | Adds a unique session ID to the existing `completed_games` table so a game can only be saved once. |

A game needs **at least five active events** with dates and valid coordinates. Each `game_events.id` must match an `event_answers.event_id`. For the first test, try **Mixed**, which accepts any event date. If the tables are empty, [import events](#import-events-with-python-optional) before playing.

<details>
<summary>Check how many events are playable in each random mode</summary>

Run this read-only query in the Supabase SQL Editor. A count of five or more means the mode has enough eligible events.

```sql
with eligible as (
  select distinct e.id, e.event_date::date as event_day
  from public.game_events e
  join public.event_answers a on a.event_id = e.id
  where e.is_active and e.event_date is not null
    and a.latitude between -90 and 90
    and a.longitude between -180 and 180
)
select count(*) as mixed,
       count(*) filter (where event_day < date '2006-01-01') as historical,
       count(*) filter (where event_day between
         (now() at time zone 'UTC')::date - 30
         and (now() at time zone 'UTC')::date) as current_events
from eligible;
```

</details>

### 3. Populate Database

With python run:

```bash
python3 backfill_historical.py --start-date 0 (or earliest event you want) --end-date 2026 (or latest date you want)
```
This will populate you database with events scraped from wikipedia's current events page.

To run a daily pull of todays current events, add .env variables to github actions and add .github/workflows/daily-ingest.yml as a new workflow

### 4. Configure the web app

Create `.env.local` beside `package.json`. Copy the following four lines and replace each placeholder with a value from your Supabase project or the command below.

```dotenv
NEXT_PUBLIC_SUPABASE_URL=your_project_url
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_publishable_key
SUPABASE_SERVICE_ROLE_KEY=your_service_role_key
GAME_SESSION_SECRET=your_generated_secret
```

The browser client reads `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. If you copied the root `.env.example`, replace its `NEXT_PUBLIC_SUPABASE_ANON_KEY` entry with the publishable key entry above and add `GAME_SESSION_SECRET`.

Generate the session secret once and paste the output after `GAME_SESSION_SECRET=`. The server requires at least 32 characters. This command generates 64.

```bash
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Keep the service role key and session secret on the server. Never give them a `NEXT_PUBLIC_` prefix or commit `.env.local` or `scripts/.env` to Git.

### 5. Start the game

```bash
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) or the local URL printed in the terminal. Keep the terminal open while playing. Press **Ctrl+C** to stop the server. Run `npm run dev` again whenever you return or change `.env.local`.

To check the setup, start a Mixed game, place a pin, and submit a guess. You should see your score. To test saved results, sign in and finish all five stages. Check **History** for the result. Only **Daily Challenge** games count toward the daily leaderboard.

To test a production build locally, stop the development server and run both commands in order.

```bash
npm run build
npm start
```

### Troubleshooting

| Problem | What to check |
| --- | --- |
| The globe is blank | Run `node scripts/copy-cesium.mjs` from the project root and restart the server. Check that `public/cesium/Cesium.js` exists. |
| Login or game creation fails | Check the four entries in `.env.local`. Both Supabase keys must belong to the same project as the URL. Restart the server after editing the file. |
| A random game has too few events | Check `is_active`, the matching answer coordinates, and the date range for the selected [game mode](#game-modes). |
| Migration 002 reports that `completed_games` is missing | Restore the base schema before running migration 002. Migration 001 only creates `daily_challenges`. |

## Features

- Browser-based geography and news game
- Five stages per game
- Progress saves in the current browser after each confirmed guess and resumes at the next unfinished round when you return.
- Current and historical news events
- Interactive 3D world map
- Location-based guessing
- Distance-based scoring
- User accounts and authentication
- Player score and performance history
- Leaderboard
- AI-generated headlines
- Location clues removed from headlines and summaries
- Automated news collection

## Game Modes

| Mode | Eligible events for random games |
| --- | --- |
| Current Events | From 30 days ago through today, using UTC dates. |
| Historical | Before January 1, 2006. |
| Mixed (default) | Any date. |

The **Daily Challenge** is available under Current Events. Everyone gets the same five events in the same order for the day, based on Los Angeles time. The daily leaderboard counts each player's first saved result for that date.

## How to Play

1. Open the website.
2. Create an account, log in, or continue to the game.
3. Select a game mode.
4. Start the game.
5. Read the provided news or event information.
6. Place a pin on the map where you think the event occurred.
7. Submit your guess.
8. Receive a score based on the accuracy of your guess.
9. Continue until all five stages are completed.
10. View your final score. For a Daily Challenge, sign in to compare your result with other players on the leaderboard.

## Scoring

Each stage awards between **0 and 1,000 points** based on how close the player's guess is to the correct location.

A guess within 100 km earns the full 1,000 points. The maximum score across five stages is **5,000 points**.

## Technology Stack

### Front End

- **Next.js** – Web application framework
- **React.js** – Interactive user interface
- **HTML** – Website structure
- **CSS** – Website styling
- **CesiumJS** – Interactive 3D globe and map

### Back End

- **Next.js** – Server-side application functionality
- **Node.js** – Server-side logic and API endpoints
- **Supabase** – Authentication and database services
- **PostgreSQL** – Application data storage

### News and AI

- **Python** – Imports current and historical events and matches them to locations.
- **Wikipedia** – Provides event descriptions and source links.
- **Gemini** – Generates headlines and helps remove location clues.

## News and AI Processing

The importer looks for a city in the links associated with an event. It skips events without a suitable location, removes identifying place names from the clue, and uses Gemini to check for remaining clues. It saves the playable event in `game_events` and the location and sources in `event_answers`.

### Import events with Python (optional)

Skip this section if your database already has playable events. The import scripts use Wikipedia and Gemini to prepare clues and save event and location records to Supabase.

Create a Python 3 virtual environment from the project root. Use `python3` in place of `python` if needed.

```bash
python -m venv .venv
```

Activate it with `.\.venv\Scripts\Activate.ps1` in Windows PowerShell or `source .venv/bin/activate` on macOS or Linux. Then install the dependencies.

```bash
python -m pip install -r scripts/requirements.txt
```

Create `scripts/.env` with the values below. The Python scripts read `scripts/.env` and the root `.env`. They do not load the web app's `.env.local`.

```dotenv
SUPABASE_URL=your_development_project_url
SUPABASE_SECRET_KEY=your_supabase_secret_key
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=your_gemini_model_id
```

Preview today's import first. A dry run still calls Wikipedia and Gemini and can use API quota, but it skips database writes.

```bash
python scripts/main.py --dry-run
```

After checking the preview and confirming the destination is your development database, run the import to save accepted events.

```bash
python scripts/main.py
```

Use `--date YYYY-MM-DD` to select another day. Some events are rejected when a location cannot be identified. Import additional days until the desired mode has at least five eligible events. To preview a historical import, try `python scripts/backfill_historical.py year --start-year 2000 --end-year 2000 --dry-run`.

## Database

Supabase Auth manages accounts. The game uses these PostgreSQL tables.

| Table | Purpose |
| --- | --- |
| `profiles` | Usernames and account information for login and leaderboards. |
| `game_events` | Headlines, summaries, dates, categories, and active status. |
| `event_answers` | Correct locations, coordinates, and article sources. |
| `daily_challenges` | The ordered set of five events for each challenge date. |
| `completed_games` | Saved results for game history and the daily leaderboard. |

## Game Flow

```text
Home Page
    |
    +-- Create Account
    |
    +-- Login
    |
    +-- Play
          |
          v
   Select Game Mode
          |
          +-- Current
          +-- Historical
          +-- Mixed
          |
          v
      Start Game
          |
          v
   Display Event
     and Map
          |
          v
    Place a Pin
          |
          v
    Submit Guess
          |
          v
   Calculate Score
          |
          v
    Display Score
          |
          v
     Next Stage
          |
          v
  Complete 5 Stages
          |
          v
    Final Score
          |
          v
 Daily Leaderboard (daily games only)
```

## Application Architecture

```text
                  +--------------------+
                  |        User        |
                  |    Web Browser     |
                  +---------+----------+
                            |
                            v
                  +--------------------+
                  |     Front End      |
                  |                    |
                  | Next.js            |
                  | React.js           |
                  | HTML / CSS         |
                  | CesiumJS           |
                  +---------+----------+
                            |
                            v
                  +--------------------+
                  |      Back End      |
                  |                    |
                  | Next.js            |
                  | Node.js            |
                  | API Endpoints      |
                  | Game Logic         |
                  | Score Calculation  |
                  +---------+----------+
                            |
                            v
                  +--------------------+
                  |      Supabase      |
                  |     PostgreSQL     |
                  |                    |
                  | Users              |
                  | Events             |
                  | Answers            |
                  | Scores             |
                  | Leaderboard        |
                  +--------------------+


                 NEWS PROCESSING

                  +--------------------+
                  |     Wikipedia      |
                  +---------+----------+
                            |
                            v
                  +--------------------+
                  |   Python Scripts   |
                  +---------+----------+
                            |
                            v
                  +--------------------+
                  |      AI Model      |
                  |                    |
                  | Write headlines    |
                  | Check clues        |
                  | Remove Clues       |
                  +---------+----------+
                            |
                            v
                  +--------------------+
                  |      Supabase      |
                  |     PostgreSQL     |
                  +--------------------+
```

## Project Structure

Key files and folders for local setup are shown below. Create the local environment files on your own machine.

```text
WheresTheNews/
├── app/
│   └── api/
│       ├── auth/
│       ├── game/
│       └── modes/
├── components/
├── lib/
│   ├── gameRules.js
│   ├── gameServer.js
│   ├── gameSession.js
│   ├── supabaseAdmin.js
│   └── supabaseClient.js
├── public/
│   └── cesium/                     # Generated by npm install
├── scripts/
│   ├── .env                        # Local settings for imports
│   ├── backfill_historical.py
│   ├── copy-cesium.mjs
│   ├── main.py
│   └── requirements.txt
├── supabase/
│   └── migrations/
│       ├── 001_daily_challenges.sql
│       └── 002_completed_game_sessions.sql
├── .env.example
├── .env.local                      # Local settings for Next.js
├── next.config.js
├── package.json
└── README.md
```

## Project Goals

Where's the News? is designed to:

- Provide an entertaining way to learn about news and historical events
- Improve players' knowledge of world geography
- Introduce players to events from different parts of the world
- Challenge players to identify where events occurred
- Track player scores and performance
- Allow players to compare their results through a leaderboard
