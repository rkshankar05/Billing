import json
from datetime import datetime, timezone

from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.deps import get_current_user
from app.db.models import HeldBill, User
from app.db.session import get_db
from app.schemas.all import HeldBillIn

router = APIRouter(prefix='/held-bills', tags=['held-bills'])


@router.get('')
def list_held_bills(user: User = Depends(get_current_user), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(HeldBill)
        .where(HeldBill.shop_id == user.active_shop_id)
        .order_by(HeldBill.held_at.desc())
    ).all()
    return [
        {
            'id': h.id,
            'label': h.label,
            'cart': json.loads(h.cart_json),
            'heldAt': h.held_at.isoformat(),
        }
        for h in rows
    ]


@router.post('')
def create_held_bill(
    payload: HeldBillIn,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    h = HeldBill(
        id=payload.id,
        shop_id=user.active_shop_id,
        label=payload.label,
        cart_json=json.dumps(payload.cart),
        held_at=datetime.now(timezone.utc),
    )
    db.merge(h)
    db.commit()
    return payload


@router.delete('/{held_id}')
def delete_held_bill(
    held_id: str,
    user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    h = db.get(HeldBill, held_id)
    if h and h.shop_id == user.active_shop_id:
        db.delete(h)
        db.commit()
    return {'ok': True}
