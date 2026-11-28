import hmac
import uuid
from datetime import UTC, datetime

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import (
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    func,
    select,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB, UUID
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

from app.appearance import (
    THEME_PREFERENCE_FROM_MODE,
    normalize_appearance,
)
from app.retention import normalize_retention
from app.auth import AuthContext, require_authenticated_context
from app.config import get_settings
from app.contacts_runtime import lifespan


class Base(DeclarativeBase):
    pass


def uid():
    return uuid.uuid4()


class User(Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uid)
    identity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), unique=True, index=True)
    display_name: Mapped[str] = mapped_column(String(200), default="")
    avatar_media_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    avatar_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    about: Mapped[str | None] = mapped_column(String(2000))
    status: Mapped[str] = mapped_column(String(20), default="ACTIVE")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class UserBlock(Base):
    __tablename__ = "user_blocks"
    __table_args__ = (
        UniqueConstraint("blocker_user_id", "blocked_user_id", name="user_block_unique"),
        CheckConstraint("blocker_user_id <> blocked_user_id", name="user_block_not_self"),
    )
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uid)
    blocker_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    blocked_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class UserPreferences(Base):
    __tablename__ = "user_preferences"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    language: Mapped[str] = mapped_column(String(16), default="en")
    timezone: Mapped[str] = mapped_column(String(64), default="UTC")
    theme_preference: Mapped[str] = mapped_column(String(16), default="SYSTEM")
    enter_to_send: Mapped[bool] = mapped_column(default=True)
    media_auto_download: Mapped[bool] = mapped_column(default=True)
    link_preview_enabled: Mapped[bool] = mapped_column(default=True)
    appearance: Mapped[dict | None] = mapped_column(JSONB, nullable=True)
    message_retention_seconds: Mapped[int | None] = mapped_column(Integer, nullable=True)


class UserPrivacySettings(Base):
    __tablename__ = "user_privacy_settings"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    profile_photo_visibility: Mapped[str] = mapped_column(String(20), default="ORGANIZATION")
    about_visibility: Mapped[str] = mapped_column(String(20), default="ORGANIZATION")
    online_status_visibility: Mapped[str] = mapped_column(String(20), default="ORGANIZATION")
    last_seen_visibility: Mapped[str] = mapped_column(String(20), default="NOBODY")
    group_invitation_visibility: Mapped[str] = mapped_column(String(20), default="EVERYONE")
    read_receipts_enabled: Mapped[bool] = mapped_column(default=True)
    discoverable: Mapped[bool] = mapped_column(default=True, server_default="true")
    privacy_exceptions: Mapped[dict | None] = mapped_column(JSONB, nullable=True)


class MembershipProjection(Base):
    __tablename__ = "membership_projections"
    __table_args__ = (
        UniqueConstraint("organization_id", "member_id", name="membership_projection_unique"),
    )
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uid)
    organization_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    member_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    identity_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    user_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    status: Mapped[str] = mapped_column(String(20))


class OutboxEvent(Base):
    __tablename__ = "outbox_events"
    event_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uid)
    event_type: Mapped[str] = mapped_column(String(100))
    organization_id: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    aggregate_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    correlation_id: Mapped[str] = mapped_column(String(128))
    payload: Mapped[dict] = mapped_column(JSONB)
    status: Mapped[str] = mapped_column(String(20), default="PENDING")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    published_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    retry_count: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    last_error: Mapped[str | None] = mapped_column(String(256))


class ProcessedEvent(Base):
    __tablename__ = "processed_events"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uid)
    event_id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), unique=True)
    event_type: Mapped[str] = mapped_column(String(100))
    producer: Mapped[str] = mapped_column(String(80))
    processed_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )


engine = create_async_engine(str(get_settings().DATABASE_URL))
sessions = async_sessionmaker(engine, expire_on_commit=False)
app = FastAPI(title="User Service", version="1.0.0", lifespan=lifespan)


async def db():
    async with sessions() as session:
        yield session


async def internal(x_internal_service_token: str = Header(...)):
    token = get_settings().INTERNAL_SERVICE_TOKEN
    if not token or not hmac.compare_digest(x_internal_service_token, token):
        raise HTTPException(401, "service authentication required")


