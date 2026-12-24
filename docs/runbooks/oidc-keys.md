# The player sign-in provider: secrets and key rotation

[ADR 0034](../adr/0034-classbeat-player-connection.md) §1 (issue #1056). classbeat is the OpenID
Connect provider for classbeat-player: one client, one exact redirect address, the authorization
code flow with PKCE. This page is the operator's checklist for its three secret files and for
rotating the ID token signing key. It never shows a secret value: every step writes into a file.

The provider is **off** in production until `compose.prod.player.yaml` is in `COMPOSE_FILE` and its
settings are in `.env` (section 1). The settings, and the variable each becomes in the container:

| In `.env` | In the container | Read by | What |
|---|---|---|---|
| `OIDC_PLAYER_CLIENT_ID` | `CLASSBEAT_OIDC_PLAYER_CLIENT_ID` | web, worker | the client id, a name you choose: 1 to 128 letters, digits, `.`, `_` or `-` |
| `OIDC_PLAYER_REDIRECT_URI` | `CLASSBEAT_OIDC_PLAYER_REDIRECT_URI` | web | the player's one redirect address, compared exactly |
| `PLAYER_BASE_URL` | `CLASSBEAT_PLAYER_BASE_URL` | worker | the player's origin, for the events (section 4) |

| Secret file | Mounted into |
|---|---|
| `oidc_client_secret_hash` | web |
| `oidc_pairwise_key` | web |
| `oidc_signing_keys` | web (signs the ID tokens) and the worker (signs the events) |

With neither of the first two settings every `/oidc` route answers 404. With one of them, or with a file
missing or malformed, web refuses to start.

**What `./check-prod-compose.sh` finds before `up`:** a half set of settings, a redirect address that is not
`https`, and a key file that is missing, empty, or of the wrong mode or group. **What it does not find:** a
key file with the wrong content (it never opens one), or a client id or address that is malformed in
another way. It then says that the sign-in is on, but `docker compose up -d --wait` ends with
`web ... is unhealthy` and the site is down. `docker compose logs --tail 50 web` names the file or the
setting, never a file's content (`docker compose logs worker` for `PLAYER_BASE_URL` and, with the events on,
for the signing keys). Then restore that file from the backup, or correct the setting, and run
`docker compose up -d --force-recreate --wait web worker`. To bring the site back first, empty the three
settings (section 1, "Switch it off again").

## 1. Switch it on

Both servers in one order: the secret is made here, handed over, both are restarted, and the events come
last. (classbeat) is this server, `/opt/classbeat`; (player) is the player's server and its runbook,
`docs/runbooks/backend-deploy.md` there, "Sign-in with classbeat". An installation without a player needs
none of this.

**1. (classbeat) Make the three secret files**, before the compose file that mounts them is switched on.
They have the group and mode of the others (group 10010, mode 640; [vps-deploy.md](vps-deploy.md)
section 5), which the folder and the `umask` give them.

**Did this server ever have these files?** Then do not make them here: restore them from the backup of the
secret files. A new pairwise key orphans every player account, and a new client secret stops signing in
until it is handed over again. The block makes only what is missing, so it can be run again after an
interruption; a file that is there is never replaced.

```bash
cd /opt/classbeat
keys() { docker run --rm -i --network none "$(docker compose config --format json | jq -r .services.web.image)" \
  python -m classbeat oidc keys "$@"; }                      # no network, no secret mounted, no database
[ -s secrets/oidc_client_secret_hash ] || ( umask 077
  S=$(head -c 32 /dev/urandom | base64 | tr '+/' '-_' | tr -d '=\n')      # 43 base64url characters
  printf '%s' "$S" > /dev/shm/player_client_secret                       # in memory: hand over in step 3, then delete
  umask 027; printf '%s' "$S" | sha256sum | cut -d' ' -f1 > secrets/oidc_client_secret_hash )
( umask 027
  [ -s secrets/oidc_pairwise_key ] || head -c 32 /dev/urandom | od -An -tx1 | tr -d ' \n' > secrets/oidc_pairwise_key
  [ -s secrets/oidc_signing_keys ] || keys add-next < /dev/null > secrets/oidc_signing_keys )
ls -ln secrets/oidc_*                                        # <your uid> 10010, -rw-r-----
```

- **The client secret:** classbeat keeps only its hash.
- **The pairwise key** (`sub` = HMAC over the client id and the user id) **never rotates**, and neither does
  the client id: a change of either gives every user a new `sub` and orphans every player account. Back up
  the file with the other secret files. If it is lost, every player account must be linked again.
- **The signing keys** (ES256, P-256): the set starts with one key, which signs at once. Section 2 rotates it.

**2. (classbeat) Register the player and restart.** In `.env` (nothing here is secret; the names have no
`CLASSBEAT_` prefix). The redirect address is the player's `PLAYER_SITE_ORIGIN` followed by
`/api/site/sign-in/classbeat/callback`. Leave `PLAYER_BASE_URL` out until step 5.

