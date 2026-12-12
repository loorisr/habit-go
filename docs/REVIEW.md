# Revue de code — corrections et améliorations

Revue du 2026-12-11, sur le commit `f79342e`. `go vet` et `go test ./...` passent (avec un `frontend/dist` factice). Les tests frontend n'ont pas été lancés (`node_modules` absent).

> **Suivi (2026-12-12)** : toutes les corrections de la section 1 et de la section 2 sont intégrées, ainsi qu'une partie de la section 3. Chaque point porte son statut : ✅ fait, ⏳ pas fait.

Priorités : **[M]** moyen (bug visible ou faille exploitable), **[F]** faible (cas limite, confort).

---

## 1. Bugs

### ✅ 1.1 [M] Couleurs des cases fausses pour les habitudes négatives numériques et les objectifs hebdo/mensuels
`frontend/src/lib/habitIntensity.ts:14-17` et `:22`

- **Négatif numérique** : une case devient rouge dès que `value >= 1`, même sous la limite. Exemple : « max 3 cafés/jour », 2 cafés → `bg-red-300`. Le README (« rouge si `is_negative` dépassé ») et le plan (« vert si success ») disent l'inverse.
- **Objectif hebdo/mensuel** : la valeur d'un seul jour est comparée à l'objectif de toute la période. Exemple : « 35 km/semaine », 5 km un jour → ratio 0,14 → vert très pâle, alors que le rythme est tenu. Même chose en négatif : « max 7 verres/semaine », 2 verres un jour → rouge.
- **Négatif avec objectif 0** : `0.5` reste vert (`value < 1`) alors que l'objectif « zéro » est dépassé.

**Correctif :** comparer la valeur à un objectif journalier `goal_value / periodDays` (1, 7 ou 30). En négatif, rester vert tant que `value <= objectif journalier`, puis passer à l'orange ou au rouge selon le dépassement. Ajouter ces cas à `habitIntensity.test.ts`.

### ✅ 1.2 [M] Un double clic sur « Créer » crée l'habitude en double
`frontend/src/pages/HabitFormPage.tsx:34`, `:106`

Le bouton reste actif pendant l'appel API, donc chaque clic déclenche son propre `POST /api/habits`.

**Correctif :** ajouter un état `submitting` qui désactive le bouton et ignore les soumissions suivantes (comme dans `LoginPage`).

### ✅ 1.3 [M] Des requêtes simultanées contournent la limite de tentatives de connexion
`auth.go:120` (`allow`) et `auth.go:138` (`fail`)

`allow()` et `fail()` prennent le verrou chacun de leur côté. Si un attaquant envoie N requêtes en même temps, elles passent toutes `allow()` avant le premier `fail()`, donc on peut tester N mots de passe par fenêtre de 15 min au lieu de 5.

**Correctif (fait, avec la limite globale de 100 tentatives / 15 min) :** vérifier et compter la tentative en une seule opération sous le verrou (`reserve(ip) bool` incrémente avant la comparaison), puis appeler `reset(ip)` si le mot de passe est bon. On peut aussi ajouter une limite globale, toutes IP confondues, contre les attaques distribuées.

### ✅ 1.4 [M] Le serveur accepte des objectifs booléens incohérents (API et import CSV)
`internal/habit/validate.go:64`

Le formulaire impose `goal = 1` (positif) ou `0` (négatif) pour un booléen quotidien, mais le serveur ne vérifie rien. Par l'API ou par `POST /api/import/habits`, on peut donc :
- recréer une habitude négative booléenne quotidienne avec `goal_value = 1`. C'est exactement le cas que la migration A7 avait corrigé : un écart n'y compte jamais comme un échec ;
- créer un booléen positif impossible à réussir : 3 par jour, 10 par semaine, 40 par mois.

**Correctif :** dans `Fields.Validate()`, pour `type == "boolean"`, exiger `goal_value <= periodDays(goal_period)`. Pour un booléen quotidien, forcer la valeur (ou la refuser) : 1 en positif, 0 en négatif.

