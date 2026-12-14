"""Database configuration shared by the CLI and workers, independent of provider credentials."""

from contextlib import contextmanager
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import create_engine
from sqlalchemy.orm import Session


class DatabaseSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=Path(__file__).resolve().parents[1] / ".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )
    DATABASE_URL: str = "sqlite:///./influencers.db"


@contextmanager
def database_engine():
    engine = create_engine(DatabaseSettings().DATABASE_URL)
    try:
        yield engine
    finally:
        engine.dispose()


@contextmanager
def read_session():
    with database_engine() as engine, Session(engine) as session:
        yield session
