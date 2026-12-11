import uuid
from datetime import datetime, timezone
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.db.models import Product, ProductBatch, StockPurchase, StockPurchaseItem, User
from app.db.session import get_db
from app.schemas.all import StockPurchaseIn, StockPurchaseItemOut, StockPurchaseOut

router = APIRouter(prefix='/purchases', tags=['purchases'])


def _to_out(p: StockPurchase, is_admin: bool) -> StockPurchaseOut:
    return StockPurchaseOut(
        id=p.id,
        supplierName=p.supplier_name,
        invoiceRef=p.invoice_ref,
        purchasedAt=p.purchased_at.isoformat(),
        totalCost=f'{p.total_cost:.2f}' if is_admin and p.total_cost is not None else None,
        items=[
            StockPurchaseItemOut(
                productId=i.product_id,
                productName=i.product_name,
                quantity=i.quantity,
                costPrice=f'{i.cost_price:.2f}' if is_admin and i.cost_price is not None else None,
                sellingPrice=None,
                batchNo=i.batch_no,
                expiryDate=i.expiry_date,
            )
            for i in p.items
        ],
    )


@router.get('', response_model=list[StockPurchaseOut])
def list_purchases(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(StockPurchase)
        .options(selectinload(StockPurchase.items))
        .where(StockPurchase.shop_id == user.active_shop_id)
        .order_by(StockPurchase.purchased_at.desc())
    ).all()
    return [_to_out(p, user.role == 'admin') for p in rows]


@router.post('', response_model=StockPurchaseOut)
def create_purchase(
    payload: StockPurchaseIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    is_admin = user.role == 'admin'
    total_cost = Decimal('0.00')
    items: list[StockPurchaseItem] = []

    for it in payload.items:
        prod = db.get(Product, it.productId)
        cost_dec: Decimal | None = None
        if is_admin and it.costPrice is not None and it.costPrice.strip():
            try:
                cost_dec = Decimal(it.costPrice.strip())
                if cost_dec < 0:
                    raise ValueError('negative')
            except (InvalidOperation, ValueError):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f'Invalid cost price "{it.costPrice}" for {it.productName}',
                )

        sell_dec: Decimal | None = None
        if is_admin and it.sellingPrice is not None and it.sellingPrice.strip():
            try:
                sell_dec = Decimal(it.sellingPrice.strip())
                if sell_dec < 0:
                    raise ValueError('negative')
            except (InvalidOperation, ValueError):
                raise HTTPException(
                    status_code=status.HTTP_400_BAD_REQUEST,
                    detail=f'Invalid selling price "{it.sellingPrice}" for {it.productName}',
                )

        if prod and prod.shop_id == user.active_shop_id:
            prod.stock_qty += it.quantity
            if cost_dec is not None:
                prod.cost_price = cost_dec.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            if sell_dec is not None and sell_dec > 0:
                prod.selling_price = sell_dec.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
            if it.batchNo and it.expiryDate:
                prod.has_batches = True
                prod.batches.append(
                    ProductBatch(
                        id=f'b-{uuid.uuid4().hex[:6]}',
                        batch_no=it.batchNo,
                        expiry_date=it.expiryDate,
                        quantity=it.quantity,
                        cost_price=cost_dec,
                    )
                )
            prod.updated_at = datetime.now(timezone.utc)
        if cost_dec is not None:
            total_cost += cost_dec * Decimal(it.quantity)

        items.append(
            StockPurchaseItem(
                id=f'pi-{uuid.uuid4().hex[:8]}',
                product_id=it.productId,
                product_name=it.productName,
                quantity=it.quantity,
                cost_price=cost_dec,
                batch_no=it.batchNo,
                expiry_date=it.expiryDate,
            )
        )

    purchase = StockPurchase(
        id=f'pur-{uuid.uuid4().hex[:8]}',
        shop_id=user.active_shop_id,
        supplier_name=payload.supplierName,
        invoice_ref=payload.invoiceRef,
        purchased_at=datetime.now(timezone.utc),
        total_cost=total_cost.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP) if is_admin else None,
        items=items,
    )
    db.add(purchase)
    db.commit()
    db.refresh(purchase)
    return _to_out(purchase, is_admin)
