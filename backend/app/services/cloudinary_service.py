import base64
import hashlib
import time

import httpx

from app.core.config import settings


def _cloudinary_signature(params: dict[str, str], api_secret: str) -> str:
    serialized = '&'.join(f'{k}={params[k]}' for k in sorted(params.keys()))
    raw = f'{serialized}{api_secret}'.encode('utf-8')
    return hashlib.sha1(raw).hexdigest()


async def upload_product_image(
    data: bytes,
    filename: str,
    content_type: str,
    shop_id: str,
) -> dict[str, object]:
    """
    Uploads compressed product image to Cloudinary when credentials are configured,
    or falls back to an inline WebP/image data URL for zero-config local development.
    """
    cloud_name, api_key, api_secret = settings.resolved_cloudinary()
    if not (cloud_name and api_key and api_secret):
        b64 = base64.b64encode(data).decode('ascii')
        return {
            'url': f'data:{content_type};base64,{b64}',
            'publicId': None,
            'storage': 'inline_webp',
            'bytes': len(data),
        }

    timestamp = str(int(time.time()))
    folder = f'{settings.CLOUDINARY_UPLOAD_FOLDER}/{shop_id}'
    sign_params = {'folder': folder, 'timestamp': timestamp}
    signature = _cloudinary_signature(sign_params, api_secret)

    upload_url = f'https://api.cloudinary.com/v1_1/{cloud_name}/image/upload'

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            upload_url,
            data={
                'api_key': api_key,
                'timestamp': timestamp,
                'folder': folder,
                'signature': signature,
            },
            files={'file': (filename, data, content_type)},
        )
        resp.raise_for_status()
        body = resp.json()

    return {
        'url': body['secure_url'],
        'publicId': body.get('public_id'),
        'storage': 'cloudinary',
        'bytes': len(data),
    }


async def delete_cloudinary_image(public_id: str) -> None:
    cloud_name, api_key, api_secret = settings.resolved_cloudinary()
    if not public_id or not (cloud_name and api_key and api_secret):
        return

    timestamp = str(int(time.time()))
    sign_params = {'public_id': public_id, 'timestamp': timestamp}
    signature = _cloudinary_signature(sign_params, api_secret)
    destroy_url = f'https://api.cloudinary.com/v1_1/{cloud_name}/image/destroy'

    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            await client.post(
                destroy_url,
                data={
                    'api_key': api_key,
                    'timestamp': timestamp,
                    'public_id': public_id,
                    'signature': signature,
                },
            )
    except Exception:
        pass
