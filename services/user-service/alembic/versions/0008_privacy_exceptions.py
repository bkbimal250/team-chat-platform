"""Exclude-lists for last seen, online, photo, about, and group-add privacy.

Do not auto-run: apply with the usual local migrate command when ready.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0008_privacy_exceptions"
down_revision = "0007_appearance_preferences"
branch_labels = depends_on = None


def upgrade():
    columns = {
        column["name"]
        for column in sa.inspect(op.get_bind()).get_columns("user_privacy_settings")
    }
    if "privacy_exceptions" not in columns:
        op.add_column(
            "user_privacy_settings",
            sa.Column("privacy_exceptions", JSONB(), nullable=True),
        )


def downgrade():
    op.drop_column("user_privacy_settings", "privacy_exceptions")
