"""owner_shops_categories_cleanup

Revision ID: d821028cd01a
Revises: bc2d7926dfa5
Create Date: 2026-12-10 18:22:24.521889
"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'd821028cd01a'
down_revision: Union[str, Sequence[str], None] = 'bc2d7926dfa5'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    is_pg = op.get_bind().dialect.name == 'postgresql'
    if is_pg:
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

    op.add_column(
        'shop_settings',
        sa.Column('custom_categories_json', sa.Text(), nullable=False, server_default='[]'),
    )
    op.add_column(
        'shop_settings',
        sa.Column('auto_clear_history_days', sa.Integer(), nullable=True),
    )
    op.add_column(
        'shop_settings',
        sa.Column('last_cleanup_at', sa.DateTime(timezone=True), nullable=True),
    )
    op.add_column('shops', sa.Column('owner_id', sa.String(length=64), nullable=True))
    op.create_index(op.f('ix_shops_owner_id'), 'shops', ['owner_id'], unique=False)


def downgrade() -> None:
    op.drop_index(op.f('ix_shops_owner_id'), table_name='shops')
    op.drop_column('shops', 'owner_id')
    op.drop_column('shop_settings', 'last_cleanup_at')
    op.drop_column('shop_settings', 'auto_clear_history_days')
    op.drop_column('shop_settings', 'custom_categories_json')
    if op.get_bind().dialect.name == 'postgresql':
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
