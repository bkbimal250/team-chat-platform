"""Indexes for scheduled retention scans. Do not auto-run or backfill."""

import sqlalchemy as sa
from alembic import op

revision = "0007_retention_indexes"
down_revision = "0006_message_expiry"
branch_labels = depends_on = None


def upgrade():
    indexes = {index["name"] for index in sa.inspect(op.get_bind()).get_indexes("messages")}
    if "message_active_unscoped_created" not in indexes:
        op.create_index(
            "message_active_unscoped_created",
            "messages",
            ["created_at"],
            postgresql_where=sa.text("status = 'ACTIVE' AND expires_at IS NULL"),
        )


def downgrade():
    op.drop_index("message_active_unscoped_created", table_name="messages")
