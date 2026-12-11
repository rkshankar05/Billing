from datetime import datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    DateTime,
    ForeignKey,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Shop(Base):
    __tablename__ = 'shops'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    owner_id: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class User(Base):
    __tablename__ = 'users'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey('shops.id', ondelete='CASCADE'), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    username: Mapped[str] = mapped_column(String(120), unique=True, index=True, nullable=False)
    email: Mapped[str | None] = mapped_column(String(160), unique=True, index=True, nullable=True)
    mobile: Mapped[str | None] = mapped_column(String(24), unique=True, index=True, nullable=True)
    password_hash: Mapped[str] = mapped_column(String(256), nullable=False)
    role: Mapped[str] = mapped_column(String(20), nullable=False, default='cashier')
    can_edit_price: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)

    @property
    def active_shop_id(self) -> str:
        runtime_id = getattr(self, '_runtime_shop_id', None)
        return str(runtime_id) if runtime_id else self.shop_id

    @active_shop_id.setter
    def active_shop_id(self, value: str) -> None:
        self._runtime_shop_id = value


class ShopSettings(Base):
    __tablename__ = 'shop_settings'

    shop_id: Mapped[str] = mapped_column(ForeignKey('shops.id', ondelete='CASCADE'), primary_key=True)
    shop_name: Mapped[str] = mapped_column(String(160), nullable=False)
    shop_category: Mapped[str] = mapped_column(String(80), nullable=False, default='General Retail')
    phone: Mapped[str] = mapped_column(String(32), nullable=False, default='')
    address: Mapped[str] = mapped_column(Text, nullable=False, default='')
    gstin: Mapped[str] = mapped_column(String(32), nullable=False, default='')
    currency_symbol: Mapped[str] = mapped_column(String(8), nullable=False, default='₹')
    tax_inclusive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    default_paper_size: Mapped[str] = mapped_column(String(10), nullable=False, default='80mm')
    cashier_max_discount_pct: Mapped[int] = mapped_column(Integer, nullable=False, default=10)
    invoice_footer: Mapped[str] = mapped_column(Text, nullable=False, default='')
    setup_completed: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    custom_categories_json: Mapped[str] = mapped_column(Text, nullable=False, default='[]')
    auto_clear_history_days: Mapped[int | None] = mapped_column(Integer, nullable=True, default=None)
    last_cleanup_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True, default=None)
    upi_id: Mapped[str] = mapped_column(String(120), nullable=False, default='')
    invoice_prefix: Mapped[str] = mapped_column(String(24), nullable=False, default='INV-')
    show_gst_breakdown: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_amount_in_words: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_hsn_on_invoice: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    default_gst_percent: Mapped[str] = mapped_column(String(12), nullable=False, default='0')
    logo_url: Mapped[str | None] = mapped_column(Text, nullable=True, default=None)
    logo_public_id: Mapped[str | None] = mapped_column(String(200), nullable=True, default=None)
    tagline: Mapped[str] = mapped_column(String(200), nullable=False, default='Quality products. Better service.')
    brand_color: Mapped[str] = mapped_column(String(16), nullable=False, default='#171717')
    invoice_template: Mapped[str] = mapped_column(String(24), nullable=False, default='modern')
    show_logo_on_invoice: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    show_customer_on_invoice: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)


class Product(Base):
    __tablename__ = 'products'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey('shops.id', ondelete='CASCADE'), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(200), index=True, nullable=False)
    barcode: Mapped[str | None] = mapped_column(String(64), index=True, nullable=True)
    hsn_code: Mapped[str | None] = mapped_column(String(24), nullable=True)
    category: Mapped[str] = mapped_column(String(80), nullable=False, default='')
    product_type: Mapped[str] = mapped_column(String(80), nullable=False, default='General Retail')
    unit: Mapped[str] = mapped_column(String(24), nullable=False, default='pcs')
    selling_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    cost_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    tax_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False, default=Decimal('0.00'))
    stock_qty: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    min_stock_alert: Mapped[int] = mapped_column(Integer, nullable=False, default=5)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)
    has_batches: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    manufacturer: Mapped[str | None] = mapped_column(String(120), nullable=True)
    isbn: Mapped[str | None] = mapped_column(String(32), index=True, nullable=True)
    author: Mapped[str | None] = mapped_column(String(120), nullable=True)
    publisher: Mapped[str | None] = mapped_column(String(120), nullable=True)
    image_data_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    image_public_id: Mapped[str | None] = mapped_column(String(200), nullable=True)
    color_hex: Mapped[str | None] = mapped_column(String(16), nullable=True)
    shape_3d: Mapped[str | None] = mapped_column(String(20), nullable=True)
    width_cm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    height_cm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    depth_cm: Mapped[int | None] = mapped_column(Integer, nullable=True)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)

    batches: Mapped[list['ProductBatch']] = relationship(
        back_populates='product', cascade='all, delete-orphan'
    )


class ProductBatch(Base):
    __tablename__ = 'product_batches'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    product_id: Mapped[str] = mapped_column(ForeignKey('products.id', ondelete='CASCADE'), index=True)
    batch_no: Mapped[str] = mapped_column(String(64), nullable=False)
    expiry_date: Mapped[str] = mapped_column(String(16), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    cost_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)

    product: Mapped['Product'] = relationship(back_populates='batches')