### ✅ 1.5 [F] `ReadTimeout` de 10 s coupe les imports CSV sur une connexion lente
`main.go:188`

`ReadTimeout` couvre la lecture du corps entier. Un fichier de 10 Mio envoyé depuis un mobile à 2 Mbit/s prend environ 40 s, et l'import échoue avec une erreur de lecture.

**Correctif (fait : `ReadHeaderTimeout` 10 s, `ReadTimeout` 30 s, 2 min pour les imports) :** utiliser `ReadHeaderTimeout: 10s` plus un délai par route. Par exemple, dans les handlers d'import, `http.NewResponseController(w).SetReadDeadline(time.Now().Add(2*time.Minute))`.

### ✅ 1.6 [F] Conteneur `read_only` sans répertoire temporaire inscriptible
`docker-compose.yml:22`, `internal/csv/handler.go:141`

L'image `scratch` n'a pas de `/tmp`, et `read_only: true` rend `/app` non inscriptible (seul `/app/data` est un volume).
- Quand un tri dépasse la mémoire, SQLite passe par des fichiers temporaires : `ExportEntries` fait `ORDER BY h.name, e.date` sans index. Avec quelques années de données, l'export peut échouer (`SQLITE_IOERR_GETTEMPPATH`).
- `ParseMultipartForm(10<<20)` écrit sur disque toute partie qui dépasse 10 Mio. Le navigateur bloque ces fichiers, mais un client `curl` reçoit « invalid multipart ».

