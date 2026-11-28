"""Track authoritative conversation encryption mode in the local projection.

Legacy rows remain plaintext-compatible; conversation.created events carry the
mode for new conversations. Run after the Conversation service migration.
"""

import sqlalchemy as sa

from alembic import op

revision = "0008_e2ee_conversation_projection"
down_revision = "0007_retention_indexes"
branch_labels = depends_on = None


def upgrade():
    op.alter_column(
        "alembic_version",
        "version_num",
        existing_type=sa.String(length=32),
        type_=sa.String(length=64),
        existing_nullable=False,
    )
    columns = {
        column["name"]
        for column in sa.inspect(op.get_bind()).get_columns("conversation_projections")
    }
    if "e2ee_required" not in columns:
        op.add_column(
            "conversation_projections",
            sa.Column("e2ee_required", sa.Boolean(), nullable=False, server_default=sa.false()),
        )


def downgrade():
    op.drop_column("conversation_projections", "e2ee_required")
