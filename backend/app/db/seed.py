import json
from datetime import datetime, timedelta, timezone
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.db.models import Customer, Product, ProductBatch, Shop, ShopSettings, User

DEMO_SHOP_ID = 'shop-demo'


def seed_initial_data(db: Session) -> None:
    if db.scalar(select(User.id).limit(1)) is not None:
        return

    now = datetime.now(timezone.utc)
    future_22 = (now + timedelta(days=22)).date().isoformat()
    future_260 = (now + timedelta(days=260)).date().isoformat()
    future_140 = (now + timedelta(days=140)).date().isoformat()

    db.add(
        Shop(
            id=DEMO_SHOP_ID,
            owner_id='u-admin',
            name='Shree Ganesh Mart & Pharmacy',
            created_at=now,
        )
    )
    db.flush()

    db.add(
        ShopSettings(
            shop_id=DEMO_SHOP_ID,
            shop_name='Shree Ganesh Mart & Pharmacy',
            shop_category='general_retail',
            phone='9876543210',
            address='14, Main Bazaar Road, Near Clock Tower',
            gstin='27AABCU9603R1ZM',
            currency_symbol='₹',
            tax_inclusive=True,
            default_paper_size='80mm',
            cashier_max_discount_pct=10,
            invoice_footer='Thank you for shopping with us!',
            custom_categories_json=json.dumps(['Medicines', 'Stationery', 'Books', 'Grocery']),
            setup_completed=False,
        )
    )

    db.add_all(
        [
            User(
                id='u-admin',
                shop_id=DEMO_SHOP_ID,
                name='Rajesh Sharma (Owner)',
                username='admin',
                email='admin@vyaparbill.local',
                mobile='9876543210',
                password_hash=hash_password('password'),
                role='admin',
                can_edit_price=True,
            ),
            User(
                id='u-cashier',
                shop_id=DEMO_SHOP_ID,
                name='Amit Verma (Cashier)',
                username='cashier',
                email=None,
                mobile='9876543211',
                password_hash=hash_password('password'),
                role='cashier',
                can_edit_price=False,
            ),
        ]
    )

    p1 = Product(
        id='p-1',
        shop_id=DEMO_SHOP_ID,
        name='Paracetamol 650mg Strip (15 Tabs)',
        barcode='890123450001',
        category='Medicines',
        product_type='pharmacy',
        unit='strip',
        selling_price=Decimal('32.00'),
        cost_price=Decimal('21.50'),
        tax_percent=Decimal('12.00'),
        stock_qty=48,
        min_stock_alert=15,
        has_batches=True,
        manufacturer='Cipla / Apex',
        color_hex='#0ea5e9',
        shape_3d='box',
        width_cm=11,
        height_cm=2,
        depth_cm=7,
    )
    p1.batches = [
        ProductBatch(
            id='b-101',
            batch_no='PCM-24A',
            expiry_date=future_22,
            quantity=18,
            cost_price=Decimal('21.00'),
        ),
        ProductBatch(
            id='b-102',
            batch_no='PCM-25B',
            expiry_date=future_260,
            quantity=30,
            cost_price=Decimal('22.00'),
        ),
    ]

    p2 = Product(
        id='p-2',
        shop_id=DEMO_SHOP_ID,
        name='Cough Syrup Herbal 100ml',
        barcode='890123450002',
        category='Medicines',
        product_type='pharmacy',
        unit='bottle',
        selling_price=Decimal('115.00'),
        cost_price=Decimal('78.00'),
        tax_percent=Decimal('12.00'),
        stock_qty=8,
        min_stock_alert=10,
        has_batches=True,
        manufacturer='Dabur / Himalaya',
        color_hex='#10b981',
        shape_3d='bottle',
        width_cm=5,
        height_cm=13,
        depth_cm=5,
    )
    p2.batches = [
        ProductBatch(
            id='b-201',
            batch_no='SYR-88',
            expiry_date=future_140,
            quantity=8,
            cost_price=Decimal('78.00'),
        )
    ]

    db.add_all(
        [
            p1,
            p2,
            Product(
                id='p-3',
                shop_id=DEMO_SHOP_ID,
                name='Classmate Long Notebook 172 Pages',
                barcode='890123450003',
                category='Stationery',
                product_type='stationery',
                unit='pcs',
                selling_price=Decimal('65.00'),
                cost_price=Decimal('46.00'),
                tax_percent=Decimal('12.00'),
                stock_qty=120,
                min_stock_alert=25,
                color_hex='#6366f1',
                shape_3d='book',
                width_cm=21,
                height_cm=29,
                depth_cm=2,
            ),
            Product(
                id='p-4',
                shop_id=DEMO_SHOP_ID,
                name='Atomic Habits (Paperback)',
                barcode='9781847941831',
                category='Books',
                product_type='books',
                unit='pcs',
                selling_price=Decimal('499.00'),
                cost_price=Decimal('320.00'),
                tax_percent=Decimal('0.00'),
                stock_qty=14,
                min_stock_alert=5,
                isbn='9781847941831',
                author='James Clear',
                publisher='Penguin Random House',
                color_hex='#f59e0b',
                shape_3d='book',
                width_cm=15,
                height_cm=23,
                depth_cm=3,
            ),
            Product(
                id='p-5',
                shop_id=DEMO_SHOP_ID,
                name='Aashirvaad Whole Wheat Atta 5kg',
                barcode='890123450005',
                category='Grocery',
                product_type='grocery',
                unit='bag',
                selling_price=Decimal('285.00'),
                cost_price=Decimal('248.00'),
                tax_percent=Decimal('5.00'),
                stock_qty=22,
                min_stock_alert=8,
                color_hex='#d97706',
                shape_3d='box',
                width_cm=24,
                height_cm=34,
                depth_cm=12,
            ),
            Product(
                id='p-6',
                shop_id=DEMO_SHOP_ID,
                name='Tata Tea Gold 500g',
                barcode='890123450006',
                category='Grocery',
                product_type='grocery',
                unit='pack',
                selling_price=Decimal('295.00'),
                cost_price=Decimal('252.00'),
                tax_percent=Decimal('5.00'),
                stock_qty=0,
                min_stock_alert=6,
                color_hex='#b91c1c',
                shape_3d='box',
                width_cm=14,
                height_cm=20,
                depth_cm=7,
            ),
        ]
    )

    db.add_all(
        [
            Customer(
                id='c-1',
                shop_id=DEMO_SHOP_ID,
                name='Suresh Kirana Store',
                mobile='9820011223',
                address='Shop 4, Station Road',
                total_spent=Decimal('4850.00'),
                credit_balance=Decimal('850.00'),
                last_visit_at=now - timedelta(days=1),
            ),
            Customer(
                id='c-2',
                shop_id=DEMO_SHOP_ID,
                name='Priya Nair',
                mobile='9811122334',
                address='B-12, Shanti Nagar',
                total_spent=Decimal('1240.00'),
                credit_balance=Decimal('0.00'),
                last_visit_at=now - timedelta(days=2),
            ),
        ]
    )

    db.commit()
