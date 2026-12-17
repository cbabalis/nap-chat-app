# Deploying Nap Chat on your own server

Nap Chat runs as two containers (`app` and `db`) on a Linux server you control, behind a Caddy you already run there:

- the code goes from your computer to a **Git repository** (private is best), and the server clones it;
- `./install.sh` sets everything up once (the settings, the Caddy site and its import line, the firewall rules, the containers) and checks the result;
- `git pull && ./run.sh` updates it;
- Caddy serves it from a file of its own, `/etc/caddy/child-monitor.caddy`, and handles HTTPS. The app listens only on the server itself (127.0.0.1) and the database is never published at all.

This app **keeps data about a child**, so it has a database, secrets in `.env`, photos, and nightly **encrypted backups**. How it is protected is in [SECURITY.md](SECURITY.md).

Names used in this guide are placeholders: `chat.example.com` is your site's address, `203.0.113.0/24` a network, `<repo-url>` the address of your clone and `~/nap-chat` the folder on the server. Use your own. (The internal name `child-monitor` — the Docker project, the firewall table and the Caddy file — predates the product name Nap Chat and stays.)

## The whole thing in short

**On your computer, once:**

```sh
age-keygen -o ~/nap-chat-backup-key.txt          # note the "Public key: age1..." line; keep the file private
git remote add origin <repo-url> && git push -u origin main
```

**On the server, once:**

```sh
sudo apt install -y age git curl openssl
git clone <repo-url> ~/nap-chat && cd ~/nap-chat
./install.sh                                      # asks 3 questions, then runs ./run.sh by itself
```

**On the server, every update:** `cd ~/nap-chat && git pull && ./run.sh`

**Files and secrets:** you edit no file by hand. `install.sh` writes `.env` (root-only, never in git) from your three answers and generates the two database passwords. The only secret you keep yourself is the **private age key** on your computer (and a read-only deploy key on the server, if the repository is private). Nothing else needs populating.

---

## 1. What you need

### On the server

