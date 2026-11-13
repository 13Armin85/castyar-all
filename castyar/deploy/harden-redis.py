#!/usr/bin/env python3
"""Apply reviewed Redis privilege settings, retaining volumes and rollback.

Server-only: python3 harden-redis.py /opt/castyar-transfer/security-audit-20261113
Requires the staged compose files and their before/after SHA-256 manifest.
Redis restarts sequentially; no database, key, volume or session is deleted.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("bundle", type=Path)
    args = parser.parse_args()
    bundle = args.bundle.resolve()
    if bundle.parent != Path("/opt/castyar-transfer") or not bundle.name.startswith("security-audit-"):
        parser.error("expected a private security audit bundle under /opt/castyar-transfer")
    os.umask(0o077)
    target = Path("/opt/castyar-all")
    manifest = json.loads((bundle / "redis-compose-manifest.json").read_text())
    journal = bundle / "redis-hardening-state.json"
    if journal.exists():
        raise RuntimeError("release already attempted; inspect its journal before resuming")
    state = {"services": []}

    def run(cmd):
        result = subprocess.run(cmd, capture_output=True, text=True, timeout=180)
        if result.returncode:
            # Do not reproduce command output: it could contain private config.
            raise RuntimeError(f"{cmd[0]} failed with exit code {result.returncode}")
        return result.stdout.strip()

    def digest(path):
        return hashlib.sha256(path.read_bytes().replace(b"\r\n", b"\n")).hexdigest()

    def save():
        journal.write_text(json.dumps(state, indent=2) + "\n")

    services = [
        ("castyar/backend/compose.yaml", "backend-compose.yaml", "castyar", "redis", "castyar-redis-1"),
        ("identity-service/compose.yaml", "identity-compose.yaml", "identity-service", "identity-redis", "castyar-identity-identity-redis-1"),
    ]
    # Check both configurations before changing either service.
    for relative, staged, *_ in services:
        if digest(target / relative) != manifest[relative]["before"] or digest(bundle / staged) != manifest[relative]["after"]:
            raise RuntimeError("compose source differs from the reviewed manifest: " + relative)

    for relative, staged, project, service, container in services:
        compose_file = target / relative
        backup = bundle / (staged + ".before")
        shutil.copy2(compose_file, backup)
        info = json.loads(run(["docker", "inspect", container]))[0]
        mounts = [m for m in info["Mounts"] if m["Destination"] == "/data" and m["Type"] == "volume"]
        if len(mounts) != 1 or not re.fullmatch(r"[A-Za-z0-9_.-]+", mounts[0]["Name"]):
            raise RuntimeError("expected exactly one existing named Redis data volume")
        volume, image = mounts[0]["Name"], info["Image"]
        compose = ["docker", "compose", "--project-directory", str(target / project), "-f", str(target / project / "compose.yaml")]
        override = target / project / "compose.override.yaml"
        if override.exists():
            compose += ["-f", str(override)]
        record = {"container": container, "volume": volume, "image": image, "status": "prepared"}
        state["services"].append(record)
        save()
        try:
            compose_file.write_bytes((bundle / staged).read_bytes())
            run(compose + ["config", "--quiet"])
            run(["docker", "stop", "--time", "30", container])
            record["status"] = "stopped"
            save()
            archive = bundle / (container + "-data.tar.gz")
            with archive.open("xb") as output:
                result = subprocess.run(["docker", "run", "--rm", "--network", "none", "--user", "0", "--entrypoint", "tar", "-v", volume + ":/data:ro", image, "-czf", "-", "-C", "/data", "."], stdout=output, stderr=subprocess.PIPE, timeout=180)
            if result.returncode:
                raise RuntimeError("Redis data backup failed")
            run(["tar", "-tzf", str(archive)])
            record["backupSHA256"] = hashlib.sha256(archive.read_bytes()).hexdigest()
            run(["docker", "run", "--rm", "--network", "none", "--user", "0", "--entrypoint", "sh", "-v", volume + ":/data", image, "-c", "chown -R redis:redis /data"])
            run(compose + ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "90", service])
            process = run(["docker", "exec", container, "cat", "/proc/1/status"])
            values = dict(line.split(":", 1) for line in process.splitlines() if ":" in line)
            if values["Uid"].split()[0] != "999" or int(values["CapEff"].strip(), 16) or values["NoNewPrivs"].strip() != "1":
                raise RuntimeError("Redis process privilege verification failed")
            current = json.loads(run(["docker", "inspect", container]))[0]
            if not current["HostConfig"]["ReadonlyRootfs"] or current["State"]["Health"]["Status"] != "healthy":
                raise RuntimeError("Redis root filesystem/readiness verification failed")
            persistence = run(["docker", "exec", container, "redis-cli", "INFO", "persistence"])
            if "aof_last_write_status:ok" not in persistence or "aof_enabled:1" not in persistence:
                raise RuntimeError("Redis persistence verification failed")
            record["status"] = "healthy-nonroot"
            record["uid"] = 999
            save()
            print(container + ": healthy; UID 999; no capabilities; read-only root; AOF writable", flush=True)
        except Exception:
            shutil.copy2(backup, compose_file)
            # Restore the old runtime configuration while retaining current data.
            run(compose + ["up", "-d", "--no-deps", "--no-build", "--pull", "never", "--wait", "--wait-timeout", "90", service])
            record["status"] = "rolled-back"
            save()
            raise
    state["complete"] = True
    save()


if __name__ == "__main__":
    main()
