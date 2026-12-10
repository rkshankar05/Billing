import json
import uuid
from datetime import datetime, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user, require_admin, serialize_product
from app.db.models import Product, ProductBatch, ShopSettings, User
from app.db.session import get_db
from app.schemas.all import ProductImportIn, ProductIn, ProductOut
from app.services.cloudinary_service import delete_cloudinary_image

router = APIRouter(prefix='/products', tags=['products'])

def _starter_categories_for_shop(shop_category: str | None) -> list[str]:
    norm = (shop_category or '').strip().lower()
    if 'pharmacy' in norm or 'medical' in norm:
        return ['Medicines', 'General Retail']
    if 'grocery' in norm or 'kirana' in norm:
        return ['Grocery', 'General Retail']
    if 'book' in norm:
        return ['Books', 'Stationery', 'General Retail']
    if 'stationery' in norm:
        return ['Stationery', 'General Retail']
    if 'electronic' in norm or 'mobile' in norm:
        return ['Electronics', 'General Retail']
    if 'cloth' in norm or 'apparel' in norm:
        return ['Clothing', 'General Retail']
    if 'hardware' in norm or 'electrical' in norm:
        return ['Hardware', 'General Retail']
    if 'bakery' in norm or 'dairy' in norm:
        return ['Bakery & Dairy', 'General Retail']
    if 'cosmetic' in norm or 'beauty' in norm:
        return ['Cosmetics', 'General Retail']
    label = (shop_category or '').strip()
    if label and label.lower() != 'general retail':
        return [label, 'General Retail']
    return ['General Retail']


def _ensure_custom_category(db: Session, shop_id: str, category: str) -> None:
    cat = category.strip()
    if not cat:
        return
    s = db.get(ShopSettings, shop_id)
    if not s:
        return
    try:
        existing = json.loads(s.custom_categories_json or '[]')
        if not isinstance(existing, list):
            existing = []
    except Exception:
        existing = []
    starter = _starter_categories_for_shop(s.shop_category)
    if cat not in existing and cat not in starter:
        existing.append(cat)
        s.custom_categories_json = json.dumps(existing)


@router.get('/categories', response_model=list[str])
def list_categories(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.get(ShopSettings, user.active_shop_id)
    custom: list[str] = []
    if s and s.custom_categories_json:
        try:
            parsed = json.loads(s.custom_categories_json)
            if isinstance(parsed, list):
                custom = [str(x).strip() for x in parsed if str(x).strip()]
        except Exception:
            pass

    product_cats = db.scalars(
        select(Product.category).where(Product.shop_id == user.active_shop_id).distinct()
    ).all()
    starter = _starter_categories_for_shop(s.shop_category if s else None)

    merged: list[str] = []
    seen: set[str] = set()
    for c in [*custom, *product_cats, *starter]:
        val = c.strip()
        if val and val.lower() not in seen:
            seen.add(val.lower())
            merged.append(val)
    return merged


@router.get('')
def list_products(
    q: str = Query(default=''),
    category: str = Query(default=''),
    stockFilter: str = Query(default='all'),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=20, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Product)
        .options(selectinload(Product.batches))
        .where(Product.shop_id == user.active_shop_id)
    )
    if q.strip():
        like = f'%{q.strip()}%'
        stmt = stmt.where(
            or_(
                Product.name.ilike(like),
                Product.barcode.ilike(like),
                Product.isbn.ilike(like),
                Product.category.ilike(like),
            )
        )
    if category and category != 'all':
        stmt = stmt.where(Product.category == category)
    if stockFilter == 'low':
        stmt = stmt.where(Product.stock_qty > 0, Product.stock_qty <= Product.min_stock_alert)
    elif stockFilter == 'out':
        stmt = stmt.where(Product.stock_qty <= 0)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(
        stmt.order_by(Product.updated_at.desc()).offset((page - 1) * pageSize).limit(pageSize)
    ).all()

    return {
        'items': [serialize_product(p, user.role) for p in rows],
        'total': total,
        'page': page,
        'pageSize': pageSize,
    }


