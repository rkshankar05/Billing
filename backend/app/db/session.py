from collections.abc import Generator
from typing import Any

from sqlalchemy import create_engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings

db_url = settings.sqlalchemy_database_url
connect_args: dict[str, Any] = {}

if db_url.startswith('sqlite'):
    connect_args['check_same_thread'] = False
elif db_url.startswith('postgresql'):
    # Supabase Transaction Pooler (port 6543 / PgBouncer) requires disabling psycopg3 prepared statements
    if ':6543/' in db_url or 'pooler.supabase.' in db_url:
        connect_args['prepare_threshold'] = None

engine = create_engine(db_url, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autocommit=False, autoflush=False, class_=Session)


def get_db() -> Generator[Session, None, None]:
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
