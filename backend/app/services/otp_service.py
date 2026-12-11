import hashlib
import hmac
import secrets
import smtplib
import socket
from datetime import datetime, timedelta, timezone
from email.message import EmailMessage

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.models import OtpChallenge


def _hash_otp(code: str, salt: str) -> str:
    return hashlib.sha256(f'{salt}:{code}'.encode('utf-8')).hexdigest()


def _resolve_ipv4_host(host: str, port: int) -> str:
    """Prefer IPv4 resolution to avoid Errno 101 in containers without IPv6 routing."""
    try:
        ipv4_info = socket.getaddrinfo(host, port, socket.AF_INET, socket.SOCK_STREAM)
        if ipv4_info:
            return str(ipv4_info[0][4][0])
    except OSError:
        pass
    return host


def _send_email_otp(recipient_email: str, code: str, purpose: str) -> None:
    msg = EmailMessage()
    msg['Subject'] = f'VyaparBill Verification Code: {code}'
    msg['From'] = settings.SMTP_FROM or settings.SMTP_USER
    msg['To'] = recipient_email
    msg.set_content(
        f'Your VyaparBill 6-digit OTP for {purpose} is: {code}\n\n'
        f'This code expires in {settings.OTP_EXPIRE_MINUTES} minutes. Do not share it with anyone.'
    )

    host = settings.SMTP_HOST.strip()
    port = settings.SMTP_PORT
    connect_host = _resolve_ipv4_host(host, port)

    if port == 465:
        with smtplib.SMTP_SSL(connect_host, port, timeout=15) as server:
            server._host = host  # preserve original hostname for TLS SNI / cert check
            server.login(settings.SMTP_USER, settings.SMTP_PASS)
            server.send_message(msg)
        return

    with smtplib.SMTP(connect_host, port, timeout=15) as server:
        server._host = host  # preserve original hostname for TLS SNI / cert check
        server.starttls()
        server.login(settings.SMTP_USER, settings.SMTP_PASS)
        server.send_message(msg)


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

    if email and settings.is_smtp_configured:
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
        detail='OTP email delivery is not configured on the server. Set SMTP_* environment variables in deployment.',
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
