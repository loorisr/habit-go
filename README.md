# Habit Tracker — habit-go

Mono-utilisateur, Go + SQLite (sans CGo) + React + PWA. Suivi d'habitudes avec table 3 derniers jours, calendrier heatmap, import/export CSV, archivage et i18n FR/EN.

![logo](frontend/public/logo.svg)

## Stack
- Backend: Go `net/http`, `modernc.org/sqlite` (pure Go), `go:embed` pour servir le frontend, `time.Time` en `2006-01-02`
- Frontend: Vite + React + TypeScript + React Router + Tailwind + `vite-plugin-pwa` (Workbox)
- DB: SQLite `data/habits.db` (WAL, `foreign_keys=ON`), deux tables `habits` / `entries` avec index `archived_at` et `UNIQUE(habit_id,date)`
- Logo: `frontend/public/logo.svg` (dégradé `#22c55e→#16a34a`, coche + pastille) décliné en `pwa-512x512.png` / `pwa-192x192.png` / `apple-touch-icon.png` via ImageMagick (fidélité gradient+shadow), `favicon-32.png`

## Prérequis
- Go 1.27+ (module `habit-go`, `GOTOOLCHAIN=auto`)
- Node 26+ / npm 10+ (Vite 8, Tailwind 4, TypeScript 7)

## Lancement rapide

```bash
# 1. Installer
make install

# 2. Dev (backend :8080 + frontend :5173 avec proxy /api)
make dev
#   => http://localhost:5173  (Vite)
#   => http://localhost:8080/api/health  (API)

# 3. Build prod (Vite -> frontend/dist puis binaire Go avec embed)
make build
# 4. Run prod binaire seul (sert le frontend intégré)
PORT=8080 DB_PATH=data/habits.db ./habit-go
#   => http://localhost:8080
```

Variables d'environnement:
- `PORT` (défaut `8080`)
- `DB_PATH` (défaut `data/habits.db`)
- `PASSWORD` / `APP_PASSWORD` / `HABIT_PASSWORD` (si défini, protège `/api/*`). Session = cookie HttpOnly `auth_token`, token dérivé en HMAC d'un secret stocké en base. Les scripts envoient `Authorization: Bearer <token>` (token renvoyé par `POST /api/login`). Changer le secret déconnecte toutes les sessions. Login limité à 5 tentatives par IP (comptées avant la vérification, donc aussi sous requêtes simultanées) et 100 toutes IP confondues, par fenêtre de 15 min.
- `TRUST_PROXY` (`true` seulement derrière un reverse proxy qui fixe `X-Forwarded-For` / `X-Forwarded-Proto` ; active aussi le cookie `Secure`)
- `CORS_ORIGINS` (origines autorisées en cross-origin, séparées par des virgules ; vide = même origine seulement)

> **Migration** : après cette version, les anciens tokens (`sha256(mot de passe)`) ne fonctionnent plus : reconnectez-vous. Une migration unique met `goal_value` à 0 pour les habitudes négatives booléennes quotidiennes (un écart est désormais un échec).

## API
Base `/api`:

| Méthode | Path | Description |
|---------|------|-------------|
| GET | /api/health | santé (ping SQLite, 503 si la base ne répond pas en 2 s) |
| GET | /api/habits?include_archived=&with_entries=3&today=YYYY-MM-DD | liste + `recent_entries` optimisé + `progress` rolling |
| POST | /api/habits | création |
| GET | /api/habits/:id?today=YYYY-MM-DD | détail + `progress` rolling |
| PUT | /api/habits/:id | update |
| POST | /api/habits/:id/archive | soft delete |
| POST | /api/habits/:id/restore | unarchive |
| DELETE | /api/habits/:id?hard=true | hard delete |
| GET | /api/habits/:id/entries?from=&to= | range calendrier |
| PUT | /api/habits/:id/entries/:date | upsert `{"value": number}` |
| DELETE | /api/habits/:id/entries/:date | clear |
| GET | /api/entries?from=&to=&habit_id= | bulk |
| POST | /api/login / /api/logout / /api/auth/status | auth |
| GET | /api/export/habits | habits.csv |
| GET | /api/export/entries | entries.csv |
| POST | /api/import/habits | multipart csv |
| POST | /api/import/entries | multipart csv |

Dates `YYYY-MM-DD` en locale navigateur (`localDateStr` DST-safe `12h`), stockées TEXT opaque. **`?today`** envoyé par le frontend (`localDateStr(new Date())`) évite divergence TZ serveur vs navigateur pour `with_entries` et `progress`. Frontend fallback `time.Now()` si param absent.