- Docker 28 or later with the compose plugin (`docker compose version`);
- Caddy running as the `caddy` service with `/etc/caddy/Caddyfile`;
- `git`, `curl`, `openssl` (`sudo apt install git curl openssl` if one is missing);
- ports 80 and 443 open (Caddy's).

`install.sh` checks these and stops, changing nothing, if one is missing. It installs `nftables` itself (only the `nft` command) if it isn't there.

### `age`, for the backups

On the **server** (encrypts the backups): `sudo apt install age`.

On **your computer** (holds the key that can open them):

```sh
sudo apt install age            # or: brew install age
age-keygen -o ~/nap-chat-backup-key.txt
```

It prints `Public key: age1…`. That **public** key is what `install.sh` asks for. The file `~/nap-chat-backup-key.txt` is the **private** key: keep it on your computer and in a password manager, never on the server. Without it, backups cannot be opened — and anyone with it can open all of them.

### DNS

At your DNS provider, add an **A record** for the site's address, for example `chat.example.com`, pointing at the server's public IPv4 (an AAAA record for IPv6 is fine too). Caddy needs it to get the HTTPS certificate. Check from your computer:

```sh
dig +short chat.example.com       # should print the server's address
```

You can carry on while DNS spreads: `install.sh` warns if the record isn't there yet, and HTTPS starts working as soon as it is (run `./run.sh` again).

---

## 2. Get the code onto the server

Push the repository to a Git host you control (a **private** repository is best), then clone it on the server:

```sh
git clone <repo-url> ~/nap-chat
cd ~/nap-chat
```

Not pushed (`.gitignore`): `node_modules/`, `dist/`, `.env` and any `.env.*`. Check with `git ls-files` if you like.

### A private repository: a read-only deploy key

On the server, make a key just for this repository:

```sh
ssh-keygen -t ed25519 -N '' -C 'deploy: nap-chat' -f ~/.ssh/nap-chat-deploy
cat ~/.ssh/nap-chat-deploy.pub
```

On your Git host, add the public key as a **deploy key** with write access **off**. Then tell SSH to use it for this host, in `~/.ssh/config`:

```
Host git-nap-chat
    HostName <your git host>
    User git
    IdentityFile ~/.ssh/nap-chat-deploy
    IdentitiesOnly yes
```

and clone with `git clone git@git-nap-chat:<path-to-repo>.git ~/nap-chat`.

Keep the folder yours only: root builds and runs files from it, and `run.sh` refuses to go on if other users could change it, or if its path has unusual characters.

---

## 3. Install

```sh
./install.sh
```

It runs itself with `sudo`. The first time it asks three questions:

| Question         | Answer                                                                                                                                                                                         |
| ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web address      | The address from the DNS step, for example `chat.example.com`                                                                                                                                  |
| Who may open it? | A **private network** (for example `203.0.113.0/24`) while you are still setting up: everyone else gets "Not available from this network." Enter `-` later to open it to anyone with the link. |
| Public age key   | The `age1…` key from step 1 (`-` = no backups yet; not recommended)                                                                                                                            |

The answers go into `.env` (root's only, mode 600, never in git) together with a free port on 127.0.0.1 (from 6000) and two database passwords it generates. Later runs don't ask again. Without a terminal: `DOMAIN=chat.example.com ALLOW_FROM=203.0.113.0/24 AGE_RECIPIENT=age1… ./install.sh`.

Then it runs `./run.sh`, which stops at the first problem with a message saying what to do:

1. checks the folder is only changeable by you and root;
2. **adds the site to Caddy**: writes `/etc/caddy/child-monitor.caddy` and, the first time, adds `import /etc/caddy/child-monitor.caddy` at the end of `/etc/caddy/Caddyfile` (after saving `Caddyfile.before-child-monitor`); `caddy validate` checks your whole config and everything is put back if Caddy refuses it;
3. **loads the firewall rules** (`deploy/firewall.nft`, table `inet child_monitor`) and a boot service for them;
4. builds the image, starts `db` and `app` (they restart by themselves after a crash or reboot);
5. **proves confinement from inside the app container**: it must reach the database and, outside, only HTTPS on public addresses (for reminders; not the server, not DNS or any other port). If not, the container is **deleted**;
6. schedules the **nightly encrypted backup**;
7. checks `https://<your address>/api/health` the way a visitor reaches it;
8. prints a one-time **"create your own family" link** (valid 7 days) as long as nobody has an account yet.

It ends with `✓ Up: https://<your address>`. Open the printed link on your phone.

### Check it yourself

```sh
cd ~/nap-chat
sudo docker compose ps                   # app and db: "Up … (healthy)"
sudo docker compose logs --tail 20 app
curl -sI https://chat.example.com/ | grep -i -E "content-security|referrer|strict-transport"
sudo systemctl start child-monitor-backup && ls -l /var/backups/child-monitor   # a .dump.age and a .tar.age
sudo nft delete table inet child_monitor && ./run.sh                              # must refuse and delete the app container; run ./run.sh again afterwards
```

---

## 4. Updating

Commit and push from your computer. On the server:

```sh
cd ~/nap-chat && git pull && ./run.sh
```

New database migrations run by themselves when the app starts. Logging data is saved on the phones first and synced afterwards, so a restart of a few seconds loses nothing. Go back to a previous version with `git checkout <commit> && ./run.sh`.

### Change the answers

`./install.sh --reconfigure` — your earlier answers are the defaults (Enter keeps one, `-` empties it). Emptying "Who may open it?" opens the site to everyone with the link: do that only when you are ready. Passwords are never regenerated.

---

## 5. What gets installed

|                       |                                                                                                                    |
| --------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Folder                | the clone, for example `~/nap-chat`                                                                                |
| Port                  | a free one on 127.0.0.1, from 6000 (`APP_PORT` in `.env`)                                                          |
| Container user        | uid 10005 for `app`; `db` runs as postgres inside its own container                                                |
| Caddy file            | `/etc/caddy/child-monitor.caddy`, imported by your Caddyfile                                                       |
| Docker network bridge | `br-childmon`                                                                                                      |
| Firewall table        | `inet child_monitor`                                                                                               |
| Data                  | volume `child-monitor_db-data`, photos in `/var/lib/child-monitor/photos`, backups in `/var/backups/child-monitor` |

The containers' firewall rules are strict, with one opening: the app and db may talk to each other and answer Caddy, and may open HTTPS (TCP 443) connections to public addresses, which reminders need (Web Push). Nothing else: not the server, not private addresses, not any other port.

---

## 6. Backups

`child-monitor-backup.timer` runs `deploy/backup.sh` nightly (about 03:15): an encrypted `pg_dump` (`db-*.dump.age`) and an encrypted tar of the photos (`photos-*.tar.age`) in `/var/backups/child-monitor`, 30 of each kept. Set `BACKUP_RCLONE_REMOTE` in `.env` to copy them off the server too (needs `rclone` there). A backup on the same disk does not survive losing the server: copy them away.

### Restore drill (do it before real use)

On your computer, which has the private key and Docker:

```sh
scp <server>:/var/backups/child-monitor/db-<stamp>.dump.age .
age -d -i ~/nap-chat-backup-key.txt db-<stamp>.dump.age > db.dump
docker run -d --name scratch-pg -e POSTGRES_PASSWORD=<throwaway> -p 127.0.0.1:55432:5432 postgres:17-alpine
sleep 5
docker exec -i scratch-pg pg_restore -U postgres --create -d postgres < db.dump
docker exec scratch-pg psql -U postgres -d child_monitor -c "select count(*) from entries"
docker rm -f scratch-pg
```

---

## 7. Everyday commands

From the clone on the server:

```sh
sudo docker compose logs -f app          # what the server says
sudo docker compose ps                   # running and healthy?
sudo docker compose restart app
sudo docker compose exec app node dist/server.js new-family-link   # another "create your own family" link
sudo docker compose exec app node dist/server.js signin-code --user <id>   # signed out everywhere (no --user lists ids)
./install.sh --reconfigure               # change the address, who may open it, the backup key
./uninstall.sh                           # take it off the server (below)
```

## 8. Taking it off the server

`./uninstall.sh` takes the site out of Caddy (your Caddyfile is checked before Caddy reloads and kept as `Caddyfile.before-uninstall-child-monitor`), deletes the containers and image, and removes the firewall rules, boot service and backup timer. The folder, `.env`, the database volume, photos and backups stay; `./install.sh` puts everything back. `./uninstall.sh --purge-data` also deletes the database and photos (asks you to type DELETE).

## 9. If something is wrong

- **"DNS: … points to nothing yet"** or **"https://… isn't answering yet"**: the A record is missing or still spreading, or Caddy is still getting the certificate. Run `./run.sh` again in a few minutes; `sudo journalctl -u caddy -n 50` shows Caddy's side.
- **"Caddy rejected the config"**: its error is printed above; nothing was changed. A wrong answer? `./install.sh --reconfigure`.
- **"Something else already listens on 127.0.0.1:<port>"**: set another free `APP_PORT` in `.env` and run `./run.sh`.
- **"The app container is NOT confined"**: the firewall rules are missing or wrong (`sudo nft list table inet child_monitor`, `ip link show br-childmon`). `./run.sh` loads them again; the app stays deleted until the proof passes.
- **"Backups need the 'age' command"**: `sudo apt install age`, then `./run.sh`.
- **The app can't log in to the database after a password change in `.env`**: the database volume keeps the passwords it was created with. Never edit `DB_PASSWORD` by hand; to start over with a new database (deleting its data) use `./uninstall.sh --purge-data` and `./install.sh`.
