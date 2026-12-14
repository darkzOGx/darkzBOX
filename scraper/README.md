# darkzBOX social discovery CLI

This optional Python application has its own database, Redis configuration and worker. The [browser workspace](../README.md) and its demo run independently. A reviewed CSV is the handoff between the two applications.

## Open the menu

From `scraper/`, use Python 3.10 or newer.

```sh
python darkZxOG_socialscraper.py --help
python darkZxOG_socialscraper.py
```

The menu loads without third-party packages or a network connection. Selecting an operation loads its dependencies. Enter `0` to quit. The menu works in narrow terminals and handles EOF or Ctrl+C.

| Key | Operation |
| --- | --- |
| 1 | Start the Instagram discovery runner. |
| 2 | Start the TikTok discovery runner. |
| 3 | Enrich stored Instagram records or a supplied CSV. |
| 4 | Enrich missing addresses across both platforms and write a combined CSV. If no records need enrichment, this path exits early. |
| 5 | Read qualified, excluded and email counts by platform. |

Discovery and enrichment may contact third parties and consume paid API quota. Use only authorized data and respect the services’ terms. Review exported contacts before any outreach.

## Configure database-backed operations

Use a separate virtual environment and install the [requirements](requirements.txt). On Windows, activate it using `.venv\Scripts\Activate.ps1`. On macOS or Linux, use `source .venv/bin/activate`.

```sh
python -m venv .venv
# Activate the environment before installing packages.
python -m pip install -r requirements.txt
python -m unittest -v test_offline
```

The offline check creates a temporary SQLite database, initializes it twice, checks menu option **5** and reads both CSV exports. It leaves your database and credentials untouched. Set `TEST_REDIS_PORT` to a disposable loopback Redis port to include an isolated Celery worker ping on databases 8–10. Browser-based operations also require `python -m playwright install chromium`.

The initializer, menu, workers and two exports below share [database settings](app/database.py). Set `DATABASE_URL` in `scraper/.env`. A value in the shell takes precedence. If you previously used only `DB_*` variables, set the corresponding URL before running setup. With no URL, the default is `influencers.db` in the current directory. Run commands from `scraper/` to keep that file in one place.

For local PostgreSQL and Redis, the following example matches the [Compose file](docker-compose.yml). Keep the web and Python databases separate. If a port is in use, change the Compose host port and the corresponding URLs together.

```dotenv
DATABASE_URL=postgresql+pg8000://postgres:password@localhost:5432/socialscrape
REDIS_URL=redis://localhost:6379/0
CELERY_BROKER_URL=redis://localhost:6379/1
CELERY_RESULT_BACKEND=redis://localhost:6379/2
RAPIDAPI_KEY=
TIKTOK_RAPIDAPI_KEY=
FIRECRAWL_API_KEY=
```

Supply provider credentials for the operations you use. If you used a copy with embedded RapidAPI keys, [rotate both keys](https://docs.rapidapi.com/docs/keys-and-key-rotation) and remove the old values from the provider dashboard before restarting. Keep local environment files, contact lists and logs private. Some legacy database scripts print their connection string.

For a fresh PostgreSQL database, run `docker compose up -d` and wait for PostgreSQL to accept connections. Run `python init_db.py` to create missing tables. It leaves existing tables intact and exits with a failure code if setup fails. Review schema differences separately for an existing database. The [Celery worker](start_worker.bat) consumes queued operations. Starting a worker can resume old jobs.

## Data flow

| Source | Responsibility |
| --- | --- |
| [Models](app/models.py) | SQLAlchemy tables for profiles, exclusions and runs. |
| [Instagram pipeline](app/pipeline.py) and [TikTok pipeline](app/tiktok_pipeline.py) | Classification tasks, storage and queue processing. |
| [Enrichment](app/enrichment.py) | Optional contact lookup for existing records. |
| [Instagram export](export_leads.py) and [TikTok export](export_tiktok_leads.py) | Individual CSV exports. |

Use **Leads → Import CSV** in the web app. Its parser recognizes `email` in any column when a header is present. The names `firstName`, `lastName` and `companyName` are optional. Platform metadata and profile scores do not automatically become personalization fields. A profile excluded by the scraper is separate from an email address on the web blocklist.

Live provider tasks, historical migrations and enrichment require their own configured environment. Review legacy maintenance scripts before using them. Some still read individual `DB_*` variables from [config.py](config.py).

## License

Private project. Redistribution is not permitted.
