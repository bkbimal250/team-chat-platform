from uuid import UUID

from fastapi import APIRouter, Depends, Request
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import get_settings
from app.core.errors import DomainError
from app.db.session import command_transaction, get_session
from app.integrations.organization_service import OrganizationServiceClient
from app.integrations.otp_provider import (
    DevelopmentOTPProvider,
    HiliteSMSOTPProvider,
    VonageVerifyOTPProvider,
)
from app.models.models import Identity, IdentityStatus, Session, SessionStatus
from app.schemas.api import (
    ContextRequest,
    MeResponse,
    OTPRequest,
    OTPRequestResponse,
    OTPVerifyRequest,
    QRAuthorizeRequest,
    QRConsumeRequest,
    QRCreateRequest,
    QRCreateResponse,
    RefreshRequest,
    RevokeResponse,
    TokenResponse,
)
from app.security.dependencies import Principal, current_principal
from app.services.audit import audit_and_event
from app.services.login_context import resolve_workspace_session_context
from app.services.otp_service import OTPService
from app.services.qr_service import QRService
from app.services.rate_limit import RateLimiter
from app.services.session_service import SessionService

router = APIRouter(prefix="/auth", tags=["authentication"])


def client_ip(request: Request) -> str:
    # Only a configured reverse-proxy layer may rewrite this before the app receives traffic.
    return request.client.host if request.client else "unknown"


def context(request: Request) -> tuple[str, str]:
    return request.state.correlation_id, request.headers.get("User-Agent", "")[:512]


def otp_service(request: Request) -> OTPService:
    settings = get_settings()
    if not settings.AUTH_PHONE_OTP_ENABLED:
        raise DomainError("PHONE_OTP_DISABLED", "Phone authentication is currently disabled.", 403)
    if settings.OTP_PROVIDER == "development":
        provider = DevelopmentOTPProvider()
    elif settings.OTP_PROVIDER == "sms" and settings.SMS_PROVIDER == "hilite_http":
        provider = HiliteSMSOTPProvider(
            base_url=str(settings.SMS_API_BASE_URL),
            username=settings.SMS_USERNAME or "",
            api_key=settings.SMS_API_KEY or "",
            route=settings.SMS_ROUTE or "",
            sender_id=settings.SMS_SENDER_ID or "",
            template_id=settings.SMS_TEMPLATE_ID or "",
            message_template=settings.SMS_MESSAGE_TEMPLATE or "",
            timeout_seconds=settings.SMS_TIMEOUT_SECONDS,
        )
    elif settings.OTP_PROVIDER == "vonage_verify":
        provider = VonageVerifyOTPProvider(
            api_key=settings.VONAGE_API_KEY or "",
            api_secret=settings.VONAGE_API_SECRET or "",
            brand=settings.VONAGE_BRAND or "",
            base_url=str(settings.VONAGE_VERIFY_BASE_URL),
            timeout_seconds=settings.VONAGE_TIMEOUT_SECONDS,
        )
    else:
        raise RuntimeError("OTP provider is not configured")
    return OTPService(provider, RateLimiter(request.app.state.redis))


@router.post("/otp/request", response_model=OTPRequestResponse, status_code=202)
async def otp_request(
    payload: OTPRequest, request: Request, db: AsyncSession = Depends(get_session)
):
    correlation_id, _ = context(request)
    async with command_transaction(db):
        challenge, development_code = await otp_service(request).request(
            db, payload.phone_number, payload.purpose, client_ip(request), correlation_id
        )
    # Returning a challenge id is not identity enumeration; response body stays otherwise generic.
    return OTPRequestResponse(challenge_id=challenge.id, development_code=development_code)


@router.post("/otp/verify", response_model=TokenResponse)
async def otp_verify(
    payload: OTPVerifyRequest, request: Request, db: AsyncSession = Depends(get_session)
):
    correlation_id, user_agent = context(request)
    async with command_transaction(db):
        challenge = await otp_service(request).verify(
            db, payload.challenge_id, payload.code, client_ip(request), correlation_id
        )
        identity = (
            await db.execute(
                select(Identity)
                .where(Identity.phone_number == challenge.phone_number)
                .with_for_update()
            )
        ).scalar_one_or_none()
        if identity is None:
            if get_settings().registration_policy == "INVITE_ONLY":
                raise DomainError("REGISTRATION_NOT_ALLOWED", "Authentication is unavailable.", 403)
            identity = Identity(
                phone_number=challenge.phone_number,
                phone_verified=True,
                status=IdentityStatus.ACTIVE,
            )
            db.add(identity)
            await db.flush()
            await audit_and_event(
                db,
                action="IDENTITY_CREATED",
                event_type="identity.created.v1",
                aggregate_type="identity",
                aggregate_id=identity.id,
                correlation_id=correlation_id,
                identity_id=identity.id,
                ip_address=client_ip(request),
                payload_extra={"phone_e164": identity.phone_number}
                if identity.phone_number
                else None,
            )
        if identity.status != IdentityStatus.ACTIVE:
            raise DomainError("IDENTITY_INACTIVE", "Authentication is unavailable.", 403)
        organization_id, member_id = await resolve_workspace_session_context(
            identity.id, payload.organization_id, correlation_id
        )
        sessions = SessionService()
        device = await sessions.device(db, identity.id, payload.device)
        return await sessions.create(
            db,
            identity=identity,
            device=device,
            organization_id=organization_id,
            member_id=member_id,
            ip=client_ip(request),
            user_agent=user_agent,
            correlation_id=correlation_id,
        )


