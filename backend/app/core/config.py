from urllib.parse import urlparse

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file='.env', env_file_encoding='utf-8', extra='ignore')

    APP_NAME: str = 'VyaparBill API'
    DATABASE_URL: str = 'sqlite:///./vyaparbill.db'
    JWT_SECRET: str = 'dev-secret-change-in-production-use-32-chars-min'
    JWT_ALGORITHM: str = 'HS256'
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7
    COOKIE_SECURE: bool = False
    CORS_ORIGINS: str = 'http://localhost:5173'

    # Email OTP via Resend API (https://resend.com); falls back to dev preview if unset and OTP_ALLOW_DEV_PREVIEW=true
    RESEND_API_KEY: str = ''
    RESEND_FROM_EMAIL: str = 'VyaparBill <onboarding@resend.dev>'
    RESEND_API_URL: str = 'https://api.resend.com/emails'
    OTP_EXPIRE_MINUTES: int = 10
    OTP_ALLOW_DEV_PREVIEW: bool = False

    # Supabase project metadata
    SUPABASE_URL: str = ''
    SUPABASE_ANON_KEY: str = ''
    SUPABASE_SERVICE_ROLE_KEY: str = ''

    # Cloudinary media storage (supports either CLOUDINARY_URL or separate keys)
    CLOUDINARY_URL: str = ''
    CLOUDINARY_CLOUD_NAME: str = ''
    CLOUDINARY_API_KEY: str = ''
    CLOUDINARY_API_SECRET: str = ''
    CLOUDINARY_UPLOAD_FOLDER: str = 'vyaparbill/products'

    @property
    def sqlalchemy_database_url(self) -> str:
        url = self.DATABASE_URL.strip()
        if url.startswith('postgres://'):
            url = url.replace('postgres://', 'postgresql+psycopg://', 1)
        elif url.startswith('postgresql://') and '+psycopg' not in url:
            url = url.replace('postgresql://', 'postgresql+psycopg://', 1)

        if 'supabase.' in url and 'sslmode=' not in url:
            sep = '&' if '?' in url else '?'
            url = f'{url}{sep}sslmode=require'
        return url

    @property
    def is_postgres(self) -> bool:
        return self.sqlalchemy_database_url.startswith('postgresql')

    @property
    def is_supabase_db(self) -> bool:
        return 'supabase.' in self.sqlalchemy_database_url or bool(self.SUPABASE_URL.strip())

    def resolved_cloudinary(self) -> tuple[str, str, str]:
        if self.CLOUDINARY_URL.strip().startswith('cloudinary://'):
            parsed = urlparse(self.CLOUDINARY_URL.strip())
            return (
                parsed.hostname or '',
                parsed.username or '',
                parsed.password or '',
            )
        return (
            self.CLOUDINARY_CLOUD_NAME.strip(),
            self.CLOUDINARY_API_KEY.strip(),
            self.CLOUDINARY_API_SECRET.strip(),
        )

    @property
    def is_cloudinary_configured(self) -> bool:
        cloud_name, api_key, api_secret = self.resolved_cloudinary()
        return bool(cloud_name and api_key and api_secret)

    @property
    def is_resend_configured(self) -> bool:
        return bool(self.RESEND_API_KEY.strip() and self.RESEND_FROM_EMAIL.strip())


settings = Settings()
