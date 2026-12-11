import json
import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation

from fastapi import APIRouter, Depends, HTTPException, Query, status
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user, require_admin, serialize_product
from app.db.models import Product, ProductBatch, ShopSettings, User
from app.db.session import get_db
from app.schemas.all import (
    CategoryCreateOut,
    CategoryDeleteOut,
    CategoryIn,
    CategoryUpdateIn,
    CategoryUpdateOut,
    ProductImportIn,
    ProductIn,
    ProductOut,
)
from app.services.cloudinary_service import delete_cloudinary_image

router = APIRouter(prefix='/products', tags=['products'])


def _parse_categories(raw: str | None) -> list[str]:
    if not raw:
        return []
    try:
        parsed = json.loads(raw)
        if not isinstance(parsed, list):
            return []
    except Exception:
        return []
    cleaned: list[str] = []
    seen: set[str] = set()
    for item in parsed:
        val = str(item).strip()
        if val and val.lower() not in seen:
            seen.add(val.lower())
            cleaned.append(val)
    return cleaned


def _ensure_custom_category(db: Session, shop_id: str, category: str) -> None:
    cat = category.strip()
    if not cat:
        return
    s = db.get(ShopSettings, shop_id)
    if not s:
        return
    existing = _parse_categories(s.custom_categories_json)
    if not any(c.lower() == cat.lower() for c in existing):
        existing.append(cat)
        s.custom_categories_json = json.dumps(existing)


@router.get('/categories', response_model=list[str])
def list_categories(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    s = db.get(ShopSettings, user.active_shop_id)
    return _parse_categories(s.custom_categories_json if s else None)


@router.post('/categories', response_model=CategoryCreateOut)
def create_category(
    payload: CategoryIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    name = payload.name.strip()
    if not name:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail='Category name is required')
    s = db.get(ShopSettings, user.active_shop_id)
    if not s:
        raise HTTPException(status_code=404, detail='Shop settings not found')

    existing = _parse_categories(s.custom_categories_json)
    if any(c.lower() == name.lower() for c in existing):
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail='Category already exists')

    existing.append(name)
    s.custom_categories_json = json.dumps(existing)
    db.commit()
    return CategoryCreateOut(category=name, categories=existing)


@router.delete('/categories', response_model=CategoryDeleteOut)
def delete_category(
    name: str = Query(..., min_length=1),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = name.strip()
    if not target:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail='Category name is required')
    s = db.get(ShopSettings, admin.active_shop_id)
    if not s:
        raise HTTPException(status_code=404, detail='Shop settings not found')

    existing = _parse_categories(s.custom_categories_json)
    matched = next((c for c in existing if c.lower() == target.lower()), None)
    if matched is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Category not found')

    remaining = [c for c in existing if c.lower() != target.lower()]
    s.custom_categories_json = json.dumps(remaining)

    products = db.scalars(
        select(Product).where(
            Product.shop_id == admin.active_shop_id,
            func.lower(Product.category) == target.lower(),
        )
    ).all()
    now = datetime.now(timezone.utc)
    for p in products:
        p.category = ''
        p.updated_at = now

    db.commit()
    return CategoryDeleteOut(
        deleted=matched,
        clearedProducts=len(products),
        categories=remaining,
    )


@router.put('/categories', response_model=CategoryUpdateOut)
def update_category(
    payload: CategoryUpdateIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    old_name = payload.oldName.strip()
    new_name = payload.newName.strip()
    if not old_name or not new_name:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='Both old and new category names are required',
        )

    s = db.get(ShopSettings, admin.active_shop_id)
    if not s:
        raise HTTPException(status_code=404, detail='Shop settings not found')

    existing = _parse_categories(s.custom_categories_json)
    matched_idx = next((i for i, c in enumerate(existing) if c.lower() == old_name.lower()), None)
    if matched_idx is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail='Category not found')

    matched_old = existing[matched_idx]
    if any(i != matched_idx and c.lower() == new_name.lower() for i, c in enumerate(existing)):
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f'Category "{new_name}" already exists',
        )

    updated_categories = list(existing)
    updated_categories[matched_idx] = new_name
    s.custom_categories_json = json.dumps(updated_categories)

    products = db.scalars(
        select(Product).where(
            Product.shop_id == admin.active_shop_id,
            func.lower(Product.category) == matched_old.lower(),
        )
    ).all()
    now = datetime.now(timezone.utc)
    new_type = payload.productType.strip() if payload.productType and payload.productType.strip() else None
    for p in products:
        p.category = new_name
        if new_type is not None:
            p.product_type = new_type
        p.updated_at = now

    db.commit()
    return CategoryUpdateOut(
        oldName=matched_old,
        newName=new_name,
        updatedProducts=len(products),
        categories=updated_categories,
    )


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
    cat = payload.category.strip()
    if cat:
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
    cat = payload.category.strip()
    if cat:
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


