---
'@jrobinsonc/db-snapshots': minor
---

Publish prebuilt `dbs` binaries for Linux and macOS (`x64` and `arm64`) with a `checksums.txt` file, and add a one-line `install.sh` installer that verifies the SHA-256 checksum and installs `dbs` to `~/.local/bin` without `sudo` (supports version pinning, `--install-dir` and `DBS_INSTALL_DIR`).
