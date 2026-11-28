"""Default message retention for new chats. Do not auto-run.

Existing preference rows stay NULL until the owner saves a timer; the API
treats NULL as 5 calendar months for new chats only.
"""

import sqlalchemy as sa
from alembic import op

revision = "0009_message_retention"
down_revision = "0008_privacy_exceptions"
branch_labels = depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("user_preferences")}
    if "message_retention_seconds" not in columns:
        op.add_column(
            "user_preferences",
            sa.Column("message_retention_seconds", sa.Integer(), nullable=True),
        )


def downgrade():
    op.drop_column("user_preferences", "message_retention_seconds")
