import re
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response, status
from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin, serialize_user
from app.core.config import settings
from app.core.security import (
    create_access_token,
    create_refresh_token,
    decode_token,
    hash_password,
    verify_password,
)
from app.db.models import Shop, ShopSettings, User
from app.db.session import get_db
from app.schemas.all import (
    AuthResponseOut,
    AuthUserOut,
    CreateShopIn,
    LoginIn,
    OtpLoginIn,
    OtpRequestIn,
    OtpRequestOut,
    PasswordResetIn,
    ShopSummaryOut,
    SignupIn,
    SwitchShopIn,
)
from app.services.otp_service import issue_otp, verify_otp_code

router = APIRouter(tags=['auth'])

REFRESH_COOKIE_NAME = 'vyapar_refresh_token'

EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')


def parse_identifier(raw: str) -> tuple[str | None, str | None, str]:
    """
    Parses a login/signup identifier into (email, mobile, canonical_username).
    Accepts valid email/Gmail or mobile number (10-15 digits, strips +91/spaces/dashes).
    """
    cleaned = raw.strip()
    if EMAIL_RE.match(cleaned):
        email = cleaned.lower()
        return email, None, email

    digits = re.sub(r'[\s\-()+]', '', cleaned)
    if digits.startswith('91') and len(digits) == 12:
        digits = digits[2:]
    if digits.isdigit() and 10 <= len(digits) <= 15:
        return None, digits, digits

    raise HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail='Please enter a valid 10-digit mobile number or Gmail/email address',
    )


def _issue_session(response: Response, user: User, shop_id: str | None = None) -> AuthResponseOut:
    target_shop_id = shop_id or user.active_shop_id
    user.active_shop_id = target_shop_id
    access_token = create_access_token(user.id, user.role, target_shop_id)
    refresh_token = create_refresh_token(user.id, target_shop_id)
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=settings.COOKIE_SECURE,
        samesite='lax',
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path='/api',
    )
    return AuthResponseOut(accessToken=access_token, user=serialize_user(user))


@router.post('/auth/otp/request', response_model=OtpRequestOut)
def request_otp(payload: OtpRequestIn, db: Session = Depends(get_db)):
    if payload.purpose not in ('signup', 'login', 'reset_password'):
        raise HTTPException(status_code=400, detail='Invalid OTP purpose')

    email, mobile, canonical_username = parse_identifier(payload.identifier)
    dup_conditions = [User.username == canonical_username]
    if email:
        dup_conditions.append(User.email == email)
    if mobile:
        dup_conditions.append(User.mobile == mobile)
    existing_user = db.scalar(select(User).where(or_(*dup_conditions)).limit(1))

    if payload.purpose == 'signup' and existing_user:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail='An account with this mobile number or email already exists',
        )
    if payload.purpose in ('login', 'reset_password') and not existing_user:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail='No account found for this mobile number or email',
        )

    delivery_email = email or (existing_user.email if existing_user else None)
    res = issue_otp(db, canonical_username, payload.purpose, delivery_email)
    return OtpRequestOut(
        sent=bool(res.get('sent', True)),
        channel=str(res.get('delivery', 'preview')),
        maskedTarget=delivery_email or canonical_username,
        expiresInSeconds=int(res.get('expiresInMinutes', 10)) * 60,
        devPreviewCode=res.get('devOtp') if isinstance(res.get('devOtp'), str) else None,
    )


@router.post('/auth/signup', response_model=AuthResponseOut)
def signup(payload: SignupIn, response: Response, db: Session = Depends(get_db)):
    email, mobile, canonical_username = parse_identifier(payload.identifier)

    dup_conditions = [User.username == canonical_username]
    if email:
        dup_conditions.append(User.email == email)
    if mobile:
        dup_conditions.append(User.mobile == mobile)

    if db.scalar(select(User.id).where(or_(*dup_conditions)).limit(1)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail='An account with this mobile number or email already exists',
        )

    if not payload.otpCode:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='6-digit OTP verification is required to create an account',
        )
    verify_otp_code(db, canonical_username, 'signup', payload.otpCode)

    user_id = f'u-{uuid.uuid4().hex[:8]}'
    shop_id = f'shop-{uuid.uuid4().hex[:8]}'
    shop_name = payload.shopName.strip()
    db.add(
        Shop(
            id=shop_id,
            owner_id=user_id,
            name=shop_name,
            created_at=datetime.now(timezone.utc),
        )
    )
    db.flush()

    db.add(
        ShopSettings(
            shop_id=shop_id,
            shop_name=shop_name,
            shop_category=payload.shopCategory.strip() or 'General Retail',
            phone=mobile or '',
            address='',
            gstin='',
            currency_symbol='₹',
            tax_inclusive=True,
            default_paper_size='80mm',
            cashier_max_discount_pct=10,
            invoice_footer='Thank you for shopping with us!',
            setup_completed=False,
        )
    )

    user = User(
        id=user_id,
        shop_id=shop_id,
        name=payload.ownerName.strip(),
        username=canonical_username,
        email=email,
        mobile=mobile,
        password_hash=hash_password(payload.password),
        role='admin',
        can_edit_price=True,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    return _issue_session(response, user, shop_id)


@router.post('/auth/login', response_model=AuthResponseOut)
def login(payload: LoginIn, response: Response, db: Session = Depends(get_db)):
    raw_ident = (payload.identifier or payload.username or '').strip()
    if not raw_ident:
        raise HTTPException(status_code=400, detail='Mobile, email, or username is required')

    lower_ident = raw_ident.lower()
    digits = re.sub(r'[\s\-()+]', '', raw_ident)
    if digits.startswith('91') and len(digits) == 12:
        digits = digits[2:]

    conditions = [User.username == lower_ident, User.email == lower_ident]
    if digits.isdigit() and len(digits) >= 10:
        conditions.append(User.mobile == digits)

    user = db.scalar(select(User).where(or_(*conditions)))
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail='Invalid credentials',
        )

    return _issue_session(response, user, user.shop_id)


