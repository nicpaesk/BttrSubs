#!/usr/bin/env python3
"""Rootless single-user install and service commands for Whatbox Managed Links."""
import argparse
import fcntl
import hashlib
import http.client
import os
from pathlib import Path
import platform
import re
import secrets
import signal
import socket
import subprocess
import sys
import tempfile
import time

ROOT = Path(__file__).resolve().parents[1]
STATE = ROOT / ".whatbox"
SOCKET = STATE / "bttr.sock"
PID = STATE / "server.pid"
ENABLED = STATE / "enabled"
LOG = STATE / "startup.log"
ENV = ROOT / ".env"
NODE = STATE / "node-22.24.0"
MEDIA = STATE / "ffmpeg-8.1.3"
SERVER = ROOT / "dist/server.js"
# nodejs.org release SHASUMS256.txt and FFmpeg-Builds monthly release digests.
BUILDS = {
    "x86_64": ("x64", "64",
               "d97f6cf3dcda8aac8401ffc168b0e6b6debb387a10816752e40e4bc88de33fa2",
               "3bd3f0fbc19de29dc1ab395ca8539cd4f202d6a95be6a7ff7a8e2ddb966f92da"),
    "aarch64": ("arm64", "arm64",
                "2c80687029b236cb3db838be270e061391b6cee0bf32ac9aa303a3f15c405152",
                "ecc3b94e08441bbb1d1ed4e1d27c6000d8f8e7069a74661db639b8228fce6fdd")
}


def fetch(destination, url, expected):
    if destination.is_dir():
        return
    with tempfile.TemporaryDirectory(dir=STATE) as folder:
        archive = Path(folder) / "download.tar.xz"
        unpacked = Path(folder) / "unpacked"
        unpacked.mkdir()
        subprocess.run(["curl", "--proto", "=https", "-fsSL", "--retry", "2",
                        "--max-time", "600", "-o", archive, url], check=True)
        digest = hashlib.sha256()
        with archive.open("rb") as stream:
            for chunk in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(chunk)
        if digest.hexdigest() != expected:
            raise SystemExit("Archive checksum mismatch. Installation stopped.")
        subprocess.run(["tar", "-xJf", archive, "--strip-components=1", "-C", unpacked], check=True)
        unpacked.rename(destination)


def environment():
    # Keep interactive shell credentials out of the service and its subprocesses.
    path = [NODE / "bin", MEDIA / "bin", Path(sys.executable).parent, "/usr/local/bin", "/usr/bin", "/bin"]
    return dict(HOME=str(Path.home()), PATH=os.pathsep.join(map(str, path)),
                LANG="C.UTF-8", NODE_ENV="production", ORT_DISABLE_TELEMETRY="1",
                BTTR_LISTEN_SOCKET=str(SOCKET))


def install(origin):
    if origin and not re.fullmatch(r"https://[a-zA-Z0-9.-]+", origin):
        raise SystemExit("Use your HTTPS Managed Link origin without a trailing slash.")
    if not ENV.exists() and not origin:
        raise SystemExit("First install needs an HTTPS origin, e.g. install https://bttrsubs.example.box.ca")
    if ENV.is_symlink():
        raise SystemExit("Use a regular, private .env file.")
    if platform.system() != "Linux" or platform.machine() not in BUILDS:
        raise SystemExit("Supported hosts are Linux x86_64 and aarch64.")
    if running():
        raise SystemExit("Stop BttrSubs before installing dependencies.")
    ENABLED.unlink(missing_ok=True)
    node, ff, node_hash, ff_hash = BUILDS[platform.machine()]
    fetch(NODE, f"https://nodejs.org/dist/v22.24.0/node-v22.24.0-linux-{node}.tar.xz", node_hash)
    fetch(MEDIA, "https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/"
          f"autobuild-2026-11-30-12-45/ffmpeg-n8.1.3-1018-g945159fc5b-linux{ff}-gpl-8.1.tar.xz", ff_hash)
    env = dict(os.environ, ONNXRUNTIME_NODE_INSTALL="skip", PATH=environment()["PATH"] + ":" + os.environ["PATH"])
    for program in ["ffmpeg", "ffprobe"]:
        subprocess.run([MEDIA / "bin" / program, "-version"], env=env, stdout=subprocess.DEVNULL, check=True)
    subprocess.run(["npm", "ci", "--include=dev", "--include=optional", "--no-audit", "--no-fund"], env=env, check=True)
    subprocess.run(["npm", "run", "build"], env=env, check=True)
    subprocess.run(["node", "-e", "require('onnxruntime-node')"], env=env, check=True)
    if not ENV.exists():
        with ENV.open("x") as out:
            out.write(f"PUBLIC_BASE_URL={origin}\nCONFIG_SECRET={secrets.token_hex(32)}\n"
                      f"ADMIN_PASSWORD={secrets.token_urlsafe(24)}\nADDON_PASSWORD={secrets.token_urlsafe(24)}\n"
                      "CACHE_DIR=.whatbox/cache\nDAILY_READ_GB=2\nCHATGPT_CALLBACK_PORT=7000\n"
                      "# OWN_AIOSTREAMS=https://aiostreams.example.com\n")
    else:
        print("Kept existing .env including its public URL and secret.")
    ENV.chmod(0o600)
    print("Installed. Check .env privately, then run python3 scripts/whatbox.py start")
    print("Managed Link socket:", SOCKET)


