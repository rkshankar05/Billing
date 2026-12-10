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


def _col_names(insp: sa.Inspector, table: str) -> set[str]:
    return {c['name'] for c in insp.get_columns(table)}


def _index_names(insp: sa.Inspector, table: str) -> set[str]:
    return {idx['name'] for idx in insp.get_indexes(table) if idx.get('name')}


def upgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    is_pg = bind.dialect.name == 'postgresql'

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

    shop_settings_cols = _col_names(insp, 'shop_settings')
    if 'custom_categories_json' not in shop_settings_cols:
        op.add_column(
            'shop_settings',
            sa.Column('custom_categories_json', sa.Text(), nullable=False, server_default='[]'),
        )
    if 'auto_clear_history_days' not in shop_settings_cols:
        op.add_column(
            'shop_settings',
            sa.Column('auto_clear_history_days', sa.Integer(), nullable=True),
        )
    if 'last_cleanup_at' not in shop_settings_cols:
        op.add_column(
            'shop_settings',
            sa.Column('last_cleanup_at', sa.DateTime(timezone=True), nullable=True),
        )

    shops_cols = _col_names(insp, 'shops')
    if 'owner_id' not in shops_cols:
        op.add_column('shops', sa.Column('owner_id', sa.String(length=64), nullable=True))

    idx_name = op.f('ix_shops_owner_id')
    if idx_name not in _index_names(insp, 'shops'):
        op.create_index(idx_name, 'shops', ['owner_id'], unique=False)


def downgrade() -> None:
    bind = op.get_bind()
    insp = sa.inspect(bind)
    idx_name = op.f('ix_shops_owner_id')
    if idx_name in _index_names(insp, 'shops'):
        op.drop_index(idx_name, table_name='shops')

    shops_cols = _col_names(insp, 'shops')
    if 'owner_id' in shops_cols:
        op.drop_column('shops', 'owner_id')

    shop_settings_cols = _col_names(insp, 'shop_settings')
    for col in ('last_cleanup_at', 'auto_clear_history_days', 'custom_categories_json'):
        if col in shop_settings_cols:
            op.drop_column('shop_settings', col)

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