class Customer(Base):
    __tablename__ = 'customers'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey('shops.id', ondelete='CASCADE'), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    mobile: Mapped[str] = mapped_column(String(24), index=True, nullable=False, default='')
    address: Mapped[str | None] = mapped_column(Text, nullable=True)
    total_spent: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal('0.00'))
    credit_balance: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False, default=Decimal('0.00'))
    last_visit_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CustomerLedgerEntry(Base):
    __tablename__ = 'customer_ledger'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey('shops.id', ondelete='CASCADE'), index=True, nullable=False)
    customer_id: Mapped[str] = mapped_column(ForeignKey('customers.id', ondelete='CASCADE'), index=True)
    date: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    type: Mapped[str] = mapped_column(String(32), nullable=False)
    reference: Mapped[str] = mapped_column(String(64), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    balance_after: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)


class Bill(Base):
    __tablename__ = 'bills'
    __table_args__ = (
        UniqueConstraint('shop_id', 'bill_number', name='uq_shop_bill_number'),
        UniqueConstraint('shop_id', 'idempotency_key', name='uq_shop_idempotency_key'),
    )

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey('shops.id', ondelete='CASCADE'), index=True, nullable=False)
    bill_number: Mapped[str] = mapped_column(String(32), index=True, nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(80), index=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    cashier_name: Mapped[str] = mapped_column(String(120), nullable=False)
    customer_id: Mapped[str | None] = mapped_column(ForeignKey('customers.id', ondelete='SET NULL'), index=True, nullable=True)
    customer_name: Mapped[str | None] = mapped_column(String(120), nullable=True)
    customer_mobile: Mapped[str | None] = mapped_column(String(24), nullable=True)
    payment_method: Mapped[str] = mapped_column(String(20), nullable=False)
    status: Mapped[str] = mapped_column(String(24), nullable=False, default='completed')
    tax_inclusive: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    items_subtotal: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    item_discount_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    bill_discount_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    taxable_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    tax_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    grand_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    amount_paid: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    change_due: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    balance_due: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    gross_profit: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)

    items: Mapped[list['BillLineItem']] = relationship(
        back_populates='bill', cascade='all, delete-orphan'
    )


class BillLineItem(Base):
    __tablename__ = 'bill_line_items'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    bill_id: Mapped[str] = mapped_column(ForeignKey('bills.id', ondelete='CASCADE'), index=True)
    product_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    unit: Mapped[str] = mapped_column(String(24), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    returned_quantity: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    unit_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    tax_percent: Mapped[Decimal] = mapped_column(Numeric(5, 2), nullable=False)
    discount_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    taxable_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    tax_amount: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    line_total: Mapped[Decimal] = mapped_column(Numeric(12, 2), nullable=False)
    batch_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    hsn_code: Mapped[str | None] = mapped_column(String(24), nullable=True)

    bill: Mapped['Bill'] = relationship(back_populates='items')


class HeldBill(Base):
    __tablename__ = 'held_bills'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey('shops.id', ondelete='CASCADE'), index=True, nullable=False)
    label: Mapped[str] = mapped_column(String(160), nullable=False)
    cart_json: Mapped[str] = mapped_column(Text, nullable=False)
    held_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)


class StockPurchase(Base):
    __tablename__ = 'stock_purchases'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    shop_id: Mapped[str] = mapped_column(ForeignKey('shops.id', ondelete='CASCADE'), index=True, nullable=False)
    supplier_name: Mapped[str] = mapped_column(String(160), nullable=False)
    invoice_ref: Mapped[str] = mapped_column(String(80), nullable=False)
    purchased_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
    total_cost: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)

    items: Mapped[list['StockPurchaseItem']] = relationship(
        back_populates='purchase', cascade='all, delete-orphan'
    )


class StockPurchaseItem(Base):
    __tablename__ = 'stock_purchase_items'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    purchase_id: Mapped[str] = mapped_column(ForeignKey('stock_purchases.id', ondelete='CASCADE'), index=True)
    product_id: Mapped[str] = mapped_column(String(64), nullable=False)
    product_name: Mapped[str] = mapped_column(String(200), nullable=False)
    quantity: Mapped[int] = mapped_column(Integer, nullable=False)
    cost_price: Mapped[Decimal | None] = mapped_column(Numeric(12, 2), nullable=True)
    batch_no: Mapped[str | None] = mapped_column(String(64), nullable=True)
    expiry_date: Mapped[str | None] = mapped_column(String(16), nullable=True)

    purchase: Mapped['StockPurchase'] = relationship(back_populates='items')


class OtpChallenge(Base):
    __tablename__ = 'otp_challenges'

    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    identifier: Mapped[str] = mapped_column(String(160), index=True, nullable=False)
    purpose: Mapped[str] = mapped_column(String(24), nullable=False)
    code_hash: Mapped[str] = mapped_column(String(160), nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    attempts: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    verified: Mapped[bool] = mapped_column(Boolean, nullable=False, default=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False, default=utcnow)