def _safe_decimal(raw: str | None, default: Decimal | None = None) -> Decimal | None:
    if raw is None or not str(raw).strip():
        return default
    cleaned = str(raw).strip().replace('₹', '').replace(',', '').replace('%', '').strip()
    try:
        return Decimal(cleaned)
    except (InvalidOperation, ValueError):
        return None


@router.post('/import')
def import_products(
    payload: ProductImportIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    is_admin = user.role == 'admin'
    added = 0
    updated = 0
    skipped = 0
    errors: list[str] = []
    now = datetime.now(timezone.utc)

    for idx, row in enumerate(payload.products, start=1):
        name = row.name.strip()
        if not name:
            skipped += 1
            errors.append(f'Row {idx}: Product name is required')
            continue

        selling_dec = _safe_decimal(row.sellingPrice, Decimal('0'))
        if selling_dec is None or selling_dec < 0:
            skipped += 1
            errors.append(f'Row {idx} ({name}): Invalid selling price "{row.sellingPrice}"')
            continue

        cost_dec: Decimal | None = None
        if is_admin and row.costPrice is not None and str(row.costPrice).strip():
            cost_dec = _safe_decimal(row.costPrice)
            if cost_dec is None or cost_dec < 0:
                skipped += 1
                errors.append(f'Row {idx} ({name}): Invalid cost price "{row.costPrice}"')
                continue

        tax_dec = _safe_decimal(row.taxPercent, Decimal('0'))
        if tax_dec is None or tax_dec < 0:
            skipped += 1
            errors.append(f'Row {idx} ({name}): Invalid tax percent "{row.taxPercent}"')
            continue

        cat = row.category.strip()
        if cat:
            _ensure_custom_category(db, user.active_shop_id, cat)

        barcode_clean = row.barcode.strip() if row.barcode and row.barcode.strip() else None
        hsn_clean = row.hsnCode.strip() if row.hsnCode and row.hsnCode.strip() else None
        existing: Product | None = None

        if payload.mode == 'upsert':
            if barcode_clean:
                existing = db.scalar(
                    select(Product).where(
                        Product.shop_id == user.active_shop_id,
                        Product.barcode == barcode_clean,
                    )
                )
            if existing is None:
                existing = db.scalar(
                    select(Product).where(
                        Product.shop_id == user.active_shop_id,
                        func.lower(Product.name) == name.lower(),
                    )
                )

        if existing is not None:
            existing.stock_qty = max(0, existing.stock_qty + max(0, row.stockQty))
            if selling_dec > 0:
                existing.selling_price = selling_dec
            if is_admin and cost_dec is not None:
                existing.cost_price = cost_dec
            if tax_dec > 0:
                existing.tax_percent = tax_dec
            if cat:
                existing.category = cat
            if hsn_clean:
                existing.hsn_code = hsn_clean
            if barcode_clean and not existing.barcode:
                existing.barcode = barcode_clean
            existing.updated_at = now
            updated += 1
            continue

        p = Product(
            id=f'p-{uuid.uuid4().hex[:8]}',
            shop_id=user.active_shop_id,
            name=name,
            barcode=barcode_clean,
            hsn_code=hsn_clean,
            category=cat,
            product_type=row.productType.strip() or 'general_retail',
            unit=row.unit.strip() or 'pcs',
            selling_price=selling_dec,
            cost_price=cost_dec if is_admin else None,
            tax_percent=tax_dec,
            stock_qty=max(0, row.stockQty),
            min_stock_alert=max(0, row.minStockAlert),
            description=row.description.strip() if row.description and row.description.strip() else None,
            manufacturer=row.manufacturer.strip() if row.manufacturer and row.manufacturer.strip() else None,
            isbn=row.isbn.strip() if row.isbn and row.isbn.strip() else None,
            author=row.author.strip() if row.author and row.author.strip() else None,
            publisher=row.publisher.strip() if row.publisher and row.publisher.strip() else None,
            updated_at=now,
        )
        db.add(p)
        added += 1

    db.commit()
    return {
        'imported': added,
        'updated': updated,
        'skipped': skipped,
        'errors': errors,
    }
