from datetime import datetime, timedelta, timezone
from decimal import Decimal

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user, serialize_bill, serialize_product
from app.db.models import Bill, Customer, Product, User
from app.db.session import get_db

router = APIRouter(prefix='/dashboard', tags=['dashboard'])


@router.get('')
def get_dashboard(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    is_admin = user.role == 'admin'
    now = datetime.now(timezone.utc)
    today_str = now.date().isoformat()

    bills = db.scalars(
        select(Bill)
        .options(selectinload(Bill.items))
        .where(Bill.shop_id == user.active_shop_id)
        .order_by(Bill.created_at.desc())
    ).all()
    products = db.scalars(
        select(Product)
        .options(selectinload(Product.batches))
        .where(Product.shop_id == user.active_shop_id)
    ).all()
    customers = db.scalars(select(Customer).where(Customer.shop_id == user.active_shop_id)).all()

    active_bills = [b for b in bills if b.status != 'cancelled']
    today_bills = [b for b in active_bills if b.created_at.date().isoformat() == today_str]

    today_sales = sum((b.grand_total for b in today_bills), Decimal('0.00'))
    today_profit = sum((b.gross_profit or Decimal('0.00') for b in today_bills), Decimal('0.00'))
    stock_value = sum(
        ((p.cost_price if p.cost_price is not None else p.selling_price) * p.stock_qty for p in products),
        Decimal('0.00'),
    )
    total_dues = sum((c.credit_balance for c in customers), Decimal('0.00'))

    low_stock = [
        serialize_product(p, user.role)
        for p in products
        if 0 < p.stock_qty <= p.min_stock_alert
    ]
    out_of_stock = [serialize_product(p, user.role) for p in products if p.stock_qty <= 0]

    soon_cutoff = (now + timedelta(days=45)).date().isoformat()
    expiring_soon = []
    for p in products:
        for b in p.batches:
            if b.quantity > 0 and b.expiry_date <= soon_cutoff:
                expiring_soon.append(
                    {
                        'productId': p.id,
                        'productName': p.name,
                        'batchNo': b.batch_no,
                        'expiryDate': b.expiry_date,
                        'quantity': b.quantity,
                    }
                )

    sales_trend = []
    for i in range(7):
        day = (now - timedelta(days=6 - i)).date().isoformat()
        day_bills = [b for b in active_bills if b.created_at.date().isoformat() == day]
        day_sum = sum((b.grand_total for b in day_bills), Decimal('0.00'))
        sales_trend.append(
            {'date': day[5:], 'sales': float(day_sum), 'bills': len(day_bills)}
        )

    method_totals: dict[str, Decimal] = {}
    for b in active_bills:
        m = b.payment_method.upper()
        method_totals[m] = method_totals.get(m, Decimal('0.00')) + b.grand_total
    payment_breakdown = [{'method': k, 'amount': float(v)} for k, v in method_totals.items()]

    return {
        'todaySales': f'{today_sales:.2f}',
        'todayGrossProfit': f'{today_profit:.2f}' if is_admin else None,
        'todayBillCount': len(today_bills),
        'totalStockValue': f'{stock_value:.2f}' if is_admin else None,
        'totalCustomerDues': f'{total_dues:.2f}',
        'lowStockItems': low_stock,
        'outOfStockItems': out_of_stock,
        'expiringSoonItems': expiring_soon,
        'recentBills': [serialize_bill(b, user.role) for b in bills[:6]],
        'salesTrend7d': sales_trend,
        'paymentBreakdown': payment_breakdown,
    }
