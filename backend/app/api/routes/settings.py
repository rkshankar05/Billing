import json
import re
import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, require_admin, serialize_user
from app.core.config import settings
from app.core.security import hash_password
from app.db.models import (
    Bill,
    BillLineItem,
    Customer,
    CustomerLedgerEntry,
    HeldBill,
    Product,
    ProductBatch,
    ShopSettings,
    StockPurchase,
    StockPurchaseItem,
    User,
)
from app.db.session import get_db
from app.schemas.all import (
    AuthUserOut,
    ClearShopDataIn,
    ClearShopDataOut,
    IntegrationStatusOut,
    ShopSettingsOut,
    ShopSettingsUpdateIn,
    StaffCreateIn,
    UserPatchIn,
)
from app.services.cloudinary_service import delete_cloudinary_image

router = APIRouter(tags=['settings'])

EMAIL_RE = re.compile(r'^[^@\s]+@[^@\s]+\.[^@\s]+$')


def _parse_categories(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        if isinstance(parsed, list):
            return [str(x).strip() for x in parsed if str(x).strip()]
    except Exception:
        pass
    return []


def _to_out(s: ShopSettings) -> ShopSettingsOut:
    return ShopSettingsOut(
        shopName=s.shop_name,
        shopCategory=s.shop_category,
        phone=s.phone,
        address=s.address,
        gstin=s.gstin,
        currencySymbol=s.currency_symbol,
        taxInclusive=s.tax_inclusive,
        defaultPaperSize=s.default_paper_size,
        cashierMaxDiscountPct=s.cashier_max_discount_pct,
        invoiceFooter=s.invoice_footer,
        setupCompleted=s.setup_completed,
        customCategories=_parse_categories(s.custom_categories_json),
        autoClearHistoryDays=s.auto_clear_history_days,
        lastCleanupAt=s.last_cleanup_at.isoformat() if s.last_cleanup_at else None,
        upiId=s.upi_id or '',
        invoicePrefix=s.invoice_prefix or 'INV-',
        showGstBreakdown=s.show_gst_breakdown,
        showAmountInWords=s.show_amount_in_words,
        showHsnOnInvoice=s.show_hsn_on_invoice,
        defaultGstPercent=s.default_gst_percent or '0',
        logoUrl=s.logo_url,
        logoPublicId=s.logo_public_id,
        tagline=s.tagline if s.tagline is not None else 'Quality products. Better service.',
        brandColor=s.brand_color or '#171717',
        invoiceTemplate=s.invoice_template or 'modern',
        showLogoOnInvoice=s.show_logo_on_invoice,
        showCustomerOnInvoice=s.show_customer_on_invoice,
    )


@router.get('/settings', response_model=ShopSettingsOut)
def get_settings(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.get(ShopSettings, user.active_shop_id)
    if not s:
        raise HTTPException(status_code=404, detail='Settings not found')
    return _to_out(s)


@router.put('/settings', response_model=ShopSettingsOut)
def update_settings(
    payload: ShopSettingsUpdateIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    s = db.get(ShopSettings, admin.active_shop_id)
    if not s:
        raise HTTPException(status_code=404, detail='Settings not found')

    mapping = {
        'shopName': 'shop_name',
        'shopCategory': 'shop_category',
        'phone': 'phone',
        'address': 'address',
        'gstin': 'gstin',
        'currencySymbol': 'currency_symbol',
        'taxInclusive': 'tax_inclusive',
        'defaultPaperSize': 'default_paper_size',
        'cashierMaxDiscountPct': 'cashier_max_discount_pct',
        'invoiceFooter': 'invoice_footer',
        'setupCompleted': 'setup_completed',
        'upiId': 'upi_id',
        'invoicePrefix': 'invoice_prefix',
        'showGstBreakdown': 'show_gst_breakdown',
        'showAmountInWords': 'show_amount_in_words',
        'showHsnOnInvoice': 'show_hsn_on_invoice',
        'defaultGstPercent': 'default_gst_percent',
        'tagline': 'tagline',
        'brandColor': 'brand_color',
        'invoiceTemplate': 'invoice_template',
        'showLogoOnInvoice': 'show_logo_on_invoice',
        'showCustomerOnInvoice': 'show_customer_on_invoice',
    }
    for k, col in mapping.items():
        val = getattr(payload, k)
        if val is not None:
            setattr(s, col, val)

    if 'logoUrl' in payload.model_fields_set:
        s.logo_url = payload.logoUrl or None
    if 'logoPublicId' in payload.model_fields_set:
        s.logo_public_id = payload.logoPublicId or None

    if 'customCategories' in payload.model_fields_set and payload.customCategories is not None:
        old_cats = _parse_categories(s.custom_categories_json)
        cleaned: list[str] = []
        seen: set[str] = set()
        for raw_cat in payload.customCategories:
            val = raw_cat.strip()
            if val and val.lower() not in seen:
                seen.add(val.lower())
                cleaned.append(val)
        removed_lower = {c.lower() for c in old_cats if c.lower() not in seen}
        if removed_lower:
            affected = db.scalars(
                select(Product).where(
                    Product.shop_id == admin.active_shop_id,
                    func.lower(Product.category).in_(removed_lower),
                )
            ).all()
            now = datetime.now(timezone.utc)
            for p in affected:
                p.category = ''
                p.updated_at = now
        s.custom_categories_json = json.dumps(cleaned)

    if 'autoClearHistoryDays' in payload.model_fields_set:
        s.auto_clear_history_days = payload.autoClearHistoryDays

    db.commit()
    db.refresh(s)
    return _to_out(s)


@router.get('/users', response_model=list[AuthUserOut])
def list_users(admin: User = Depends(require_admin), db: Session = Depends(get_db)):
    users = db.scalars(select(User).where(User.shop_id == admin.active_shop_id)).all()
    return [serialize_user(u) for u in users]


@router.post('/users', response_model=AuthUserOut)
def create_staff_cashier(
    payload: StaffCreateIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    raw = payload.identifier.strip()
    lower = raw.lower()
    email = lower if EMAIL_RE.match(raw) else None
    digits = re.sub(r'[\s\-()+]', '', raw)
    if digits.startswith('91') and len(digits) == 12:
        digits = digits[2:]
    mobile = digits if (digits.isdigit() and 10 <= len(digits) <= 15) else None
    username = email or mobile or lower

    dup_conds = [User.username == username]
    if email:
        dup_conds.append(User.email == email)
    if mobile:
        dup_conds.append(User.mobile == mobile)

    if db.scalar(select(User.id).where(or_(*dup_conds)).limit(1)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail='A user with this identifier already exists',
        )

    staff = User(
        id=f'u-{uuid.uuid4().hex[:8]}',
        shop_id=admin.active_shop_id,
        name=payload.name.strip(),
        username=username,
        email=email,
        mobile=mobile,
        password_hash=hash_password(payload.password),
        role='cashier',
        can_edit_price=payload.canEditPrice,
    )
    db.add(staff)
    db.commit()
    db.refresh(staff)
    return serialize_user(staff)


@router.patch('/users/{user_id}', response_model=AuthUserOut)
def patch_user(
    user_id: str,
    payload: UserPatchIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    u = db.get(User, user_id)
    if not u or u.shop_id != admin.active_shop_id:
        raise HTTPException(status_code=404, detail='User not found')
    u.can_edit_price = payload.canEditPrice
    db.commit()
    db.refresh(u)
    return serialize_user(u)


@router.get('/system/integrations', response_model=IntegrationStatusOut)
def integration_status(_: User = Depends(require_admin)):
    return IntegrationStatusOut(
        databaseEngine='postgresql' if settings.is_postgres else 'sqlite',
        supabaseDbConfigured=settings.is_supabase_db,
        cloudinaryConfigured=settings.is_cloudinary_configured,
    )


@router.post('/system/clear-data', response_model=ClearShopDataOut)
async def clear_shop_data(
    payload: ClearShopDataIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if payload.confirmText.strip().upper() != 'CLEAR':
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='Please type CLEAR to confirm database reset',
        )

    shop_id = admin.active_shop_id

    products_with_img = db.scalars(
        select(Product).where(Product.shop_id == shop_id, Product.image_public_id.is_not(None))
    ).all()
    for prod in products_with_img:
        if prod.image_public_id:
            await delete_cloudinary_image(prod.image_public_id)

    bill_ids_subq = select(Bill.id).where(Bill.shop_id == shop_id)
    db.execute(delete(BillLineItem).where(BillLineItem.bill_id.in_(bill_ids_subq)))
    cleared_bills = db.execute(delete(Bill).where(Bill.shop_id == shop_id)).rowcount or 0

    cleared_held_bills = db.execute(delete(HeldBill).where(HeldBill.shop_id == shop_id)).rowcount or 0

    purchase_ids_subq = select(StockPurchase.id).where(StockPurchase.shop_id == shop_id)
    db.execute(delete(StockPurchaseItem).where(StockPurchaseItem.purchase_id.in_(purchase_ids_subq)))
    cleared_purchases = db.execute(delete(StockPurchase).where(StockPurchase.shop_id == shop_id)).rowcount or 0

    db.execute(delete(CustomerLedgerEntry).where(CustomerLedgerEntry.shop_id == shop_id))
    cleared_customers = db.execute(delete(Customer).where(Customer.shop_id == shop_id)).rowcount or 0

    product_ids_subq = select(Product.id).where(Product.shop_id == shop_id)
    db.execute(delete(ProductBatch).where(ProductBatch.product_id.in_(product_ids_subq)))
    cleared_products = db.execute(delete(Product).where(Product.shop_id == shop_id)).rowcount or 0

    s = db.get(ShopSettings, shop_id)
    cleared_categories = 0
    if s:
        cleared_categories = len(_parse_categories(s.custom_categories_json))
        s.custom_categories_json = '[]'
        s.last_cleanup_at = None

    cleared_staff = 0
    if payload.includeStaff:
        cleared_staff = (
            db.execute(
                delete(User).where(
                    User.shop_id == shop_id,
                    User.role != 'admin',
                    User.id != admin.id,
                )
            ).rowcount
            or 0
        )

    db.commit()
    return ClearShopDataOut(
        clearedProducts=int(cleared_products),
        clearedBills=int(cleared_bills),
        clearedCustomers=int(cleared_customers),
        clearedPurchases=int(cleared_purchases),
        clearedHeldBills=int(cleared_held_bills),
        clearedCategories=int(cleared_categories),
        clearedStaff=int(cleared_staff),
    )
