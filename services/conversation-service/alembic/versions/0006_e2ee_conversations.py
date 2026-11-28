"""Mark new conversations E2EE while retaining legacy plaintext history.

Existing conversations remain in compatibility mode. No automatic conversion
of historical plaintext is safe or implied by this migration.
"""

import sqlalchemy as sa

from alembic import op

revision = "0006_e2ee_conversations"
down_revision = "0005_disappearing_messages"
branch_labels = depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("conversations")}
    if "e2ee_required" not in columns:
        op.add_column(
            "conversations",
            sa.Column("e2ee_required", sa.Boolean(), nullable=False, server_default=sa.false()),
        )
    op.alter_column("conversations", "e2ee_required", server_default=sa.true())


def downgrade():
    op.drop_column("conversations", "e2ee_required")