```
COMPOSE_FILE=compose.prod.yaml:compose.prod.player.yaml      # after your other overlays, compose.bridge.yaml still last
OIDC_PLAYER_CLIENT_ID=classbeat-player
OIDC_PLAYER_REDIRECT_URI=https://<the player's host>/api/site/sign-in/classbeat/callback
```

```bash
./check-prod-compose.sh && docker compose up -d --wait       # ends "... on, its events are off"
curl -s https://<classbeat's host>/.well-known/openid-configuration      # the issuer and the addresses
```

**3. (classbeat to player) Hand over**, over the channel you agreed: the issuer (`https://` +
`CLASSBEAT_DOMAIN`, no final `/`), the client id, and the secret in `/dev/shm/player_client_secret`. Then
`shred -u /dev/shm/player_client_secret`.

**4. (player) Set it there and restart**, with the player's runbook: the secret in its file, its seven
settings, its check against the addresses of step 2, a restart of its backend. Then sign in to the player
once.

**5. (classbeat) Switch the events on.** Add `PLAYER_BASE_URL=https://<the player's host>` to `.env` (the
player's `PLAYER_SITE_ORIGIN`; section 4 has the rules), then:

```bash
./check-prod-compose.sh && docker compose up -d --wait       # "the player's sign-in and its events are on"
docker compose logs --since 5m worker | grep -i refused      # nothing
```

Signing in works without step 5, but an account deleted here, or signed out everywhere, then stays as it
was in the player.

**Replace the client secret** (also when it was lost before step 3): delete
`secrets/oidc_client_secret_hash`, check that the other two files are there, and run the block of step 1
again, which makes that one alone. Then `docker compose up -d --wait --no-deps --force-recreate web` (the old secret stops working at once), and
steps 3 and 4. A secret file is read once, at the start of a service, and a running container can keep the
old file: always recreate the service, as here.

### Switch it off again

- **The events only:** empty `PLAYER_BASE_URL` in `.env`, then `docker compose up -d --wait`.
- **All of it:** empty `OIDC_PLAYER_CLIENT_ID`, `OIDC_PLAYER_REDIRECT_URI` and `PLAYER_BASE_URL`, then
  `./check-prod-compose.sh && docker compose up -d --wait`. Every `/oidc` route answers 404 and nobody can
  sign in to the player. **Leave `compose.prod.player.yaml` in `COMPOSE_FILE` and keep the files:** web needs
  `oidc_pairwise_key` for every account that ever signed in to the player, or it refuses to delete that
  account, to change its password or to end its sessions (section 4).
- **Take the file out of `COMPOSE_FILE`** (and the settings out of `.env`) only if nobody ever signed in to
  the player, so if this prints 0:
  ```bash
  docker compose exec -T db psql -U postgres -d classbeat -Atc \
    'SELECT count(*) FROM oidc_grants WHERE first_issued_at IS NOT NULL'
  ```

## 2. Rotating the signing key

`python -m classbeat oidc keys <step>` reads the key set on stdin and writes the new set on
stdout. It needs no database. A step that writes keys refuses when stdout is a terminal, so
always redirect it into a new file. `list` prints only ids, states and times.

The player caches the key set for 24 hours, so a new key is published **at least 24 hours and
5 minutes before it signs**, and a retired key stays published for 24 hours after its last
signature.

```bash
cd /opt/classbeat
keys() { docker run --rm -i --network none "$(docker compose config --format json | jq -r .services.web.image)" \
  python -m classbeat oidc keys "$@"; }
step() {   # step <name>: apply it to the live set, then swap the file in
  ( umask 027; keys "$1" < secrets/oidc_signing_keys > secrets/oidc_signing_keys.new ) &&
    mv secrets/oidc_signing_keys.new secrets/oidc_signing_keys
}
restart() { docker compose up -d --wait --no-deps --force-recreate web worker; }   # both read the file at their start
keys list < secrets/oidc_signing_keys
```

1. **Publish the next key:** `step add-next && restart`. `/oidc/jwks` now lists both keys;
   the current one still signs. There can be only one next key.
2. **Wait at least 24 hours and 5 minutes.** `promote` refuses earlier and says so.
3. **Promote:** `step promote && restart`. The next key signs, on web (ID tokens) and the worker (events);
   the old one is retired and stays published.
4. **After 24 more hours, retire:** `step retire && restart`. It drops every retired key
   whose 24 hours have passed (earlier, it keeps them and changes nothing).

If a step is refused, `secrets/oidc_signing_keys.new` is empty and the `mv` does not run; the
live file is unchanged. Delete the empty file.

**A leaked signing key:** do not rotate as above, which would publish the leaked key for another day.

1. (classbeat) Switch all of it off (section 1, "Switch it off again"), and see that
   `https://<classbeat's host>/oidc/jwks` answers 404.
2. (player) **Restart the player's backend now** (`docker compose restart backend` there). It holds
   classbeat's keys in memory, for up to 24 hours when it cannot fetch them, and until then it accepts what
   the leaked key signs. A restart while classbeat answers 404 drops them at once.
3. (classbeat) Make a new set, with `keys` from above and the leaked key's id from `keys list`. Run again, it
   changes nothing: it replaces only a set that still holds that id.

   ```bash
   LEAKED=<its id>
   if grep -qF "\"$LEAKED\"" secrets/oidc_signing_keys; then
     ( umask 027; keys add-next < /dev/null > secrets/oidc_signing_keys.new ) &&
       mv secrets/oidc_signing_keys.new secrets/oidc_signing_keys
   fi
   ```

   Then look: `keys list < secrets/oidc_signing_keys` must no longer show the leaked key's id. With a wrong or empty
   id the block changes nothing and says nothing, and step 4 would put the leaked key back in use.

4. (classbeat) Put the three settings back and run `./check-prod-compose.sh && docker compose up -d --wait`.
   If you are not sure that step 2 was done, wait 24 hours and 5 minutes first. The player fetches the new
   key by itself, within a few minutes.

**Nobody is signed out by this:** sessions that exist on classbeat or on the player go on. Events written less
than 7 days before are delivered after step 4.

## 3. A user's subject for the player's operator

`admin player-subject` runs as the owner role, which in production only the one-shot `migrate` service has.
So this one container of it, removed when the command ends, also gets the provider's settings and files:

```bash
cd /opt/classbeat
player_subject() {
  local n args=()
  for n in oidc_client_secret_hash oidc_pairwise_key oidc_signing_keys; do
    args+=(-v "$PWD/secrets/$n:/run/secrets/$n:ro")
  done
  while IFS= read -r n; do args+=(-e "$n"); done < <(docker compose config --format json \
    | jq -r '.services.web.environment | to_entries[] | select(.key | startswith("CLASSBEAT_OIDC_")) | "\(.key)=\(.value)"')
  docker compose run --rm --no-deps -T "${args[@]}" migrate python -m classbeat admin player-subject "$1"
}
player_subject <email>
```

(On the development stack: `docker compose --profile maint run --rm maint python -m classbeat admin
player-subject <email>`.) It needs the provider switched on. It prints the user's pairwise `sub` (player ADR 0010 §4) and writes one `admin_audit` row
(`player.subject`). It changes nothing else.

## 4. Player events (the worker)

ADR 0034 §2 (issue #1058). When a user deletes their account, or every session of theirs ends
(ADR 0003 §3), classbeat writes an event to the `player_events` outbox, but only for a user the
player ever signed in. The worker delivers it to the player as a signed OpenID Connect
back-channel logout token, POSTed to `<CLASSBEAT_PLAYER_BASE_URL>/api/classbeat/events`.

- **Off** while `PLAYER_BASE_URL` in `.env` (the worker's `CLASSBEAT_PLAYER_BASE_URL`) is empty. Events are
  still written and, after 7 days, marked failed; they then show under **Admin, Jobs, Undelivered player
  events** and are purged 30 days later.
- **On:** set `PLAYER_BASE_URL` in `.env` to the player's origin (section 1, step 5): `https`, a public
  DNS name, no user, path, query or fragment (an IP, `localhost`, `.local` and the like are
  refused). The worker then needs `OIDC_PLAYER_CLIENT_ID` (the token's `aud`) and the
  `oidc_signing_keys` file, and refuses to start without them. The web process never reaches the
  player.
- **Retries:** backoff from 30 seconds to 6 hours, at most 40 attempts and 7 days; every attempt
  signs a new token with the event's one `jti`, so the player sees one event.
- **After a key rotation step** (section 2), the worker is restarted too (`restart` there does both).
- **Writing events** needs `oidc_pairwise_key` on web: the user's delete, sessions ending, the
  operator's erase and disable in the admin area, and the CLI's revocations (`docker compose exec web
  python -m classbeat admin revoke` and the like) all run there. Without it, an account delete or a
  revocation for a user the player knows is refused rather than losing the event.

**An undelivered event.** A failed event means the player never heard of the change, and its
account stays as it was. For an `account_deleted`, the user row is already gone, so section 3
can no longer compute the subject. Use the list instead:

1. Open **Admin, Jobs, Undelivered player events**. Each row shows the event, the user's
   pairwise **subject** (`sub`), when it was written, when delivery gave up, the attempts and
   the last error category. Only failed events are listed, never a pending one and never the
   event's `jti`. Every opening of the list is an `admin_audit` row (`player.event.list`).
2. Look at the last error. `status_4xx` usually means the player refused the token: check the
   client id and the published keys with the player's operator. `network`, `timeout` and
   `status_5xx` mean the player could not be reached.
3. Send the player's operator the subject and the event, over the channel you agreed with them.
   For `account_deleted` they delete that account (player ADR 0010 §8, `admin account delete`);
   for `sessions_revoked` they end its sessions. Send nothing else: the subject identifies the
   account to the player and to no one else.
4. Nothing to clear here: the row is purged 30 days after delivery gave up.
