from contextlib import asynccontextmanager

from fastapi import APIRouter, FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import (
    auth,
    bills,
    customers,
    dashboard,
    held_bills,
    media,
    products,
    purchases,
    settings as settings_routes,
)
from app.core.config import settings
from app.db.base import Base
from app.db.seed import seed_initial_data
from app.db.session import SessionLocal, engine


@asynccontextmanager
async def lifespan(_: FastAPI):
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        seed_initial_data(db)
    finally:
        db.close()
    yield


app = FastAPI(title=settings.APP_NAME, lifespan=lifespan)

origins = [o.strip() for o in settings.CORS_ORIGINS.split(',') if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_credentials=True,
    allow_methods=['*'],
    allow_headers=['*'],
)

api_router = APIRouter(prefix='/api')
api_router.include_router(auth.router)
api_router.include_router(settings_routes.router)
api_router.include_router(products.router)
api_router.include_router(bills.router)
api_router.include_router(held_bills.router)
api_router.include_router(customers.router)
api_router.include_router(purchases.router)
api_router.include_router(dashboard.router)
api_router.include_router(media.router)


@api_router.get('/health')
def health():
    return {
        'status': 'ok',
        'database': 'postgresql' if settings.is_postgres else 'sqlite',
        'supabase': settings.is_supabase_db,
        'cloudinary': settings.is_cloudinary_configured,
    }


app.include_router(api_router)