**Correctif :** ajouter `tmpfs: [/tmp]` dans le compose (et créer `/tmp` dans l'étape `perms` du Dockerfile), et/ou passer `_pragma=temp_store(MEMORY)` dans la DSN.

### ✅ 1.7 [F] Libellés Aujourd'hui / Hier / J-2 calculés avec l'heure courante
`frontend/src/components/HabitTable.tsx:73`, `:130`

Les libellés comparent chaque date à `localDateStr()` et à `Date.now() - 86400000`, au lieu d'utiliser `dates`, qui suit `dayKey`.
- Le lendemain du passage à l'heure d'été, entre 0 h et 1 h, « Hier » et « J-2 » sont inversés.
- Juste après minuit, pendant 60 s au plus, en attendant `syncDay`, la première colonne s'affiche « Hier ». `isToday` (anneau vert) a le même problème.

**Correctif :** déduire le libellé de l'index dans `displayDates` (0 → today, 1 → yesterday, 2 → dayMinus2) et passer `isToday = index === 0` à `CellButton`.

### ✅ 1.8 [F] Les longueurs maximales sont comptées en octets
`internal/habit/validate.go:45-51`

`len()` compte les octets. Un nom de 60 caractères accentués ou avec emojis peut être refusé avec le message « max 100 ». Le formulaire n'a pas non plus de `maxLength`.

**Correctif :** utiliser `utf8.RuneCountInString`, et ajouter `maxLength={100}` / `{20}` sur les champs du formulaire.

### ✅ 1.9 [F] Toute erreur de contrainte SQL devient un 404 « habit not found »
`internal/entry/handler.go:155`

`strings.Contains(s, "constraint")` attrape toutes les contraintes, pas seulement la clé étrangère.

**Correctif :** ne tester que `FOREIGN KEY constraint failed`, ou vérifier l'existence de l'habitude avant l'upsert. Cette vérification permettrait aussi de refuser une valeur hors `{0,1}` pour une habitude booléenne.

### ✅ 1.10 [F] Import CSV : la recherche par nom est ambiguë
`internal/csv/handler.go:260`, `:445`

Rien n'empêche deux habitudes d'avoir le même nom. `WHERE name=? LIMIT 1` en choisit alors une au hasard, donc l'import peut mettre à jour la mauvaise habitude ou y rattacher les entrées.

**Correctif :** signaler une erreur sur la ligne quand plusieurs habitudes portent ce nom (`SELECT id … LIMIT 2`). On peut aussi imposer un nom unique, insensible à la casse, parmi les habitudes non archivées.

### ✅ 1.11 [F] Les erreurs SQL internes sont renvoyées au client
`internal/csv/handler.go:332`, `:348`, `:354`, `:414`, `:420`

`errs.add("line %d: %v", line, err)` et `"commit failed: "+err.Error()` exposent les messages SQLite.

**Correctif :** écrire l'erreur dans le journal et renvoyer un message générique (`line N: database error`).

### ✅ 1.12 [F] Le healthcheck ignore l'option `-port`
`main.go:34`

`-healthcheck` ne lit que la variable `PORT`. Si le serveur a été lancé avec `-port 3000` (comme dans `run.sh`), le healthcheck interroge le 8080.

**Correctif :** utiliser la même résolution du port (option, puis variable d'environnement, puis défaut) dans les deux cas.

### ✅ 1.13 [F] Export CSV : le lien de téléchargement est révoqué trop tôt
`frontend/src/api.ts:127`

`URL.revokeObjectURL` est appelé juste après `a.click()`. Certains navigateurs (Safari, Firefox mobile) n'ont alors pas encore commencé le téléchargement.

**Correctif :** `setTimeout(() => URL.revokeObjectURL(url), 1000)`.

### ✅ 1.14 [F, à vérifier] La touche Espace pourrait basculer une case deux fois
`frontend/src/components/HabitTable.tsx:174`

`keydown` sur Espace appelle `preventDefault()` puis `onToggle`. Selon les navigateurs (Firefox en particulier), le `click` natif du `<button>` au `keyup` peut quand même se déclencher, et la case bascule deux fois.

**Fait sans test manuel dans Firefox :** Entrée et Espace passent désormais par le clic natif. **À vérifier :** tester à la main dans Firefox. Si le bug se confirme, laisser le `click` natif gérer Entrée et Espace et ne garder dans `onKeyDown` que `+`, `-` et les flèches.

---

## 2. Documentation à corriger

- ✅ `README.md:76` : le README parle d'un « fetch unique wide 60j back / 30j fwd », mais `HabitPage.tsx:28` charge maintenant **toutes** les entrées (A6).
- ✅ `README.md:74` : le README mentionne `role=grid`, absent du code (des `<table>` avec `aria-label`).
- ✅ Versions de Node : le README demande 24+, la CI utilise 24 et le Dockerfile 26. Choisir une seule version. → Node 26 partout.
- ✅ `docs/plan_qwen_3.8flash.md` : brouillon de plan à supprimer ou à déplacer. → supprimé.
- ✅ `AdminPage` renvoie vers `docs/IMPORT_FORMAT.md`, qu'on ne peut pas ouvrir depuis l'interface. Il faudrait un lien vers le dépôt ou un résumé dans la page. → lien vers GitHub.

---

## 3. Améliorations

### Sécurité et exploitation
- ✅ **En-têtes de sécurité** : ajouter `Content-Security-Policy` (`default-src 'self'`), `Referrer-Policy: no-referrer`, et `Strict-Transport-Security` quand `isSecure`.
- ✅ **Fichiers statiques** : envoyer `Cache-Control: public, max-age=31536000, immutable` sur `/assets/*` (noms hachés par Vite). Aujourd'hui `http.FileServer` liste aussi le contenu de `/assets/` (`main.go:158`) : renvoyer un 404 pour les répertoires.
- ✅ **Journaux** (`main.go:229`) : ajouter le code de statut et la durée, et ne pas journaliser les assets statiques.
- ✅ **Healthcheck** : `/api/health` ne touche pas la base. Ajouter un `db.PingContext` avec un délai court, ou une route séparée `/api/ready`.
- ⏳ **Sauvegardes** : ajouter une option `-backup <fichier>` ou une route admin qui fait `VACUUM INTO` (copie cohérente même en WAL), et la documenter.
- ✅ **Migrations** : la colonne `unit` est ajoutée à chaque démarrage puis l'erreur est ignorée (`db.go:99`). Passer à une liste de migrations numérotées avec `PRAGMA user_version`, déjà utilisé pour A7.
- ⏳ **Session** : `/api/logout` efface le cookie mais le jeton reste valide à vie, tant que le mot de passe ne change pas. Pour un seul utilisateur c'est acceptable. On pourrait sinon ajouter une option `-rotate-secret` ou une date d'émission signée dans le jeton.
- ✅ **DSN** : `"file:" + dbPath` casse si le chemin contient `?` ou `#` (`db.go:26`).

### Fonctionnel
- ✅ **Changement de type** (question ouverte du plan §12) : passer de numérique à booléen garde des valeurs comme 5, affichées ✓. Le formulaire devrait au moins avertir quand l'habitude a des entrées. → avertissement affiché dès que le type passe de numérique à booléen.
- ⏳ **Nouvelles habitudes** : sur une fenêtre de 30 jours, une habitude créée il y a 3 jours est jugée sur 30. On peut réduire l'objectif au prorata de `created_at`, ou afficher « période incomplète ».
- ✅ **Calendrier** : on peut saisir des dates futures ; les désactiver, ainsi que les dates antérieures à la création si on le souhaite. → dates futures désactivées (pas les dates antérieures à la création).
- ✅ **Formulaire** :
  - après modification, revenir sur `/habits/:id` plutôt que sur `/` ;
  - désactiver le champ objectif quand il est imposé (booléen quotidien) ;
  - traduire les erreurs du serveur (« name too long » s'affiche tel quel en français) ;
  - le bouton « Annuler » (`nav(-1)`) sort de l'application si la page a été ouverte directement.
- ✅ **Admin** : afficher les erreurs d'import en liste repliable plutôt que jointes par `; ` (jusqu'à 100 erreurs sur une seule ligne).
- ⏳ **Séries et statistiques** : la série en cours, la meilleure série et le taux de réussite sur 30 ou 90 jours sont les indicateurs qu'on attend d'un suivi d'habitudes, et toutes les données sont déjà en base.
- ✅ **Nombres** : `formatNum` affiche `3.5` en français. Utiliser `toLocaleString(lang)`.

### Accessibilité
- ✅ Fenêtre d'édition (`HabitPage`) : mettre le focus sur le champ à l'ouverture, garder le focus dans la fenêtre, et le rendre au bouton du jour à la fermeture.
- ✅ Ajouter `aria-expanded` sur le bouton qui replie un groupe, et `aria-pressed` sur les boutons de langue.

### Performance (secondaire pour un seul utilisateur)
- ⏳ `List` lance deux `BulkGet`, l'un sur 30 jours pour la progression, l'autre sur `with_entries` jours. Une seule requête sur le plus grand des deux intervalles suffit.
- ⏳ `refreshSilent` recharge toute la liste après chaque clic. Le regrouper (environ 500 ms) après une série de clics.
- ⏳ `SetMaxOpenConns(1)` : un gros import bloque toutes les autres requêtes. Un second pool en lecture seule profiterait du WAL.

### CI et build
- ✅ `.github/workflows/docker.yml:65` : l'étape QEMU ne sert à rien, aucune instruction `RUN` ne s'exécute sur la plateforme cible (compilation croisée). La supprimer accélère le build.
- ✅ Permissions : `id-token: write` n'est pas utilisé, et le job `test` hérite de `packages: write`. Déclarer les permissions par job.
- ✅ `Dockerfile:16` : `golang:1-alpine` suit toujours la dernière version 1.x. Fixer `golang:1.27-alpine` pour des builds reproductibles.
- ✅/⏳ Ajouter `go test -race`, `staticcheck` ou `golangci-lint`, et ESLint côté frontend. → `go test -race` ajouté ; staticcheck / ESLint pas encore.
- ✅ Tests à ajouter : couleurs des négatifs numériques et des objectifs hebdo/mensuels (1.1), limiteur de connexion sous concurrence (1.3), validation des objectifs booléens (1.4). → ajoutés (et validation UTF-8, noms ambigus, DSN, entrées booléennes).
