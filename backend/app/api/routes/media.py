from fastapi import APIRouter, Depends, File, HTTPException, UploadFile

from app.api.deps import get_current_user
from app.db.models import User
from app.schemas.all import MediaUploadOut
from app.services.cloudinary_service import upload_product_image

router = APIRouter(prefix='/media', tags=['media'])

ALLOWED_TYPES = {'image/webp', 'image/jpeg', 'image/png'}
MAX_UPLOAD_BYTES = 2 * 1024 * 1024


@router.post('/upload', response_model=MediaUploadOut)
async def upload_media(
    file: UploadFile = File(...),
    user: User = Depends(get_current_user),
):
    content_type = file.content_type or 'image/webp'
    if content_type not in ALLOWED_TYPES:
        raise HTTPException(status_code=400, detail='Unsupported image format')

    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=400, detail='Empty file')
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail='Image exceeds 2 MB limit')

    result = await upload_product_image(
        data=data,
        filename=file.filename or 'product.webp',
        content_type=content_type,
        shop_id=user.active_shop_id,
    )
    return MediaUploadOut(**result)
