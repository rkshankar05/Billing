import json
import uuid
from datetime import datetime, timezone
from decimal import Decimal, ROUND_HALF_UP

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user, serialize_bill
from app.db.models import (
    Bill,
    BillLineItem,
    Customer,
    CustomerLedgerEntry,
    Product,
    ShopSettings,
    User,
)
from app.db.session import get_db
from app.schemas.all import BillOut, CreateBillIn, ReturnBillIn

router = APIRouter(prefix='/bills', tags=['bills'])

TWO = Decimal('0.01')


def r2(val: Decimal) -> Decimal:
    return val.quantize(TWO, rounding=ROUND_HALF_UP)


@router.get('')
def list_bills(
    q: str = Query(default=''),
    status: str = Query(default='all'),
    paymentMethod: str = Query(default='all'),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=15, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    stmt = (
        select(Bill)
        .options(selectinload(Bill.items))
        .where(Bill.shop_id == user.active_shop_id)
    )
    if q.strip():
        like = f'%{q.strip()}%'
        stmt = stmt.where(
            or_(
                Bill.bill_number.ilike(like),
                Bill.customer_name.ilike(like),
                Bill.customer_mobile.ilike(like),
            )
        )
    if status != 'all':
        stmt = stmt.where(Bill.status == status)
    if paymentMethod != 'all':
        stmt = stmt.where(Bill.payment_method == paymentMethod)

    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(
        stmt.order_by(Bill.created_at.desc()).offset((page - 1) * pageSize).limit(pageSize)
    ).all()

    return {
        'items': [serialize_bill(b, user.role) for b in rows],
        'total': total,
        'page': page,
        'pageSize': pageSize,
    }


@router.post('', response_model=BillOut)
def create_bill(
    payload: CreateBillIn,
    idempotency_key: str | None = Header(default=None, alias='Idempotency-Key'),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    key = (idempotency_key or payload.idempotencyKey).strip()
    if not key:
        raise HTTPException(status_code=400, detail='Idempotency-Key is required')

    existing = db.scalar(
        select(Bill)
        .options(selectinload(Bill.items))
        .where(Bill.shop_id == user.active_shop_id, Bill.idempotency_key == key)
    )
    if existing:
        return serialize_bill(existing, user.role)

    if payload.paymentMethod == 'credit' and (
        not payload.customerName.strip() or not payload.customerMobile.strip()
    ):
        raise HTTPException(
            status_code=400,
            detail='Customer name and mobile are required for Credit bills',
        )

    shop = db.get(ShopSettings, user.active_shop_id)
    tax_inclusive = shop.tax_inclusive if shop else True
    can_edit_price = user.role == 'admin' or user.can_edit_price

    items_subtotal = Decimal('0.00')
    item_discount_total = Decimal('0.00')
    taxable_sum = Decimal('0.00')
    tax_sum = Decimal('0.00')
    pre_bill_total = Decimal('0.00')
    total_cost = Decimal('0.00')
    line_models: list[BillLineItem] = []

    # Validate stock availability across all requested lines before billing
    requested_by_product: dict[str, int] = {}
    for item in payload.items:
        if item.quantity <= 0:
            raise HTTPException(status_code=400, detail=f'Quantity must be at least 1 for {item.name}')
        if item.productId:
            requested_by_product[item.productId] = requested_by_product.get(item.productId, 0) + item.quantity

    for prod_id, req_qty in requested_by_product.items():
        prod_check = db.get(Product, prod_id)
        if prod_check is not None and prod_check.shop_id == user.active_shop_id:
            if prod_check.stock_qty <= 0:
                raise HTTPException(
                    status_code=400,
                    detail=f'{prod_check.name} is out of stock (0 {prod_check.unit} available)',
                )
            if req_qty > prod_check.stock_qty:
                raise HTTPException(
                    status_code=400,
                    detail=f'Insufficient stock for {prod_check.name}: requested {req_qty}, only {prod_check.stock_qty} {prod_check.unit} available',
                )

    for item in payload.items:
        prod = db.get(Product, item.productId) if item.productId else None
        if prod is not None and prod.shop_id != user.active_shop_id:
            prod = None

        unit_price = (
            Decimal(item.unitPrice)
            if (can_edit_price or prod is None)
            else prod.selling_price
        )
        qty = Decimal(item.quantity)
        tax_rate = Decimal(item.taxPercent or '0')
        raw_disc = max(Decimal('0'), Decimal(item.discountValue or '0'))

        gross = r2(unit_price * qty)
        if item.discountMode == 'percent':
            disc = r2(gross * min(Decimal('100'), raw_disc) / Decimal('100'))
        else:
            disc = r2(min(gross, raw_disc))

        after_disc = max(Decimal('0.00'), gross - disc)
        item_tax_inclusive = item.taxInclusive if item.taxInclusive is not None else tax_inclusive
        if item_tax_inclusive and tax_rate > 0:
            divisor = Decimal('1') + (tax_rate / Decimal('100'))
            taxable = r2(after_disc / divisor)
            tax = r2(after_disc - taxable)
            line_total = after_disc
        else:
            taxable = after_disc
            tax = r2(taxable * tax_rate / Decimal('100'))
            line_total = r2(taxable + tax)

        items_subtotal += gross
        item_discount_total += disc
        taxable_sum += taxable
        tax_sum += tax
        pre_bill_total += line_total

        product_id = prod.id if prod else None
        batch_no: str | None = None

        if prod is None and item.saveToInventory:
            shop_cats: list[str] = []
            if shop and shop.custom_categories_json:
                try:
                    parsed = json.loads(shop.custom_categories_json)
                    if isinstance(parsed, list):
                        shop_cats = [str(c).strip() for c in parsed if str(c).strip()]
                except Exception:
                    shop_cats = []
            new_prod = Product(
                id=f'p-{uuid.uuid4().hex[:8]}',
                shop_id=user.active_shop_id,
                name=item.name.strip(),
                hsn_code=item.hsnCode.strip() if item.hsnCode else None,
                category=shop_cats[0] if shop_cats else '',
                product_type=shop.shop_category if shop else 'general_retail',
                unit=item.unit or 'pcs',
                selling_price=r2(unit_price),
                cost_price=r2(Decimal(item.costPrice)) if (user.role == 'admin' and item.costPrice) else None,
                tax_percent=tax_rate,
                stock_qty=0,
                min_stock_alert=5,
            )
            db.add(new_prod)
            db.flush()
            product_id = new_prod.id
            prod = new_prod

        if prod is not None:
            prod.stock_qty = max(0, prod.stock_qty - item.quantity)
            if prod.has_batches and prod.batches:
                chosen = None
                if item.batchId:
                    chosen = next((b for b in prod.batches if b.id == item.batchId), None)
                if chosen is None:
                    chosen = next(
                        (b for b in sorted(prod.batches, key=lambda x: x.expiry_date) if b.quantity > 0),
                        None,
                    )
                if chosen:
                    chosen.quantity = max(0, chosen.quantity - item.quantity)
                    batch_no = chosen.batch_no
            cost_unit = prod.cost_price if prod.cost_price is not None else Decimal(item.costPrice or '0')
            total_cost += cost_unit * qty
        else:
            total_cost += Decimal(item.costPrice or '0') * qty

        line_models.append(
            BillLineItem(
                id=f'li-{uuid.uuid4().hex[:8]}',
                product_id=product_id,
                name=item.name,
                hsn_code=(item.hsnCode.strip() if item.hsnCode else None) or (prod.hsn_code if prod else None),
                unit=item.unit,
                quantity=item.quantity,
                returned_quantity=0,
                unit_price=r2(unit_price),
                tax_percent=tax_rate,
                discount_amount=disc,
                taxable_amount=taxable,
                tax_amount=tax,
                line_total=line_total,
                batch_no=batch_no,
            )
        )

    raw_bill_disc = max(Decimal('0'), Decimal(payload.billDiscountValue or '0'))
    if payload.billDiscountMode == 'percent':
        bill_disc = r2(pre_bill_total * min(Decimal('100'), raw_bill_disc) / Decimal('100'))
    else:
        bill_disc = r2(min(pre_bill_total, raw_bill_disc))

    final_taxable = taxable_sum
    final_tax = tax_sum
    if bill_disc > 0 and pre_bill_total > 0:
        ratio = max(Decimal('0'), pre_bill_total - bill_disc) / pre_bill_total
        final_taxable = r2(taxable_sum * ratio)
        final_tax = r2(tax_sum * ratio)

    grand_total = max(Decimal('0.00'), r2(pre_bill_total - bill_disc))
    cash_recv = (
        Decimal(payload.cashReceived or str(grand_total))
        if payload.paymentMethod == 'cash'
        else grand_total
    )
    amount_paid = Decimal('0.00') if payload.paymentMethod == 'credit' else min(grand_total, r2(cash_recv))
    change_due = max(Decimal('0.00'), r2(cash_recv - grand_total)) if payload.paymentMethod == 'cash' else Decimal('0.00')
    balance_due = max(Decimal('0.00'), r2(grand_total - amount_paid))

    customer_id = payload.customerId
    if payload.customerMobile.strip() or payload.customerName.strip():
        cust = None
        if payload.customerMobile.strip():
            cust = db.scalar(
                select(Customer).where(
                    Customer.shop_id == user.active_shop_id,
                    Customer.mobile == payload.customerMobile.strip(),
                )
            )
        if not cust and customer_id:
            cand = db.get(Customer, customer_id)
            if cand and cand.shop_id == user.active_shop_id:
                cust = cand
        if not cust:
            cust = Customer(
                id=f'c-{uuid.uuid4().hex[:8]}',
                shop_id=user.active_shop_id,
                name=payload.customerName.strip() or 'Walk-in Customer',
                mobile=payload.customerMobile.strip(),
                total_spent=Decimal('0.00'),
                credit_balance=Decimal('0.00'),
            )
            db.add(cust)
            db.flush()
        customer_id = cust.id
        cust.total_spent = r2(cust.total_spent + grand_total)
        cust.credit_balance = r2(cust.credit_balance + balance_due)
        cust.last_visit_at = datetime.now(timezone.utc)

    bill_count = db.scalar(select(func.count(Bill.id)).where(Bill.shop_id == user.active_shop_id)) or 0
    prefix = (shop.invoice_prefix if shop and shop.invoice_prefix else 'INV-').strip() or 'INV-'
    bill_number = f'{prefix}{1001 + bill_count}'
    gross_profit = r2(final_taxable - total_cost)

    new_bill = Bill(
        id=f'bill-{uuid.uuid4().hex[:8]}',
        shop_id=user.active_shop_id,
        bill_number=bill_number,
        idempotency_key=key,
        created_at=datetime.now(timezone.utc),
        cashier_name=user.name,
        customer_id=customer_id,
        customer_name=payload.customerName.strip() or None,
        customer_mobile=payload.customerMobile.strip() or None,
        payment_method=payload.paymentMethod,
        status='completed',
        tax_inclusive=tax_inclusive,
        items=line_models,
        items_subtotal=r2(items_subtotal),
        item_discount_total=r2(item_discount_total),
        bill_discount_amount=bill_disc,
        taxable_total=r2(final_taxable),
        tax_total=r2(final_tax),
        grand_total=grand_total,
        amount_paid=amount_paid,
        change_due=change_due,
        balance_due=balance_due,
        gross_profit=gross_profit,
        notes=payload.notes,
    )
    db.add(new_bill)

    if customer_id and balance_due > 0:
        cust = db.get(Customer, customer_id)
        db.add(
            CustomerLedgerEntry(
                id=f'l-{uuid.uuid4().hex[:8]}',
                shop_id=user.active_shop_id,
                customer_id=customer_id,
                date=datetime.now(timezone.utc),
                type='bill_credit',
                reference=bill_number,
                amount=balance_due,
                balance_after=cust.credit_balance if cust else balance_due,
                notes='Credit bill',
            )
        )

    db.commit()
    db.refresh(new_bill)
    return serialize_bill(new_bill, user.role)


@router.post('/{bill_id}/cancel', response_model=BillOut)
def cancel_bill(
    bill_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    bill = db.scalar(
        select(Bill)
        .options(selectinload(Bill.items))
        .where(Bill.id == bill_id, Bill.shop_id == user.active_shop_id)
    )
    if not bill:
        raise HTTPException(status_code=404, detail='Bill not found')
    if bill.status == 'cancelled':
        raise HTTPException(status_code=400, detail='Bill already cancelled')

    bill.status = 'cancelled'
    for line in bill.items:
        remaining = line.quantity - line.returned_quantity
        if line.product_id and remaining > 0:
            prod = db.get(Product, line.product_id)
            if prod and prod.shop_id == user.active_shop_id:
                prod.stock_qty += remaining

    db.commit()
    db.refresh(bill)
    return serialize_bill(bill, user.role)


@router.post('/{bill_id}/return', response_model=BillOut)
def return_bill_items(
    bill_id: str,
    payload: ReturnBillIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    bill = db.scalar(
        select(Bill)
        .options(selectinload(Bill.items))
        .where(Bill.id == bill_id, Bill.shop_id == user.active_shop_id)
    )
    if not bill:
        raise HTTPException(status_code=404, detail='Bill not found')

    refund_sum = Decimal('0.00')
    for r in payload.items:
        line = next((li for li in bill.items if li.id == r.lineId), None)
        if not line:
            continue
        returnable = line.quantity - line.returned_quantity
        qty = min(returnable, max(0, r.quantity))
        if qty <= 0:
            continue
        line.returned_quantity += qty
        if line.product_id:
            prod = db.get(Product, line.product_id)
            if prod and prod.shop_id == user.active_shop_id:
                prod.stock_qty += qty
        per_unit = line.line_total / Decimal(max(1, line.quantity))
        refund_sum += r2(per_unit * Decimal(qty))

    all_returned = all(li.returned_quantity >= li.quantity for li in bill.items)
    bill.status = 'returned' if all_returned else 'partial_return'

    if bill.customer_id and bill.balance_due > 0 and refund_sum > 0:
        cust = db.get(Customer, bill.customer_id)
        if cust and cust.shop_id == user.active_shop_id:
            reduction = min(cust.credit_balance, refund_sum)
            cust.credit_balance = r2(cust.credit_balance - reduction)
            db.add(
                CustomerLedgerEntry(
                    id=f'l-{uuid.uuid4().hex[:8]}',
                    shop_id=user.active_shop_id,
                    customer_id=cust.id,
                    date=datetime.now(timezone.utc),
                    type='return_credit',
                    reference=bill.bill_number,
                    amount=-reduction,
                    balance_after=cust.credit_balance,
                    notes='Item return adjustment',
                )
            )

    db.commit()
    db.refresh(bill)
    return serialize_bill(bill, user.role)
