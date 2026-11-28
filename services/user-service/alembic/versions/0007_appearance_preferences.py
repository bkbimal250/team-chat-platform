"""Personal appearance JSON for themes, wallpapers, and per-chat overrides.

Do not auto-run: apply with the usual local migrate command when ready.
"""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "0007_appearance_preferences"
down_revision = "0006_group_invitation_visibility"
branch_labels = depends_on = None


def upgrade():
    columns = {column["name"] for column in sa.inspect(op.get_bind()).get_columns("user_preferences")}
    if "appearance" not in columns:
        op.add_column(
            "user_preferences",
            sa.Column("appearance", JSONB(), nullable=True),
        )


def downgrade():
    op.drop_column("user_preferences", "appearance")
