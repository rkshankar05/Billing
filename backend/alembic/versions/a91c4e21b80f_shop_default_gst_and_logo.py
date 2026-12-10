"""shop_default_gst_and_logo

Revision ID: a91c4e21b80f
Revises: 3f0b782f0323
Create Date: 2026-12-11 00:10:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


revision: str = 'a91c4e21b80f'
down_revision: Union[str, Sequence[str], None] = '3f0b782f0323'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def upgrade() -> None:
    op.add_column(
        'shop_settings',
        sa.Column('default_gst_percent', sa.String(length=12), server_default='0', nullable=False),
    )
    op.add_column(
        'shop_settings',
        sa.Column('logo_url', sa.Text(), nullable=True),
    )
    op.add_column(
        'shop_settings',
        sa.Column('logo_public_id', sa.String(length=200), nullable=True),
    )


def downgrade() -> None:
    op.drop_column('shop_settings', 'logo_public_id')
    op.drop_column('shop_settings', 'logo_url')
    op.drop_column('shop_settings', 'default_gst_percent')
