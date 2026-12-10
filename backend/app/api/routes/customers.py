import uuid
from datetime import datetime, timedelta, timezone
from decimal import Decimal, ROUND_HALF_UP

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user, require_admin, serialize_bill
from app.db.models import Bill, Customer, CustomerLedgerEntry, ShopSettings, User
from app.db.session import get_db
from app.schemas.all import (
    CleanupHistoryIn,
    CleanupHistoryOut,
    CustomerLedgerEntryOut,
    CustomerOut,
    CustomerPaymentIn,
)

router = APIRouter(prefix='/customers', tags=['customers'])


def _cust_out(c: Customer) -> CustomerOut:
    return CustomerOut(
        id=c.id,
        name=c.name,
        mobile=c.mobile,
        address=c.address,
        totalSpent=f'{c.total_spent:.2f}',
        creditBalance=f'{c.credit_balance:.2f}',
        lastVisitAt=c.last_visit_at.isoformat() if c.last_visit_at else None,
    )


def run_zero_due_cleanup(db: Session, shop_id: str, retention_days: int) -> CleanupHistoryOut:
    """
    Unlinks customer info from settled bills and clears old ledger entries
    older than retention_days ONLY for customers with credit_balance <= 0.
    Preserves Bill History & GST/Sales Reports totals.
    """
    cutoff = datetime.now(timezone.utc) - timedelta(days=retention_days)
    all_customers = db.scalars(select(Customer).where(Customer.shop_id == shop_id)).all()

    zero_due_ids: list[str] = []
    skipped_due = 0
    for c in all_customers:
        if c.credit_balance <= Decimal('0.00'):
            zero_due_ids.append(c.id)
        else:
            skipped_due += 1

    cleared_bills = 0
    cleared_ledger = 0

    if zero_due_ids:
        old_bills = db.scalars(
            select(Bill).where(
                Bill.shop_id == shop_id,
                Bill.customer_id.in_(zero_due_ids),
                Bill.created_at <= cutoff,
            )
        ).all()
        for b in old_bills:
            b.customer_id = None
            b.customer_name = 'Cleared (Zero-Due)'
            b.customer_mobile = None
            cleared_bills += 1

        old_entries = db.scalars(
            select(CustomerLedgerEntry).where(
                CustomerLedgerEntry.shop_id == shop_id,
                CustomerLedgerEntry.customer_id.in_(zero_due_ids),
                CustomerLedgerEntry.date <= cutoff,
            )
        ).all()
        for e in old_entries:
            db.delete(e)
            cleared_ledger += 1

    s = db.get(ShopSettings, shop_id)
    if s:
        s.last_cleanup_at = datetime.now(timezone.utc)
    db.commit()

    return CleanupHistoryOut(
        clearedBills=cleared_bills,
        clearedLedgerEntries=cleared_ledger,
        skippedDueCustomers=skipped_due,
    )


@router.get('')
def list_customers(
    q: str = Query(default=''),
    page: int = Query(default=1, ge=1),
    pageSize: int = Query(default=15, ge=1, le=200),
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    # Throttled auto-cleanup if enabled by Admin (> 24h since last run)
    s = db.get(ShopSettings, user.active_shop_id)
    if s and s.auto_clear_history_days and s.auto_clear_history_days > 0:
        last_run = s.last_cleanup_at
        if last_run is not None and last_run.tzinfo is None:
            last_run = last_run.replace(tzinfo=timezone.utc)
        if last_run is None or (datetime.now(timezone.utc) - last_run) >= timedelta(hours=24):
            run_zero_due_cleanup(db, user.active_shop_id, s.auto_clear_history_days)

    stmt = select(Customer).where(Customer.shop_id == user.active_shop_id)
    if q.strip():
        like = f'%{q.strip()}%'
        stmt = stmt.where(or_(Customer.name.ilike(like), Customer.mobile.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.scalars(stmt.offset((page - 1) * pageSize).limit(pageSize)).all()
    return {
        'items': [_cust_out(c) for c in rows],
        'total': total,
        'page': page,
        'pageSize': pageSize,
    }


@router.post('/cleanup-history', response_model=CleanupHistoryOut)
def cleanup_customer_history(
    payload: CleanupHistoryIn,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    s = db.get(ShopSettings, admin.active_shop_id)
    days = payload.retentionDays if payload.retentionDays is not None else (
        s.auto_clear_history_days if s and s.auto_clear_history_days else 90
    )
    return run_zero_due_cleanup(db, admin.active_shop_id, days)


@router.get('/{customer_id}/ledger')
def get_customer_ledger(
    customer_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    c = db.get(Customer, customer_id)
    if not c or c.shop_id != user.active_shop_id:
        raise HTTPException(status_code=404, detail='Customer not found')

    entries = db.scalars(
        select(CustomerLedgerEntry)
        .where(
            CustomerLedgerEntry.customer_id == customer_id,
            CustomerLedgerEntry.shop_id == user.active_shop_id,
        )
        .order_by(CustomerLedgerEntry.date.desc())
    ).all()
    bills = db.scalars(
        select(Bill)
        .options(selectinload(Bill.items))
        .where(Bill.customer_id == customer_id, Bill.shop_id == user.active_shop_id)
        .order_by(Bill.created_at.desc())
    ).all()
    return {
        'entries': [
            CustomerLedgerEntryOut(
                id=e.id,
                customerId=e.customer_id,
                date=e.date.isoformat(),
                type=e.type,
                reference=e.reference,
                amount=f'{e.amount:.2f}',
                balanceAfter=f'{e.balance_after:.2f}',
                notes=e.notes,
            )
            for e in entries
        ],
        'bills': [serialize_bill(b, user.role) for b in bills],
    }


@router.post('/{customer_id}/payments')
def record_customer_payment(
    customer_id: str,
    payload: CustomerPaymentIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    c = db.get(Customer, customer_id)
    if not c or c.shop_id != user.active_shop_id:
        raise HTTPException(status_code=404, detail='Customer not found')

    pay = min(c.credit_balance, max(Decimal('0.00'), Decimal(payload.amount or '0')))
    pay = pay.quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)
    c.credit_balance = (c.credit_balance - pay).quantize(Decimal('0.01'), rounding=ROUND_HALF_UP)

    entry = CustomerLedgerEntry(
        id=f'l-{uuid.uuid4().hex[:8]}',
        shop_id=user.active_shop_id,
        customer_id=customer_id,
        date=datetime.now(timezone.utc),
        type='payment_received',
        reference=f'PAY-{uuid.uuid4().hex[:4].upper()}',
        amount=-pay,
        balance_after=c.credit_balance,
        notes=payload.notes or 'Cash/UPI due payment',
    )
    db.add(entry)
    db.commit()
    db.refresh(c)

    return {
        'customer': _cust_out(c),
        'entry': CustomerLedgerEntryOut(
            id=entry.id,
            customerId=entry.customer_id,
            date=entry.date.isoformat(),
            type=entry.type,
            reference=entry.reference,
            amount=f'{entry.amount:.2f}',
            balanceAfter=f'{entry.balance_after:.2f}',
            notes=entry.notes,
        ),
    }
