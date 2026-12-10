"""otp_real_invoice_hsn

Revision ID: 3f0b782f0323
Revises: d821028cd01a
Create Date: 2026-12-10 19:14:40.198447
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = '3f0b782f0323'
down_revision: Union[str, Sequence[str], None] = 'd821028cd01a'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _col_names(insp: sa.Inspector, table: str) -> set[str]:
    return {c['name'] for c in insp.get_columns(table)}


def _index_names(insp: sa.Inspector, table: str) -> set[str]:
    return {idx['name'] for idx in insp.get_indexes(table) if idx.get('name')}


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)

    if not insp.has_table('otp_challenges'):
        op.create_table(
            'otp_challenges',
            sa.Column('id', sa.String(length=64), nullable=False),
            sa.Column('identifier', sa.String(length=160), nullable=False),
            sa.Column('purpose', sa.String(length=24), nullable=False),
            sa.Column('code_hash', sa.String(length=160), nullable=False),
            sa.Column('expires_at', sa.DateTime(timezone=True), nullable=False),
            sa.Column('attempts', sa.Integer(), nullable=False),
            sa.Column('verified', sa.Boolean(), nullable=False),
            sa.Column('created_at', sa.DateTime(timezone=True), nullable=False),
            sa.PrimaryKeyConstraint('id'),
        )

    otp_idx = op.f('ix_otp_challenges_identifier')
    if otp_idx not in _index_names(sa.inspect(bind), 'otp_challenges'):
        op.create_index(otp_idx, 'otp_challenges', ['identifier'], unique=False)

    if 'hsn_code' not in _col_names(insp, 'bill_line_items'):
        op.add_column('bill_line_items', sa.Column('hsn_code', sa.String(length=24), nullable=True))

    if 'hsn_code' not in _col_names(insp, 'products'):
        op.add_column('products', sa.Column('hsn_code', sa.String(length=24), nullable=True))

    ss_cols = _col_names(insp, 'shop_settings')
    if 'upi_id' not in ss_cols:
        op.add_column('shop_settings', sa.Column('upi_id', sa.String(length=120), server_default='', nullable=False))
    if 'invoice_prefix' not in ss_cols:
        op.add_column('shop_settings', sa.Column('invoice_prefix', sa.String(length=24), server_default='INV-', nullable=False))
    if 'show_gst_breakdown' not in ss_cols:
        op.add_column('shop_settings', sa.Column('show_gst_breakdown', sa.Boolean(), server_default=sa.true(), nullable=False))
    if 'show_amount_in_words' not in ss_cols:
        op.add_column('shop_settings', sa.Column('show_amount_in_words', sa.Boolean(), server_default=sa.true(), nullable=False))
    if 'show_hsn_on_invoice' not in ss_cols:
        op.add_column('shop_settings', sa.Column('show_hsn_on_invoice', sa.Boolean(), server_default=sa.true(), nullable=False))

    if bind.dialect.name == 'postgresql':
        op.alter_column(
            'products',
            'product_type',
            existing_type=sa.VARCHAR(length=40),
            type_=sa.String(length=80),
            existing_nullable=False,
        )
        op.alter_column(
            'shop_settings',
            'shop_category',
            existing_type=sa.VARCHAR(length=40),
            type_=sa.String(length=80),
            existing_nullable=False,
        )


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    if bind.dialect.name == 'postgresql':
        op.alter_column(
            'shop_settings',
            'shop_category',
            existing_type=sa.String(length=80),
            type_=sa.VARCHAR(length=40),
            existing_nullable=False,
        )
        op.alter_column(
            'products',
            'product_type',
            existing_type=sa.String(length=80),
            type_=sa.VARCHAR(length=40),
            existing_nullable=False,
        )

    ss_cols = _col_names(insp, 'shop_settings')
    for col in ('show_hsn_on_invoice', 'show_amount_in_words', 'show_gst_breakdown', 'invoice_prefix', 'upi_id'):
        if col in ss_cols:
            op.drop_column('shop_settings', col)

    if 'hsn_code' in _col_names(insp, 'products'):
        op.drop_column('products', 'hsn_code')
    if 'hsn_code' in _col_names(insp, 'bill_line_items'):
        op.drop_column('bill_line_items', 'hsn_code')

    if insp.has_table('otp_challenges'):
        otp_idx = op.f('ix_otp_challenges_identifier')
        if otp_idx in _index_names(insp, 'otp_challenges'):
            op.drop_index(otp_idx, table_name='otp_challenges')
        op.drop_table('otp_challenges')
