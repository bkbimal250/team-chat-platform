"""Per-conversation disappearing message timer. Do not auto-run."""

import sqlalchemy as sa
from alembic import op

revision = "0005_disappearing_messages"
down_revision = "0004_personal_groups"
branch_labels = depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("conversations")}
    if "disappear_after_seconds" not in columns:
        op.add_column(
            "conversations",
            sa.Column("disappear_after_seconds", sa.Integer(), nullable=True),
        )


def downgrade():
    op.drop_column("conversations", "disappear_after_seconds")
