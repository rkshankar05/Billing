import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

import httpx
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import OtpChallenge


def _hash_otp(code: str, salt: str) -> str:
    return hashlib.sha256(f'{salt}:{code}'.encode('utf-8')).hexdigest()


def _send_email_otp(recipient_email: str, code: str, purpose: str) -> None:
    subject = f'VyaparBill Verification Code: {code}'
    text_body = (
        f'Your VyaparBill 6-digit OTP for {purpose} is: {code}\n\n'
        f'This code expires in {settings.OTP_EXPIRE_MINUTES} minutes. Do not share it with anyone.'
    )
    html_body = (
        '<div style="font-family:sans-serif;max-width:480px;margin:0 auto;padding:24px;border:1px solid #e2e8f0;border-radius:12px;">'
        '<h2 style="margin:0 0 12px;color:#0f172a;">VyaparBill Verification Code</h2>'
        f'<p style="color:#475569;margin:0 0 16px;">Use the 6-digit OTP below to complete your <strong>{purpose}</strong> request:</p>'
        f'<div style="font-size:28px;font-weight:700;letter-spacing:6px;color:#0f172a;background:#f8fafc;padding:14px 20px;border-radius:8px;text-align:center;margin:0 0 16px;">{code}</div>'
        f'<p style="color:#64748b;font-size:13px;margin:0;">This code expires in {settings.OTP_EXPIRE_MINUTES} minutes. Do not share it with anyone.</p>'
        '</div>'
    )
    response = httpx.post(
        settings.RESEND_API_URL,
        headers={
            'Authorization': f'Bearer {settings.RESEND_API_KEY.strip()}',
            'Content-Type': 'application/json',
        },
        json={
            'from': settings.RESEND_FROM_EMAIL.strip(),
            'to': [recipient_email],
            'subject': subject,
            'text': text_body,
            'html': html_body,
        },
        timeout=15.0,
    )
    if response.status_code >= 400:
        detail = response.text
        try:
            payload = response.json()
            if isinstance(payload, dict) and payload.get('message'):
                detail = str(payload['message'])
        except Exception:
            pass
        raise RuntimeError(f'Resend API error ({response.status_code}): {detail}')


def issue_otp(db: Session, identifier: str, purpose: str, email: str | None) -> dict[str, object]:
    code = f'{secrets.randbelow(1_000_000):06d}'
    salt = secrets.token_hex(8)
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(minutes=settings.OTP_EXPIRE_MINUTES)

    challenge = OtpChallenge(
        id=f'otp-{secrets.token_hex(8)}',
        identifier=identifier.strip().lower(),
        purpose=purpose,
        code_hash=f'{salt}${_hash_otp(code, salt)}',
        expires_at=expires_at,
        attempts=0,
        verified=False,
        created_at=now,
    )
    db.add(challenge)
    db.commit()

    if email and settings.is_resend_configured:
        try:
            _send_email_otp(email, code, purpose)
            return {
                'sent': True,
                'delivery': 'email',
                'expiresInMinutes': settings.OTP_EXPIRE_MINUTES,
            }
        except Exception as exc:
            db.delete(challenge)
            db.commit()
            raise HTTPException(
                status_code=status.HTTP_502_BAD_GATEWAY,
                detail=f'Failed to send OTP email: {exc}',
            ) from exc

    if settings.OTP_ALLOW_DEV_PREVIEW and not settings.COOKIE_SECURE:
        return {
            'sent': True,
            'delivery': 'dev_preview',
            'devOtp': code,
            'expiresInMinutes': settings.OTP_EXPIRE_MINUTES,
        }

    db.delete(challenge)
    db.commit()
    raise HTTPException(
        status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
        detail='OTP email delivery is not configured on the server. Set RESEND_API_KEY and RESEND_FROM_EMAIL environment variables in deployment.',
    )


def verify_otp_code(db: Session, identifier: str, purpose: str, code: str) -> None:
    norm = identifier.strip().lower()
    challenge = db.scalar(
        select(OtpChallenge)
        .where(
            OtpChallenge.identifier == norm,
            OtpChallenge.purpose == purpose,
            OtpChallenge.verified.is_(False),
        )
        .order_by(OtpChallenge.created_at.desc())
        .limit(1)
    )
    if not challenge:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='No active OTP found. Please request a new OTP.',
        )

    now = datetime.now(timezone.utc)
    exp = challenge.expires_at
    if exp.tzinfo is None:
        exp = exp.replace(tzinfo=timezone.utc)
    if now > exp:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='OTP expired. Please request a new code.',
        )

    if challenge.attempts >= 5:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail='Too many failed OTP attempts. Please request a new code.',
        )

    try:
        salt, expected_hash = challenge.code_hash.split('$', 1)
    except ValueError:
        raise HTTPException(status_code=400, detail='Invalid OTP state')

    actual_hash = _hash_otp(code.strip(), salt)
    if not hmac.compare_digest(actual_hash, expected_hash):
        challenge.attempts += 1
        db.commit()
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail='Invalid 6-digit OTP code.',
        )

    challenge.verified = True
    db.commit()
