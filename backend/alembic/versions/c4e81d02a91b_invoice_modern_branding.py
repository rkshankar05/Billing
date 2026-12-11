"""invoice_modern_branding

Revision ID: c4e81d02a91b
Revises: a91c4e21b80f
Create Date: 2026-12-11 20:52:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'c4e81d02a91b'
down_revision: Union[str, Sequence[str], None] = 'a91c4e21b80f'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _col_names(insp: sa.Inspector, table: str) -> set[str]:
    return {c['name'] for c in insp.get_columns(table)}


def upgrade() -> None:
    insp = sa.inspect(op.get_bind())
    ss_cols = _col_names(insp, 'shop_settings')
    if 'tagline' not in ss_cols:
        op.add_column(
            'shop_settings',
            sa.Column(
                'tagline',
                sa.String(length=200),
                server_default='Quality products. Better service.',
                nullable=False,
            ),
        )
    if 'brand_color' not in ss_cols:
        op.add_column(
            'shop_settings',
            sa.Column('brand_color', sa.String(length=16), server_default='#171717', nullable=False),
        )
    if 'invoice_template' not in ss_cols:
        op.add_column(
            'shop_settings',
            sa.Column('invoice_template', sa.String(length=24), server_default='modern', nullable=False),
        )
    if 'show_logo_on_invoice' not in ss_cols:
        op.add_column(
            'shop_settings',
            sa.Column('show_logo_on_invoice', sa.Boolean(), server_default=sa.true(), nullable=False),
        )
    if 'show_customer_on_invoice' not in ss_cols:
        op.add_column(
            'shop_settings',
            sa.Column('show_customer_on_invoice', sa.Boolean(), server_default=sa.true(), nullable=False),
        )


def downgrade() -> None:
    insp = sa.inspect(op.get_bind())
    ss_cols = _col_names(insp, 'shop_settings')
    for col in (
        'show_customer_on_invoice',
        'show_logo_on_invoice',
        'invoice_template',
        'brand_color',
        'tagline',
    ):
        if col in ss_cols:
            op.drop_column('shop_settings', col)
