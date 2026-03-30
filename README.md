# 2048 Arena

2048 Arena is a browser game with a global leaderboard, ready for local development and deployment on a single Ubuntu server.

## Features

- Classic 4x4 merge gameplay
- Global leaderboard backed by a server-side JSON store
- Player nickname persistence in the browser
- Session stats: score, moves, max tile, run time
- Lightweight Node.js server without runtime dependencies
- Docker, `systemd`, and `nginx` deployment examples

## Structure

- `index.html` - main page
- `js/` - gameplay logic and leaderboard integration
- `style/main.css` - production styles
- `server.js` - static server and leaderboard API
- `data/` - persistent leaderboard storage
- `config/` - deployment examples for Ubuntu

## Local Run

Requirements:

- Node.js 18+

Run:

```bash
npm start
```

Open [http://localhost:8080](http://localhost:8080).

For auto-reload during development:

```bash
npm run dev
```

## API

### `GET /api/leaderboard?limit=10`

Returns the top leaderboard entries.

### `POST /api/leaderboard`

Accepts JSON:

```json
{
  "name": "Atr",
  "score": 12288,
  "maxTile": 1024,
  "moves": 421,
  "durationMs": 287000
}
```

The server stores one best result per nickname, case-insensitive.

## Environment Variables

- `PORT` - server port, default `8080`
- `HOST` - bind host, default `0.0.0.0`
- `DATA_DIR` - directory for runtime data, default `./data`
- `LEADERBOARD_LIMIT` - default API response limit, default `10`
- `BASE_PATH` - optional base path, for example `/2048`

## Deployment

The repository already includes:

- `Dockerfile`
- `docker-compose.yml`
- `config/2048-arena.service`
- `config/nginx-2048.conf`

## License

See `LICENSE.txt`.