def running():
    # A stale PID after reboot must never signal a different program.
    try:
        pid = int(PID.read_text())
        if pid < 2:
            return None
        process = Path("/proc") / str(pid)
        if process.stat().st_uid != os.getuid():
            return None
        if (process / "cmdline").read_bytes().split(b"\0")[:2] == [
                os.fsencode(NODE / "bin/node"), os.fsencode(SERVER)]:
            return pid
    except (OSError, ValueError):
        pass
    return None


def healthy():
    if not SOCKET.is_socket():
        return False
    with socket.socket(socket.AF_UNIX) as sock:
        try:
            sock.settimeout(2)
            sock.connect(str(SOCKET))
            sock.sendall(b"GET /manifest.json HTTP/1.1\r\nHost: localhost\r\nConnection: close\r\n\r\n")
            with http.client.HTTPResponse(sock) as response:
                response.begin()
                return response.status == 200 and b'"subtitles"' in response.read(65536)
        except (OSError, http.client.HTTPException):
            return False


def start():
    if running():
        if not healthy():
            raise SystemExit("Process is running but unresponsive. Check .whatbox/startup.log.")
        return
    if not SERVER.exists() or not ENV.is_file() or not (NODE / "bin/node").exists():
        raise SystemExit("Run install first.")
    if SOCKET.is_symlink() or (SOCKET.exists() and not SOCKET.is_socket()):
        raise SystemExit("Expected a private socket path.")
    if SOCKET.is_socket():
        # Remove only a stale listener left after an unclean exit.
        with socket.socket(socket.AF_UNIX) as sock:
            sock.settimeout(2)
            try:
                sock.connect(str(SOCKET))
            except ConnectionRefusedError:
                SOCKET.unlink()
            else:
                raise SystemExit("Another process owns this socket.")
    if LOG.exists() and LOG.stat().st_size > 1024 * 1024:
        LOG.replace(STATE / "startup.previous.log")
    with LOG.open("ab") as log:
        proc = subprocess.Popen([NODE / "bin/node", SERVER], cwd=ROOT, env=environment(),
                                start_new_session=True, stdin=subprocess.DEVNULL,
                                stdout=subprocess.DEVNULL, stderr=log)
    PID.write_text(str(proc.pid))
    for _ in range(75):
        if proc.poll() is not None:
            break
        if healthy():
            ENABLED.touch()
            return
        time.sleep(0.2)
    if proc.poll() is None:
        proc.terminate()
    raise SystemExit("Startup failed. Check .whatbox/startup.log.")


def stop():
    ENABLED.unlink(missing_ok=True)
    pid = running()
    if pid:
        os.kill(pid, signal.SIGTERM)
        for _ in range(80):
            if running() != pid:
                break
            time.sleep(0.1)
        else:
            raise SystemExit("Timed out stopping BttrSubs.")
    PID.unlink(missing_ok=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("command", choices=["install", "start", "status", "restart", "stop", "ensure"])
    parser.add_argument("origin", nargs="?")
    args = parser.parse_args()
    if args.origin and args.command != "install":
        parser.error("The HTTPS origin is used only on first install.")
    os.chdir(ROOT)
    os.umask(0o077)
    if len(os.fsencode(SOCKET)) > 107:
        raise SystemExit("Use a shorter installation path, e.g. ~/BttrSubs.")
    if STATE.is_symlink():
        raise SystemExit("Use a private .whatbox directory.")
    STATE.mkdir(mode=0o700, exist_ok=True)
    STATE.chmod(0o700)
    with (STATE / "lock").open("a") as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        if args.command == "install":
            install(args.origin)
            return
        if args.command == "ensure":
            if ENABLED.exists():
                start()
            return
        if args.command in ("stop", "restart"):
            stop()
        if args.command in ("start", "restart"):
            start()
        ok = bool(running()) and healthy()
        print("Running" if ok else "Stopped or unhealthy", "·", SOCKET)
        if not ok and args.command != "stop":
            sys.exit(1)


if __name__ == "__main__":
    main()
