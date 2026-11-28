"""Message expiry timestamps and conversation timer projection. Do not auto-run."""

import sqlalchemy as sa
from alembic import op

revision = "0006_message_expiry"
down_revision = "0005_message_e2ee_envelope"
branch_labels = depends_on = None


def upgrade():
    inspector = sa.inspect(op.get_bind())
    message_columns = {column["name"] for column in inspector.get_columns("messages")}
    if "expires_at" not in message_columns:
        op.add_column(
            "messages",
            sa.Column("expires_at", sa.DateTime(timezone=True), nullable=True),
        )
    message_indexes = {index["name"] for index in inspector.get_indexes("messages")}
    if "message_expires_at" not in message_indexes:
        op.create_index(
            "message_expires_at",
            "messages",
            ["expires_at"],
            postgresql_where=sa.text("status = 'ACTIVE' AND expires_at IS NOT NULL"),
        )
    projection_columns = {
        column["name"] for column in inspector.get_columns("conversation_projections")
    }
    if "disappear_after_seconds" not in projection_columns:
        op.add_column(
            "conversation_projections",
            sa.Column("disappear_after_seconds", sa.Integer(), nullable=True),
        )


def downgrade():
    op.drop_column("conversation_projections", "disappear_after_seconds")
    op.drop_index("message_expires_at", table_name="messages")
    op.drop_column("messages", "expires_at")