class BlockCheck(BaseModel):
    user_a_id: uuid.UUID
    user_b_id: uuid.UUID


class ProjectionRequest(BaseModel):
    user_ids: list[uuid.UUID] = Field(max_length=100)


class ProfilePatch(BaseModel):
    display_name: str | None = Field(None, max_length=200)
    avatar_media_id: uuid.UUID | None = None
    about: str | None = Field(None, max_length=2000)


class SettingsPatch(BaseModel):
    language: str | None = None
    timezone: str | None = None
    theme_preference: str | None = None
    enter_to_send: bool | None = None
    media_auto_download: bool | None = None
    link_preview_enabled: bool | None = None
    appearance: dict | None = None
    message_retention_seconds: int | None = None


class PrivacyPatch(BaseModel):
    profile_photo_visibility: str | None = None
    about_visibility: str | None = None
    online_status_visibility: str | None = None
    last_seen_visibility: str | None = None
    group_invitation_visibility: str | None = None
    read_receipts_enabled: bool | None = None
    discoverable: bool | None = None
    privacy_exceptions: dict | None = None


async def current_user(session: AsyncSession, context: AuthContext) -> User:
    user = await session.scalar(select(User).where(User.identity_id == context.identity_id))
    if user is None:
        raise HTTPException(404, "user profile not provisioned")
    return user


def active_avatar(user: User):
    expires = getattr(user, "avatar_expires_at", None)
    return user.avatar_media_id if not expires or expires > datetime.now(UTC) else None


def projection(user: User) -> dict:
    return {
        "user_id": str(user.id),
        "display_name": user.display_name,
        "avatar_media_id": str(active_avatar(user)) if active_avatar(user) else None,
        "avatar_expires_at": user.avatar_expires_at.isoformat()
        if getattr(user, "avatar_expires_at", None)
        else None,
        "about": user.about,
        "status": user.status,
    }


def outbox(session: AsyncSession, user: User, event_type: str, payload: dict | None = None) -> None:
    session.add(
        OutboxEvent(
            event_type=event_type,
            aggregate_id=user.id,
            correlation_id="",
            payload={"user_id": str(user.id), **(payload or {})},
            organization_id=None,
        )
    )


@app.get("/health/live")
async def live():
    return {"status": "alive"}


@app.get("/health/ready")
async def ready():
    try:
        async with sessions() as session:
            await session.execute(text("SELECT 1"))
    except Exception:
        raise HTTPException(503, "service not ready") from None
    return {"status": "ready"}


@app.post("/internal/v1/users/block-check", dependencies=[Depends(internal)])
async def block_check(body: BlockCheck, session: AsyncSession = Depends(db)):
    # Internal callers may hold an Identity ID from Organization membership events.
    a_ids = select(User.id).where(
        (User.id == body.user_a_id) | (User.identity_id == body.user_a_id)
    )
    b_ids = select(User.id).where(
        (User.id == body.user_b_id) | (User.identity_id == body.user_b_id)
    )
    q = select(UserBlock.id).where(
        ((UserBlock.blocker_user_id.in_(a_ids)) & (UserBlock.blocked_user_id.in_(b_ids)))
        | ((UserBlock.blocker_user_id.in_(b_ids)) & (UserBlock.blocked_user_id.in_(a_ids)))
    )
    return {"blocked": await session.scalar(q) is not None}


@app.post("/internal/v1/users/retention-preference", dependencies=[Depends(internal)])
async def retention_preference(body: ProjectionRequest, session: AsyncSession = Depends(db)):
    if not body.user_ids:
        return {"policies": {}}
    users = (
        await session.scalars(
            select(User).where((User.id.in_(body.user_ids)) | (User.identity_id.in_(body.user_ids)))
        )
    ).all()
    prefs = {}
    if users:
        rows = (
            await session.scalars(
                select(UserPreferences).where(
                    UserPreferences.user_id.in_([user.id for user in users])
                )
            )
        ).all()
        prefs = {row.user_id: row.message_retention_seconds for row in rows}
    by_id = {user.id: user for user in users}
    by_identity = {user.identity_id: user for user in users}
    policies = {}
    for requested in body.user_ids:
        user = by_id.get(requested) or by_identity.get(requested)
        stored = None if user is None else prefs.get(user.id)
        policies[str(requested)] = normalize_retention(stored)
    return {"policies": policies}