`goal_period` glissante: `daily`=1j, `weekly`=7j, `monthly`=30j. Cumul: `count(yes)` pour `boolean`, `sum` pour `numerical`. `is_negative`: succès si `value <= goal`. Couleur d'une case : la valeur du jour est comparée à l'objectif journalier `goal_value / jours de la période` (1, 7 ou 30). Négatif numérique : vert tant que `value <=` objectif journalier, orange au-delà, rouge au-delà de 1,5× (ou dès le premier écart si l'objectif est 0). Négatif booléen : un écart est rouge (orange si la période en tolère). Un booléen a au plus 1 par jour : le serveur refuse un objectif supérieur au nombre de jours de la période, et impose 1 (positif) ou 0 (négatif) en quotidien ; une entrée booléenne vaut 0 ou 1. `percentage = current/goal*100`, barre plafonnée à 100%. `goal_value = 0` n'est accepté que pour les habitudes négatives (zéro écart).

## Frontend

### Routes
- `/` MainPage: groupes alpha, habits alpha, colonnes Aujourd'hui/Hier/J-2, **cases remplies** via `getHabitIntensity()` (même `bg-green-500/300/200/100` gradué que Calendar, rouge si `is_negative` dépassé), `ring-2 ring-green-400` sur `today`, clic toggle/+1, appui long 500ms / clic droit / clavier `Enter/Space` (clic natif) + `+/-` / `ArrowUp/Down` (-1), une `<table>` par groupe avec `aria-label`, `aria-pressed` + `focus-visible:ring`, `aria-expanded` sur le repli de groupe, libellés Aujourd'hui/Hier/J-2 déduits de la position de colonne, **progression globale en 3 cartes** `Quotidienne (Daily)` / `Hebdomadaire (Weekly)` / `Mensuelle (Monthly)` (`successRate` + `avg %` + `cumul current/target`), état vide `opacity-60` + CTA `Créer`
- `/habits/new` & `/habits/:id/edit` HabitFormPage: datalist groupes, validation `name`/`goal_value>0`, objectif verrouillé pour un booléen quotidien, `maxLength`, bouton désactivé pendant l'envoi (pas de doublon au double clic), erreurs serveur traduites, retour sur `/habits/:id` après modification
- `/habits/:id` HabitPage: header + progression rolling (`100% (+X%)` + barre), Calendar heatmap (7 colonnes Lun→Dim, `border` + `hover`), modal édition (focus sur le champ, Tab piégé, focus rendu au jour), dates futures désactivées, chargement de **toutes** les entrées (A6) avec `cancelled` guard
- `/admin` AdminPage: **sélecteur langue** `FR/EN` (`localStorage app_lang` + `document.documentElement.lang`), Export `habits.csv`/`entries.csv` (`downloadCsv` blob), Import multipart 10MiB (délai de 2 min par import), `errors: string[]` affichées en liste repliable, lien vers `docs/IMPORT_FORMAT.md` sur GitHub, previews `details`
- `LoginPage` + `OfflineBanner` traduits

### i18n
`frontend/src/i18n.tsx` `LanguageProvider` (`fr` défaut, `en` alternative). Dictionnaires `fr`/`en` complets (`habit`, `today`, `admin`, `negativeHabit`…), `t(key)` fallback `fr` + warn `DEV` si manquant. `formatMonth(d, lang)` et `Calendar` `toLocaleDateString(lang==='en'?'en-US':'fr-FR')`. `habit.goal_period` et `habit.progress.period` traduits via `t(daily|weekly|monthly)`. `<html lang>` synchronisé.

### Intensité & progression
`frontend/src/lib/habitIntensity.ts` **helper partagé** `getHabitIntensity(habit,value)` + `formatProgressPct(p)` utilisé par `Calendar` et `HabitTable` (DRY). `MainPage`/`HabitTable`/`HabitPage` clamp `percentage` à `100% (+X%)` avec `title` valeur réelle.

### HabitTable
`HabitTable.tsx` : `Link block` + `mt-1.5` badge seul `current ≤/ target ✓/✗ • pct` (`bg-green-100`/`bg-red-100`), suppression ligne `goal_value / period` (ne garde que badge), `sortedGroups` `useMemo`, `CellButton` `getHabitIntensity` + `ring` today, colonne du nom sticky.

### PWA
`vite-plugin-pwa` `autoUpdate`, manifest `Habit Tracker` `short_name Habits`, `theme_color #22c55e`, icons `pwa-192/512` + `logo.svg` `any`, `includeAssets` `logo.svg`/`favicon-32.png`/`apple-touch-icon.png`, `NetworkFirst` `/api/*` 10s, `CacheFirst` assets 30j, banner offline `t('offline')`. `index.html` `theme-color`, `description`, `icon` `logo.svg` + `favicon-32.png` + `apple-touch-icon`.

### Perf
`HabitTable` `useMemo` groupes, `MainPage` `useEffect` `cancelled` guard (évite race `optimisticUpdate` + `refreshSilent`), `HabitPage` un seul `useEffect` qui charge toutes les entrées.

## CSV
- `habits.csv`: `id,name,group_name,type,goal_value,goal_period,is_negative,unit,archived_at,created_at` — upsert par `id` sinon `name`, refusé si le nom est ambigu (unit optionnel, ex: `km`, `L`, `pages`)
- `entries.csv`: `habit_id,habit_name,date,value` — résout `habit_id` ou lookup `habit_name` (erreur sur la ligne si plusieurs habitudes portent ce nom), upsert `UNIQUE(habit_id,date)`

## Scripts Make
```
make install  # npm install + go mod download
make dev      # go run + vite dev (concurrent)
make build    # frontend build (tsc -b && vite build) + go build -o habit-go (embed dist)
make run      # build puis ./habit-go
make test     # go test + go vet + vite build
make clean    # rm binaire + frontend/dist
make clean-data CONFIRM=1  # supprime la base (demande explicite, jamais dans clean)
make vet / fmt
```

## Tests
```bash
go test ./...      # handlers, import CSV, auth, migrations (SQLite temporaire)
go vet ./...
cd frontend && npm test   # Vitest (helpers de dates et d'intensité)
curl http://localhost:8080/api/health
curl "http://localhost:8080/api/habits?with_entries=3&today=$(date +%F)"
```

Checklist fonctionnelle (plan §10): booléen/numérique + positif/négatif + daily/weekly/monthly, toggle +1/-1 persistant (optimistic + revert), groupes triés, heatmap couleurs (is_negative inversé, boolean fix), édition goal, archive/restore, export/import roundtrip (`errors[]`), progression globale 3 périodes + badge unique, cases remplies, i18n FR/EN persistant, PWA `vite preview` Lighthouse >90, mobile 360px / desktop 1280px, a11y `gridcell` + clavier.

## Déploiement
Binaire unique `habit-go` (~16MB, pure Go) embarque `frontend/dist` via `embed.FS`. Pas de CGo, `data/` gitignoré. `frontend/dist` et le binaire ne sont plus versionnés : lancer `make frontend` (ou `make build`) avant `go build`. `make dev` crée un placeholder si `frontend/dist` manque.

## Docker
```bash
# Build & run avec Docker (multi-stage cache: go mod download + npm ci)
docker build -t habit-go .
# le conteneur tourne en uid 65532 : utiliser un volume nommé (ou chown le dossier hôte)
docker run -p 8080:8080 -v habit-data:/app/data -e PASSWORD=test habit-go

# ou avec compose (prod)
PASSWORD=test PORT=8080 docker compose up --build -d
# => http://localhost:8080
# logs
docker compose logs -f
docker compose down
```
Compose utilise le volume nommé `habit-data`, expose `8080`, lit `PASSWORD`/`PORT`/`DB_PATH`/`TRUST_PROXY`/`CORS_ORIGINS` depuis l'env. Healthcheck : `/app/habit-go -healthcheck` (interroge `/api/health` ; l'image est `scratch`, sans shell ni wget). `read_only: true` avec un `tmpfs` sur `/tmp` (tris SQLite et upload multipart ; SQLite garde aussi ses fichiers temporaires en mémoire, `temp_store=MEMORY`). Frontend builder `node:26-alpine` (`npm ci` → `npm run build`), Go builder `golang:1.27-alpine` avec compilation croisée (`GOOS`/`GOARCH` du `TARGETPLATFORM`, `CGO_ENABLED=0`), donc pas de QEMU (ni en local ni en CI). La CI ne pousse l'image qu'après les tests (`go vet`, `go test -race`, `npm test`, `typecheck`) ; seul le job de push a `packages: write`.

En-têtes : `Content-Security-Policy` (`default-src 'self'`), `Referrer-Policy: no-referrer`, `Strict-Transport-Security` en HTTPS, `X-Content-Type-Options`, `X-Frame-Options`. `/assets/*` (noms hachés par Vite) en `Cache-Control: immutable` 1 an ; pas de listing de répertoire. Journal : méthode, chemin, statut, durée (assets ignorés).
