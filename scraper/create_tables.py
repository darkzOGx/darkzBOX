"""Compatibility entry point. Use init_db.py for new installs."""

from init_db import init_db as create_tables, main


if __name__ == "__main__":
    raise SystemExit(main())