@router.post('', response_model=ProductOut)
def create_product(
    payload: ProductIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    is_admin = user.role == 'admin'
    cat = payload.category.strip() or 'General Retail'
    _ensure_custom_category(db, user.active_shop_id, cat)

    p = Product(
        id=f'p-{uuid.uuid4().hex[:8]}',
        shop_id=user.active_shop_id,
        name=payload.name.strip(),
        barcode=payload.barcode,
        hsn_code=payload.hsnCode.strip() if payload.hsnCode else None,
        category=cat,
        product_type=payload.productType,
        unit=payload.unit,
        selling_price=Decimal(payload.sellingPrice or '0'),
        cost_price=Decimal(payload.costPrice) if is_admin and payload.costPrice else None,
        tax_percent=Decimal(payload.taxPercent or '0'),
        stock_qty=payload.stockQty,
        min_stock_alert=payload.minStockAlert,
        description=payload.description,
        has_batches=bool(payload.hasBatches or payload.batches),
        manufacturer=payload.manufacturer,
        isbn=payload.isbn,
        author=payload.author,
        publisher=payload.publisher,
        image_data_url=payload.imageDataUrl,
        image_public_id=payload.imagePublicId,
        color_hex=payload.colorHex,
        shape_3d=payload.shape3d,
        width_cm=payload.dimensionsCm.width if payload.dimensionsCm else None,
        height_cm=payload.dimensionsCm.height if payload.dimensionsCm else None,
        depth_cm=payload.dimensionsCm.depth if payload.dimensionsCm else None,
        updated_at=datetime.now(timezone.utc),
    )
    if payload.batches:
        p.batches = [
            ProductBatch(
                id=b.id or f'b-{uuid.uuid4().hex[:6]}',
                batch_no=b.batchNo,
                expiry_date=b.expiryDate,
                quantity=b.quantity,
                cost_price=Decimal(b.costPrice) if is_admin and b.costPrice else None,
            )
            for b in payload.batches
        ]
    db.add(p)
    db.commit()
    db.refresh(p)
    return serialize_product(p, user.role)


@router.put('/{product_id}', response_model=ProductOut)
async def update_product(
    product_id: str,
    payload: ProductIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    p = db.get(Product, product_id)
    if not p or p.shop_id != user.active_shop_id:
        raise HTTPException(status_code=404, detail='Product not found')

    if p.image_public_id and p.image_public_id != payload.imagePublicId:
        await delete_cloudinary_image(p.image_public_id)

    is_admin = user.role == 'admin'
    cat = payload.category.strip() or 'General Retail'
    _ensure_custom_category(db, user.active_shop_id, cat)

    p.name = payload.name.strip()
    p.barcode = payload.barcode
    p.hsn_code = payload.hsnCode.strip() if payload.hsnCode else None
    p.category = cat
    p.product_type = payload.productType
    p.unit = payload.unit
    p.selling_price = Decimal(payload.sellingPrice or '0')
    if is_admin and payload.costPrice is not None:
        p.cost_price = Decimal(payload.costPrice) if payload.costPrice else None
    p.tax_percent = Decimal(payload.taxPercent or '0')
    p.stock_qty = payload.stockQty
    p.min_stock_alert = payload.minStockAlert
    p.description = payload.description
    p.manufacturer = payload.manufacturer
    p.isbn = payload.isbn
    p.author = payload.author
    p.publisher = payload.publisher
    p.image_data_url = payload.imageDataUrl
    p.image_public_id = payload.imagePublicId
    p.color_hex = payload.colorHex
    p.shape_3d = payload.shape3d
    if payload.dimensionsCm:
        p.width_cm = payload.dimensionsCm.width
        p.height_cm = payload.dimensionsCm.height
        p.depth_cm = payload.dimensionsCm.depth
    p.updated_at = datetime.now(timezone.utc)

    db.commit()
    db.refresh(p)
    return serialize_product(p, user.role)


@router.delete('/{product_id}')
async def delete_product(
    product_id: str,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    p = db.get(Product, product_id)
    if p and p.shop_id == admin.active_shop_id:
        if p.image_public_id:
            await delete_cloudinary_image(p.image_public_id)
        db.delete(p)
        db.commit()
    return {'ok': True}


@router.post('/import')
def import_products(
    payload: ProductImportIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    is_admin = user.role == 'admin'
    added = 0
    for row in payload.products:
        cat = row.category.strip() or 'General Retail'
        _ensure_custom_category(db, user.active_shop_id, cat)
        p = Product(
            id=f'p-{uuid.uuid4().hex[:8]}',
            shop_id=user.active_shop_id,
            name=row.name.strip(),
            barcode=row.barcode,
            category=cat,
            product_type=row.productType,
            unit=row.unit,
            selling_price=Decimal(row.sellingPrice or '0'),
            cost_price=Decimal(row.costPrice) if is_admin and row.costPrice else None,
            tax_percent=Decimal(row.taxPercent or '0'),
            stock_qty=row.stockQty,
            min_stock_alert=row.minStockAlert,
            isbn=row.isbn,
            author=row.author,
            publisher=row.publisher,
            updated_at=datetime.now(timezone.utc),
        )
        db.add(p)
        added += 1
    db.commit()
    return {'imported': added}
