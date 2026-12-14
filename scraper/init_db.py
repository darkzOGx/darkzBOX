import logging

from app.database import database_engine
from app.models import Base


def init_db():
    with database_engine() as engine:
        logging.info("Creating missing tables on %s.", engine.dialect.name)
        Base.metadata.create_all(engine)
        logging.info("Tables ready.")


def main():
    logging.basicConfig(level=logging.INFO)
    try:
        init_db()
    except Exception as error:
        logging.error("Database initialization failed (%s). Check DATABASE_URL and database access.", type(error).__name__)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