@app.post("/internal/v1/users/receipt-policy", dependencies=[Depends(internal)])
async def receipt_policy(body: ProjectionRequest, session: AsyncSession = Depends(db)):
    """Read-receipt flags for personal chats. Missing users default to enabled."""
    if not body.user_ids:
        return {"policies": {}}
    users = (
        await session.scalars(
            select(User).where((User.id.in_(body.user_ids)) | (User.identity_id.in_(body.user_ids)))
        )
    ).all()
    privacy_by_user = {}
    if users:
        privacy_rows = (
            await session.scalars(
                select(UserPrivacySettings).where(
                    UserPrivacySettings.user_id.in_([user.id for user in users])
                )
            )
        ).all()
        privacy_by_user = {row.user_id: row.read_receipts_enabled for row in privacy_rows}
    by_id = {user.id: user for user in users}
    by_identity = {user.identity_id: user for user in users}
    policies = {}
    for requested in body.user_ids:
        user = by_id.get(requested) or by_identity.get(requested)
        policies[str(requested)] = True if user is None else privacy_by_user.get(user.id, True)
    return {"policies": policies}


@app.post("/internal/v1/users/projections", dependencies=[Depends(internal)])
async def projections(body: ProjectionRequest, session: AsyncSession = Depends(db)):
    users = (await session.scalars(select(User).where(User.id.in_(body.user_ids)))).all()
    return {
        "users": [
            {
                "user_id": str(u.id),
                "display_name": u.display_name,
                "avatar_media_id": str(active_avatar(u)) if active_avatar(u) else None,
                "status": u.status,
            }
            for u in users
        ]
    }