@router.post("/refresh", response_model=TokenResponse)
async def refresh(
    payload: RefreshRequest, request: Request, db: AsyncSession = Depends(get_session)
):
    if get_settings().APP_ENV == "production":
        await RateLimiter(request.app.state.redis).hit(
            f"refresh:ip:{client_ip(request)}", 60, 3600
        )
    correlation_id, user_agent = context(request)
    async with command_transaction(db):
        return await SessionService().refresh(
            db, payload.refresh_token, client_ip(request), user_agent, correlation_id
        )


@router.post("/logout", response_model=RevokeResponse)
async def logout(
    request: Request,
    principal: Principal = Depends(current_principal),
    db: AsyncSession = Depends(get_session),
):
    async with command_transaction(db):
        await SessionService().revoke_session(
            db, principal.session, request.state.correlation_id, client_ip(request)
        )
    return RevokeResponse(status="REVOKED")


@router.post("/logout-all", response_model=RevokeResponse)
async def logout_all(
    request: Request,
    principal: Principal = Depends(current_principal),
    db: AsyncSession = Depends(get_session),
):
    """Revokes all sessions, including the current session; clients must clear all credentials."""
    async with command_transaction(db):
        rows = (
            (
                await db.execute(
                    select(Session)
                    .where(
                        Session.identity_id == principal.identity_id,
                        Session.status == SessionStatus.ACTIVE,
                    )
                    .with_for_update()
                )
            )
            .scalars()
            .all()
        )
        service = SessionService()
        for row in rows:
            await service.revoke_session(
                db, row, request.state.correlation_id, client_ip(request), "LOGOUT_ALL"
            )
    return RevokeResponse(status="REVOKED")


@router.post("/context", response_model=TokenResponse)
async def switch_context(
    payload: ContextRequest,
    request: Request,
    principal: Principal = Depends(current_principal),
    db: AsyncSession = Depends(get_session),
):
    correlation_id, user_agent = context(request)
    membership = [
        item
        for item in await OrganizationServiceClient().memberships(
            principal.identity_id, correlation_id
        )
        if item.organization_id == payload.organization_id and item.status == "ACTIVE"
    ]
    if not membership:
        raise DomainError(
            "MEMBERSHIP_INACTIVE", "The requested organization context is unavailable.", 403
        )
    identity = (
        await db.execute(select(Identity).where(Identity.id == principal.identity_id))
    ).scalar_one()
    async with command_transaction(db):
        return await SessionService().create(
            db,
            identity=identity,
            device=principal.device,
            organization_id=membership[0].organization_id,
            member_id=membership[0].member_id,
            ip=client_ip(request),
            user_agent=user_agent,
            correlation_id=correlation_id,
        )


def _account_status(identity: Identity | None) -> str | None:
    if not identity:
        return None
    status = identity.status
    if isinstance(status, IdentityStatus):
        return status.value
    return str(status) if status is not None else None


@router.get("/me", response_model=MeResponse)
async def me(
    principal: Principal = Depends(current_principal), db: AsyncSession = Depends(get_session)
):
    identity = await db.get(Identity, principal.identity_id)
    return MeResponse(
        identity={
            "id": principal.identity_id,
            "email": identity.email if identity else None,
            "phone_number": identity.phone_number if identity else None,
            "phone_verified": bool(identity and identity.phone_verified),
            "email_verified": bool(identity and identity.email_verified),
            "email_verified_at": identity.email_verified_at if identity else None,
            "account_status": _account_status(identity),
        },
        session={"id": principal.session.id, "device_id": principal.device.id},
        context={
            "organization_id": principal.session.organization_id,
            "member_id": principal.session.member_id,
        },
    )


@router.post("/qr/challenges", response_model=QRCreateResponse, status_code=201)
async def qr_create(
    payload: QRCreateRequest, request: Request, db: AsyncSession = Depends(get_session)
):
    await RateLimiter(request.app.state.redis).hit(f"qr:create:{payload.installation_id}", 10, 3600)
    async with command_transaction(db):
        return await QRService(SessionService()).create(
            db, payload, request.state.correlation_id, client_ip(request)
        )


@router.get("/qr/challenges/{challenge_id}/status")
async def qr_status(challenge_id: UUID, request: Request, db: AsyncSession = Depends(get_session)):
    await RateLimiter(request.app.state.redis).hit(
        f"qr:poll:{client_ip(request)}:{challenge_id}", 60, 60
    )
    async with command_transaction(db):
        challenge = await QRService(SessionService()).locked(db, challenge_id)
        return {
            "challenge_id": challenge.public_challenge_id,
            "status": challenge.status,
            "expires_at": challenge.expires_at,
        }


@router.post("/qr/challenges/{challenge_id}/authorize", response_model=RevokeResponse)
async def qr_authorize(
    challenge_id: UUID,
    payload: QRAuthorizeRequest,
    request: Request,
    principal: Principal = Depends(current_principal),
    db: AsyncSession = Depends(get_session),
):
    await RateLimiter(request.app.state.redis).hit(
        f"qr:authorize:{principal.identity_id}", 30, 3600
    )
    async with command_transaction(db):
        await QRService(SessionService()).authorize(
            db,
            challenge_id,
            payload.secret,
            principal.session,
            request.state.correlation_id,
            client_ip(request),
        )
    return RevokeResponse(status="AUTHORIZED")


@router.post("/qr/challenges/{challenge_id}/consume", response_model=TokenResponse)
async def qr_consume(
    challenge_id: UUID,
    payload: QRConsumeRequest,
    request: Request,
    db: AsyncSession = Depends(get_session),
):
    correlation_id, user_agent = context(request)
    async with command_transaction(db):
        return await QRService(SessionService()).consume(
            db, challenge_id, payload.secret, client_ip(request), user_agent, correlation_id
        )
