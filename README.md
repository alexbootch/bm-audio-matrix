# BM Audio Matrix

## Installation and updates from Git

For a new Ubuntu server, run one command with the repository address. Replace `alexbootch` with your GitHub account or organisation:

```bash
curl -fsSL https://raw.githubusercontent.com/alexbootch/bm-audio-matrix/main/install-from-git.sh | sudo bash -s -- https://github.com/alexbootch/bm-audio-matrix.git
```

After the first Git installation, update the server with:

```bash
sudo bash /opt/bm-audio-matrix/update-from-git.sh
```

The update uses only fast-forward Git changes, preserves `backend/.env`, and keeps presets in the Docker volume. Do not commit `backend/.env`.

## One-step Ubuntu installation

Give the recipient the deployment archive and ask them to run only:

```bash
tar -xzf bm-audio-matrix-ubuntu.tar.gz
cd BMAudioMatrix
sudo bash install-ubuntu.sh
```

The installer installs Docker when needed, asks for the administrator login and password, starts the application, and enables automatic restart after reboot.

## Manual production launch (Windows and Ubuntu)

1. Install Docker Desktop on Windows, or Docker Engine with Docker Compose on Ubuntu.
2. Create `backend/.env` from `backend/.env.example` and set `ADMIN_USERNAME`, `ADMIN_PASSWORD`, and `SESSION_SECRET`.
3. From this folder, run:

   ```sh
   docker compose up -d --build
   ```

4. Open `http://localhost:8080` and sign in.

The containers use `restart: unless-stopped`, so they start again whenever Docker starts.

## Automatic startup

### Windows 11

In Docker Desktop, enable **Settings → General → Start Docker Desktop when you sign in**. The containers then start automatically after sign-in.

### Ubuntu

Enable Docker once:

```sh
sudo systemctl enable --now docker
```

After the first `docker compose up -d --build`, Docker restores the containers after each reboot.

## Operations

```sh
docker compose ps
docker compose logs -f
docker compose down
docker compose up -d --build
```
