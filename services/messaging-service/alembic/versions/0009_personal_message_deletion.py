"""Persistent user-scoped message hiding, retaining pagination cursors."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

from alembic import op

revision = "0009_personal_message_deletion"
down_revision = "0008_e2ee_conversation_projection"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "message_hidden",
        sa.Column(
            "message_id",
            UUID(as_uuid=True),
            sa.ForeignKey("messages.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("user_id", UUID(as_uuid=True), primary_key=True),
        sa.Column(
            "created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()
        ),
    )


def downgrade():
    op.drop_table("message_hidden")
