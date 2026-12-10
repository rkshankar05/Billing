from fastapi import Depends, Header, HTTPException, status
from sqlalchemy.orm import Session

from app.core.security import decode_token
from app.db.models import Bill, Product, Shop, User
from app.db.session import get_db
from app.schemas.all import (
    AuthUserOut,
    BillLineItemOut,
    BillOut,
    DimensionsCm,
    ProductBatchOut,
    ProductOut,
)


def get_current_user(
    authorization: str | None = Header(default=None),
    db: Session = Depends(get_db),
) -> User:
    if not authorization or not authorization.startswith('Bearer '):
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Missing access token')
    token = authorization.removeprefix('Bearer ').strip()
    try:
        payload = decode_token(token, 'access')
        user_id = str(payload.get('sub', ''))
        token_shop_id = payload.get('shop_id')
    except Exception:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='Invalid or expired token')

    user = db.get(User, user_id)
    if not user:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail='User not found')

    if token_shop_id and token_shop_id != user.shop_id:
        if user.role != 'admin':
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Shop access denied')
        shop = db.get(Shop, str(token_shop_id))
        if not shop or shop.owner_id != user.id:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Shop access denied')
        user.active_shop_id = shop.id
    else:
        user.active_shop_id = user.shop_id

    return user


def require_admin(user: User = Depends(get_current_user)) -> User:
    if user.role != 'admin':
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail='Admin access required')
    return user


def serialize_user(u: User) -> AuthUserOut:
    return AuthUserOut(
        id=u.id,
        shopId=u.active_shop_id,
        name=u.name,
        username=u.username,
        email=u.email,
        mobile=u.mobile,
        role=u.role,
        canEditPrice=u.can_edit_price,
    )


def serialize_product(p: Product, role: str) -> ProductOut:
    is_admin = role == 'admin'
    batches = [
        ProductBatchOut(
            id=b.id,
            batchNo=b.batch_no,
            expiryDate=b.expiry_date,
            quantity=b.quantity,
            costPrice=f'{b.cost_price:.2f}' if is_admin and b.cost_price is not None else None,
        )
        for b in p.batches
    ]
    dims = (
        DimensionsCm(
            width=p.width_cm or 10,
            height=p.height_cm or 15,
            depth=p.depth_cm or 6,
        )
        if p.width_cm or p.height_cm or p.depth_cm
        else None
    )
    return ProductOut(
        id=p.id,
        name=p.name,
        barcode=p.barcode,
        hsnCode=p.hsn_code,
        category=p.category,
        productType=p.product_type,
        unit=p.unit,
        sellingPrice=f'{p.selling_price:.2f}',
        costPrice=f'{p.cost_price:.2f}' if is_admin and p.cost_price is not None else None,
        taxPercent=str(p.tax_percent).rstrip('0').rstrip('.') if '.' in str(p.tax_percent) else str(p.tax_percent),
        stockQty=p.stock_qty,
        minStockAlert=p.min_stock_alert,
        description=p.description,
        hasBatches=p.has_batches,
        batches=batches or None,
        manufacturer=p.manufacturer,
        isbn=p.isbn,
        author=p.author,
        publisher=p.publisher,
        imageDataUrl=p.image_data_url,
        imagePublicId=p.image_public_id,
        colorHex=p.color_hex,
        shape3d=p.shape_3d,
        dimensionsCm=dims,
        updatedAt=p.updated_at.isoformat(),
    )


def serialize_bill(b: Bill, role: str) -> BillOut:
    is_admin = role == 'admin'
    return BillOut(
        id=b.id,
        billNumber=b.bill_number,
        idempotencyKey=b.idempotency_key,
        createdAt=b.created_at.isoformat(),
        cashierName=b.cashier_name,
        customerId=b.customer_id,
        customerName=b.customer_name,
        customerMobile=b.customer_mobile,
        paymentMethod=b.payment_method,
        status=b.status,
        taxInclusive=b.tax_inclusive,
        items=[
            BillLineItemOut(
                id=li.id,
                productId=li.product_id,
                name=li.name,
                hsnCode=li.hsn_code,
                unit=li.unit,
                quantity=li.quantity,
                returnedQuantity=li.returned_quantity,
                unitPrice=f'{li.unit_price:.2f}',
                taxPercent=str(li.tax_percent).rstrip('0').rstrip('.') if '.' in str(li.tax_percent) else str(li.tax_percent),
                discountAmount=f'{li.discount_amount:.2f}',
                taxableAmount=f'{li.taxable_amount:.2f}',
                taxAmount=f'{li.tax_amount:.2f}',
                lineTotal=f'{li.line_total:.2f}',
                batchNo=li.batch_no,
            )
            for li in b.items
        ],
        itemsSubtotal=f'{b.items_subtotal:.2f}',
        itemDiscountTotal=f'{b.item_discount_total:.2f}',
        billDiscountAmount=f'{b.bill_discount_amount:.2f}',
        taxableTotal=f'{b.taxable_total:.2f}',
        taxTotal=f'{b.tax_total:.2f}',
        grandTotal=f'{b.grand_total:.2f}',
        amountPaid=f'{b.amount_paid:.2f}',
        changeDue=f'{b.change_due:.2f}',
        balanceDue=f'{b.balance_due:.2f}',
        grossProfit=f'{b.gross_profit:.2f}' if is_admin and b.gross_profit is not None else None,
        notes=b.notes,
    )