@app.get("/api/v1/users/me")
async def me(
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    return projection(await current_user(session, context))


@app.patch("/api/v1/users/me")
async def update_me(
    body: ProfilePatch,
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    if "avatar_media_id" in body.model_fields_set:
        raise HTTPException(422, "Use the profile photo endpoint to change your picture")
    async with session.begin():
        user = await current_user(session, context)
        for key, value in body.model_dump(exclude_unset=True).items():
            setattr(user, key, value)
        outbox(session, user, "user.profile_updated.v1")
    return projection(user)


@app.get("/api/v1/users/me/preferences")
async def preferences(
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    user = await current_user(session, context)
    value = await session.get(UserPreferences, user.id)
    if not value:
        raise HTTPException(404, "preferences not provisioned")
    payload = {key: getattr(value, key) for key in SettingsPatch.model_fields}
    payload["message_retention_seconds"] = normalize_retention(
        payload.get("message_retention_seconds")
    )
    return payload


@app.patch("/api/v1/users/me/preferences")
async def update_preferences(
    body: SettingsPatch,
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    async with session.begin():
        user = await current_user(session, context)
        value = await session.get(UserPreferences, user.id)
        if not value:
            value = UserPreferences(user_id=user.id)
            session.add(value)
        data = body.model_dump(exclude_unset=True)
        if "appearance" in data:
            data["appearance"] = normalize_appearance(data["appearance"])
            data["theme_preference"] = THEME_PREFERENCE_FROM_MODE[
                data["appearance"]["theme_mode"]
            ]
        if "message_retention_seconds" in data:
            data["message_retention_seconds"] = normalize_retention(
                data["message_retention_seconds"]
            )
        for key, item in data.items():
            setattr(value, key, item)
        outbox(session, user, "user.preferences_updated.v1")
    payload = {key: getattr(value, key) for key in SettingsPatch.model_fields}
    payload["message_retention_seconds"] = normalize_retention(
        payload.get("message_retention_seconds")
    )
    return payload


@app.post("/api/v1/users/{user_id}/block")
async def block(
    user_id: uuid.UUID,
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    async with session.begin():
        user = await current_user(session, context)
        if user.id == user_id:
            raise HTTPException(422, "cannot block yourself")
        target = await session.get(User, user_id)
        if target is None:
            raise HTTPException(404, "user not found")
        item = await session.scalar(
            select(UserBlock).where(
                UserBlock.blocker_user_id == user.id, UserBlock.blocked_user_id == user_id
            )
        )
        if not item:
            session.add(UserBlock(blocker_user_id=user.id, blocked_user_id=user_id))
            outbox(
                session,
                user,
                "user.blocked.v1",
                {
                    "blocker_user_id": str(user.id),
                    "blocked_user_id": str(target.id),
                    "blocker_identity_id": str(user.identity_id),
                    "blocked_identity_id": str(target.identity_id),
                },
            )
    return {"blocked": True}


@app.delete("/api/v1/users/{user_id}/block")
async def unblock(
    user_id: uuid.UUID,
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    async with session.begin():
        user = await current_user(session, context)
        target = await session.get(User, user_id)
        if target is None:
            raise HTTPException(404, "user not found")
        item = await session.scalar(
            select(UserBlock).where(
                UserBlock.blocker_user_id == user.id, UserBlock.blocked_user_id == user_id
            )
        )
        if item:
            await session.delete(item)
            outbox(
                session,
                user,
                "user.unblocked.v1",
                {
                    "blocker_user_id": str(user.id),
                    "blocked_user_id": str(target.id),
                    "blocker_identity_id": str(user.identity_id),
                    "blocked_identity_id": str(target.identity_id),
                },
            )
    return {"blocked": False}


@app.get("/api/v1/users/me/privacy")
async def privacy(
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    user = await current_user(session, context)
    value = await session.get(UserPrivacySettings, user.id)
    if value is None:
        raise HTTPException(404, "privacy settings not provisioned")
    return {key: getattr(value, key) for key in PrivacyPatch.model_fields}


@app.patch("/api/v1/users/me/privacy")
async def update_privacy(
    body: PrivacyPatch,
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    allowed = {"EVERYONE", "ORGANIZATION", "CONTACTS", "NOBODY"}
    async with session.begin():
        user = await current_user(session, context)
        value = await session.get(UserPrivacySettings, user.id)
        if value is None:
            value = UserPrivacySettings(user_id=user.id)
            session.add(value)
        from app.privacy import normalize_exceptions

        for key, item in body.model_dump(exclude_unset=True).items():
            if key in {"discoverable", "read_receipts_enabled"} and item is None:
                raise HTTPException(422, "privacy flags must be true or false")
            if key.endswith("visibility") and item not in allowed:
                raise HTTPException(422, "invalid visibility")
            if key == "privacy_exceptions":
                item = normalize_exceptions(item)
            setattr(value, key, item)
        outbox(session, user, "user.privacy_updated.v1")
    return {key: getattr(value, key) for key in PrivacyPatch.model_fields}


@app.get("/api/v1/users/me/blocked")
async def blocked_users(
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    user = await current_user(session, context)
    rows = await session.scalars(
        select(User)
        .join(UserBlock, UserBlock.blocked_user_id == User.id)
        .where(UserBlock.blocker_user_id == user.id)
    )
    # Blocking is a safety action, not permission to read a target's private profile.
    return {
        "users": [{"user_id": str(item.id), "display_name": item.display_name} for item in rows]
    }


@app.get("/api/v1/users/search")
async def search_users(
    request: Request,
    q: str = "",
    limit: int = 20,
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    from app.workspace import (
        membership_user_join,
        require_active_workspace_member,
        workspace_directory_visible,
        workspace_profile,
        workspace_search_rate_limit,
    )

    await require_active_workspace_member(session, context)
    await workspace_search_rate_limit(request, context.identity_id)
    if len(q.strip()) < 2:
        raise HTTPException(422, "query must contain at least two characters")
    limit = min(max(limit, 1), 50)
    requester = await current_user(session, context)
    blocked = (
        select(UserBlock.id)
        .where(
            ((UserBlock.blocker_user_id == requester.id) & (UserBlock.blocked_user_id == User.id))
            | ((UserBlock.blocker_user_id == User.id) & (UserBlock.blocked_user_id == requester.id))
        )
        .exists()
    )
    query = (
        select(User, MembershipProjection.member_id, UserPrivacySettings)
        .join(MembershipProjection, membership_user_join())
        .join(UserPrivacySettings, UserPrivacySettings.user_id == User.id)
        .where(
            MembershipProjection.organization_id == context.organization_id,
            MembershipProjection.status == "ACTIVE",
            User.status == "ACTIVE",
            User.deleted_at.is_(None),
            ~blocked,
            User.display_name.ilike(f"%{q.strip()}%"),
        )
        .limit(limit * 2)
    )
    rows = []
    for user, member_id, privacy in (await session.execute(query)).all():
        if not workspace_directory_visible(privacy):
            continue
        rows.append(workspace_profile(user, privacy) | {"member_id": str(member_id)})
        if len(rows) >= limit:
            break
    return {"users": rows}


@app.get("/api/v1/users/{user_id}")
async def get_profile(
    user_id: uuid.UUID,
    request: Request,
    context: AuthContext = Depends(require_authenticated_context),
    session: AsyncSession = Depends(db),
):
    from app.profile_photos import visible as field_visible
    from app.workspace import (
        membership_user_join,
        require_active_workspace_member,
    )

    target = await session.get(User, user_id)
    if target is None or target.deleted_at is not None or target.status != "ACTIVE":
        raise HTTPException(404, "user not found")
    if target.identity_id == context.identity_id:
        return projection(target)
    viewer = await current_user(session, context)
    if context.organization_id is not None:
        await require_active_workspace_member(session, context)
        membership = await session.scalar(
            select(MembershipProjection.id)
            .select_from(MembershipProjection)
            .join(User, membership_user_join())
            .where(
                MembershipProjection.organization_id == context.organization_id,
                User.id == target.id,
                MembershipProjection.status == "ACTIVE",
            )
        )
        if membership is None:
            raise HTTPException(404, "user not found")
    photo_visible = await field_visible(session, viewer, target, request)
    about_visible = await field_visible(session, viewer, target, request, "about_visibility")
    if not photo_visible and not about_visible:
        raise HTTPException(404, "user not found")
    avatar = active_avatar(target)
    return {
        "user_id": str(target.id),
        "display_name": target.display_name,
        "avatar_media_id": str(avatar) if avatar and photo_visible else None,
        "about": target.about if about_visible else None,
        "status": target.status,
    }


class OwnerProvision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    identity_id: uuid.UUID
    display_name: str = Field(min_length=1, max_length=200)


@app.post("/internal/v1/users/provision", dependencies=[Depends(internal)])
@app.post("/internal/v1/users/company-owner", dependencies=[Depends(internal)])
async def provision_owner(body: OwnerProvision, session: AsyncSession = Depends(db)):
    async with session.begin():
        await session.execute(
            text("SELECT pg_advisory_xact_lock(:key)"), {"key": body.identity_id.int % (2**63 - 1)}
        )
        user = await session.scalar(select(User).where(User.identity_id == body.identity_id))
        if user is None:
            user = User(
                id=body.identity_id, identity_id=body.identity_id, display_name=body.display_name
            )
            session.add(user)
            await session.flush()
            session.add(UserPreferences(user_id=user.id))
            session.add(UserPrivacySettings(user_id=user.id))
            outbox(
                session,
                user,
                "user.created.v1",
                {"display_name": user.display_name, "status": "ACTIVE"},
            )
        from app.membership_projection import link_user_to_projections

        await link_user_to_projections(session, user.identity_id, user.id)
        # Redelivery never resets a subsequently edited profile.
        return {"user_id": str(user.id)}


class Contact(Base):
    __tablename__ = "contacts"
    __table_args__ = (
        UniqueConstraint("owner_user_id", "phone_digest", name="contact_owner_phone_unique"),
        Index("contact_owner_listing", "owner_user_id", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True, default=uid)
    owner_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"))
    phone_digest: Mapped[str] = mapped_column(String(64))
    local_label: Mapped[str | None] = mapped_column(String(200))
    given_name: Mapped[str | None] = mapped_column(String(100))
    family_name: Mapped[str | None] = mapped_column(String(100))
    phone_display: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )


def register_contacts():
    from app.contacts import internal_router, router

    app.include_router(router)
    app.include_router(internal_router)


register_contacts()


def register_photos():
    from app.profile_photos import register_profile_photos

    register_profile_photos(app)


register_photos()