@router.post('/auth/otp/login', response_model=AuthResponseOut)
def otp_login(payload: OtpLoginIn, response: Response, db: Session = Depends(get_db)):
    email, mobile, canonical_username = parse_identifier(payload.identifier)
    conditions = [User.username == canonical_username]
    if email:
        conditions.append(User.email == email)
    if mobile:
        conditions.append(User.mobile == mobile)
    user = db.scalar(select(User).where(or_(*conditions)).limit(1))
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Account not found')

    verify_otp_code(db, canonical_username, 'login', payload.otpCode)
    return _issue_session(response, user, user.shop_id)


@router.post('/auth/password/reset')
def reset_password(payload: PasswordResetIn, db: Session = Depends(get_db)):
    email, mobile, canonical_username = parse_identifier(payload.identifier)
    conditions = [User.username == canonical_username]
    if email:
        conditions.append(User.email == email)
    if mobile:
        conditions.append(User.mobile == mobile)
    user = db.scalar(select(User).where(or_(*conditions)).limit(1))
    if not user:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Account not found')

    verify_otp_code(db, canonical_username, 'reset_password', payload.otpCode)
    user.password_hash = hash_password(payload.newPassword)
    db.commit()
    return {'ok': True}


@router.post('/auth/refresh', response_model=AuthResponseOut)
def refresh(
    response: Response,
    vyapar_refresh_token: str | None = Cookie(default=None),
    db: Session = Depends(get_db),
):
    if not vyapar_refresh_token:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='No refresh cookie')
    try:
        payload = decode_token(vyapar_refresh_token, 'refresh')
        user_id = str(payload.get('sub', ''))
        token_shop_id = payload.get('shop_id')
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Invalid refresh cookie')

    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='User not found')

    target_shop_id = user.shop_id
    if token_shop_id and token_shop_id != user.shop_id and user.role == 'admin':
        shop = db.get(Shop, str(token_shop_id))
        if shop and shop.owner_id == user.id:
            target_shop_id = shop.id

    return _issue_session(response, user, target_shop_id)


@router.post('/auth/logout')
def logout(response: Response):
    response.delete_cookie(key=REFRESH_COOKIE_NAME, path='/api')
    return {'ok': True}


@router.get('/auth/me', response_model=AuthUserOut)
def me(user: User = Depends(get_current_user)):
    return serialize_user(user)


@router.get('/shops', response_model=list[ShopSummaryOut])
def list_my_shops(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    if user.role == 'admin':
        shops = db.scalars(
            select(Shop)
            .where(or_(Shop.owner_id == user.id, Shop.id == user.shop_id))
            .order_by(Shop.created_at.asc())
        ).all()
    else:
        s = db.get(Shop, user.shop_id)
        shops = [s] if s else []

    out: list[ShopSummaryOut] = []
    for s in shops:
        st = db.get(ShopSettings, s.id)
        out.append(
            ShopSummaryOut(
                id=s.id,
                name=st.shop_name if st else s.name,
                shopCategory=st.shop_category if st else 'General Retail',
                isActive=(s.id == user.active_shop_id),
            )
        )
    return out


@router.post('/shops', response_model=AuthResponseOut)
def create_additional_shop(
    payload: CreateShopIn,
    response: Response,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    new_shop_id = f'shop-{uuid.uuid4().hex[:8]}'
    shop_name = payload.shopName.strip()
    current_settings = db.get(ShopSettings, admin.active_shop_id)

    db.add(
        Shop(
            id=new_shop_id,
            owner_id=admin.id,
            name=shop_name,
            created_at=datetime.now(timezone.utc),
        )
    )
    db.flush()

    copy = payload.copyFromCurrentShop and current_settings is not None
    db.add(
        ShopSettings(
            shop_id=new_shop_id,
            shop_name=shop_name,
            shop_category=payload.shopCategory.strip() or 'General Retail',
            phone=current_settings.phone if copy and current_settings else (admin.mobile or ''),
            address='',
            gstin=current_settings.gstin if copy and current_settings else '',
            currency_symbol='₹',
            tax_inclusive=current_settings.tax_inclusive if copy and current_settings else True,
            default_paper_size=(
                current_settings.default_paper_size if copy and current_settings else '80mm'
            ),
            cashier_max_discount_pct=(
                current_settings.cashier_max_discount_pct if copy and current_settings else 10
            ),
            invoice_footer=(
                current_settings.invoice_footer
                if copy and current_settings
                else 'Thank you for shopping with us!'
            ),
            custom_categories_json=(
                current_settings.custom_categories_json if copy and current_settings else '[]'
            ),
            setup_completed=True,
        )
    )
    db.commit()
    return _issue_session(response, admin, new_shop_id)


@router.post('/auth/switch-shop', response_model=AuthResponseOut)
def switch_shop(
    payload: SwitchShopIn,
    response: Response,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    shop = db.get(Shop, payload.shopId)
    if not shop or (shop.owner_id != admin.id and shop.id != admin.shop_id):
        raise HTTPException(status_code=403, detail='You do not own this shop')
    return _issue_session(response, admin, shop.id)
