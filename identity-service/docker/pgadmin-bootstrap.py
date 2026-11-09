"""Provision the local database connection, then run pgAdmin's own entrypoint."""

import json
import os
from pathlib import Path


def pgpass_field(value):
    if "\n" in value or "\r" in value:
        raise SystemExit("PostgreSQL connection values must not contain newlines")
    return value.replace("\\", "\\\\").replace(":", "\\:")


def main():
    # Use pgAdmin's per-user storage path, keeping credentials in its private
    # Docker volume, never in the repository or imported server JSON.
    email = os.environ["PGADMIN_DEFAULT_EMAIL"]
    if any(char in email for char in ("/", "\\", "\n", "\r")):
        raise SystemExit("Invalid pgAdmin email")
    data_dir = Path("/var/lib/pgadmin")
    user_dir = data_dir / "storage" / email.replace("@", "_")
    user_dir.mkdir(parents=True, exist_ok=True)
    passfile = user_dir / ".pgpass"
    fields = ["identity-postgres", "5432", os.environ["DB_NAME"], os.environ["DB_USER"], os.environ["DB_PASSWORD"]]
    # libpq refuses password files that are readable by other users.
    with os.fdopen(os.open(passfile, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as handle:
        os.fchmod(handle.fileno(), 0o600)
        handle.write(":".join(pgpass_field(field) for field in fields) + "\n")

    servers = {
        "Servers": {
            "1": {
                "Name": "Shared Users / Identity",
                "Group": "Identity",
                "Host": "identity-postgres",
                "Port": 5432,
                "MaintenanceDB": os.environ["DB_NAME"],
                "Username": os.environ["DB_USER"],
                "ConnectionParameters": {
                    "sslmode": "disable",
                    "connect_timeout": 5,
                    # In server mode pgAdmin resolves paths relative to the
                    # signed-in user's storage directory.
                    "passfile": ".pgpass",
                },
            }
        }
    }
    Path(os.environ["PGADMIN_SERVER_JSON_FILE"]).write_text(json.dumps(servers), encoding="utf-8")
    # Preserve existing pgAdmin users and custom servers on subsequent starts.
    # The upstream entrypoint imports servers.json on first initialization only.
    os.execv("/entrypoint.sh", ["/entrypoint.sh"])


if __name__ == "__main__":
    main()
